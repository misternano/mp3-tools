import { useId, useRef, useState, type ReactNode } from "react";
import { Upload } from "lucide-react";

interface Props {
  accept: string;
  title: ReactNode;
  hint?: ReactNode;
  onFiles: (files: File[]) => void;
  compact?: boolean;
  disabled?: boolean;
}

export function Dropzone({ accept, title, hint, onFiles, compact = false, disabled = false }: Props) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const depth = useRef(0);

  const take = (list: FileList | null) => {
    if (!list || disabled) return;
    const files = Array.from(list);
    if (files.length) onFiles(files);
  };

  return (
    <label
      htmlFor={inputId}
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        depth.current++;
        setOver(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        take(e.dataTransfer.files);
      }}
      className={`group grid cursor-pointer place-items-center rounded-xl border-2 border-dashed text-center transition duration-300 ease-out motion-reduce:transition-none ${
        compact ? "px-5 py-6" : "min-h-56 px-6 py-12"
      } ${
        over
          ? "border-ember-deep bg-ember/10"
          : "border-stone-300 bg-white hover:border-stone-400 hover:bg-stone-50"
      } ${disabled ? "pointer-events-none opacity-60" : ""}`}
    >
      <div className={compact ? "flex items-center gap-4 text-left" : ""}>
        <span
          className={`grid size-11 shrink-0 place-items-center rounded-lg border transition duration-300 ease-out group-hover:-translate-y-0.5 motion-reduce:transform-none ${
            over ? "border-ember-deep bg-ember text-ink" : "border-stone-300 bg-stone-50 text-ember-deep"
          } ${compact ? "" : "mx-auto mb-4"}`}
        >
          <Upload className="size-4" aria-hidden="true" />
        </span>
        <div>
          <p className="text-sm font-semibold text-neutral-900">{title}</p>
          {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
        </div>
      </div>
      <input
        ref={input}
        id={inputId}
        type="file"
        accept={accept}
        multiple
        disabled={disabled}
        className="sr-only"
        onChange={(e) => {
          take(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />
    </label>
  );
}
