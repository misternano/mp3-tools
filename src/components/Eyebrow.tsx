import type { ReactNode } from "react";

export function Eyebrow({ children, tone = "ember", rule = false }: { children: ReactNode; tone?: "ember" | "stone"; rule?: boolean }) {
  return (
    <p
      className={`mb-3 flex items-center gap-2.5 text-xs font-medium tracking-widest uppercase ${
        tone === "ember" ? "text-ember" : "text-stone-500"
      } ${rule ? "before:block before:h-px before:w-5 before:bg-current" : ""}`}
    >
      {children}
    </p>
  );
}
