import { Cpu, Download, FolderOpen, ShieldCheck } from "lucide-react";
import { Eyebrow } from "./Eyebrow";

const STEPS = [
  {
    icon: FolderOpen,
    title: "Drop your files",
    body: "MP4 or MOV videos to convert, or a handful of MP3s to join. Reorder tracks by dragging, or with the arrow buttons.",
  },
  {
    icon: Cpu,
    title: "Your browser does the work",
    body: "Audio is decoded and encoded piece by piece in a background worker, so even hours-long videos don't fill up memory. MP3s with matching formats are joined without re-encoding at all.",
  },
  {
    icon: Download,
    title: "Listen, then download",
    body: "Pick Lowest, Recommended or Highest quality, preview the result right on the page, then save it. Turn on Clean output to leave out every tag.",
  },
];

export function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-4 bg-neutral-900 px-6 py-20 md:px-12 lg:py-24">
      <div className="mx-auto max-w-7xl">
        <div data-reveal>
          <Eyebrow>How it works</Eyebrow>
          <h2 className="max-w-3xl text-4xl leading-none font-bold tracking-tighter sm:text-5xl lg:text-6xl">
            Three steps. No uploads.
          </h2>
        </div>
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <div
              key={title}
              data-reveal
              style={{ transitionDelay: `${i * 90}ms` }}
              className="rounded-xl border border-white/10 bg-neutral-950/50 p-6 transition-colors duration-500 hover:border-white/20"
            >
              <div className="flex items-center justify-between">
                <span className="grid size-10 place-items-center rounded-lg border border-ember/30 bg-ember/10 text-ember">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="text-xs text-neutral-500 tabular-nums">{String(i + 1).padStart(2, "0")}</span>
              </div>
              <h3 className="mt-6 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-neutral-400">{body}</p>
            </div>
          ))}
        </div>
        <div
          data-reveal
          className="mt-4 flex items-start gap-4 rounded-xl border border-white/10 bg-neutral-950/50 p-6"
        >
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-ember" aria-hidden="true" />
          <p className="text-sm leading-6 text-neutral-400">
            <span className="font-medium text-neutral-200">Private by design.</span> This site is static files and
            nothing else. There's no server-side processing and no account. Your audio is read, mixed and encoded
            inside this tab, and never leaves your device.
          </p>
        </div>
      </div>
    </section>
  );
}
