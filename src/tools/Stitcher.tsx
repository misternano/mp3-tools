import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, FolderDown, GripVertical, Layers, Music, Square, Trash2 } from "lucide-react";
import { Button } from "../components/Button";
import { Dropzone } from "../components/Dropzone";
import { CLEAN_HELP, QualityPicker, Toggle, inputClass, labelClass, type QualityChoice } from "../components/Fields";
import { Panel } from "../components/Panel";
import { Progress } from "../components/Progress";
import { probeDuration } from "../lib/audio";
import { CancelledError, canSaveAs, downloadBlob, runJob, saveBlobAs, type RunningJob } from "../lib/engine";
import { baseName, formatBytes, formatDuration, mp3FileName, uid } from "../lib/format";
import { analyzeMp3, type Mp3Info } from "../lib/mp3";
import type { Method, Stage, Transition } from "../lib/protocol";
import { QUALITIES } from "../lib/quality";

interface Track {
  id: string;
  file: File;
  duration: number;
  mp3: Mp3Info | null;
}

type Phase = { kind: "idle" } | { kind: "working"; stage: Stage; progress: number | null };

interface Result {
  blob: Blob;
  url: string;
  duration: number;
  name: string;
  method: Method;
}

const ACCEPT = "audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac";
const TRANSITIONS = [
  { kind: "none", label: "Back to back" },
  { kind: "gap", label: "Silence gap" },
  { kind: "crossfade", label: "Crossfade" },
] as const;

/** Why the tracks can't be joined without re-encoding, or null if they can. */
function originalBlocker(tracks: Track[], mode: Transition["kind"]): string | null {
  if (mode === "crossfade") return "crossfades have to re-encode the audio.";
  if (tracks.some((t) => !t.mp3)) return "every track has to be an MP3.";
  const [first] = tracks;
  if (!first?.mp3) return null;
  if (tracks.some((t) => t.mp3!.sampleRate !== first.mp3!.sampleRate)) return "the tracks use different sample rates.";
  if (tracks.some((t) => t.mp3!.channels !== first.mp3!.channels)) return "some tracks are mono and some are stereo.";
  return null;
}

export function Stitcher() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [quality, setQuality] = useState<QualityChoice>("original");
  const [clean, setClean] = useState(false);
  const [mode, setMode] = useState<Transition["kind"]>("none");
  const [seconds, setSeconds] = useState(2);
  const [name, setName] = useState("stitched");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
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
  const blocker = originalBlocker(tracks, mode);
  const effective = quality === "original" && blocker ? "recommended" : quality;
  const knownTotal = tracks.reduce((sum, t) => sum + (Number.isFinite(t.duration) ? t.duration : 0), 0);
  const estimate =
    knownTotal + Math.max(0, tracks.length - 1) * (mode === "gap" ? seconds : mode === "crossfade" ? -seconds : 0);

  const add = async (files: File[]) => {
    const added = await Promise.all(
      files.map(async (file) => ({
        id: uid(),
        file,
        duration: await probeDuration(file),
        mp3: await analyzeMp3(file).catch(() => null),
      })),
    );
    setTracks((list) => [...list, ...added]);
  };

  const move = (from: number, to: number) =>
    setTracks((list) => {
      if (to < 0 || to >= list.length || from === to) return list;
      const next = list.slice();
      const [t] = next.splice(from, 1);
      next.splice(to, 0, t);
      return next;
    });

  const run = async () => {
    setError(null);
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    setPhase({ kind: "working", stage: "working", progress: 0 });
    const transition: Transition = mode === "none" ? { kind: "none" } : { kind: mode, seconds };
    const filename = mp3FileName(name, "stitched");
    try {
      job.current = runJob(
        {
          kind: "stitch",
          files: tracks.map((t) => t.file),
          durations: tracks.map((t) => t.duration),
          output:
            effective === "original"
              ? { kind: "original" }
              : { kind: "encode", bitrate: QUALITIES[effective].bitrate, channels: QUALITIES[effective].channels },
          transition,
          tags: clean
            ? null
            : {
                TIT2: baseName(filename),
                TSSE:
                  effective === "original"
                    ? "mp3 tools (joined without re-encoding)"
                    : `mp3 tools (LAME, ${QUALITIES[effective].bitrate} kbps)`,
              },
        },
        (stage, progress) => setPhase({ kind: "working", stage, progress }),
      );
      const { blob, duration, method } = await job.current.promise;
      setResult({ blob, url: URL.createObjectURL(blob), duration, name: filename, method });
    } catch (err) {
      if (!(err instanceof CancelledError)) setError(err instanceof Error ? err.message : String(err));
    } finally {
      job.current = null;
      setPhase({ kind: "idle" });
    }
  };

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid gap-4">
        <Dropzone
          accept={ACCEPT}
          compact={tracks.length > 0}
          disabled={busy}
          title={tracks.length ? "Add more tracks" : "Drop MP3 files here, or click to browse"}
          hint="Add two or more. Drag to reorder. WAV, M4A, OGG and FLAC work too."
          onFiles={add}
        />

        {tracks.length > 0 && (
          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3">
              <p className="text-xs font-medium tracking-widest text-stone-500 uppercase">
                {tracks.length} track{tracks.length === 1 ? "" : "s"} · {formatDuration(knownTotal)}
              </p>
              <Button variant="ghost" size="sm" onClick={() => setTracks([])} disabled={busy}>
                Clear all
              </Button>
            </div>
            <ol className="divide-y divide-stone-200">
              {tracks.map((track, index) => (
                <li
                  key={track.id}
                  draggable={!busy}
                  onDragStart={(e) => {
                    setDragId(track.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", track.id);
                  }}
                  onDragOver={(e) => {
                    if (!dragId || dragId === track.id) return;
                    e.preventDefault();
                    const from = tracks.findIndex((t) => t.id === dragId);
                    if (from !== -1 && from !== index) move(from, index);
                  }}
                  onDrop={(e) => e.preventDefault()}
                  onDragEnd={() => setDragId(null)}
                  className={`flex items-center gap-3 px-3 py-3 transition-colors duration-200 sm:px-4 ${
                    dragId === track.id ? "bg-ember/10" : "bg-white"
                  }`}
                >
                  <GripVertical
                    className={`size-4 shrink-0 text-stone-400 ${busy ? "" : "cursor-grab active:cursor-grabbing"}`}
                    aria-hidden="true"
                  />
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-stone-200 bg-stone-50 text-xs font-semibold text-stone-500 tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-neutral-900" title={track.file.name}>
                      {track.file.name}
                    </p>
                    <p className="mt-0.5 text-xs text-stone-500 tabular-nums">
                      {formatDuration(track.duration)} · {formatBytes(track.file.size)}
                      {track.mp3 && ` · ${(track.mp3.sampleRate / 1000).toFixed(1)} kHz ${track.mp3.channels === 1 ? "mono" : "stereo"}`}
                    </p>
                  </div>
                  <div className="flex items-center">
                    <Button
                      variant="ghost"
                      size="icon"
                      lift={false}
                      disabled={busy || index === 0}
                      onClick={() => move(index, index - 1)}
                      aria-label={`Move ${track.file.name} up`}
                    >
                      <ArrowUp className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      lift={false}
                      disabled={busy || index === tracks.length - 1}
                      onClick={() => move(index, index + 1)}
                      aria-label={`Move ${track.file.name} down`}
                    >
                      <ArrowDown className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      lift={false}
                      disabled={busy}
                      onClick={() => setTracks((list) => list.filter((t) => t.id !== track.id))}
                      aria-label={`Remove ${track.file.name}`}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
        )}

        {(phase.kind === "working" || result || error) && (
          <Panel className="p-5">
            {phase.kind === "working" && (
              <div role="status">
                <p className="mb-3 text-sm font-medium text-neutral-900 tabular-nums">
                  {phase.stage === "decoding"
                    ? "Decoding a track…"
                    : effective === "original"
                      ? `Joining… ${Math.round((phase.progress ?? 0) * 100)}%`
                      : `Mixing and encoding… ${Math.round((phase.progress ?? 0) * 100)}%`}
                </p>
                <Progress
                  value={phase.progress ?? 0}
                  indeterminate={phase.stage === "decoding" || phase.progress === null}
                />
              </div>
            )}
            {error && !busy && <p className="text-sm text-red-600">{error}</p>}
            {result && !busy && (
              <div data-method={result.method}>
                <div className="flex flex-wrap items-center gap-4">
                  <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-ember text-ink">
                    <Music className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-neutral-900">{result.name}</p>
                    <p className="mt-0.5 text-xs text-stone-500 tabular-nums">
                      {formatDuration(result.duration)} · {formatBytes(result.blob.size)}
                      {result.method === "original" && " · original quality"}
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
        <p className="mb-1 text-lg font-semibold text-neutral-900">Mix</p>
        <p className="mb-5 text-sm text-stone-500">How tracks meet, and what comes out.</p>

        <fieldset className="mb-5" disabled={busy}>
          <legend className={labelClass}>Transition</legend>
          <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg border border-stone-300 bg-stone-100 p-1">
            {TRANSITIONS.map((t) => (
              <button
                key={t.kind}
                type="button"
                onClick={() => setMode(t.kind)}
                aria-pressed={mode === t.kind}
                className={`h-9 cursor-pointer rounded-md px-1 text-xs font-medium transition duration-200 ease-out ${
                  mode === t.kind ? "bg-white text-neutral-900 shadow-sm" : "text-stone-500 hover:text-neutral-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {mode !== "none" && (
            <label className={`${labelClass} mt-4`}>
              <span className="flex justify-between">
                <span>{mode === "gap" ? "Gap length" : "Crossfade length"}</span>
                <span className="text-neutral-900 tabular-nums">{seconds.toFixed(1)}s</span>
              </span>
              <input
                type="range"
                min={0.5}
                max={mode === "gap" ? 10 : 12}
                step={0.5}
                value={seconds}
                onChange={(e) => setSeconds(Number(e.currentTarget.value))}
                className="mt-2 w-full"
              />
            </label>
          )}
        </fieldset>

        <div className="grid gap-5">
          <QualityPicker
            value={quality}
            onChange={setQuality}
            disabled={busy}
            original={tracks.length && blocker ? blocker : true}
          />
          <Toggle
            label="Clean output"
            checked={clean}
            onChange={setClean}
            disabled={busy}
            description={
              effective === "original" ? (
                <>
                  {CLEAN_HELP} With Original quality the audio frames are copied untouched, so traces of the
                  encoder that made them can remain. Pick another quality for a fully clean file.
                </>
              ) : (
                CLEAN_HELP
              )
            }
          />
          <label className={labelClass}>
            File name
            <div className="relative">
              <input
                className={`${inputClass} pr-14`}
                value={name}
                disabled={busy}
                onChange={(e) => setName(e.currentTarget.value)}
                spellCheck={false}
              />
              <span className="pointer-events-none absolute top-1/2 right-3 mt-0.75 -translate-y-1/2 text-sm tracking-normal text-stone-400 normal-case">
                .mp3
              </span>
            </div>
          </label>
        </div>

        <div className="mt-6 grid gap-2.5">
          {busy ? (
            <Button variant="outline" onClick={() => job.current?.cancel()}>
              <Square className="size-3.5" aria-hidden="true" /> Stop
            </Button>
          ) : (
            <Button variant="primary" onClick={run} disabled={tracks.length < 2}>
              <Layers className="size-4" aria-hidden="true" />
              {tracks.length < 2 ? "Add at least 2 tracks" : `Stitch ${tracks.length} tracks`}
            </Button>
          )}
          {tracks.length >= 2 && (
            <p className="text-center text-xs text-stone-500 tabular-nums">
              About {formatDuration(Math.max(0, estimate))} of audio
            </p>
          )}
        </div>
      </Panel>
    </div>
  );
}
