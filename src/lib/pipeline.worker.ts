/// <reference lib="webworker" />
/**
 * Runs one convert or stitch job off the main thread.
 *
 * Audio is streamed wherever possible: MP4/MOV/M4A are demuxed with mp4box.js
 * and MP3s with our own frame parser, then decoded with WebCodecs and encoded
 * chunk by chunk, so memory stays flat no matter how long the input is.
 * Anything that can't be streamed is decoded by the page with Web Audio and
 * fed back to us in slices.
 */
import { createFile, MP4BoxBuffer } from "mp4box";
import { analyzeMp3, mp3Frames, silentFrame, summaryFrame, id3Tag, type Mp3Info } from "./mp3";
import { findPcmTrack, pcmTrackSource, readMoov } from "./mov";
import { Mp3Writer } from "./mp3writer";
import { MP3_RATES, remix, slicePlanes, type Pcm, type Planes } from "./pcm";
import type { ConvertJob, FromWorker, Job, Method, StitchJob, ToWorker } from "./protocol";

type Source = AsyncGenerator<Pcm, void, undefined>;
type Progress = (fraction: number) => void;

const READ_CHUNK = 4 << 20;

function post(msg: FromWorker, transfer: Transferable[] = []) {
  self.postMessage(msg, transfer);
}

// ---------------------------------------------------------------------------
// Page-side decoding (fallback)

let nextReq = 1;
const pending = new Map<number, (msg: ToWorker) => void>();

function reply(req: number): Promise<ToWorker> {
  return new Promise((resolve) => pending.set(req, resolve));
}

async function* pageSource(file: number, sampleRate: number, onProgress: Progress): Source {
  const req = nextReq++;
  post({ type: "progress", stage: "decoding", value: null });
  post({ type: "decode", req, file, sampleRate });
  const decoded = await reply(req);
  if (decoded.type !== "decoded" || decoded.error) {
    throw new Error(decoded.type === "decoded" && decoded.error ? decoded.error : "Decoding failed.");
  }
  const length = decoded.length ?? 0;
  let got = 0;
  try {
    for (;;) {
      post({ type: "pull", req });
      const msg = await reply(req);
      if (msg.type !== "chunk" || !msg.planes) return;
      got += msg.planes[0].length;
      onProgress(length ? got / length : 0);
      yield { planes: msg.planes, sampleRate };
    }
  } finally {
    post({ type: "release", req });
  }
}

// ---------------------------------------------------------------------------
// Streaming decode with WebCodecs

function fromAudioData(d: AudioData): Pcm {
  const planes: Planes = [];
  for (let c = 0; c < d.numberOfChannels; c++) {
    const p = new Float32Array(d.numberOfFrames);
    d.copyTo(p, { planeIndex: c, format: "f32-planar" });
    planes.push(p);
  }
  const pcm = { planes, sampleRate: d.sampleRate };
  d.close();
  return pcm;
}

async function* decodeStream(config: AudioDecoderConfig, packets: AsyncGenerator<EncodedAudioChunkInit>): Source {
  const out: Pcm[] = [];
  let error: unknown = null;
  let wake: (() => void) | null = null;
  const signal = () => {
    const w = wake;
    wake = null;
    w?.();
  };
  const decoder = new AudioDecoder({
    output: (d) => {
      out.push(fromAudioData(d));
      signal();
    },
    error: (e) => {
      error = e;
      signal();
    },
  });
  decoder.addEventListener("dequeue", signal);
  decoder.configure(config);

  let ended = false;
  try {
    for (;;) {
      if (error) throw error;
      if (out.length) {
        yield out.shift()!;
        continue;
      }
      if (ended) break;
      if (decoder.decodeQueueSize < 16) {
        const next = await packets.next();
        if (next.done) {
          await decoder.flush();
          ended = true;
        } else {
          decoder.decode(new EncodedAudioChunk(next.value));
        }
        continue;
      }
      await new Promise<void>((resolve) => (wake = resolve));
    }
  } finally {
    if (decoder.state !== "closed") decoder.close();
    await packets.return(undefined);
  }
}

/**
 * Drop encoder priming from the start and padding from the end (gapless
 * playback), so loops and joins don't get little gaps of silence.
 */
async function* trim(source: Source, skipSeconds: number, keepSeconds: number | null): Source {
  let toSkip = -1;
  let left = Infinity;
  try {
    for await (const pcm of source) {
      if (toSkip < 0) {
        toSkip = Math.round(skipSeconds * pcm.sampleRate);
        left = keepSeconds ? Math.round(keepSeconds * pcm.sampleRate) : Infinity;
      }
      const len = pcm.planes[0].length;
      const from = Math.min(toSkip, len);
      toSkip -= from;
      const to = Math.min(len, from + left);
      if (to > from) {
        left -= to - from;
        yield from === 0 && to === len ? pcm : { planes: slicePlanes(pcm.planes, from, to), sampleRate: pcm.sampleRate };
      }
      if (left <= 0) return;
    }
  } finally {
    await source.return(undefined);
  }
}

async function supported(config: AudioDecoderConfig): Promise<boolean> {
  try {
    return (await AudioDecoder.isConfigSupported(config)).supported === true;
  } catch {
    return false;
  }
}

async function mp3Source(file: File, info: Mp3Info, onProgress: Progress): Promise<Source | null> {
  const config = { codec: "mp3", sampleRate: info.sampleRate, numberOfChannels: info.channels };
  if (!(await supported(config))) return null;
  const usPerFrame = (info.samplesPerFrame / info.sampleRate) * 1e6;
  async function* packets(): AsyncGenerator<EncodedAudioChunkInit> {
    let n = 0;
    for await (const frame of mp3Frames(file, info, onProgress)) {
      yield { type: "key", timestamp: Math.round(n++ * usPerFrame), data: frame.data };
    }
  }
  const g = info.gapless;
  if (!g) return decodeStream(config, packets());
  // Decoders add 529 samples of their own delay on top of the encoder's.
  const skip = (g.delay + 529) / info.sampleRate;
  const keep = g.frames ? (g.frames * info.samplesPerFrame - g.delay - g.padding) / info.sampleRate : null;
  return trim(decodeStream(config, packets()), skip, keep);
}

// mp4box's box tree is loosely typed, so this section uses `any`.
async function mp4Source(file: File, onProgress: Progress): Promise<Source | null> {
  const mp4 = createFile(false);
  let info: any = null;
  let failed = false;
  const fragQueue: EncodedAudioChunkInit[] = [];
  mp4.onError = () => (failed = true);
  mp4.onReady = (i: any) => {
    info = i;
    const track = i.audioTracks[0];
    if (track && i.isFragmented) {
      mp4.onSamples = (id: number, _user: unknown, samples: any[]) => {
        for (const s of samples) {
          fragQueue.push({ type: "key", timestamp: Math.round((s.cts * 1e6) / s.timescale), data: s.data });
        }
        mp4.releaseUsedSamples(id, samples[samples.length - 1].number + 1);
      };
      mp4.setExtractionOptions(track.id, null, { nbSamples: 256 });
      mp4.start();
    }
  };

  // Feed boxes until the movie header is parsed. mp4box skips over media data
  // it doesn't need, so a header at the end of the file costs only a few reads.
  let pos = 0;
  for (let reads = 0; !info && !failed && pos < file.size && reads < 32; reads++) {
    const buf = await file.slice(pos, pos + READ_CHUNK).arrayBuffer();
    const next = mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buf, pos));
    pos = next > pos ? next : pos + buf.byteLength;
  }
  const track = info?.audioTracks?.[0];
  if (!track) return null;

  const trak: any = mp4.getTrackById(track.id);
  const entry = trak?.mdia?.minf?.stbl?.stsd?.entries?.[0];
  let codec: string = track.codec;
  let description: Uint8Array | undefined;
  if (/^mp4a\.(6b|69)/i.test(codec) || codec === ".mp3") codec = "mp3";
  else if (codec.startsWith("mp4a")) description = entry?.esds?.esd?.findDescriptor(4)?.findDescriptor(5)?.data;
  else if (codec.toLowerCase() === "opus") codec = "opus";
  const config: AudioDecoderConfig = {
    codec,
    sampleRate: track.audio.sample_rate,
    numberOfChannels: track.audio.channel_count,
    ...(description ? { description } : {}),
  };
  if (!(await supported(config))) return null;

  // The edit list says how much encoder priming to skip and how long the audio really is.
  const edit = trak?.edts?.elst?.entries?.find((e: any) => e.media_time >= 0);
  const mediaScale = trak?.mdia?.mdhd?.timescale;
  const movieScale = (mp4 as any).moov?.mvhd?.timescale;
  const skip = edit && mediaScale ? edit.media_time / mediaScale : 0;
  const keep = edit?.segment_duration && movieScale ? edit.segment_duration / movieScale : null;
  const gapless = (source: Source) => (skip || keep ? trim(source, skip, keep) : source);

  if (info.isFragmented) {
    // Fragmented files keep their samples in moof/mdat pairs: walk the file in order.
    async function* fragmented(): AsyncGenerator<EncodedAudioChunkInit> {
      for (;;) {
        while (fragQueue.length) yield fragQueue.shift()!;
        if (pos >= file.size) break;
        const buf = await file.slice(pos, pos + READ_CHUNK).arrayBuffer();
        const next = mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buf, pos));
        pos = next > pos ? next : pos + buf.byteLength;
        onProgress(Math.min(1, pos / file.size));
      }
      mp4.flush();
      while (fragQueue.length) yield fragQueue.shift()!;
    }
    return gapless(decodeStream(config, fragmented()));
  }

  // Regular files list every sample in the header: read just the audio bytes,
  // in contiguous runs, and skip the video entirely.
  const samples: any[] = trak.samples;
  const n = samples.length;
  const offsets = new Float64Array(n);
  const sizes = new Uint32Array(n);
  const times = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    offsets[i] = samples[i].offset;
    sizes[i] = samples[i].size;
    times[i] = (samples[i].cts * 1e6) / samples[i].timescale;
  }
  async function* table(): AsyncGenerator<EncodedAudioChunkInit> {
    let i = 0;
    while (i < n) {
      let j = i;
      let end = offsets[i] + sizes[i];
      while (j + 1 < n && offsets[j + 1] === end && end - offsets[i] < READ_CHUNK) end += sizes[++j];
      const buf = new Uint8Array(await file.slice(offsets[i], end).arrayBuffer());
      for (let k = i; k <= j; k++) {
        const at = offsets[k] - offsets[i];
        yield { type: "key", timestamp: Math.round(times[k]), data: buf.subarray(at, at + sizes[k]) };
      }
      i = j + 1;
      onProgress(i / n);
    }
  }
  return gapless(decodeStream(config, table()));
}

/** Top-level boxes an MP4 / QuickTime MOV file can start with. */
const MP4_BOXES = new Set(["ftyp", "moov", "mdat", "free", "wide", "skip", "styp", "pnot"]);

/** A streaming decoder for this file, or null if it can't be streamed here. */
async function openStream(file: File, onProgress: Progress): Promise<Source | null> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const box = String.fromCharCode(...head.subarray(4, 8));
  if (MP4_BOXES.has(box)) {
    // Raw PCM audio (common in camera MOVs) is read directly; no decoder needed.
    const moov = await readMoov(file);
    const pcm = moov && findPcmTrack(moov);
    if (pcm) return pcmTrackSource(file, pcm, onProgress);
    if (typeof AudioDecoder === "undefined") return null;
    return mp4Source(file, onProgress);
  }
  if (typeof AudioDecoder === "undefined") return null;
  const info = await analyzeMp3(file);
  return info ? mp3Source(file, info, onProgress) : null;
}

/** First chunk of a source, or null if the stream fails before producing audio. */
async function first(source: Source): Promise<Pcm | null> {
  try {
    const r = await source.next();
    return r.done ? null : r.value;
  } catch (err) {
    console.warn("Streaming decode failed; falling back.", err);
    return null;
  }
}

/** Pick an MP3 sample rate for audio that comes in at `rate`. */
const mp3RateFor = (rate?: number) => (rate && MP3_RATES.has(rate) ? rate : rate && rate < 44100 ? 44100 : 48000);

// ---------------------------------------------------------------------------
// Jobs

async function convert(job: ConvertJob) {
  const progress: Progress = (value) => post({ type: "progress", stage: "working", value });
  const tag = job.tags ? id3Tag(job.tags) : null;

  const encode = async (source: Source, head: Pcm) => {
    const writer = new Mp3Writer(job.channels, head.sampleRate, job.bitrate, tag);
    writer.write(remix(head.planes, job.channels));
    for await (const pcm of source) {
      if (pcm.sampleRate !== head.sampleRate) throw new Error("Sample rate changed mid-stream.");
      writer.write(remix(pcm.planes, job.channels));
    }
    return { blob: writer.finish(), duration: writer.samples / head.sampleRate };
  };

  let seenRate: number | undefined;
  const stream = await openStream(job.file, progress).catch(() => null);
  if (stream) {
    const head = await first(stream);
    seenRate = head?.sampleRate;
    if (head && MP3_RATES.has(head.sampleRate)) {
      try {
        return done(await encode(stream, head), "stream");
      } catch (err) {
        console.warn("Streaming conversion failed; falling back.", err);
      }
    } else {
      await stream.return(undefined).catch(() => {});
    }
  }

  const page = pageSource(0, mp3RateFor(seenRate), progress);
  const head = await page.next();
  if (head.done) throw new Error("No audio found in this file.");
  return done(await encode(page, head.value), "decode");
}

async function stitchOriginal(job: StitchJob) {
  const n = job.files.length;
  const infos = await Promise.all(job.files.map((f) => analyzeMp3(f)));
  if (infos.some((i) => !i)) throw new Error("Every track must be an MP3 to join without re-encoding.");
  const all = infos as Mp3Info[];
  const { sampleRate, channels, samplesPerFrame, template } = all[0];
  if (all.some((i) => i.sampleRate !== sampleRate || i.channels !== channels)) {
    throw new Error("Tracks must share a sample rate and channel count to join without re-encoding.");
  }

  // Count frames (and spot mixed bitrates) so the summary frame is exact.
  let frames = 0;
  const bitrates = new Set<number>();
  for (let i = 0; i < n; i++) {
    for await (const f of mp3Frames(job.files[i], all[i], (p) =>
      post({ type: "progress", stage: "working", value: (i + p) / n }),
    )) {
      frames++;
      bitrates.add(f.header.bitrateIndex);
    }
  }

  const gapFrames =
    job.transition.kind === "gap" ? Math.round((job.transition.seconds * sampleRate) / samplesPerFrame) : 0;
  const silenceIndex = bitrates.size === 1 ? [...bitrates][0] : template[2] >> 4;
  const silence = gapFrames ? silentFrame(template, silenceIndex) : null;
  const gap = silence ? new Blob(Array.from({ length: gapFrames }, () => silence as BlobPart)) : null;

  const body: BlobPart[] = [];
  let bytes = 0;
  job.files.forEach((file, i) => {
    if (i > 0 && gap) {
      body.push(gap);
      bytes += gap.size;
    }
    body.push(file.slice(all[i].audioStart, all[i].audioEnd));
    bytes += all[i].audioEnd - all[i].audioStart;
  });
  const totalFrames = frames + gapFrames * (n - 1);
  const summary = summaryFrame(template, totalFrames, bytes, bitrates.size === 1);
  const parts: BlobPart[] = [summary as BlobPart, ...body];
  if (job.tags) parts.unshift(id3Tag(job.tags) as BlobPart);

  done(
    { blob: new Blob(parts, { type: "audio/mpeg" }), duration: (totalFrames * samplesPerFrame) / sampleRate },
    "original",
  );
}

async function stitchEncode(job: StitchJob) {
  if (job.output.kind !== "encode") return;
  const { bitrate, channels } = job.output;
  const n = job.files.length;
  const tag = job.tags ? id3Tag(job.tags) : null;
  const known = job.durations.map((d) => (Number.isFinite(d) && d > 0 ? d : 0));
  const avg = known.reduce((a, b) => a + b, 0) / Math.max(1, known.filter(Boolean).length) || 1;
  const weights = known.map((d) => d || avg);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const before = (i: number) => weights.slice(0, i).reduce((a, b) => a + b, 0);

  let rate = 0;
  let writer: Mp3Writer | null = null;
  let fades: number[] = [];
  let tail: Planes | null = null;
  let streamedAll = true;
  let limitSamples = Infinity;
  let endFadeSamples = 0;

  /**
   * Everything goes through here on its way to the encoder. With a limit it
   * cuts the output at exactly that length, fading out over the last stretch.
   */
  const sink = {
    full: false,
    write(planes: Planes) {
      const w = writer!;
      if (this.full) return;
      let len = planes[0].length;
      const room = limitSamples - w.samples;
      if (len >= room) {
        planes = slicePlanes(planes, 0, room);
        len = room;
        this.full = true;
      }
      if (Number.isFinite(limitSamples) && endFadeSamples) {
        const start = w.samples;
        const from = Math.max(0, limitSamples - endFadeSamples - start);
        if (from < len) {
          planes = planes.map((p) => p.slice());
          for (let j = from; j < len; j++) {
            const g = Math.sin(((limitSamples - (start + j)) / endFadeSamples) * (Math.PI / 2));
            for (const p of planes) p[j] *= g;
          }
        }
      }
      w.write(planes);
    },
    silence(samples: number) {
      const zero = new Float32Array(Math.min(samples, 65536));
      for (let left = samples; left > 0 && !this.full; left -= zero.length) {
        const k = Math.min(left, zero.length);
        this.write(Array.from({ length: channels }, () => zero.subarray(0, k)));
      }
    },
  };

  for (let i = 0; i < n && !sink.full; i++) {
    const progress: Progress = (p) =>
      post({
        type: "progress",
        stage: "working",
        value:
          writer && Number.isFinite(limitSamples)
            ? Math.min(1, writer.samples / limitSamples)
            : (before(i) + p * weights[i]) / totalWeight,
      });

    // Open this track, streaming if we can and at the output rate.
    let source: Source | null = await openStream(job.files[i], progress).catch(() => null);
    let head = source ? await first(source) : null;
    if (head && !rate && MP3_RATES.has(head.sampleRate)) rate = head.sampleRate;
    if (!head || head.sampleRate !== rate) {
      await source?.return(undefined).catch(() => {});
      if (!rate) rate = mp3RateFor(head?.sampleRate);
      source = pageSource(i, rate, progress);
      const r = await source.next();
      head = r.done ? null : r.value;
      streamedAll = false;
    }
    if (!head || !source) continue; // silent / empty track

    if (!writer) {
      writer = new Mp3Writer(channels, rate, bitrate, tag);
      const want = job.transition.kind === "crossfade" ? job.transition.seconds : 0;
      fades = known.slice(0, -1).map((d, k) => {
        const next = known[k + 1];
        const limit = Math.min(d || Infinity, next || Infinity) / 2;
        return Math.floor(Math.min(want, limit) * rate);
      });
      if (job.limit) limitSamples = Math.round(job.limit * rate);
      if (job.endFade) endFadeSamples = Math.min(Math.round(job.endFade * rate), limitSamples);
    }
    const out = sink;
    const last = i === n - 1;
    const fadeIn = tail ? tail[0].length : 0;
    // Hold back the crossfade overlap, or for the last track the ending that fades out.
    const fadeOut = !last ? (fades[i] ?? 0) : !Number.isFinite(limitSamples) ? endFadeSamples : 0;

    // Hold back the last `fadeOut` samples so they can be mixed into the next track.
    const held: Planes[] = [];
    let heldLen = 0;
    const emit = (planes: Planes) => {
      held.push(planes);
      heldLen += planes[0].length;
      while (held.length && heldLen - held[0][0].length >= fadeOut) {
        const h = held.shift()!;
        heldLen -= h[0].length;
        out.write(h);
      }
      if (heldLen > fadeOut) {
        const extra = heldLen - fadeOut;
        out.write(slicePlanes(held[0], 0, extra));
        held[0] = slicePlanes(held[0], extra, held[0][0].length);
        heldLen -= extra;
      }
    };

    let pos = 0;
    const take = (pcm: Pcm) => {
      let planes = remix(pcm.planes, channels);
      // Mono promoted to stereo shares one array; split it before mixing in place.
      if (planes.length === 2 && planes[0] === planes[1]) planes = [planes[0], planes[0].slice()];
      const len = planes[0].length;
      if (tail && pos < fadeIn) {
        const k = Math.min(fadeIn - pos, len);
        for (let c = 0; c < channels; c++) {
          const cur = planes[c];
          const prev = tail[c];
          for (let j = 0; j < k; j++) {
            const t = ((pos + j) / fadeIn) * (Math.PI / 2);
            cur[j] = cur[j] * Math.sin(t) + prev[pos + j] * Math.cos(t);
          }
        }
      }
      pos += len;
      emit(planes);
    };

    take(head);
    if (!sink.full) {
      for await (const pcm of source) {
        take(pcm);
        if (sink.full) break; // reached the requested length: stop decoding
      }
    } else await source.return(undefined);

    if (tail && pos < fadeIn) {
      // This track ended inside the crossfade: let the rest of the previous one fade out.
      const rest = tail.map((p) => {
        const r = p.slice(pos);
        for (let j = 0; j < r.length; j++) r[j] *= Math.cos(((pos + j) / fadeIn) * (Math.PI / 2));
        return r;
      });
      emit(rest);
    }

    tail = null;
    if (heldLen) {
      tail = Array.from({ length: channels }, (_, c) => {
        const t = new Float32Array(heldLen);
        let at = 0;
        for (const h of held) {
          t.set(h[c], at);
          at += h[c].length;
        }
        return t;
      });
    }
    if (job.transition.kind === "gap" && i < n - 1) out.silence(Math.round(job.transition.seconds * rate));
  }

  if (!writer) throw new Error("None of these files contain audio.");
  if (tail && !sink.full) {
    // The real ending: fade it out if asked (the limit path fades inside the sink).
    if (endFadeSamples && !Number.isFinite(limitSamples)) {
      const len = tail[0].length;
      for (const p of tail) for (let j = 0; j < len; j++) p[j] *= Math.cos((j / len) * (Math.PI / 2));
    }
    sink.write(tail);
  }
  const w = writer as Mp3Writer;
  done({ blob: w.finish(), duration: w.samples / rate }, streamedAll ? "stream" : "decode");
}

function done(result: { blob: Blob; duration: number }, method: Method) {
  post({ type: "done", ...result, method });
}

async function run(job: Job) {
  try {
    if (job.kind === "convert") await convert(job);
    else if (job.output.kind === "original") await stitchOriginal(job);
    else await stitchEncode(job);
  } catch (err) {
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const msg = event.data;
  if (msg.type === "start") {
    void run(msg.job);
    return;
  }
  const resolve = pending.get(msg.req);
  if (resolve) {
    pending.delete(msg.req);
    resolve(msg);
  }
};
