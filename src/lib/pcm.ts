/** Planar 32-bit float audio: one Float32Array per channel, all the same length. */
export type Planes = Float32Array[];

export interface Pcm {
  planes: Planes;
  sampleRate: number;
}

/** MPEG-1 Layer III sample rates: the ones every MP3 player handles at every bitrate. */
export const MP3_RATES = new Set([32000, 44100, 48000]);

const SQRT_HALF = Math.SQRT1_2;

/**
 * Remix to 1 or 2 channels. Returns the input unchanged (no copy) when it
 * already has the right layout. 5.1 is downmixed with the usual ITU weights;
 * other multichannel layouts keep their first two channels.
 */
export function remix(planes: Planes, channels: 1 | 2): Planes {
  const n = planes.length;
  if (n === channels) return planes;
  const len = planes[0].length;

  let left = planes[0];
  let right = planes[n > 1 ? 1 : 0];
  if (n === 6) {
    // WAVE order: FL FR FC LFE BL BR
    const [fl, fr, fc, , bl, br] = planes;
    left = new Float32Array(len);
    right = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      left[i] = (fl[i] + SQRT_HALF * (fc[i] + bl[i])) / (1 + 2 * SQRT_HALF);
      right[i] = (fr[i] + SQRT_HALF * (fc[i] + br[i])) / (1 + 2 * SQRT_HALF);
    }
  }

  if (channels === 2) return [left, right];
  if (left === right) return [left];
  const mono = new Float32Array(len);
  for (let i = 0; i < len; i++) mono[i] = (left[i] + right[i]) / 2;
  return [mono];
}

export function slicePlanes(planes: Planes, start: number, end: number): Planes {
  return planes.map((p) => p.subarray(start, end));
}
