import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { BlobMeta, PeerMessage } from "@/lib/room/protocol";
import type { Slot } from "@/lib/room/room-state";
import { ClockSync } from "./clock";
import { DataLink } from "./data-link";
import type { IceConfig } from "./ice";
import { pickSeatedPeer } from "./peer-selection";
import { joinPrivateChannel } from "./realtime-join";

/**
 * One participant's connection to a private booth:
 *  - a private Supabase Realtime channel `room:<id>` (RLS-protected) used for
 *    presence, WebRTC signalling, and small messages before P2P is up;
 *  - an RTCPeerConnection using the "perfect negotiation" pattern. The room
 *    creator ("authority") is impolite and owns the transceivers and data
 *    channel; the guest is polite and answers;
 *  - a data channel for low-latency messages and photo transfers;
 *  - clock offset estimation so the guest can convert the authority's
 *    session start time into its own clock.
 */

export type ConnectionStatus =
  | "joining" // subscribing to the room channel
  | "waiting" // nobody else here yet
  | "connecting" // partner present, setting up WebRTC
  | "connected"
  | "reconnecting"
  | "peer-left" // partner was here and left
  | "failed" // WebRTC could not (re)connect
  | "error"; // not authorised / channel error

export interface PeerPresence {
  userId: string;
  sessionId: string;
  slot: Slot;
  ready: boolean;
  camera: boolean;
  mic: boolean;
  onlineAt: number;
}

export interface ConnectionSnapshot {
  status: ConnectionStatus;
  peer: PeerPresence | null;
  dataOpen: boolean;
  remoteStream: MediaStream | null;
  clockReady: boolean;
  turn: boolean;
  error: string | null;
}

interface Options {
  supabase: SupabaseClient;
  roomId: string;
  userId: string;
  slot: Slot;
  isAuthority: boolean;
  getIceConfig: () => Promise<IceConfig>;
}

interface SignalPayload {
  from: string;
  to: string;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  reset?: boolean;
}

type LocalPresence = Pick<PeerPresence, "ready" | "camera" | "mic">;

const MAX_ICE_RESTARTS = 3;
/** How often current seat holders are re-read from the database. */
const MEMBERS_REFRESH_MS = 15_000;
const DISCONNECT_GRACE_MS = 3500;

/**
 * supabase-js reuses a channel object for the same topic, and removal is
 * async; reconnecting must wait for any pending removal of that topic.
 */
const pendingRemovals = new Map<string, Promise<unknown>>();

function makeId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export class RoomConnection {
  readonly sessionId = makeId();
  private snapshot: ConnectionSnapshot = {
    status: "joining",
    peer: null,
    dataOpen: false,
    remoteStream: null,
    clockReady: false,
    turn: false,
    error: null,
  };
  private listeners = new Set<() => void>();
  private messageListeners = new Set<(message: PeerMessage) => void>();
  private blobListeners = new Set<(meta: BlobMeta, blob: Blob) => void>();

  private generation = 0;
  /** User ids currently holding a seat (from room_members, RLS-protected). */
  private members: Set<string> | null = null;
  private membersFetchedAt = 0;
  private membersRefresh: Promise<void> | null = null;
  private membersTimer: ReturnType<typeof setInterval> | null = null;
  private channel: RealtimeChannel | null = null;
  private channelReady = false;
  private channelError: string | null = null;
  private hadPeer = false;
  private iceConfig: IceConfig | null = null;

  private pc: RTCPeerConnection | null = null;
  private link: DataLink | null = null;
  private peerSessionId: string | null = null;
  private makingOffer = false;
  private ignoreOffer = false;
  private signalQueue: Promise<void> = Promise.resolve();
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private restartAttempts = 0;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private localStream: MediaStream | null = null;
  private presence: LocalPresence = { ready: false, camera: false, mic: false };
  private readonly clock = new ClockSync();
  private pingTimer: ReturnType<typeof setTimeout> | null = null;
  private pingId = 0;
  private readonly onlineAt = Date.now();

  constructor(private readonly opts: Options) {}

  // ------------------------------------------------------------ store API

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): ConnectionSnapshot => this.snapshot;

  onMessage(listener: (message: PeerMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onBlob(listener: (meta: BlobMeta, blob: Blob) => void): () => void {
    this.blobListeners.add(listener);
    return () => this.blobListeners.delete(listener);
  }

  private update(patch: Partial<ConnectionSnapshot> = {}): void {
    const next = { ...this.snapshot, ...patch };
    next.status = this.deriveStatus();
    next.error = this.channelError;
    const changed = (Object.keys(next) as (keyof ConnectionSnapshot)[]).some((k) => next[k] !== this.snapshot[k]);
    if (!changed) return;
    this.snapshot = next;
    this.listeners.forEach((l) => l());
  }

  private deriveStatus(): ConnectionStatus {
    if (this.channelError) return "error";
    if (!this.channelReady) return "joining";
    if (!this.peerSessionId) return this.hadPeer ? "peer-left" : "waiting";
    const state = this.pc?.connectionState ?? "new";
    if (state === "connected") return "connected";
    if (state === "failed") return this.restartAttempts >= MAX_ICE_RESTARTS ? "failed" : "reconnecting";
    if (state === "disconnected") return "reconnecting";
    return this.restartAttempts > 0 ? "reconnecting" : "connecting";
  }

  // ------------------------------------------------------------ lifecycle

  async connect(): Promise<void> {
    const gen = ++this.generation;
    this.channelError = null;
    this.update();

    const ice = await this.opts.getIceConfig();
    if (gen !== this.generation) return;
    this.iceConfig = ice;
    this.update({ turn: ice.turn });

    const { supabase, roomId } = this.opts;
    const topic = `room:${roomId}`;
    await pendingRemovals.get(topic);
    if (gen !== this.generation) return;

    const result = await joinPrivateChannel(supabase, topic, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: this.sessionId, enabled: true },
      },
      setup: (channel) => {
        channel.on("broadcast", { event: "signal" }, ({ payload }) => this.onSignal(payload as SignalPayload));
        channel.on("broadcast", { event: "msg" }, ({ payload }) => {
          const { from, message } = (payload ?? {}) as { from?: string; message?: PeerMessage };
          // Realtime fallback: accept only from the paired, seated partner.
          if (from && from === this.peerSessionId) this.receiveMessage(message as PeerMessage);
        });
        channel.on("presence", { event: "sync" }, () => this.onPresenceSync());
      },
      isCancelled: () => gen !== this.generation,
      onRetry: () => console.warn("[room] Realtime join refused, retrying"),
      onLaterStatus: (status) => {
        if (gen !== this.generation || !this.channel) return;
        if (status === "SUBSCRIBED") {
          // realtime-js rejoined by itself after a socket drop
          this.channelReady = true;
          this.channelError = null;
          void this.channel.track(this.presencePayload());
        } else {
          this.channelReady = false;
        }
        this.update();
      },
    });
    if (gen !== this.generation || result.status === "CANCELLED") return;

    if (result.status !== "SUBSCRIBED") {
      // Persistent refusal: not a member of this room, or the room has expired.
      this.channelReady = false;
      this.channelError = result.error || result.status.toLowerCase();
      console.warn("[room] Realtime channel unavailable");
      this.update();
      return;
    }

    this.channel = result.channel;
    this.channelReady = true;
    this.channelError = null;
    void result.channel.track(this.presencePayload());
    this.update();
    void this.refreshMembers();
    this.membersTimer = setInterval(() => void this.refreshMembers(), MEMBERS_REFRESH_MS);
  }

  // ---------------------------------------------------- seat verification

  /**
   * Re-read who holds a seat. A guest whose seat was released (abandoned and
   * reclaimed, or freed by the creator) may still have a Realtime channel
   * open (Realtime authorises at join time), so peers are only accepted, and
   * kept, while they hold a seat.
   */
  private refreshMembers(): Promise<void> {
    this.membersRefresh ??= (async () => {
      const gen = this.generation;
      try {
        const { data, error } = await this.opts.supabase
          .from("room_members")
          .select("user_id")
          .eq("room_id", this.opts.roomId);
        if (error || gen !== this.generation) return;
        this.members = new Set((data ?? []).map((row: { user_id: string }) => row.user_id));
        this.membersFetchedAt = Date.now();
        this.onPresenceSync();
      } catch {
        /* offline: keep the last known seats */
      }
    })().finally(() => {
      this.membersRefresh = null;
    });
    return this.membersRefresh;
  }

  private holdsSeat(userId: string): boolean {
    if (userId === this.opts.userId) return true;
    if (!this.members) return false;
    if (!this.members.has(userId) && Date.now() - this.membersFetchedAt > 2_000) {
      // Someone new (e.g. the partner just joined): check again soon.
      void this.refreshMembers();
    }
    return this.members.has(userId);
  }

  /** The presence entry for a session, if that session's user holds a seat. */
  private seatedPresence(sessionId: string): PeerPresence | null {
    if (!this.channel) return null;
    const entry = Object.values(this.channel.presenceState<PeerPresence>())
      .flat()
      .find((p) => p.sessionId === sessionId);
    return entry && entry.userId !== this.opts.userId && this.holdsSeat(entry.userId) ? entry : null;
  }

  destroy(): void {
    this.generation += 1;
    if (this.membersTimer) clearInterval(this.membersTimer);
    this.membersTimer = null;
    this.closePeer();
    const channel = this.channel;
    this.channel = null;
    this.channelReady = false;
    if (channel) {
      const topic = `room:${this.opts.roomId}`;
      const removal = channel
        .untrack()
        .catch(() => {})
        .then(() => this.opts.supabase.removeChannel(channel))
        .catch(() => {})
        .finally(() => {
          if (pendingRemovals.get(topic) === removal) pendingRemovals.delete(topic);
        });
      pendingRemovals.set(topic, removal);
    }
    this.update();
  }

  /** Tear down WebRTC and start again (e.g. after repeated failures). */
  retry(): void {
    const peer = this.snapshot.peer;
    if (!peer) return;
    this.signal({ reset: true });
    this.closePeer();
    this.peerSessionId = peer.sessionId;
    this.createPeer();
    this.update();
  }

  // ------------------------------------------------------------- presence

  private presencePayload(): PeerPresence {
    return {
      userId: this.opts.userId,
      sessionId: this.sessionId,
      slot: this.opts.slot,
      onlineAt: this.onlineAt,
      ...this.presence,
    };
  }

  updatePresence(patch: Partial<LocalPresence>): void {
    const next = { ...this.presence, ...patch };
    if (next.ready === this.presence.ready && next.camera === this.presence.camera && next.mic === this.presence.mic) {
      return;
    }
    this.presence = next;
    if (this.channel && this.channelReady) void this.channel.track(this.presencePayload());
  }

  private onPresenceSync(): void {
    const channel = this.channel;
    if (!channel) return;
    const all = Object.values(channel.presenceState<PeerPresence>()).flat();
    const peer = pickSeatedPeer(all, this.opts.userId, (userId) => this.holdsSeat(userId));

    if (!peer) {
      if (this.peerSessionId) this.closePeer();
      this.update({ peer: null });
      return;
    }
    if (peer.sessionId !== this.peerSessionId) {
      this.closePeer();
      this.peerSessionId = peer.sessionId;
      this.createPeer();
    }
    this.hadPeer = true;
    this.update({ peer: { userId: peer.userId, sessionId: peer.sessionId, slot: peer.slot, ready: peer.ready, camera: peer.camera, mic: peer.mic, onlineAt: peer.onlineAt } });
  }

  // ---------------------------------------------------------------- WebRTC

  private get polite(): boolean {
    return !this.opts.isAuthority;
  }

  private signal(body: Omit<SignalPayload, "from" | "to">): void {
    if (!this.channel || !this.peerSessionId) return;
    void this.channel.send({
      type: "broadcast",
      event: "signal",
      payload: { ...body, from: this.sessionId, to: this.peerSessionId } satisfies SignalPayload,
    });
  }

  private createPeer(): void {
    const pc = new RTCPeerConnection({ iceServers: this.iceConfig?.iceServers ?? [] });
    this.pc = pc;
    this.makingOffer = false;
    this.ignoreOffer = false;
    this.pendingCandidates = [];
    this.restartAttempts = 0;

    pc.ontrack = (event) => {
      if (pc !== this.pc) return;
      const tracks = this.snapshot.remoteStream?.getTracks() ?? [];
      const others = tracks.filter((t) => t.kind !== event.track.kind);
      // A fresh MediaStream object so consumers re-attach reliably (Safari).
      this.update({ remoteStream: new MediaStream([...others, event.track]) });
    };
    pc.onicecandidate = (event) => {
      if (event.candidate && pc === this.pc) this.signal({ candidate: event.candidate.toJSON() });
    };
    pc.onnegotiationneeded = async () => {
      if (pc !== this.pc) return;
      try {
        this.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) this.signal({ description: pc.localDescription.toJSON() });
      } catch (error) {
        console.warn("[rtc] negotiation failed", error);
      } finally {
        this.makingOffer = false;
      }
    };
    pc.onconnectionstatechange = () => this.onPeerState(pc);

    if (this.opts.isAuthority) {
      pc.addTransceiver("video", { direction: "sendrecv" });
      pc.addTransceiver("audio", { direction: "sendrecv" });
      this.attachLocalTracks();
      this.openDataChannel(pc);
    }
  }

  private openDataChannel(pc: RTCPeerConnection): void {
    // Negotiated with a fixed id on both sides: no ondatachannel race.
    const channel = pc.createDataChannel("booth", { negotiated: true, id: 0, ordered: true });
    const link = new DataLink(channel, {
      onMessage: (body) => this.receiveMessage(body as PeerMessage),
      onBlob: (meta, blob) => this.blobListeners.forEach((l) => l(meta as BlobMeta, blob)),
    });
    this.link = link;
    channel.addEventListener("open", () => {
      if (this.link !== link) return;
      this.update({ dataOpen: true });
      if (!this.opts.isAuthority) this.startClockSync();
    });
    channel.addEventListener("close", () => {
      if (this.link === link) this.update({ dataOpen: false });
    });
  }

  private attachLocalTracks(): void {
    const pc = this.pc;
    if (!pc) return;
    for (const transceiver of pc.getTransceivers()) {
      if (transceiver.currentDirection === "stopped") continue;
      const kind = transceiver.receiver.track.kind;
      const track = this.localStream?.getTracks().find((t) => t.kind === kind) ?? null;
      if (!this.opts.isAuthority && transceiver.direction !== "sendrecv") {
        transceiver.direction = "sendrecv";
      }
      if (transceiver.sender.track !== track) {
        transceiver.sender.replaceTrack(track).catch((error) => console.warn("[rtc] replaceTrack", error));
      }
    }
  }

  setLocalStream(stream: MediaStream | null): void {
    this.localStream = stream;
    // The guest's transceivers only exist after the first offer.
    if (this.pc && (this.opts.isAuthority || this.pc.remoteDescription)) this.attachLocalTracks();
  }

  private onSignal(payload: SignalPayload): void {
    if (!payload || payload.to !== this.sessionId) return;
    this.signalQueue = this.signalQueue
      .then(() => this.handleSignal(payload))
      .catch((error) => console.warn("[rtc] signal handling failed", error));
  }

  private async handleSignal({ from, description, candidate, reset }: SignalPayload): Promise<void> {
    // Only pair with a session whose user currently holds a seat.
    if (from !== this.peerSessionId && !this.seatedPresence(from)) return;
    if (reset || from !== this.peerSessionId) {
      // A (re)started partner session we haven't paired with yet.
      this.closePeer();
      this.peerSessionId = from;
      this.createPeer();
      this.update();
      if (reset) return;
    }
    const pc = this.pc;
    if (!pc) return;

    if (description) {
      const collision = description.type === "offer" && (this.makingOffer || pc.signalingState !== "stable");
      this.ignoreOffer = !this.polite && collision;
      if (this.ignoreOffer) return;

      await pc.setRemoteDescription(description);
      for (const c of this.pendingCandidates.splice(0)) {
        await pc.addIceCandidate(c).catch(() => {});
      }
      if (description.type === "offer") {
        if (!this.opts.isAuthority) {
          if (!this.link) this.openDataChannel(pc);
          this.attachLocalTracks();
        }
        await pc.setLocalDescription();
        if (pc.localDescription) this.signal({ description: pc.localDescription.toJSON() });
      }
    } else if (candidate) {
      if (!pc.remoteDescription) {
        this.pendingCandidates.push(candidate);
        return;
      }
      try {
        await pc.addIceCandidate(candidate);
      } catch (error) {
        if (!this.ignoreOffer) console.warn("[rtc] addIceCandidate", error);
      }
    }
  }

  private onPeerState(pc: RTCPeerConnection): void {
    if (pc !== this.pc) return;
    const state = pc.connectionState;
    if (this.disconnectTimer) {
      clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
    if (state === "connected") {
      this.restartAttempts = 0;
      this.tuneVideoSender();
    } else if (state === "disconnected") {
      // Often recovers by itself (network blip); restart ICE if it doesn't.
      this.disconnectTimer = setTimeout(() => this.restartIce(), DISCONNECT_GRACE_MS);
    } else if (state === "failed") {
      this.restartIce();
    }
    this.update();
  }

  private restartIce(): void {
    const pc = this.pc;
    if (!pc || this.restartAttempts >= MAX_ICE_RESTARTS) {
      this.update();
      return;
    }
    this.restartAttempts += 1;
    pc.restartIce();
    this.update();
  }

  /** Cap bitrate and frame rate; lower on phones to save CPU and battery. */
  private tuneVideoSender(): void {
    const sender = this.pc?.getSenders().find((s) => s.track?.kind === "video");
    if (!sender) return;
    const mobile = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
    params.encodings[0].maxBitrate = mobile ? 900_000 : 1_800_000;
    params.encodings[0].maxFramerate = 24;
    sender.setParameters(params).catch(() => {});
  }

  private closePeer(): void {
    if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
    if (this.pingTimer) clearTimeout(this.pingTimer);
    this.disconnectTimer = this.pingTimer = null;
    this.link?.dispose();
    this.link = null;
    if (this.pc) {
      const pc = this.pc;
      pc.ontrack = pc.onicecandidate = pc.onnegotiationneeded = pc.onconnectionstatechange = null;
      pc.close();
    }
    this.pc = null;
    this.peerSessionId = null;
    this.pendingCandidates = [];
    this.clock.reset();
    this.update({ dataOpen: false, remoteStream: null, clockReady: false });
  }

  // ------------------------------------------------------------- messages

  /** Prefer the data channel; fall back to the Realtime channel. */
  send(message: PeerMessage): void {
    if (this.link?.send(message)) return;
    if (this.channel && this.channelReady) {
      void this.channel.send({ type: "broadcast", event: "msg", payload: { from: this.sessionId, message } });
    }
  }

  /** Binary transfers need the peer-to-peer data channel. */
  sendBlob(meta: BlobMeta, blob: Blob): Promise<void> {
    if (!this.link?.open) return Promise.reject(new Error("Not connected"));
    return this.link.sendBlob(meta, blob);
  }

  private receiveMessage(message: PeerMessage): void {
    if (!message || typeof message !== "object") return;
    if (message.t === "ping") {
      if (this.opts.isAuthority) this.send({ t: "pong", id: message.id, sent: message.sent, authority: Date.now() });
      return;
    }
    if (message.t === "pong") {
      this.clock.add(message.sent, message.authority, Date.now());
      this.update({ clockReady: this.clock.ready });
      return;
    }
    this.messageListeners.forEach((l) => l(message));
  }

  // ---------------------------------------------------------------- clock

  private startClockSync(): void {
    let burst = 0;
    const tick = () => {
      if (!this.link?.open) return;
      this.pingId += 1;
      this.send({ t: "ping", id: this.pingId, sent: Date.now() });
      burst += 1;
      // A quick burst to converge, then a slow refresh to track drift.
      this.pingTimer = setTimeout(tick, burst < 8 ? 250 : 10_000);
    };
    tick();
  }

  /** The authority's clock, as estimated on this device. */
  authorityNow(): number {
    return Date.now() + (this.opts.isAuthority ? 0 : this.clock.offset);
  }

  /** Convert an authority timestamp to this device's clock. */
  toLocalTime(authorityTime: number): number {
    return authorityTime - (this.opts.isAuthority ? 0 : this.clock.offset);
  }
}
