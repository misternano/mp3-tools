import { Mp3Encoder } from "@breezystack/lamejs";
import type { Planes } from "./pcm";

/** Frames per encoder call: a whole number of MP3 frames. */
const BLOCK = 1152 * 16;
/** Fold encoded chunks into one Blob every so often so the browser can page them out. */
const FOLD_BYTES = 8 << 20;

/** Incremental LAME encoder: feed planar PCM in any chunk size, get a Blob at the end. */
export class Mp3Writer {
  private encoder: Mp3Encoder;
  private left = new Int16Array(BLOCK);
  private right = new Int16Array(BLOCK);
  private fill = 0;
  private parts: BlobPart[] = [];
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;
  /** Samples per channel written so far. */
  samples = 0;

  constructor(
    readonly channels: 1 | 2,
    readonly sampleRate: number,
    bitrate: number,
    tag: Uint8Array | null,
  ) {
    this.encoder = new Mp3Encoder(channels, sampleRate, bitrate);
    if (tag) this.parts.push(tag as BlobPart);
  }

  /** Append audio. `planes` must already have `channels` channels. */
  write(planes: Planes) {
    const len = planes[0].length;
    const l = planes[0];
    const r = this.channels === 2 ? planes[1] : null;
    let i = 0;
    while (i < len) {
      const n = Math.min(BLOCK - this.fill, len - i);
      toInt16(l, i, this.left, this.fill, n);
      if (r) toInt16(r, i, this.right, this.fill, n);
      this.fill += n;
      i += n;
      if (this.fill === BLOCK) this.encodeBlock();
    }
    this.samples += len;
  }

  silence(samples: number) {
    const zero = new Float32Array(Math.min(samples, BLOCK));
    for (let left = samples; left > 0; left -= zero.length) {
      const n = Math.min(left, zero.length);
      this.write(Array.from({ length: this.channels }, () => zero.subarray(0, n)));
    }
  }

  finish(): Blob {
    if (this.fill) this.encodeBlock();
    this.push(this.encoder.flush());
    this.fold();
    return new Blob(this.parts, { type: "audio/mpeg" });
  }

  private encodeBlock() {
    const n = this.fill;
    const out =
      this.channels === 2
        ? this.encoder.encodeBuffer(this.left.subarray(0, n), this.right.subarray(0, n))
        : this.encoder.encodeBuffer(this.left.subarray(0, n));
    this.push(out);
    this.fill = 0;
  }

  private push(chunk: Uint8Array) {
    if (!chunk.length) return;
    // The encoder reuses its output buffer, so keep a copy.
    this.pending.push(new Uint8Array(chunk));
    this.pendingBytes += chunk.length;
    if (this.pendingBytes >= FOLD_BYTES) this.fold();
  }

  private fold() {
    if (!this.pending.length) return;
    this.parts.push(new Blob(this.pending as BlobPart[]));
    this.pending = [];
    this.pendingBytes = 0;
  }
}

function toInt16(src: Float32Array, from: number, dst: Int16Array, to: number, n: number) {
  for (let i = 0; i < n; i++) {
    const s = src[from + i];
    dst[to + i] = s >= 1 ? 0x7fff : s <= -1 ? -0x8000 : s < 0 ? s * 0x8000 : s * 0x7fff;
  }
}
