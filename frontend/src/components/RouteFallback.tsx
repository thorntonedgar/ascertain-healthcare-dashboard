export function RouteFallback() {
  return (
    <output className="block space-y-4 py-6" aria-busy="true" aria-label="Loading view">
      <div className="h-7 w-48 animate-pulse rounded bg-[var(--surface-subtle)]" />
      <div className="h-64 animate-pulse rounded-xl bg-[var(--surface-subtle)]" />
    </output>
  );
}
