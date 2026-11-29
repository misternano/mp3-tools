import { Logo } from "./Logo";
import type { Tool } from "../App";

export function Header({ onPick }: { onPick: (tool: Tool) => void }) {
  const link =
    "rounded-md px-1 py-1 transition-colors duration-300 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ember";
  return (
    <header className="relative z-10 mx-auto grid h-17 w-full max-w-7xl grid-cols-[1fr_auto] items-center border-b border-white/10 px-4 md:h-19 md:grid-cols-[1fr_auto_1fr] md:px-8">
      <a href="#top" className="group justify-self-start rounded-md p-1" aria-label="mp3 tools home">
        <Logo />
      </a>
      <nav aria-label="Primary" className="hidden gap-8 text-sm text-neutral-400 md:flex">
        <a className={link} href="#studio" onClick={() => onPick("convert")}>
          Convert
        </a>
        <a className={link} href="#studio" onClick={() => onPick("stitch")}>
          Stitch
        </a>
        <a className={link} href="#how">
          How it works
        </a>
      </nav>
      <span className="flex h-9 items-center gap-2 justify-self-end rounded-lg border border-white/10 bg-white/5 px-3 text-xs text-neutral-400">
        <span className="size-2 animate-pulse rounded-full bg-ember motion-reduce:animate-none" />
        On-device
      </span>
    </header>
  );
}
