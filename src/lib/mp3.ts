/**
 * MPEG audio Layer III helpers: frame-header parsing, locating the audio
 * inside a tagged file, walking frames, and building the few frames we write
 * ourselves (silence and the Xing/Info summary frame). Also a tiny ID3 writer.
 */

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000], // MPEG-2.5
};

export interface FrameHeader {
  /** Raw 2-bit version field: 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5. */
  version: number;
  bitrateIndex: number;
  bitrate: number;
  sampleRate: number;
  channels: 1 | 2;
  channelMode: number;
  hasCrc: boolean;
  /** Samples per channel in one frame. */
  samples: number;
  /** Whole frame length in bytes, header included. */
  length: number;
  /** Offset of the Xing/Info tag inside the frame, if it is one. */
  xingOffset: number;
}

export function parseHeader(b: Uint8Array, i: number): FrameHeader | null {
  if (i + 4 > b.length) return null;
  const b1 = b[i + 1];
  const b2 = b[i + 2];
  const b3 = b[i + 3];
  if (b[i] !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  const version = (b1 >> 3) & 3;
  if (version === 1) return null; // reserved
  if (((b1 >> 1) & 3) !== 1) return null; // Layer III only
  const bitrateIndex = b2 >> 4;
  if (bitrateIndex === 0 || bitrateIndex === 15) return null; // free-format / invalid
  const rateIndex = (b2 >> 2) & 3;
  if (rateIndex === 3) return null;

  const mpeg1 = version === 3;
  const bitrate = (mpeg1 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex] * 1000;
  const sampleRate = SAMPLE_RATES[version][rateIndex];
  const padding = (b2 >> 1) & 1;
  const channelMode = b3 >> 6;
  const channels = channelMode === 3 ? 1 : 2;
  const samples = mpeg1 ? 1152 : 576;
  const length = Math.floor(((samples / 8) * bitrate) / sampleRate) + padding;
  const hasCrc = (b1 & 1) === 0;
  const sideInfo = mpeg1 ? (channels === 1 ? 17 : 32) : channels === 1 ? 9 : 17;
  return {
    version,
    bitrateIndex,
    bitrate,
    sampleRate,
    channels,
    channelMode,
    hasCrc,
    samples,
    length,
    xingOffset: 4 + (hasCrc ? 2 : 0) + sideInfo,
  };
}

function isSummaryFrame(b: Uint8Array, at: number, h: FrameHeader): boolean {
  const tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  const x = at + h.xingOffset;
  if (x + 4 <= b.length && (tag(x) === "Xing" || tag(x) === "Info")) return true;
  const v = at + 4 + 32; // VBRI always sits 32 bytes after the header
  return v + 4 <= b.length && tag(v) === "VBRI";
}

export interface Mp3Info {
  /** File offset of the first real audio frame (tags and summary frame skipped). */
  audioStart: number;
  /** File offset where audio ends (trailing ID3v1/APE tags excluded). */
  audioEnd: number;
  sampleRate: number;
  channels: 1 | 2;
  version: number;
  samplesPerFrame: number;
  /** Header bytes of the first audio frame, used as a template for frames we write. */
  template: Uint8Array;
  /**
   * Gapless info from the LAME/Lavc tag, when present: samples of encoder delay
   * at the start, padding at the end, and the total frame count.
   */
  gapless?: { delay: number; padding: number; frames?: number };
}

/** Read encoder delay/padding from a Xing/Info frame's LAME extension. */
function readGapless(b: Uint8Array, at: number, h: FrameHeader): Mp3Info["gapless"] {
  const x = at + h.xingOffset;
  if (x + 8 > b.length) return undefined;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const flags = view.getUint32(x + 4);
  let o = x + 8;
  let frames: number | undefined;
  if (flags & 1) {
    frames = view.getUint32(o);
    o += 4;
  }
  if (flags & 2) o += 4;
  if (flags & 4) o += 100;
  if (flags & 8) o += 4;
  // LAME extension: 9-byte encoder name, …, then 12-bit delay and 12-bit padding at +21.
  if (o + 24 > b.length || !/^[A-Za-z]{4}/.test(String.fromCharCode(...b.subarray(o, o + 4)))) return undefined;
  const d = o + 21;
  return { delay: (b[d] << 4) | (b[d + 1] >> 4), padding: ((b[d + 1] & 0x0f) << 8) | b[d + 2], frames };
}

async function read(file: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

/** Find the MPEG audio inside an MP3 file without reading the whole thing. */
export async function analyzeMp3(file: Blob): Promise<Mp3Info | null> {
  let start = 0;
  // Skip any leading ID3v2 tags (there can be more than one).
  for (;;) {
    const head = await read(file, start, start + 10);
    if (head.length < 10 || head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) break;
    const size = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
    start += 10 + size + (head[5] & 0x10 ? 10 : 0);
  }

  let end = file.size;
  const tail = await read(file, Math.max(0, end - 128), end);
  if (tail.length === 128 && tail[0] === 0x54 && tail[1] === 0x41 && tail[2] === 0x47) end -= 128; // "TAG"
  if (end - 32 > start) {
    const ape = await read(file, end - 32, end);
    if (new TextDecoder().decode(ape.subarray(0, 8)) === "APETAGEX") {
      const view = new DataView(ape.buffer, ape.byteOffset);
      const size = view.getUint32(12, true);
      const hasHeader = (view.getUint32(20, true) & 0x80000000) !== 0;
      end -= size + (hasHeader ? 32 : 0);
    }
  }

  // Find the first frame whose successor also parses, so a stray 0xFF byte can't fool us.
  const window = await read(file, start, Math.min(end, start + 256 * 1024));
  for (let i = 0; i + 4 <= window.length; i++) {
    const h = parseHeader(window, i);
    if (!h) continue;
    const next = i + h.length;
    const following = parseHeader(window, next);
    const atEnd = start + next >= end;
    if (!atEnd && (!following || following.sampleRate !== h.sampleRate)) continue;

    const summary = isSummaryFrame(window, i, h);
    return {
      gapless: summary ? readGapless(window, i, h) : undefined,
      audioStart: start + i + (summary ? h.length : 0),
      audioEnd: end,
      sampleRate: h.sampleRate,
      channels: h.channels,
      version: h.version,
      samplesPerFrame: h.samples,
      template: window.slice(i, i + 4),
    };
  }
  return null;
}

export interface Frame {
  header: FrameHeader;
  /** Frame bytes. Only valid until the iterator advances; copy if you keep it. */
  data: Uint8Array;
}

/** Walk every audio frame of an analyzed MP3, reading it in 1 MB slices. */
export async function* mp3Frames(
  file: Blob,
  info: Mp3Info,
  onProgress?: (fraction: number) => void,
): AsyncGenerator<Frame> {
  const CHUNK = 1 << 20;
  const total = info.audioEnd - info.audioStart;
  let readAt = info.audioStart;
  let carry = new Uint8Array(0);

  while (readAt < info.audioEnd || carry.length) {
    const final = readAt >= info.audioEnd;
    let data = carry;
    if (!final) {
      const chunk = await read(file, readAt, Math.min(readAt + CHUNK, info.audioEnd));
      readAt += chunk.length;
      data = new Uint8Array(carry.length + chunk.length);
      data.set(carry);
      data.set(chunk, carry.length);
    }

    let i = 0;
    while (i + 4 <= data.length) {
      const h = parseHeader(data, i);
      if (!h || h.sampleRate !== info.sampleRate) {
        i++; // lost sync: scan forward for the next header
        continue;
      }
      if (i + h.length > data.length) break; // frame continues in the next slice
      yield { header: h, data: data.subarray(i, i + h.length) };
      i += h.length;
    }
    carry = readAt >= info.audioEnd && i + 4 > data.length ? new Uint8Array(0) : data.slice(i);
    if (final) break;
    onProgress?.((readAt - info.audioStart) / total);
  }
  onProgress?.(1);
}

/** A frame header like `template`, with our own bitrate, no padding and no CRC. */
function header(template: Uint8Array, bitrateIndex: number): Uint8Array {
  return new Uint8Array([0xff, template[1] | 1, (bitrateIndex << 4) | (template[2] & 0x0c), template[3]]);
}

/** A frame of digital silence: valid header, all-zero side info and main data. */
export function silentFrame(template: Uint8Array, bitrateIndex: number): Uint8Array {
  const h = header(template, bitrateIndex);
  const info = parseHeader(h, 0)!;
  const frame = new Uint8Array(info.length);
  frame.set(h);
  return frame;
}

/**
 * The Xing ("VBR") or Info ("CBR") frame that tells players how many frames
 * and bytes follow, so duration and seeking are right for joined files.
 */
export function summaryFrame(template: Uint8Array, frames: number, bytes: number, constantBitrate: boolean): Uint8Array {
  for (let index = 1; index < 15; index++) {
    const h = header(template, index);
    const info = parseHeader(h, 0)!;
    if (info.length < info.xingOffset + 16) continue;
    const frame = new Uint8Array(info.length);
    frame.set(h);
    const view = new DataView(frame.buffer);
    const o = info.xingOffset;
    frame.set(new TextEncoder().encode(constantBitrate ? "Info" : "Xing"), o);
    view.setUint32(o + 4, 0x3); // flags: frame count + byte count present
    view.setUint32(o + 8, frames);
    view.setUint32(o + 12, bytes + info.length);
    return frame;
  }
  throw new Error("No bitrate fits a summary frame.");
}

/** Build a minimal ID3v2.3 tag from text frames such as TIT2 (title) and TSSE (encoder). */
export function id3Tag(fields: Record<string, string>): Uint8Array {
  const frames: Uint8Array[] = [];
  for (const [id, text] of Object.entries(fields)) {
    if (!text) continue;
    let payload: Uint8Array;
    if (/^[\x20-\x7e]*$/.test(text)) {
      payload = new Uint8Array(1 + text.length);
      for (let i = 0; i < text.length; i++) payload[i + 1] = text.charCodeAt(i);
    } else {
      payload = new Uint8Array(3 + text.length * 2);
      payload.set([1, 0xff, 0xfe]); // UTF-16 with little-endian BOM
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        payload[3 + i * 2] = c & 0xff;
        payload[4 + i * 2] = c >> 8;
      }
    }
    const frame = new Uint8Array(10 + payload.length);
    frame.set(new TextEncoder().encode(id));
    new DataView(frame.buffer).setUint32(4, payload.length);
    frame.set(payload, 10);
    frames.push(frame);
  }
  const size = frames.reduce((n, f) => n + f.length, 0);
  const tag = new Uint8Array(10 + size);
  tag.set([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
  let at = 10;
  for (const f of frames) {
    tag.set(f, at);
    at += f.length;
  }
  return tag;
}
