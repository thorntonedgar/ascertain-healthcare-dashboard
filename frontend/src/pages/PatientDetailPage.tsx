import {
  ArrowLeft,
  Bot,
  Download,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import { ErrorBanner } from '../components/ErrorBanner';
import { ExtraBadge } from '../components/Extra';
import { PatientNotesPanel } from '../components/PatientNotesPanel';
import { PatientSummaryPanel } from '../components/PatientSummaryPanel';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../context/ToastContext';
import { useDeletePatient, usePatient } from '../hooks/usePatients';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';

export default function PatientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  // Rows on the roster pass their query string, so Back returns to the same search.
  const rosterSearch = (location.state as { rosterSearch?: string } | null)?.rosterSearch ?? '';
  const rosterHref = `/patients${rosterSearch}`;
  const { pushToast } = useToast();
  const { data: patient, isLoading, isError, error, refetch } = usePatient(id);
  const deletePatient = useDeletePatient();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleDelete = async () => {
    if (!id) return;
    try {
      await deletePatient.mutateAsync(id);
      pushToast('Patient record permanently deleted.', 'info');
      navigate(rosterHref, { replace: true });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to delete patient.', 'error');
    }
  };

  const handleExportFhir = async () => {
    if (!patient) return;
    try {
      const bundle = await api.getPatientFhir(patient.id);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/fhir+json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${patient.mrn}-fhir-r4-bundle.json`;
      link.click();
      URL.revokeObjectURL(url);
      pushToast(`Exported HL7 FHIR R4 Bundle for ${patient.mrn}.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to export FHIR bundle.', 'error');
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 animate-pulse rounded bg-[var(--surface-subtle)]" />
        <div className="h-36 animate-pulse rounded-xl bg-[var(--surface-subtle)]" />
        <div className="h-64 animate-pulse rounded-xl bg-[var(--surface-subtle)]" />
      </div>
    );
  }

  if (isError || !patient) {
    return (
      <div className="space-y-4">
        <Link
          to={rosterHref}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Patient Roster
        </Link>
        <ErrorBanner
          title="Patient record not found"
          message={error instanceof Error ? error.message : 'Unable to load this patient chart.'}
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link
        to={rosterHref}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Patient Roster
      </Link>

      {/* Patient Chart Header */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                {patient.full_name}
              </h1>
              <StatusBadge status={patient.status} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-muted)] tabular-nums">
              <span className="font-mono font-medium text-[var(--ink-secondary)]">
                {patient.mrn}
              </span>
              <span>
                DOB {formatDate(patient.date_of_birth)} ({patient.age}y)
              </span>
              <span className="font-mono">Blood Type: {patient.blood_type}</span>
              <span>Last visit: {formatDate(patient.last_visit)}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/agents?patientId=${patient.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
            >
              <Bot className="h-3.5 w-3.5" />
              Prior Auth Agent
              <ExtraBadge className="ml-0.5" />
            </Link>

            <button
              type="button"
              onClick={() => void handleExportFhir()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
            >
              <Download className="h-3.5 w-3.5" />
              FHIR R4
              <ExtraBadge className="ml-0.5" />
            </button>

            <Link
              to={`/patients/${patient.id}/edit`}
              state={location.state}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit Patient
            </Link>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 dark:border-rose-800 dark:bg-rose-950/70">
                <span className="text-xs font-medium text-rose-800 dark:text-rose-200">
                  Confirm delete?
                </span>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={deletePatient.isPending}
                  className="rounded bg-rose-600 px-2 py-1 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {deletePatient.isPending ? 'Deleting...' : 'Yes, Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded px-2 py-1 text-xs font-medium text-[var(--ink-secondary)] hover:bg-white/60 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Allergies and conditions come straight from the record, so they show even
            while the AI summary is loading or unavailable. */}
        <div className="mt-4 grid gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-2">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
              <ShieldAlert className="h-3.5 w-3.5" />
              Allergies
            </div>
            {patient.allergies.length > 0 ? (
              <ul aria-label="Allergies" className="mt-1.5 flex flex-wrap gap-1.5">
                {patient.allergies.map((allergy) => (
                  <li
                    key={allergy}
                    className="rounded-md bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                  >
                    {allergy}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-xs text-[var(--ink-muted)]">No allergies recorded</p>
            )}
          </div>
          <div>
            <div className="text-xs font-semibold text-[var(--ink-secondary)]">
              Active conditions
            </div>
            {patient.conditions.length > 0 ? (
              <ul aria-label="Active conditions" className="mt-1.5 flex flex-wrap gap-1.5">
                {patient.conditions.map((condition) => (
                  <li
                    key={condition}
                    className="rounded-md bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)]"
                  >
                    {condition}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-xs text-[var(--ink-muted)]">None documented</p>
            )}
          </div>
        </div>

        {/* Contact Bar */}
        <div className="mt-4 grid gap-3 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--ink-secondary)] sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center gap-2">
            <Mail className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
            <span className="truncate">{patient.email}</span>
          </div>
          <div className="flex items-center gap-2 tabular-nums">
            <Phone className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
            <span>{patient.phone}</span>
          </div>
          <div className="flex items-center gap-2 sm:col-span-2">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
            <span className="truncate">{patient.address}</span>
          </div>
        </div>
      </section>

      {/* Main Clinical Workspace Grid */}
      <div className="grid gap-6 xl:grid-cols-12">
        <div className="xl:col-span-5">
          <PatientSummaryPanel patientId={patient.id} />
        </div>
        <div className="xl:col-span-7">
          <PatientNotesPanel patientId={patient.id} />
        </div>
      </div>
    </div>
  );
}
