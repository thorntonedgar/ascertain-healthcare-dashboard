import { memo } from 'react';

import { formatStatusLabel, getStatusBadgeClasses } from '../lib/format';
import type { PatientStatus } from '../types/patient';

interface StatusBadgeProps {
  status: PatientStatus | string;
}

export const StatusBadge = memo(function StatusBadge({ status }: StatusBadgeProps) {
  const dotColor =
    status === 'active'
      ? 'bg-emerald-500'
      : status === 'critical'
        ? 'bg-rose-500'
        : status === 'follow_up'
          ? 'bg-amber-500'
          : 'bg-slate-400';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${getStatusBadgeClasses(status)}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
      {formatStatusLabel(status)}
    </span>
  );
});
