import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, GripVertical, Layers, Music, Square, Trash2 } from "lucide-react";
import { Button } from "../components/Button";
import { Dropzone } from "../components/Dropzone";
import { Panel } from "../components/Panel";
import { Progress } from "../components/Progress";
import { SettingsFields, inputClass, labelClass } from "../components/SettingsFields";
import { DEFAULT_SETTINGS, decodeFile, probeDuration, stitch, type EncodeSettings, type Transition } from "../lib/audio";
import { CancelledError, downloadBlob, encodeMp3, type EncodeJob } from "../lib/encode";
import { formatBytes, formatDuration, uid } from "../lib/format";

interface Track {
  id: string;
  file: File;
  duration: number;
}

type Phase =
  | { kind: "idle" }
  | { kind: "decoding"; index: number }
  | { kind: "mixing" }
  | { kind: "encoding"; progress: number };

interface Result {
  blob: Blob;
  url: string;
  duration: number;
  name: string;
}

const ACCEPT = "audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac";
const TRANSITIONS = [
  { kind: "none", label: "Back to back" },
  { kind: "gap", label: "Silence gap" },
  { kind: "crossfade", label: "Crossfade" },
] as const;

export function Stitcher() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [settings, setSettings] = useState<EncodeSettings>(DEFAULT_SETTINGS);
  const [mode, setMode] = useState<Transition["kind"]>("none");
  const [seconds, setSeconds] = useState(2);
  const [name, setName] = useState("stitched");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const job = useRef<EncodeJob | null>(null);
  const stop = useRef(false);
  const resultRef = useRef(result);
  resultRef.current = result;

  useEffect(
    () => () => {
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [],
  );

  const busy = phase.kind !== "idle";
  const transition: Transition = mode === "none" ? { kind: "none" } : { kind: mode, seconds };
  const knownTotal = tracks.reduce((sum, t) => sum + (Number.isFinite(t.duration) ? t.duration : 0), 0);
  const estimate =
    knownTotal +
    Math.max(0, tracks.length - 1) * (mode === "gap" ? seconds : mode === "crossfade" ? -seconds : 0);

  const add = async (files: File[]) => {
    const added = await Promise.all(
      files.map(async (file) => ({ id: uid(), file, duration: await probeDuration(file) })),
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
    stop.current = false;
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    try {
      const buffers: AudioBuffer[] = [];
      for (let i = 0; i < tracks.length; i++) {
        if (stop.current) throw new CancelledError();
        setPhase({ kind: "decoding", index: i });
        try {
          buffers.push(await decodeFile(tracks[i].file, settings.sampleRate));
        } catch (err) {
          throw new Error(`${tracks[i].file.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (stop.current) throw new CancelledError();
      setPhase({ kind: "mixing" });
      await new Promise((r) => setTimeout(r, 30)); // let the UI paint
      const pcm = stitch(buffers, settings.channels, transition);
      const duration = pcm[0].length / settings.sampleRate;
      setPhase({ kind: "encoding", progress: 0 });
      job.current = encodeMp3(pcm, settings.sampleRate, settings.bitrate, (progress) =>
        setPhase({ kind: "encoding", progress }),
      );
      const blob = await job.current.promise;
      const filename = `${name.trim() || "stitched"}.mp3`;
      setResult({ blob, url: URL.createObjectURL(blob), duration, name: filename });
    } catch (err) {
      if (!(err instanceof CancelledError)) setError(err instanceof Error ? err.message : String(err));
    } finally {
      job.current = null;
      setPhase({ kind: "idle" });
    }
  };

  const cancel = () => {
    stop.current = true;
    job.current?.cancel();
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
                  } ${phase.kind === "decoding" && phase.index === index ? "bg-stone-50" : ""}`}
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

        {(busy || result || error) && (
          <Panel className="p-5">
            {busy && (
              <div role="status">
                <p className="mb-3 text-sm font-medium text-neutral-900">
                  {phase.kind === "decoding"
                    ? `Reading track ${phase.index + 1} of ${tracks.length}…`
                    : phase.kind === "mixing"
                      ? "Joining tracks…"
                      : phase.kind === "encoding"
                        ? `Encoding MP3… ${Math.round(phase.progress * 100)}%`
                        : ""}
                </p>
                <Progress
                  value={
                    phase.kind === "decoding"
                      ? (phase.index / tracks.length) * 0.3
                      : phase.kind === "encoding"
                        ? 0.3 + phase.progress * 0.7
                        : 0.3
                  }
                />
              </div>
            )}
            {error && !busy && <p className="text-sm text-red-600">{error}</p>}
            {result && !busy && (
              <div>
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
                  <Button variant="primary" onClick={() => downloadBlob(result.blob, result.name)}>
                    <Download className="size-4" aria-hidden="true" /> Download
                  </Button>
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

        <fieldset className="mb-4" disabled={busy}>
          <legend className={labelClass}>Transition</legend>
          <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg border border-stone-300 bg-stone-100 p-1">
            {TRANSITIONS.map((t) => (
              <button
                key={t.kind}
                type="button"
                onClick={() => setMode(t.kind)}
                aria-pressed={mode === t.kind}
                className={`h-9 cursor-pointer rounded-md px-1 text-xs font-medium transition duration-200 ease-out ${
                  mode === t.kind
                    ? "bg-white text-neutral-900 shadow-sm"
                    : "text-stone-500 hover:text-neutral-900"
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

        <SettingsFields value={settings} onChange={setSettings} disabled={busy} />

        <label className={`${labelClass} mt-4`}>
          File name
          <div className="relative">
            <input
              className={`${inputClass} pr-14`}
              value={name}
              disabled={busy}
              onChange={(e) => setName(e.currentTarget.value)}
              spellCheck={false}
            />
            <span className="pointer-events-none absolute top-1/2 right-3 mt-0.75 -translate-y-1/2 text-sm text-stone-400 normal-case tracking-normal">
              .mp3
            </span>
          </div>
        </label>

        <div className="mt-6 grid gap-2.5">
          {busy ? (
            <Button variant="outline" onClick={cancel}>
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
