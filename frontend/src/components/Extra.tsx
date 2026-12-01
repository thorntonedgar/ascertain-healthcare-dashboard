import { Sparkles } from 'lucide-react';

/**
 * Marks features that go beyond the take-home brief. The brief covers the
 * Overview dashboard, the patient list, patient detail with notes and summary,
 * and the patient form. Everything tagged with these components is extra.
 */
export function ExtraBadge({ className = '' }: { className?: string }) {
  return (
    <span
      title="Beyond the take-home brief"
      className={`inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300 ${className}`}
    >
      Extra
    </span>
  );
}

export function ExtraBanner({ children }: { children: React.ReactNode }) {
  return (
    <aside
      aria-label="Extra feature notice"
      className="flex gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
    >
      <Sparkles className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} />
      <div>
        <span className="font-semibold">Extra, beyond the take-home brief.</span> {children}
      </div>
    </aside>
  );
}
