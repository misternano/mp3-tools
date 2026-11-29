/**
 * Decode a whole media file with Web Audio, resampled to `sampleRate`.
 * This is the fallback for formats that can't be streamed; it needs the whole
 * file and all of its decoded audio in memory at once.
 */
export async function decodeFile(file: File, sampleRate: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, 1, sampleRate);
  try {
    return await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error(
      "Couldn't read any audio from this file. It may have no audio track, or use a codec your browser can't decode.",
    );
  }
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
