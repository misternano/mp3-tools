import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Download, FileVideo, Loader2, Square, Trash2, Wand2 } from "lucide-react";
import { Button } from "../components/Button";
import { Dropzone } from "../components/Dropzone";
import { Panel } from "../components/Panel";
import { Progress } from "../components/Progress";
import { SettingsFields } from "../components/SettingsFields";
import { DEFAULT_SETTINGS, decodeFile, toChannels, type EncodeSettings } from "../lib/audio";
import { CancelledError, downloadBlob, encodeMp3, type EncodeJob } from "../lib/encode";
import { formatBytes, formatDuration, toMp3Name, uid } from "../lib/format";

type Status = "queued" | "decoding" | "encoding" | "done" | "error";

interface Item {
  id: string;
  file: File;
  status: Status;
  progress: number;
  duration?: number;
  result?: { blob: Blob; url: string; settings: EncodeSettings };
  error?: string;
}

const ACCEPT = "video/*,audio/*,.mp4,.m4v,.mov,.m4a,.webm,.mkv";

export function Converter() {
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<EncodeSettings>(DEFAULT_SETTINGS);
  const [running, setRunning] = useState(false);
  const job = useRef<EncodeJob | null>(null);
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
    setItems((list) => [...list, ...files.map((file) => ({ id: uid(), file, status: "queued" as const, progress: 0 }))]);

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
    const queue = itemsRef.current.filter((i) => i.status === "queued" || i.status === "error");
    for (const item of queue) {
      if (stop.current) break;
      try {
        patch(item.id, { status: "decoding", progress: 0, error: undefined });
        const buffer = await decodeFile(item.file, settings.sampleRate);
        if (stop.current) {
          patch(item.id, { status: "queued" });
          break;
        }
        patch(item.id, { status: "encoding", duration: buffer.duration });
        job.current = encodeMp3(toChannels(buffer, settings.channels), buffer.sampleRate, settings.bitrate, (p) =>
          patch(item.id, { progress: p }),
        );
        const blob = await job.current.promise;
        patch(item.id, {
          status: "done",
          progress: 1,
          result: { blob, url: URL.createObjectURL(blob), settings },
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

  const downloadAll = async () => {
    for (const item of finished) {
      downloadBlob(item.result!.blob, toMp3Name(item.file.name));
      await new Promise((r) => setTimeout(r, 300));
    }
  };

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid gap-4">
        <Dropzone
          accept={ACCEPT}
          compact={items.length > 0}
          title={items.length ? "Add more videos" : "Drop MP4 files here, or click to browse"}
          hint="MP4, MOV, M4A, WebM and most other formats your browser can play."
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
                <ConvertRow key={item.id} item={item} busy={running} onRemove={() => remove(item.id)} />
              ))}
            </ul>
          </Panel>
        )}
      </div>

      <Panel className="p-5 lg:sticky lg:top-5">
        <p className="mb-1 text-lg font-semibold text-neutral-900">Output</p>
        <p className="mb-5 text-sm text-stone-500">Applies to files you convert next.</p>
        <SettingsFields value={settings} onChange={setSettings} disabled={running} />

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

function ConvertRow({ item, busy, onRemove }: { item: Item; busy: boolean; onRemove: () => void }) {
  const working = item.status === "decoding" || item.status === "encoding";
  return (
    <li className="px-5 py-4">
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
          <p className="truncate text-sm font-medium text-neutral-900" title={item.file.name}>
            {item.status === "done" ? toMp3Name(item.file.name) : item.file.name}
          </p>
          <p className="mt-0.5 text-xs text-stone-500">
            {item.status === "done" && item.result
              ? `${formatBytes(item.file.size)} → ${formatBytes(item.result.blob.size)} · ${formatDuration(item.duration ?? NaN)} · ${item.result.settings.bitrate} kbps`
              : item.status === "decoding"
                ? "Reading audio…"
                : item.status === "encoding"
                  ? `Encoding MP3… ${Math.round(item.progress * 100)}%`
                  : item.status === "error"
                    ? "Failed"
                    : `${formatBytes(item.file.size)} · ready`}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {item.result && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => downloadBlob(item.result!.blob, toMp3Name(item.file.name))}
              aria-label={`Download ${toMp3Name(item.file.name)}`}
            >
              <Download className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Download</span>
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={onRemove} disabled={busy} aria-label={`Remove ${item.file.name}`}>
            <Trash2 className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {working && (
        <div className="mt-3 pl-13.5">
          <Progress value={item.progress} indeterminate={item.status === "decoding"} />
        </div>
      )}
      {item.error && <p className="mt-2 pl-13.5 text-xs text-red-600">{item.error}</p>}
      {item.result && <audio className="mt-3 h-9 w-full" controls preload="none" src={item.result.url} />}
    </li>
  );
}
