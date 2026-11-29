import { useEffect, useState } from "react";
import { FileVideo, Layers } from "lucide-react";
import { Header } from "./components/Header";
import { Hero } from "./components/Hero";
import { HowItWorks } from "./components/HowItWorks";
import { Footer } from "./components/Footer";
import { Eyebrow } from "./components/Eyebrow";
import { useReveal } from "./components/Reveal";
import { Converter } from "./tools/Converter";
import { Stitcher } from "./tools/Stitcher";

export type Tool = "convert" | "stitch";

const TOOLS = [
  { id: "convert", label: "MP4/MOV → MP3", icon: FileVideo, heading: "Convert video to audio.", blurb: "Pull the audio out of MP4 and MOV videos, one at a time or a whole batch." },
  { id: "stitch", label: "Stitch MP3s", icon: Layers, heading: "Join tracks into one.", blurb: "Put songs, clips or chapters in order and export a single MP3." },
] as const;

function initialTool(): Tool {
  return new URLSearchParams(location.search).get("tool") === "stitch" ? "stitch" : "convert";
}

export default function App() {
  const [tool, setTool] = useState<Tool>(initialTool);
  useReveal();

  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.set("tool", tool);
    history.replaceState(null, "", url);
  }, [tool]);

  const active = TOOLS.find((t) => t.id === tool)!;

  return (
    <div id="top" className="min-h-screen bg-ink text-white">
      <div className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-40 right-[-10%] size-[42rem] rounded-full bg-ember/10 blur-3xl"
        />
        <Header onPick={setTool} />
        <Hero onPick={setTool} />
      </div>

      <main>
        <section id="studio" className="scroll-mt-4 bg-stone-100 px-5 py-16 text-neutral-900 md:px-12 lg:py-20">
          <div className="mx-auto max-w-7xl">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-6" data-reveal>
              <div>
                <Eyebrow tone="stone">Studio</Eyebrow>
                <h2 className="text-4xl leading-none font-bold tracking-tight lg:text-5xl">{active.heading}</h2>
                <p className="mt-3 text-sm text-stone-500">{active.blurb}</p>
              </div>
              <div role="tablist" aria-label="Tool" className="flex gap-1 rounded-xl border border-stone-300 bg-white p-1 shadow-sm">
                {TOOLS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={tool === id}
                    onClick={() => setTool(id)}
                    className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg px-4 text-sm font-medium transition-all duration-300 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ember-deep ${
                      tool === id ? "bg-ink text-white shadow-sm" : "text-stone-500 hover:bg-stone-100 hover:text-neutral-900"
                    }`}
                  >
                    <Icon className={`size-4 ${tool === id ? "text-ember" : ""}`} aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Both tools stay mounted so switching tabs never loses work in progress. */}
            <div role="tabpanel" hidden={tool !== "convert"}>
              <Converter />
            </div>
            <div role="tabpanel" hidden={tool !== "stitch"}>
              <Stitcher />
            </div>
          </div>
        </section>

        <HowItWorks />
      </main>
      <Footer />
    </div>
  );
}
