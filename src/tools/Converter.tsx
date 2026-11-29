import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Download, FileVideo, FolderDown, Loader2, Square, Trash2, Wand2 } from "lucide-react";
import { Button } from "../components/Button";
import { Dropzone } from "../components/Dropzone";
import { CLEAN_HELP, QualityPicker, Toggle, type QualityChoice } from "../components/Fields";
import { Panel } from "../components/Panel";
import { Progress } from "../components/Progress";
import { CancelledError, canSaveAs, downloadBlob, runJob, saveBlobAs, type RunningJob } from "../lib/engine";
import { baseName, formatBytes, formatDuration, mp3FileName, uid } from "../lib/format";
import type { Method, Stage } from "../lib/protocol";
import { QUALITIES, type QualityId } from "../lib/quality";

type Status = "queued" | "working" | "done" | "error";

interface Result {
  blob: Blob;
  url: string;
  /** Whether this file was made with Clean output (affects the suggested name). */
  clean: boolean;
  duration: number;
  method: Method;
  label: string;
}

interface Item {
  id: string;
  file: File;
  status: Status;
  /** Output name the user typed (without .mp3), if any. */
  name?: string;
  stage: Stage;
  progress: number | null;
  result?: Result;
  error?: string;
}

const ACCEPT = "video/*,video/quicktime,audio/*,.mp4,.m4v,.mov,.qt,.m4a,.webm,.mkv";

/** The name a file will be saved under: what the user typed, or a default. */
function outputName(item: Item, position: number, count: number, clean: boolean): string {
  const isClean = item.result ? item.result.clean : clean;
  const fallback = isClean ? (count > 1 ? `audio-${position}` : "audio") : baseName(item.file.name);
  return mp3FileName(item.name ?? fallback, fallback);
}

export function Converter() {
  const [items, setItems] = useState<Item[]>([]);
  const [quality, setQuality] = useState<QualityId>("recommended");
  const [clean, setClean] = useState(false);
  const [running, setRunning] = useState(false);
  const job = useRef<RunningJob | null>(null);
  const stop = useRef(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Release object URLs when the tool unmounts.
  useEffect(
    () => () => {
      for (const i of itemsRef.current) if (i.result) URL.revokeObjectURL(i.result.url);
    },
    [],
  );

  const patch = (id: string, next: Partial<Item>) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...next } : i)));

  const add = (files: File[]) =>
    setItems((list) => [
      ...list,
      ...files.map((file) => ({ id: uid(), file, status: "queued" as const, stage: "working" as const, progress: 0 })),
    ]);

  const remove = (id: string) =>
    setItems((list) => {
      const item = list.find((i) => i.id === id);
      if (item?.result) URL.revokeObjectURL(item.result.url);
      return list.filter((i) => i.id !== id);
    });

  const clear = () => {
    items.forEach((i) => i.result && URL.revokeObjectURL(i.result.url));
    setItems([]);
  };

  const pending = items.filter((i) => i.status === "queued" || i.status === "error");
  const finished = items.filter((i) => i.status === "done");

  const run = async () => {
    setRunning(true);
    stop.current = false;
    const q = QUALITIES[quality];
    const list = itemsRef.current;
    const queue = list.filter((i) => i.status === "queued" || i.status === "error");
    for (const item of queue) {
      if (stop.current) break;
      patch(item.id, { status: "working", stage: "working", progress: 0, error: undefined });
      try {
        job.current = runJob(
          {
            kind: "convert",
            file: item.file,
            bitrate: q.bitrate,
            channels: q.channels,
            tags: clean
              ? null
              : { TIT2: baseName(outputName(item, 0, 1, false)), TSSE: `mp3 tools (LAME, ${q.bitrate} kbps)` },
          },
          (stage, progress) => patch(item.id, { stage, progress }),
        );
        const { blob, duration, method } = await job.current.promise;
        patch(item.id, {
          status: "done",
          progress: 1,
          result: {
            blob,
            url: URL.createObjectURL(blob),
            clean,
            duration,
            method,
            label: `${q.bitrate} kbps ${q.channels === 1 ? "mono" : "stereo"}${clean ? " · clean" : ""}`,
          },
        });
      } catch (err) {
        if (err instanceof CancelledError) {
          patch(item.id, { status: "queued", progress: 0 });
          break;
        }
        patch(item.id, { status: "error", error: err instanceof Error ? err.message : String(err) });
      } finally {
        job.current = null;
      }
    }
    setRunning(false);
  };

  const cancel = () => {
    stop.current = true;
    job.current?.cancel();
  };

  const nameOf = (item: Item) => outputName(item, items.indexOf(item) + 1, items.length, clean);

  const downloadAll = async () => {
    for (const item of finished) {
      downloadBlob(item.result!.blob, nameOf(item));
      await new Promise((r) => setTimeout(r, 300));
    }
  };

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid gap-4">
        <Dropzone
          accept={ACCEPT}
          compact={items.length > 0}
          title={items.length ? "Add more videos" : "Drop MP4 or MOV files here, or click to browse"}
          hint="MP4, MOV, M4A, WebM and most other formats your browser can play. Any length. Rename files before or after converting."
          onFiles={add}
        />

        {items.length > 0 && (
          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3">
              <p className="text-xs font-medium tracking-widest text-stone-500 uppercase">
                {items.length} file{items.length === 1 ? "" : "s"}
              </p>
              <Button variant="ghost" size="sm" onClick={clear} disabled={running}>
                Clear all
              </Button>
            </div>
            <ul className="divide-y divide-stone-200">
              {items.map((item) => (
                <ConvertRow
                  key={item.id}
                  item={item}
                  name={nameOf(item)}
                  busy={running}
                  onRename={(name) => patch(item.id, { name })}
                  onRemove={() => remove(item.id)}
                />
              ))}
            </ul>
          </Panel>
        )}
      </div>

      <Panel className="p-5 lg:sticky lg:top-5">
        <p className="mb-1 text-lg font-semibold text-neutral-900">Output</p>
        <p className="mb-5 text-sm text-stone-500">Applies to files you convert next.</p>
        <div className="grid gap-5">
          <QualityPicker value={quality} onChange={(v: QualityChoice) => setQuality(v as QualityId)} disabled={running} />
          <Toggle label="Clean output" checked={clean} onChange={setClean} disabled={running} description={CLEAN_HELP} />
        </div>

        <div className="mt-6 grid gap-2.5">
          {running ? (
            <Button variant="outline" onClick={cancel}>
              <Square className="size-3.5" aria-hidden="true" /> Stop
            </Button>
          ) : (
            <Button variant="primary" onClick={run} disabled={pending.length === 0}>
              <Wand2 className="size-4" aria-hidden="true" />
              {pending.length > 0 ? `Convert ${pending.length} file${pending.length === 1 ? "" : "s"}` : "Convert"}
            </Button>
          )}
          {finished.length > 1 && (
            <Button variant="outline" onClick={downloadAll} disabled={running}>
              <Download className="size-4" aria-hidden="true" /> Download all ({finished.length})
            </Button>
          )}
        </div>

        <p className="mt-6 border-t border-stone-200 pt-4 text-xs text-stone-500">
          Everything runs on your device. Files are never uploaded.
        </p>
      </Panel>
    </div>
  );
}

function statusLine(item: Item): string {
  if (item.status === "done" && item.result) {
    return `${formatBytes(item.file.size)} → ${formatBytes(item.result.blob.size)} · ${formatDuration(item.result.duration)} · ${item.result.label}`;
  }
  if (item.status === "working") {
    if (item.stage === "decoding") return "Decoding audio…";
    return `Converting… ${Math.round((item.progress ?? 0) * 100)}%`;
  }
  if (item.status === "error") return "Failed";
  return `${formatBytes(item.file.size)} · ready`;
}

interface RowProps {
  item: Item;
  name: string;
  busy: boolean;
  onRename: (name: string | undefined) => void;
  onRemove: () => void;
}

function ConvertRow({ item, name, busy, onRename, onRemove }: RowProps) {
  const working = item.status === "working";
  return (
    <li className="px-5 py-4" data-method={item.result?.method}>
      <div className="flex items-center gap-3.5">
        <span
          className={`grid size-10 shrink-0 place-items-center rounded-lg border ${
            item.status === "done"
              ? "border-ember-deep/30 bg-ember/15 text-ember-deep"
              : item.status === "error"
                ? "border-red-200 bg-red-50 text-red-600"
                : "border-stone-200 bg-stone-50 text-stone-500"
          }`}
        >
          {item.status === "done" ? (
            <Check className="size-4" aria-hidden="true" />
          ) : item.status === "error" ? (
            <AlertCircle className="size-4" aria-hidden="true" />
          ) : working ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            <FileVideo className="size-4" aria-hidden="true" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          {working ? (
            <p className="truncate text-sm font-medium text-neutral-900" title={item.file.name}>
              {item.file.name}
            </p>
          ) : (
            <label className="group/name flex min-w-0 items-center rounded-md border border-transparent -ml-1.5 pl-1.5 transition-colors hover:border-stone-300 focus-within:border-ember-deep focus-within:ring-3 focus-within:ring-ember/15">
              <span className="sr-only">Output file name for {item.file.name}</span>
              <input
                className="h-7 min-w-0 flex-1 bg-transparent text-sm font-medium text-neutral-900 outline-none"
                value={item.name ?? baseName(name)}
                onChange={(e) => onRename(e.currentTarget.value)}
                onBlur={(e) => !e.currentTarget.value.trim() && onRename(undefined)}
                spellCheck={false}
                title={`Saved as ${name}. Click to rename.`}
              />
              <span className="pr-2 text-sm text-stone-400">.mp3</span>
            </label>
          )}
          <p className="mt-0.5 text-xs text-stone-500 tabular-nums">{statusLine(item)}</p>
        </div>

        <div className="flex items-center gap-1.5">
          {item.result && (
            <>
              <Button
                variant="primary"
                size="sm"
                onClick={() => downloadBlob(item.result!.blob, name)}
                aria-label={`Download ${name}`}
              >
                <Download className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Download</span>
              </Button>
              {canSaveAs && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => saveBlobAs(item.result!.blob, name)}
                  aria-label={`Save ${name} as…`}
                  title="Save as…"
                >
                  <FolderDown className="size-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">Save as…</span>
                </Button>
              )}
            </>
          )}
          <Button variant="ghost" size="icon" onClick={onRemove} disabled={busy} aria-label={`Remove ${item.file.name}`}>
            <Trash2 className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {working && (
        <div className="mt-3 pl-13.5">
          <Progress value={item.progress ?? 0} indeterminate={item.stage === "decoding" || item.progress === null} />
        </div>
      )}
      {item.error && <p className="mt-2 pl-13.5 text-xs text-red-600">{item.error}</p>}
      {item.result && <audio className="mt-3 h-9 w-full" controls preload="none" src={item.result.url} />}
    </li>
  );
}
