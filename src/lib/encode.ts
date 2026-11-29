import type { EncodeMessage, EncodeRequest } from "./encoder.worker";

export interface EncodeJob {
  promise: Promise<Blob>;
  cancel: () => void;
}

/** Encode PCM channels to MP3 off the main thread. */
export function encodeMp3(
  channels: Float32Array[],
  sampleRate: number,
  bitrate: number,
  onProgress?: (value: number) => void,
): EncodeJob {
  const worker = new Worker(new URL("./encoder.worker.ts", import.meta.url), { type: "module" });
  let reject: (reason: Error) => void = () => {};

  const promise = new Promise<Blob>((resolve, rej) => {
    reject = rej;
    worker.onmessage = (event: MessageEvent<EncodeMessage>) => {
      const msg = event.data;
      if (msg.type === "progress") onProgress?.(msg.value);
      else {
        worker.terminate();
        if (msg.type === "done") resolve(msg.blob);
        else rej(new Error(msg.message));
      }
    };
    worker.onerror = (event) => {
      worker.terminate();
      rej(new Error(event.message || "The encoder crashed."));
    };
  });

  const request: EncodeRequest = { channels, sampleRate, bitrate };
  worker.postMessage(request, channels.map((c) => c.buffer as ArrayBuffer));

  return {
    promise,
    cancel: () => {
      worker.terminate();
      reject(new CancelledError());
    },
  };
}

export class CancelledError extends Error {
  constructor() {
    super("Cancelled");
    this.name = "CancelledError";
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
