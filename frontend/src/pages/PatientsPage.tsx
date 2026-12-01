import { Plus } from 'lucide-react';
import { Link } from 'react-router-dom';

import { PatientList } from '../components/PatientList';

export default function PatientsPage() {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            Patient Roster
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Search, filter, sort, and inspect active patient charts with virtualized scrolling.
          </p>
        </div>
        <Link
          to="/patients/new"
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
        >
          <Plus className="h-4 w-4" />
          Register Patient
        </Link>
      </div>

      <PatientList />
    </div>
  );
}
