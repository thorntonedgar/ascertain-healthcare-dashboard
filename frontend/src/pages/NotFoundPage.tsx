import { ArrowLeft, FileQuestion } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--ink-muted)]">
        <FileQuestion className="h-6 w-6" strokeWidth={1.7} />
      </div>
      <h1 className="mt-4 text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
        Page not found
      </h1>
      <p className="mt-2 max-w-md text-sm text-[var(--ink-muted)]">
        The clinical route you requested does not exist or may have been moved.
      </p>
      <div className="mt-6 flex items-center gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
        >
          <ArrowLeft className="h-4 w-4" />
          Return to Overview
        </Link>
        <Link
          to="/patients"
          className="rounded-lg border border-[var(--border-subtle)] px-4 py-2 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
        >
          View Patients
        </Link>
      </div>
    </div>
  );
}
