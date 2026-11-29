import type { ReactNode } from "react";

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-xl border border-stone-300 bg-white shadow-sm transition duration-500 ease-out hover:border-stone-400 hover:shadow-md motion-reduce:transition-none ${className}`}
    >
      {children}
    </div>
  );
}
