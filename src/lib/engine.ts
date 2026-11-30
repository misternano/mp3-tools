import { decodeFile } from "./audio";
import type { FromWorker, Job, Method, Stage, ToWorker } from "./protocol";

export interface JobResult {
  blob: Blob;
  duration: number;
  method: Method;
}

export interface RunningJob {
  promise: Promise<JobResult>;
  cancel: () => void;
}

export class CancelledError extends Error {
  constructor() {
    super("Cancelled");
    this.name = "CancelledError";
  }
}

/** Frames per slice when handing page-decoded audio to the worker (~1.5 s). */
const SLICE = 65536;

/**
 * Run a convert or stitch job in a fresh worker. The worker streams what it
 * can; for anything else it asks us to decode with Web Audio (which workers
 * don't have) and pulls the result back a slice at a time.
 */
export function runJob(job: Job, onProgress: (stage: Stage, value: number | null) => void): RunningJob {
  const worker = new Worker(new URL("./pipeline.worker.ts", import.meta.url), { type: "module" });
  const files = job.kind === "convert" ? [job.file] : job.files;
  const decoded = new Map<number, { buffer: AudioBuffer; pos: number }>();
  // Loops ask for the same file over and over: keep the last decode around.
  let lastDecode: { file: File; rate: number; buffer: AudioBuffer } | null = null;
  const send = (msg: ToWorker, transfer: Transferable[] = []) => worker.postMessage(msg, transfer);
  let settle: { resolve: (r: JobResult) => void; reject: (e: Error) => void } | null = null;

  const finish = () => {
    worker.terminate();
    decoded.clear();
    lastDecode = null;
  };

  const promise = new Promise<JobResult>((resolve, reject) => {
    settle = { resolve, reject };
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message || "The audio worker crashed."));
    };
    worker.onmessage = async (event: MessageEvent<FromWorker>) => {
      const msg = event.data;
      switch (msg.type) {
        case "progress":
          onProgress(msg.stage, msg.value);
          break;
        case "decode":
          try {
            const file = files[msg.file];
            const buffer =
              lastDecode && lastDecode.file === file && lastDecode.rate === msg.sampleRate
                ? lastDecode.buffer
                : await decodeFile(file, msg.sampleRate);
            lastDecode = { file, rate: msg.sampleRate, buffer };
            decoded.set(msg.req, { buffer, pos: 0 });
            send({ type: "decoded", req: msg.req, length: buffer.length });
          } catch (err) {
            send({ type: "decoded", req: msg.req, error: err instanceof Error ? err.message : String(err) });
          }
          break;
        case "pull": {
          const d = decoded.get(msg.req);
          if (!d || d.pos >= d.buffer.length) {
            send({ type: "chunk", req: msg.req, planes: null });
            break;
          }
          const end = Math.min(d.pos + SLICE, d.buffer.length);
          const planes = Array.from({ length: d.buffer.numberOfChannels }, (_, c) =>
            d.buffer.getChannelData(c).slice(d.pos, end),
          );
          d.pos = end;
          send({ type: "chunk", req: msg.req, planes }, planes.map((p) => p.buffer as ArrayBuffer));
          break;
        }
        case "release":
          decoded.delete(msg.req);
          break;
        case "done":
          finish();
          resolve({ blob: msg.blob, duration: msg.duration, method: msg.method });
          break;
        case "error":
          finish();
          reject(new Error(msg.message));
          break;
      }
    };
  });

  send({ type: "start", job });
  return {
    promise,
    cancel: () => {
      finish();
      settle?.reject(new CancelledError());
    },
  };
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

interface SaveFilePickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{ createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }>;
}

/** Whether the browser can show a native "Save as" dialog (Chromium browsers). */
export const canSaveAs = typeof window !== "undefined" && "showSaveFilePicker" in window && window.self === window.top;

/** Let the user pick where to save, and under what name. Falls back to a plain download. */
export async function saveBlobAs(blob: Blob, filename: string) {
  const picker = (window as unknown as SaveFilePickerWindow).showSaveFilePicker;
  if (!picker) return downloadBlob(blob, filename);
  try {
    const handle = await picker.call(window, {
      suggestedName: filename,
      types: [{ description: "MP3 audio", accept: { "audio/mpeg": [".mp3"] } }],
    });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return; // dialog cancelled
    throw err;
  }
}
