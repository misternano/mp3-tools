import type { Planes } from "./pcm";

export type Transition =
  | { kind: "none" }
  | { kind: "gap"; seconds: number }
  | { kind: "crossfade"; seconds: number };

/** ID3 text frames to write, or null for a clean file with no tags at all. */
export type Tags = Record<string, string> | null;

export interface ConvertJob {
  kind: "convert";
  file: File;
  bitrate: number;
  channels: 1 | 2;
  tags: Tags;
}

export interface StitchJob {
  kind: "stitch";
  files: File[];
  /** Durations in seconds from metadata (NaN when unknown), used to size crossfades and progress. */
  durations: number[];
  /** Re-encode at a bitrate, or join the original MP3 frames untouched. */
  output: { kind: "encode"; bitrate: number; channels: 1 | 2 } | { kind: "original" };
  transition: Transition;
  tags: Tags;
  /** Stop at exactly this many seconds (the loop tool's "fill a duration"). */
  limit?: number;
  /** Fade the ending out over this many seconds (before `limit`, or at the real end). */
  endFade?: number;
}

export type Job = ConvertJob | StitchJob;

/**
 * How the result was made. stream: decoded piece by piece (low memory);
 * decode: decoded whole by the browser (fallback); original: frames joined without re-encoding.
 */
export type Method = "stream" | "decode" | "original";

export type Stage = "working" | "decoding";

export type ToWorker =
  | { type: "start"; job: Job }
  | { type: "decoded"; req: number; length?: number; error?: string }
  | { type: "chunk"; req: number; planes: Planes | null };

export type FromWorker =
  | { type: "progress"; stage: Stage; value: number | null }
  /** Ask the page to decode a file with Web Audio (not available inside workers). */
  | { type: "decode"; req: number; file: number; sampleRate: number }
  | { type: "pull"; req: number }
  | { type: "release"; req: number }
  | { type: "done"; blob: Blob; duration: number; method: Method }
  | { type: "error"; message: string };
