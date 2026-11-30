import { ArrowRight, FileVideo, Layers, Music } from "lucide-react";
import { Eyebrow } from "./Eyebrow";
import type { Tool } from "../App";

const BARS = [0.45, 0.7, 0.95, 0.6, 0.85, 0.4, 0.75, 1, 0.55, 0.8, 0.5, 0.9, 0.65, 0.35, 0.7, 0.95, 0.6, 0.45];

export function Hero({ onPick }: { onPick: (tool: Tool) => void }) {
  return (
    <section className="mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-12 px-5 py-16 md:px-12 md:py-20 lg:min-h-156 lg:grid-cols-[1.08fr_.92fr] lg:gap-20 lg:py-16">
      <div data-reveal>
        <Eyebrow rule>Audio, in your browser</Eyebrow>
        <h1 className="max-w-180 text-5xl leading-none font-bold tracking-tighter sm:text-6xl lg:text-7xl">
          Pull the sound out. Stitch it together.
        </h1>
        <p className="mt-6 max-w-xl text-base leading-7 text-neutral-400 lg:text-lg lg:leading-8">
          Turn MP4 and MOV videos into MP3s, join a stack of MP3s into one file with gaps or crossfades, or loop a track for as long as you need. Everything is
          processed on your device. Nothing gets uploaded.
        </p>
        <div className="mt-9 flex flex-wrap gap-3">
          <a
            href="#studio"
            onClick={() => onPick("convert")}
            className="group inline-flex h-11 items-center gap-2.5 rounded-lg bg-ember px-5 text-sm font-semibold text-ink transition-all duration-500 ease-out hover:-translate-y-0.5 hover:bg-ember-soft focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ember active:translate-y-0 active:scale-95 motion-reduce:transform-none"
          >
            Convert video to MP3
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden="true" />
          </a>
          <a
            href="#studio"
            onClick={() => onPick("stitch")}
            className="inline-flex h-11 items-center gap-2.5 rounded-lg border border-white/15 bg-white/5 px-5 text-sm font-medium text-white transition-all duration-500 ease-out hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ember active:translate-y-0 active:scale-95 motion-reduce:transform-none"
          >
            Stitch MP3s
          </a>
        </div>
      </div>

      <div className="group relative mx-auto aspect-square w-full max-w-120" data-reveal aria-hidden="true">
        <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_center,rgba(255,138,61,0.16),transparent_62%)]" />
        <div className="absolute inset-8 rounded-full border border-ember/15 transition-transform delay-100 duration-1000 ease-out group-hover:scale-105 motion-reduce:transform-none" />
        <div className="absolute inset-16 rounded-full border border-white/10 transition-transform delay-150 duration-1000 ease-out group-hover:scale-95 motion-reduce:transform-none" />

        <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 overflow-hidden rounded-xl border border-white/15 bg-zinc-900 shadow-2xl transition-transform delay-75 duration-700 ease-out group-hover:scale-105 motion-reduce:transform-none">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
            <span className="flex items-center gap-2 text-xs font-medium tracking-widest text-neutral-400 uppercase">
              <span className="size-1.5 rounded-full bg-ember" /> Now encoding
            </span>
            <span className="text-xs text-neutral-500 tabular-nums">192 kbps</span>
          </div>
          <div className="p-5">
            <div className="flex items-center gap-3">
              <Chip icon={<FileVideo className="size-3.5" />} label="set.mp4" />
              <ArrowRight className="size-3.5 text-neutral-500" />
              <Chip icon={<Music className="size-3.5" />} label="set.mp3" accent />
            </div>
            <div className="mt-6 flex h-20 items-center gap-1.5">
              {BARS.map((h, i) => (
                <span
                  key={i}
                  className={`wave-bar w-full rounded-full ${i < 11 ? "bg-ember" : "bg-white/15"}`}
                  style={{ height: `${h * 100}%`, animationDelay: `${i * 90}ms` }}
                />
              ))}
            </div>
            <div className="mt-6 grid grid-cols-3 gap-2">
              {[
                ["01", "intro.mp3"],
                ["02", "verse.mp3"],
                ["03", "outro.mp3"],
              ].map(([n, label]) => (
                <div key={n} className="rounded-lg border border-white/10 bg-neutral-950/60 px-3 py-3.5">
                  <span className="flex items-center justify-between text-xs text-neutral-500">
                    {n} <Layers className="size-3" />
                  </span>
                  <strong className="mt-2 block truncate text-xs font-medium text-neutral-200">{label}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Chip({ icon, label, accent = false }: { icon: React.ReactNode; label: string; accent?: boolean }) {
  return (
    <span
      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
        accent ? "border-ember/40 bg-ember/10 text-ember" : "border-white/10 bg-white/5 text-neutral-300"
      }`}
    >
      {icon}
      {label}
    </span>
  );
}
