import { useEffect, useRef, useState } from "react";
import { Download, FolderDown, Music, Repeat, Square, Trash2 } from "lucide-react";
import { Button } from "../components/Button";
import { Dropzone } from "../components/Dropzone";
import { CLEAN_HELP, QualityPicker, Toggle, inputClass, labelClass, type QualityChoice } from "../components/Fields";
import { Panel } from "../components/Panel";
import { Progress } from "../components/Progress";
import { probeDuration } from "../lib/audio";
import { CancelledError, canSaveAs, downloadBlob, runJob, saveBlobAs, type RunningJob } from "../lib/engine";
import { baseName, formatBytes, formatDuration, mp3FileName } from "../lib/format";
import type { Stage } from "../lib/protocol";
import { QUALITIES, type QualityId } from "../lib/quality";

type LengthMode = "repeat" | "duration";
type Phase = { kind: "idle" } | { kind: "working"; stage: Stage; progress: number | null };

interface Result {
  blob: Blob;
  url: string;
  duration: number;
  name: string;
}

const ACCEPT = "audio/*,video/*,.mp3,.m4a,.wav,.ogg,.flac,.aac,.mp4,.mov";
const MAX_MINUTES = 600;

export function Looper() {
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState(NaN);
  const [crossfade, setCrossfade] = useState(3);
  const [lengthMode, setLengthMode] = useState<LengthMode>("repeat");
  const [repeats, setRepeats] = useState(4);
  const [minutes, setMinutes] = useState(10);
  const [fadeEnd, setFadeEnd] = useState(true);
  const [quality, setQuality] = useState<QualityId>("recommended");
  const [clean, setClean] = useState(false);
  const [name, setName] = useState("loop");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const job = useRef<RunningJob | null>(null);
  const resultRef = useRef(result);
  resultRef.current = result;

  useEffect(
    () => () => {
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [],
  );

  const busy = phase.kind !== "idle";
  const known = Number.isFinite(duration) && duration > 0;
  // A crossfade can't be longer than half the track (it would overlap itself).
  const maxFade = known ? Math.max(0, Math.min(15, Math.floor(duration) / 2)) : 15;
  const fade = Math.min(crossfade, maxFade);
  const step = known ? duration - fade : 0;
  const count = Math.max(2, Math.round(repeats));
  const target = Math.min(MAX_MINUTES, Math.max(0.1, minutes)) * 60;
  const total = !known ? NaN : lengthMode === "repeat" ? count * duration - (count - 1) * fade : target;
  const tooShort = known && duration < 1;

  const pick = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    setError(null);
    setFile(f);
    setName(`${baseName(f.name)} (loop)`);
    setDuration(await probeDuration(f));
  };

  const run = async () => {
    if (!file || !known) return;
    setError(null);
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    setPhase({ kind: "working", stage: "working", progress: 0 });

    // For a fixed duration, queue one spare repetition: the engine stops at the limit anyway.
    const n = lengthMode === "repeat" ? count : Math.ceil((target - fade) / step) + 1;
    const q = QUALITIES[quality];
    const filename = mp3FileName(name, "loop");
    try {
      job.current = runJob(
        {
          kind: "stitch",
          files: Array.from({ length: n }, () => file),
          durations: Array.from({ length: n }, () => duration),
          output: { kind: "encode", bitrate: q.bitrate, channels: q.channels },
          transition: fade > 0 ? { kind: "crossfade", seconds: fade } : { kind: "none" },
          tags: clean ? null : { TIT2: baseName(filename), TSSE: `mp3 tools (LAME, ${q.bitrate} kbps)` },
          ...(lengthMode === "duration" ? { limit: target } : {}),
          ...(fadeEnd ? { endFade: Math.min(Math.max(2, fade), total / 4) } : {}),
        },
        (stage, progress) => setPhase({ kind: "working", stage, progress }),
      );
      const { blob, duration: got } = await job.current.promise;
      setResult({ blob, url: URL.createObjectURL(blob), duration: got, name: filename });
    } catch (err) {
      if (!(err instanceof CancelledError)) setError(err instanceof Error ? err.message : String(err));
    } finally {
      job.current = null;
      setPhase({ kind: "idle" });
    }
  };

  const segment = (active: boolean) =>
    `h-9 cursor-pointer rounded-md px-1 text-xs font-medium transition duration-200 ease-out ${
      active ? "bg-white text-neutral-900 shadow-sm" : "text-stone-500 hover:text-neutral-900"
    }`;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid gap-4">
        <Dropzone
          accept={ACCEPT}
          compact={!!file}
          disabled={busy}
          title={file ? "Choose a different track" : "Drop a track, or click to browse"}
          hint="MP3, M4A, WAV, OGG, FLAC, or a video's audio."
          onFiles={pick}
        />

        {file && (
          <Panel className="flex items-center gap-3.5 px-5 py-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-stone-200 bg-stone-50 text-stone-500">
              <Repeat className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-neutral-900" title={file.name}>
                {file.name}
              </p>
              <p className="mt-0.5 text-xs text-stone-500 tabular-nums">
                {formatDuration(duration)} · {formatBytes(file.size)}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              disabled={busy}
              onClick={() => {
                setFile(null);
                setDuration(NaN);
              }}
              aria-label={`Remove ${file.name}`}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </Button>
          </Panel>
        )}

        {(phase.kind === "working" || result || error) && (
          <Panel className="p-5">
            {phase.kind === "working" && (
              <div role="status">
                <p className="mb-3 text-sm font-medium text-neutral-900 tabular-nums">
                  {phase.stage === "decoding" ? "Decoding…" : `Looping… ${Math.round((phase.progress ?? 0) * 100)}%`}
                </p>
                <Progress
                  value={phase.progress ?? 0}
                  indeterminate={phase.stage === "decoding" || phase.progress === null}
                />
              </div>
            )}
            {error && !busy && <p className="text-sm text-red-600">{error}</p>}
            {result && !busy && (
              <div data-method="loop">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-ember text-ink">
                    <Music className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-neutral-900">{result.name}</p>
                    <p className="mt-0.5 text-xs text-stone-500 tabular-nums">
                      {formatDuration(result.duration)} · {formatBytes(result.blob.size)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="primary" onClick={() => downloadBlob(result.blob, result.name)}>
                      <Download className="size-4" aria-hidden="true" /> Download
                    </Button>
                    {canSaveAs && (
                      <Button variant="outline" onClick={() => saveBlobAs(result.blob, result.name)}>
                        <FolderDown className="size-4" aria-hidden="true" /> Save as…
                      </Button>
                    )}
                  </div>
                </div>
                <audio className="mt-4 h-10 w-full" controls src={result.url} />
              </div>
            )}
          </Panel>
        )}
      </div>

      <Panel className="p-5 lg:sticky lg:top-5">
        <p className="mb-5 text-lg font-semibold text-neutral-900">Loop</p>

        <fieldset className="grid gap-5" disabled={busy}>
          <label className={labelClass}>
            <span className="flex justify-between">
              <span>Crossfade</span>
              <span className="text-neutral-900 tabular-nums">{fade === 0 ? "Off" : `${fade.toFixed(1)}s`}</span>
            </span>
            <input
              type="range"
              min={0}
              max={maxFade}
              step={0.5}
              value={fade}
              onChange={(e) => setCrossfade(Number(e.currentTarget.value))}
              className="mt-2 w-full"
            />
          </label>

          <div>
            <p className={labelClass}>Length</p>
            <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg border border-stone-300 bg-stone-100 p-1">
              <button
                type="button"
                className={segment(lengthMode === "repeat")}
                aria-pressed={lengthMode === "repeat"}
                onClick={() => setLengthMode("repeat")}
              >
                Repeat
              </button>
              <button
                type="button"
                className={segment(lengthMode === "duration")}
                aria-pressed={lengthMode === "duration"}
                onClick={() => setLengthMode("duration")}
              >
                Fill duration
              </button>
            </div>
            <div className="relative">
              {lengthMode === "repeat" ? (
                <input
                  aria-label="Times to play"
                  type="number"
                  min={2}
                  max={1000}
                  className={`${inputClass} pr-16`}
                  value={repeats}
                  onChange={(e) => setRepeats(Math.min(1000, Number(e.currentTarget.value) || 2))}
                />
              ) : (
                <input
                  aria-label="Minutes"
                  type="number"
                  min={0.5}
                  max={MAX_MINUTES}
                  step={0.5}
                  className={`${inputClass} pr-16`}
                  value={minutes}
                  onChange={(e) => setMinutes(Number(e.currentTarget.value) || 0)}
                />
              )}
              <span className="pointer-events-none absolute top-1/2 right-3 mt-0.75 -translate-y-1/2 text-sm text-stone-400">
                {lengthMode === "repeat" ? "times" : "min"}
              </span>
            </div>
          </div>

          <Toggle label="Fade out ending" checked={fadeEnd} onChange={setFadeEnd} disabled={busy} />
          <QualityPicker value={quality} onChange={(v: QualityChoice) => setQuality(v as QualityId)} disabled={busy} />
          <Toggle label="Clean output" checked={clean} onChange={setClean} disabled={busy} title={CLEAN_HELP} />
          <label className={labelClass}>
            File name
            <div className="relative">
              <input
                className={`${inputClass} pr-14`}
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
                spellCheck={false}
              />
              <span className="pointer-events-none absolute top-1/2 right-3 mt-0.75 -translate-y-1/2 text-sm tracking-normal text-stone-400 normal-case">
                .mp3
              </span>
            </div>
          </label>
        </fieldset>

        <div className="mt-6 grid gap-2.5">
          {busy ? (
            <Button variant="outline" onClick={() => job.current?.cancel()}>
              <Square className="size-3.5" aria-hidden="true" /> Stop
            </Button>
          ) : (
            <Button variant="primary" onClick={run} disabled={!file || !known || tooShort}>
              <Repeat className="size-4" aria-hidden="true" />
              {!file ? "Add a track" : !known ? "Can't read track length" : tooShort ? "Track too short" : "Create loop"}
            </Button>
          )}
          {file && known && (
            <p className="text-center text-xs text-stone-500 tabular-nums">About {formatDuration(total)} of audio</p>
          )}
        </div>
      </Panel>
    </div>
  );
}
