/**
 * Messages and files over one ordered, reliable RTCDataChannel.
 *
 * Wire format: control frames are JSON strings; a file is sent as
 *   {"$":"blob-start",id,meta,size,mime}  →  binary chunks  →  {"$":"blob-end",id}
 * and acknowledged with {"$":"blob-ack",id} once fully received. Files are
 * queued so their chunks never interleave; ordinary JSON may pass between.
 */
const CHUNK = 16 * 1024; // safe across Chrome, Firefox and Safari
const HIGH_WATER = 1024 * 1024;
const LOW_WATER = 256 * 1024;
const ACK_TIMEOUT_MS = 45_000;

type Frame =
  | { $: "msg"; body: unknown }
  | { $: "blob-start"; id: string; meta: unknown; size: number; mime: string }
  | { $: "blob-end"; id: string }
  | { $: "blob-ack"; id: string };

export interface DataLinkHandlers {
  onMessage: (body: unknown) => void;
  onBlob: (meta: unknown, blob: Blob) => void;
}

let counter = 0;

export class DataLink {
  private queue: Promise<void> = Promise.resolve();
  private acks = new Map<string, { resolve: () => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private incoming: { id: string; meta: unknown; mime: string; parts: ArrayBuffer[] } | null = null;

  private readonly channel: RTCDataChannel;
  private readonly handlers: DataLinkHandlers;

  constructor(channel: RTCDataChannel, handlers: DataLinkHandlers) {
    this.channel = channel;
    this.handlers = handlers;
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = LOW_WATER;
    channel.addEventListener("message", this.handleMessage);
    channel.addEventListener("close", this.failPending);
  }

  get open(): boolean {
    return this.channel.readyState === "open";
  }

  send(body: unknown): boolean {
    if (!this.open) return false;
    this.channel.send(JSON.stringify({ $: "msg", body } satisfies Frame));
    return true;
  }

  /** Resolves once the peer confirms it received the whole file. */
  sendBlob(meta: unknown, blob: Blob): Promise<void> {
    const run = this.queue.then(() => this.transfer(meta, blob));
    this.queue = run.catch(() => {});
    return run;
  }

  private async transfer(meta: unknown, blob: Blob): Promise<void> {
    if (!this.open) throw new Error("Data channel closed");
    counter += 1;
    const id = `${Date.now().toString(36)}-${counter}`;
    const acked = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.acks.delete(id);
        reject(new Error("Transfer timed out"));
      }, ACK_TIMEOUT_MS);
      this.acks.set(id, { resolve, reject, timer });
    });
    acked.catch(() => {}); // observed below; avoid unhandled rejection noise

    this.channel.send(
      JSON.stringify({ $: "blob-start", id, meta, size: blob.size, mime: blob.type } satisfies Frame),
    );
    const buffer = await blob.arrayBuffer();
    for (let offset = 0; offset < buffer.byteLength; offset += CHUNK) {
      if (!this.open) throw new Error("Data channel closed");
      if (this.channel.bufferedAmount > HIGH_WATER) await this.drained();
      this.channel.send(buffer.slice(offset, offset + CHUNK));
    }
    this.channel.send(JSON.stringify({ $: "blob-end", id } satisfies Frame));
    return acked;
  }

  private drained(): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        this.channel.removeEventListener("bufferedamountlow", done);
        this.channel.removeEventListener("close", done);
        resolve();
      };
      this.channel.addEventListener("bufferedamountlow", done);
      this.channel.addEventListener("close", done);
    });
  }

  private handleMessage = (event: MessageEvent) => {
    if (typeof event.data !== "string") {
      this.incoming?.parts.push(event.data as ArrayBuffer);
      return;
    }
    let frame: Frame;
    try {
      frame = JSON.parse(event.data) as Frame;
    } catch {
      return;
    }
    switch (frame.$) {
      case "msg":
        this.handlers.onMessage(frame.body);
        break;
      case "blob-start":
        this.incoming = { id: frame.id, meta: frame.meta, mime: frame.mime, parts: [] };
        break;
      case "blob-end": {
        const current = this.incoming;
        this.incoming = null;
        if (!current || current.id !== frame.id) return;
        if (this.open) this.channel.send(JSON.stringify({ $: "blob-ack", id: frame.id } satisfies Frame));
        this.handlers.onBlob(current.meta, new Blob(current.parts, { type: current.mime }));
        break;
      }
      case "blob-ack": {
        const pending = this.acks.get(frame.id);
        if (pending) {
          clearTimeout(pending.timer);
          this.acks.delete(frame.id);
          pending.resolve();
        }
        break;
      }
    }
  };

  private failPending = () => {
    for (const [id, pending] of this.acks) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Data channel closed"));
      this.acks.delete(id);
    }
    this.incoming = null;
  };

  dispose(): void {
    this.channel.removeEventListener("message", this.handleMessage);
    this.channel.removeEventListener("close", this.failPending);
    this.failPending();
  }
}
