import type { NoteCategory, PatientStatus } from '../types/patient';

/**
 * Parse an ISO string for display. A date-only value ("1964-07-27") is read as a
 * local calendar date: `new Date("1964-07-27")` means UTC midnight, which shows as
 * the previous day anywhere west of UTC.
 */
function parseIso(iso: string): Date {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    return new Date(Number(y), Number(m) - 1, Number(d));
  }
  return new Date(iso);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'No visit recorded';
  const date = parseIso(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = parseIso(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatStatusLabel(status: PatientStatus | string): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'follow_up':
      return 'Follow-up';
    case 'critical':
      return 'Critical';
    case 'inactive':
      return 'Inactive';
    default:
      return status;
  }
}

export function formatCategoryLabel(category: NoteCategory | string): string {
  switch (category) {
    case 'progress':
      return 'Progress';
    case 'consultation':
      return 'Consultation';
    case 'lab':
      return 'Lab Result';
    case 'medication':
      return 'Medication';
    case 'discharge':
      return 'Discharge';
    default:
      return category;
  }
}

export function getStatusBadgeClasses(status: PatientStatus | string): string {
  switch (status) {
    case 'active':
      return 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/25';
    case 'critical':
      return 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/25 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/30';
    case 'follow_up':
      return 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/25 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/30';
    default:
      return 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/20 dark:bg-slate-700/40 dark:text-slate-300 dark:ring-slate-500/30';
  }
}
