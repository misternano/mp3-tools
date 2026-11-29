export type ChannelMode = 1 | 2;

export interface EncodeSettings {
  bitrate: number;
  sampleRate: number;
  channels: ChannelMode;
}

export const BITRATES = [96, 128, 160, 192, 256, 320] as const;
export const SAMPLE_RATES = [44100, 48000] as const;

export const DEFAULT_SETTINGS: EncodeSettings = {
  bitrate: 192,
  sampleRate: 44100,
  channels: 2,
};

/**
 * Decode the audio track of any browser-supported media file (MP4, MOV, M4A,
 * MP3, WAV, WebM…) and resample it to `sampleRate`.
 */
export async function decodeFile(file: File, sampleRate: number): Promise<AudioBuffer> {
  const data = await file.arrayBuffer();
  const ctx = new OfflineAudioContext(2, 1, sampleRate);
  try {
    return await ctx.decodeAudioData(data);
  } catch {
    throw new Error(
      "Couldn't read any audio from this file. It may have no audio track, or use a codec your browser can't decode.",
    );
  }
}

/** Return exactly `channels` Float32 channels, down- or up-mixing as needed. */
export function toChannels(buffer: AudioBuffer, channels: ChannelMode): Float32Array[] {
  const src = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));

  if (channels === 1) {
    if (src.length === 1) return [src[0].slice()];
    const mono = new Float32Array(buffer.length);
    for (const ch of src) for (let i = 0; i < mono.length; i++) mono[i] += ch[i];
    for (let i = 0; i < mono.length; i++) mono[i] /= src.length;
    return [mono];
  }

  if (src.length === 1) return [src[0].slice(), src[0].slice()];
  return [src[0].slice(), src[1].slice()];
}

export type Transition =
  | { kind: "none" }
  | { kind: "gap"; seconds: number }
  | { kind: "crossfade"; seconds: number };

/**
 * Join decoded tracks end to end. All buffers must share one sample rate.
 * Crossfades use an equal-power curve and are clamped so they never exceed
 * half of either neighbouring track.
 */
export function stitch(
  buffers: AudioBuffer[],
  channels: ChannelMode,
  transition: Transition,
): Float32Array[] {
  if (buffers.length === 0) return [];
  const rate = buffers[0].sampleRate;
  const tracks = buffers.map((b) => toChannels(b, channels));
  const lengths = buffers.map((b) => b.length);

  const gap = transition.kind === "gap" ? Math.round(transition.seconds * rate) : 0;
  const wantFade = transition.kind === "crossfade" ? Math.round(transition.seconds * rate) : 0;
  // fades[i] = overlap between track i and i+1
  const fades = lengths
    .slice(0, -1)
    .map((len, i) => Math.min(wantFade, Math.floor(len / 2), Math.floor(lengths[i + 1] / 2)));

  const total =
    lengths.reduce((a, b) => a + b, 0) +
    gap * (buffers.length - 1) -
    fades.reduce((a, b) => a + b, 0);

  const out = Array.from({ length: channels }, () => new Float32Array(total));
  let cursor = 0;

  tracks.forEach((track, t) => {
    const len = lengths[t];
    const fadeIn = t > 0 ? fades[t - 1] : 0;
    const fadeOut = t < tracks.length - 1 ? fades[t] : 0;
    const start = cursor - fadeIn;

    for (let c = 0; c < channels; c++) {
      const src = track[c];
      const dst = out[c];
      for (let i = 0; i < len; i++) {
        let v = src[i];
        if (i < fadeIn) v *= Math.sin(((i / fadeIn) * Math.PI) / 2);
        const fromEnd = len - i;
        if (fromEnd <= fadeOut) v *= Math.sin(((fromEnd / fadeOut) * Math.PI) / 2);
        dst[start + i] += v;
      }
    }
    cursor = start + len + gap;
  });

  return out;
}

/** Read a media file's duration without decoding the whole thing. */
export function probeDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement("audio");
    const done = (value: number) => {
      URL.revokeObjectURL(url);
      el.removeAttribute("src");
      resolve(value);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () => done(el.duration);
    el.onerror = () => done(NaN);
    el.src = url;
  });
}
