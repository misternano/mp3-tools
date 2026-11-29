import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "outline" | "ghost" | "dark";
type Size = "md" | "sm" | "icon";

const variants: Record<Variant, string> = {
  primary:
    "bg-ember text-ink font-semibold hover:bg-ember-soft focus-visible:outline-ember disabled:bg-stone-300 disabled:text-stone-500",
  outline:
    "border border-stone-300 bg-white text-neutral-900 hover:border-stone-400 hover:bg-stone-50 focus-visible:outline-ember-deep disabled:text-stone-400",
  ghost: "text-stone-500 hover:bg-stone-200/60 hover:text-neutral-900 focus-visible:outline-ember-deep",
  dark: "border border-white/15 bg-white/5 text-white hover:border-white/25 hover:bg-white/10 focus-visible:outline-ember",
};

const sizes: Record<Size, string> = {
  md: "h-11 gap-2.5 px-5 text-sm",
  sm: "h-9 gap-2 px-3 text-xs",
  icon: "size-9 text-xs",
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  lift?: boolean;
  children: ReactNode;
}

export function Button({
  variant = "outline",
  size = "md",
  lift = true,
  className = "",
  type = "button",
  children,
  ...rest
}: Props) {
  return (
    <button
      type={type}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg whitespace-nowrap transition-all duration-300 ease-out focus-visible:outline-2 focus-visible:outline-offset-3 disabled:cursor-not-allowed motion-reduce:transform-none motion-reduce:transition-none ${
        lift ? "hover:-translate-y-0.5 active:translate-y-0 active:scale-95 disabled:hover:translate-y-0 disabled:active:scale-100" : ""
      } ${variants[variant]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
