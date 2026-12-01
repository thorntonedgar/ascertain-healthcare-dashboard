import { ArrowLeft } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import { ErrorBanner } from '../components/ErrorBanner';
import { PatientForm } from '../components/PatientForm';
import { useToast } from '../context/ToastContext';
import { useCreatePatient, usePatient, useUpdatePatient } from '../hooks/usePatients';
import type { PatientFormPayload } from '../types/patient';

export default function PatientFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEditing = Boolean(id);
  const navigate = useNavigate();
  // Carry the roster query string through edit so the chart's Back link still works.
  const routeState = useLocation().state as unknown;
  const { pushToast } = useToast();

  const { data: existingPatient, isLoading, isError, error, refetch } = usePatient(id);
  const createPatient = useCreatePatient();
  const updatePatient = useUpdatePatient(id ?? '');

  const handleSubmit = async (payload: PatientFormPayload) => {
    if (isEditing && id) {
      const updated = await updatePatient.mutateAsync(payload);
      pushToast(`Updated record for ${updated.full_name}.`, 'success');
      navigate(`/patients/${updated.id}`, { state: routeState });
    } else {
      const created = await createPatient.mutateAsync(payload);
      pushToast(`Registered ${created.full_name} (${created.mrn}).`, 'success');
      navigate(`/patients/${created.id}`);
    }
  };

  if (isEditing && isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-7 w-48 animate-pulse rounded bg-[var(--surface-subtle)]" />
        <div className="h-96 animate-pulse rounded-xl bg-[var(--surface-subtle)]" />
      </div>
    );
  }

  if (isEditing && (isError || !existingPatient)) {
    return (
      <ErrorBanner
        title="Unable to load patient for editing"
        message={error instanceof Error ? error.message : 'Patient not found.'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link
        to={isEditing && id ? `/patients/${id}` : '/patients'}
        state={routeState}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
      >
        <ArrowLeft className="h-4 w-4" />
        {isEditing ? 'Back to Patient Chart' : 'Back to Patient Roster'}
      </Link>

      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
          {isEditing ? `Edit ${existingPatient?.full_name}` : 'Register New Patient'}
        </h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          {isEditing
            ? 'Update demographic details, care status, conditions, or documented allergies.'
            : 'Complete personal and medical fields to add a new patient to the clinical registry.'}
        </p>
      </div>

      <PatientForm
        initialData={existingPatient}
        isSubmitting={createPatient.isPending || updatePatient.isPending}
        onSubmit={handleSubmit}
        onReloadLatest={async () => (await refetch()).data}
        onCancel={() =>
          navigate(isEditing && id ? `/patients/${id}` : '/patients', { state: routeState })
        }
      />
    </div>
  );
}
