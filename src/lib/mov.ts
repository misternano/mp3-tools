/**
 * Uncompressed (PCM) audio in QuickTime / MP4 files.
 *
 * Camera and editing-app MOVs often store audio as raw PCM (sowt, twos, in24,
 * lpcm…). Those files list every audio frame as its own "sample", which would
 * make a general demuxer build a table with hundreds of millions of entries.
 * Instead we read just the movie header ourselves and stream the PCM chunks
 * straight from the file. No decoder is needed, so this works in every browser.
 */
import type { Pcm } from "./pcm";

interface Box {
  type: string;
  /** Payload start and end, relative to the buffer. */
  start: number;
  end: number;
}

const fourcc = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

function* boxes(b: Uint8Array, start: number, end: number): Generator<Box> {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = start;
  while (at + 8 <= end) {
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) size = end - at;
    if (size < header || at + size > end) return;
    yield { type: fourcc(b, at + 4), start: at + header, end: at + size };
    at += size;
  }
}

function child(b: Uint8Array, parent: Box, type: string): Box | null {
  for (const box of boxes(b, parent.start, parent.end)) if (box.type === type) return box;
  return null;
}

function path(b: Uint8Array, parent: Box, ...types: string[]): Box | null {
  let box: Box | null = parent;
  for (const t of types) {
    box = box && child(b, box, t);
    if (!box) return null;
  }
  return box;
}

/** Read the top-level `moov` box, skipping over media data without reading it. */
export async function readMoov(file: Blob): Promise<Uint8Array | null> {
  let pos = 0;
  for (let i = 0; i < 10_000 && pos + 8 <= file.size; i++) {
    const head = new Uint8Array(await file.slice(pos, pos + 16).arrayBuffer());
    const view = new DataView(head.buffer);
    let size = view.getUint32(0);
    if (size === 1 && head.length >= 16) size = Number(view.getBigUint64(8));
    else if (size === 0) size = file.size - pos;
    if (size < 8) return null;
    if (fourcc(head, 4) === "moov") {
      if (size > 512 << 20) return null; // implausibly large header
      return new Uint8Array(await file.slice(pos, pos + size).arrayBuffer());
    }
    pos += size;
  }
  return null;
}

type SampleFormat = "u8" | "s8" | "s16" | "s24" | "s32" | "f32" | "f64";

export interface PcmTrack {
  sampleRate: number;
  channels: number;
  format: SampleFormat;
  littleEndian: boolean;
  bytesPerFrame: number;
  /** File offset and frame count of each chunk, in file order. */
  chunkOffsets: Float64Array;
  chunkFrames: Uint32Array;
  totalFrames: number;
}

const BYTES: Record<SampleFormat, number> = { u8: 1, s8: 1, s16: 2, s24: 3, s32: 4, f32: 4, f64: 8 };

/** Find the first PCM audio track in a `moov` box, or null if the audio isn't PCM. */
export function findPcmTrack(moov: Uint8Array): PcmTrack | null {
  const view = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const root = boxes(moov, 0, moov.length).next().value as Box | undefined;
  if (!root || root.type !== "moov") return null;

  for (const trak of boxes(moov, root.start, root.end)) {
    if (trak.type !== "trak") continue;
    const hdlr = path(moov, trak, "mdia", "hdlr");
    if (!hdlr || fourcc(moov, hdlr.start + 8) !== "soun") continue;
    const stbl = path(moov, trak, "mdia", "minf", "stbl");
    const stsd = stbl && child(moov, stbl, "stsd");
    if (!stbl || !stsd) return null;

    // First sample description: [size][format][6 reserved][2 data ref][sound description…]
    const e = stsd.start + 8;
    const codec = fourcc(moov, e + 4);
    const d = e + 16;
    const version = view.getUint16(d);
    let channels = view.getUint16(d + 8);
    let bits = view.getUint16(d + 10);
    let sampleRate = view.getUint32(d + 16) / 65536;
    let flags = 0;
    if (version === 2) {
      sampleRate = view.getFloat64(d + 24);
      channels = view.getUint32(d + 32);
      bits = view.getUint32(d + 40);
      flags = view.getUint32(d + 44);
    }
    const entryEnd = e + view.getUint32(e);
    // An `enda` atom (usually inside `wave`) marks little-endian samples.
    let enda = false;
    for (let i = d; i + 6 <= entryEnd; i++) {
      if (fourcc(moov, i) === "enda") enda = view.getUint16(i + 4) !== 0;
    }

    let format: SampleFormat;
    let littleEndian = false;
    switch (codec) {
      case "sowt":
        format = bits === 8 ? "s8" : "s16";
        littleEndian = true;
        break;
      case "twos":
        format = bits === 8 ? "s8" : "s16";
        break;
      case "raw ":
        format = "u8";
        break;
      case "in24":
        format = "s24";
        littleEndian = enda;
        break;
      case "in32":
        format = "s32";
        littleEndian = enda;
        break;
      case "fl32":
        format = "f32";
        littleEndian = enda;
        break;
      case "fl64":
        format = "f64";
        littleEndian = enda;
        break;
      case "lpcm": {
        const float = (flags & 1) !== 0;
        littleEndian = (flags & 2) === 0;
        const signed = (flags & 4) !== 0;
        const found = (
          float
            ? { 32: "f32", 64: "f64" }
            : signed
              ? { 8: "s8", 16: "s16", 24: "s24", 32: "s32" }
              : { 8: "u8" }
        ) as Record<number, SampleFormat>;
        if (!found[bits]) return null;
        format = found[bits];
        break;
      }
      default:
        return null; // compressed audio: leave it to the regular demuxer
    }
    if (!channels || !sampleRate) return null;
    const bytesPerFrame = channels * BYTES[format];

    // Chunk offsets (stco / co64) and how many frames each chunk holds (stsc).
    const stco = child(moov, stbl, "stco");
    const co64 = child(moov, stbl, "co64");
    const stsc = child(moov, stbl, "stsc");
    if ((!stco && !co64) || !stsc) return null;
    const table = (stco ?? co64)!;
    const chunks = view.getUint32(table.start + 4);
    const offsets = new Float64Array(chunks);
    for (let i = 0; i < chunks; i++) {
      offsets[i] = stco
        ? view.getUint32(table.start + 8 + i * 4)
        : Number(view.getBigUint64(table.start + 8 + i * 8));
    }
    const runs = view.getUint32(stsc.start + 4);
    const frames = new Uint32Array(chunks);
    for (let r = 0; r < runs; r++) {
      const at = stsc.start + 8 + r * 12;
      const first = view.getUint32(at) - 1;
      const perChunk = view.getUint32(at + 4);
      const last = r + 1 < runs ? view.getUint32(at + 12) - 1 : chunks;
      for (let c = first; c < Math.min(last, chunks); c++) frames[c] = perChunk;
    }

    // Read in file order, whatever order the table lists chunks in.
    const order = Array.from({ length: chunks }, (_, i) => i).sort((a, b) => offsets[a] - offsets[b]);
    const chunkOffsets = Float64Array.from(order, (i) => offsets[i]);
    const chunkFrames = Uint32Array.from(order, (i) => frames[i]);
    return {
      sampleRate,
      channels,
      format,
      littleEndian,
      bytesPerFrame,
      chunkOffsets,
      chunkFrames,
      totalFrames: chunkFrames.reduce((a, b) => a + b, 0),
    };
  }
  return null;
}

function deinterleave(bytes: Uint8Array, t: PcmTrack): Float32Array[] {
  const frames = Math.floor(bytes.length / t.bytesPerFrame);
  const planes = Array.from({ length: t.channels }, () => new Float32Array(frames));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = BYTES[t.format];
  const le = t.littleEndian;
  for (let f = 0; f < frames; f++) {
    for (let c = 0; c < t.channels; c++) {
      const at = f * t.bytesPerFrame + c * size;
      let v: number;
      switch (t.format) {
        case "u8":
          v = (bytes[at] - 128) / 128;
          break;
        case "s8":
          v = view.getInt8(at) / 128;
          break;
        case "s16":
          v = view.getInt16(at, le) / 32768;
          break;
        case "s24": {
          const [a, b, c2] = le ? [bytes[at + 2], bytes[at + 1], bytes[at]] : [bytes[at], bytes[at + 1], bytes[at + 2]];
          v = (((a << 24) | (b << 16) | (c2 << 8)) >> 8) / 8388608;
          break;
        }
        case "s32":
          v = view.getInt32(at, le) / 2147483648;
          break;
        case "f32":
          v = view.getFloat32(at, le);
          break;
        case "f64":
          v = view.getFloat64(at, le);
          break;
      }
      planes[c][f] = v;
    }
  }
  return planes;
}

const READ_CHUNK = 4 << 20;

/** Stream a PCM track as planar float audio, reading contiguous chunks together. */
export async function* pcmTrackSource(
  file: Blob,
  t: PcmTrack,
  onProgress: (fraction: number) => void,
): AsyncGenerator<Pcm, void, undefined> {
  const n = t.chunkOffsets.length;
  let done = 0;
  let i = 0;
  while (i < n) {
    const start = t.chunkOffsets[i];
    let end = start + t.chunkFrames[i] * t.bytesPerFrame;
    let j = i;
    while (j + 1 < n && t.chunkOffsets[j + 1] === end && end - start < READ_CHUNK) {
      end += t.chunkFrames[++j] * t.bytesPerFrame;
    }
    const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer());
    const planes = deinterleave(bytes, t);
    done += planes[0].length;
    i = j + 1;
    onProgress(t.totalFrames ? done / t.totalFrames : i / n);
    if (planes[0].length) yield { planes, sampleRate: t.sampleRate };
  }
}
