/**
 * NTP-style clock offset estimation between a participant and the session
 * authority. For each ping we know when it left (t0) and returned (t2) locally
 * and the authority's clock when it answered (t1):
 *   offset = t1 − (t0 + t2) / 2,   error ≤ RTT / 2
 * We keep the sample with the smallest round trip, since it bounds the error
 * most tightly.
 */
export interface ClockSample {
  offset: number;
  rtt: number;
}

export class ClockSync {
  private samples: ClockSample[] = [];

  add(sentAt: number, authorityTime: number, receivedAt: number): void {
    const rtt = receivedAt - sentAt;
    if (rtt < 0 || rtt > 10_000) return;
    this.samples.push({ offset: authorityTime - (sentAt + receivedAt) / 2, rtt });
    if (this.samples.length > 16) {
      // Keep the best (lowest-RTT) samples.
      this.samples.sort((a, b) => a.rtt - b.rtt);
      this.samples.length = 8;
    }
  }

  get ready(): boolean {
    return this.samples.length >= 3;
  }

  /** authority time ≈ local time + offset */
  get offset(): number {
    if (this.samples.length === 0) return 0;
    let best = this.samples[0];
    for (const s of this.samples) if (s.rtt < best.rtt) best = s;
    return best.offset;
  }

  /** Worst-case error of the current estimate, in ms. */
  get uncertainty(): number {
    if (this.samples.length === 0) return Number.POSITIVE_INFINITY;
    return Math.min(...this.samples.map((s) => s.rtt)) / 2;
  }

  reset(): void {
    this.samples = [];
  }
}
