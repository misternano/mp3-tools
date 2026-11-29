/// <reference lib="webworker" />
import { Mp3Encoder } from "@breezystack/lamejs";

export interface EncodeRequest {
  channels: Float32Array[];
  sampleRate: number;
  bitrate: number;
}

export type EncodeMessage =
  | { type: "progress"; value: number }
  | { type: "done"; blob: Blob }
  | { type: "error"; message: string };

const BLOCK = 1152 * 32;

function toInt16(src: Float32Array, dst: Int16Array, offset: number, n: number) {
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, src[offset + i]));
    dst[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
}

self.onmessage = (event: MessageEvent<EncodeRequest>) => {
  const post = (msg: EncodeMessage) => self.postMessage(msg);
  try {
    const { channels, sampleRate, bitrate } = event.data;
    const stereo = channels.length === 2;
    const encoder = new Mp3Encoder(channels.length, sampleRate, bitrate);
    const total = channels[0].length;
    const left = new Int16Array(BLOCK);
    const right = new Int16Array(BLOCK);
    const parts: Uint8Array[] = [];
    let lastReport = 0;

    for (let i = 0; i < total; i += BLOCK) {
      const n = Math.min(BLOCK, total - i);
      toInt16(channels[0], left, i, n);
      if (stereo) toInt16(channels[1], right, i, n);
      const chunk = stereo
        ? encoder.encodeBuffer(left.subarray(0, n), right.subarray(0, n))
        : encoder.encodeBuffer(left.subarray(0, n));
      // The encoder reuses its output buffer, so copy each chunk.
      if (chunk.length) parts.push(new Uint8Array(chunk));

      const progress = (i + n) / total;
      if (progress - lastReport >= 0.01) {
        lastReport = progress;
        post({ type: "progress", value: progress });
      }
    }

    const tail = encoder.flush();
    if (tail.length) parts.push(new Uint8Array(tail));
    post({ type: "done", blob: new Blob(parts as BlobPart[], { type: "audio/mpeg" }) });
  } catch (err) {
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
