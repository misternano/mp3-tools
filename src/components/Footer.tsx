import { Logo } from "./Logo";

export function Footer() {
  return (
    <footer className="border-t border-white/10 px-6 py-6 text-xs text-neutral-400 md:px-12">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
        <a href="#top" className="group rounded-md p-1" aria-label="mp3 tools home">
          <Logo />
        </a>
        <div className="flex items-center gap-6">
          <span>MP3 encoding by LAME (via lamejs)</span>
          <a href="#top" className="rounded-lg px-3 py-2 transition-colors hover:text-white">
            Back to top
          </a>
        </div>
      </div>
    </footer>
  );
}
