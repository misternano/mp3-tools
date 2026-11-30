import { useId } from "react";
import { QUALITIES, type QualityId } from "../lib/quality";

export const labelClass = "block text-xs font-medium tracking-widest text-stone-500 uppercase";
export const inputClass =
  "mt-1.5 h-11 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm tracking-normal text-neutral-900 normal-case outline-none transition duration-200 ease-out focus:border-ember-deep focus:ring-3 focus:ring-ember/15 disabled:bg-stone-100 disabled:text-stone-400";

export type QualityChoice = QualityId | "original";

interface QualityProps {
  value: QualityChoice;
  onChange: (value: QualityChoice) => void;
  disabled?: boolean;
  /** Offer "Original" (stitcher only). A string is why it can't be used right now. */
  original?: true | string;
}

export function QualityPicker({ value, onChange, disabled, original }: QualityProps) {
  const unavailable = typeof original === "string" ? original : null;
  const shown: QualityChoice = value === "original" && unavailable ? "recommended" : value;
  const option = (id: QualityId) => `${QUALITIES[id].label} · ${QUALITIES[id].bitrate} kbps${QUALITIES[id].channels === 1 ? " mono" : ""}`;

  return (
    <label className={labelClass}>
      Quality
      <select
        className={inputClass}
        value={shown}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.value as QualityChoice)}
      >
        {original !== undefined && (
          <option value="original" disabled={!!unavailable} title={unavailable ?? undefined}>
            Original · no re-encode
          </option>
        )}
        <option value="high">{option("high")}</option>
        <option value="recommended">{option("recommended")}</option>
        <option value="low">{option("low")}</option>
      </select>
    </label>
  );
}

interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label: string;
  /** Shown on hover only. */
  title?: string;
}

export function Toggle({ checked, onChange, disabled, label, title }: ToggleProps) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4" title={title}>
      <label htmlFor={id} className="cursor-pointer text-sm font-medium text-neutral-900">
        {label}
      </label>
      <span className="relative inline-flex shrink-0">
        <input
          id={id}
          type="checkbox"
          role="switch"
          className="peer sr-only"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
        <span
          aria-hidden="true"
          className="h-6 w-11 cursor-pointer rounded-full bg-stone-300 transition-colors duration-300 ease-out peer-checked:bg-ember-deep peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ember-deep peer-disabled:cursor-not-allowed peer-disabled:opacity-50 after:absolute after:top-1 after:left-1 after:size-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform after:duration-300 after:ease-out peer-checked:after:translate-x-5 motion-reduce:transition-none motion-reduce:after:transition-none"
          onClick={() => !disabled && onChange(!checked)}
        />
      </span>
    </div>
  );
}

export const CLEAN_HELP = "No tags, title or encoder info, and a generic file name.";
