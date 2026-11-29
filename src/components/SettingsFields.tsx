import { BITRATES, SAMPLE_RATES, type EncodeSettings } from "../lib/audio";

const field =
  "mt-1.5 h-11 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm tracking-normal text-neutral-900 normal-case outline-none transition duration-200 ease-out focus:border-ember-deep focus:ring-3 focus:ring-ember/15 disabled:bg-stone-100 disabled:text-stone-400";
export const labelClass = "block text-xs font-medium tracking-widest text-stone-500 uppercase";
export const inputClass = field;

interface Props {
  value: EncodeSettings;
  onChange: (value: EncodeSettings) => void;
  disabled?: boolean;
}

export function SettingsFields({ value, onChange, disabled }: Props) {
  return (
    <div className="grid gap-4">
      <label className={labelClass}>
        Bitrate
        <select
          className={field}
          value={value.bitrate}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, bitrate: Number(e.currentTarget.value) })}
        >
          {BITRATES.map((b) => (
            <option key={b} value={b}>
              {b} kbps{b === 192 ? " (recommended)" : b === 320 ? " (best)" : ""}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={labelClass}>
          Sample rate
          <select
            className={field}
            value={value.sampleRate}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, sampleRate: Number(e.currentTarget.value) })}
          >
            {SAMPLE_RATES.map((r) => (
              <option key={r} value={r}>
                {(r / 1000).toFixed(1)} kHz
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Channels
          <select
            className={field}
            value={value.channels}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, channels: Number(e.currentTarget.value) === 1 ? 1 : 2 })}
          >
            <option value={2}>Stereo</option>
            <option value={1}>Mono</option>
          </select>
        </label>
      </div>
    </div>
  );
}
