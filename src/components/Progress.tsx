export function Progress({ value, indeterminate = false }: { value: number; indeterminate?: boolean }) {
  return (
    <div
      className="relative h-1.5 w-full overflow-hidden rounded-full bg-stone-200"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(value * 100)}
    >
      {indeterminate ? (
        <div className="absolute inset-y-0 w-1/3 animate-pulse rounded-full bg-ember" />
      ) : (
        <div
          className="h-full rounded-full bg-ember transition-[width] duration-200 ease-out"
          style={{ width: `${Math.max(2, value * 100)}%` }}
        />
      )}
    </div>
  );
}
