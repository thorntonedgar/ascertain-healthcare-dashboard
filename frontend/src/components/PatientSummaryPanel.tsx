import { AlertTriangle, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import { useState } from 'react';

import { useLlmModels, usePatientSummary, useRegenerateSummary } from '../hooks/usePatients';
import { formatDateTime } from '../lib/format';
import { ErrorBanner } from './ErrorBanner';
import { ExtraBadge } from './Extra';
import { Button } from './ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

interface PatientSummaryPanelProps {
  patientId: string;
}

export function PatientSummaryPanel({ patientId }: PatientSummaryPanelProps) {
  const [selectedModel, setSelectedModel] = useState<string>('');
  const { data: models } = useLlmModels();
  const { data, isLoading, isFetching, isError, error, refetch } = usePatientSummary(
    patientId,
    selectedModel || undefined,
  );
  const regenerate = useRegenerateSummary(patientId, selectedModel || undefined);
  const DEFAULT_MODEL = 'default';
  const modelItems = [
    { value: DEFAULT_MODEL, label: 'Default Model' },
    ...(models ?? []).map((m) => ({
      value: m.id,
      label: m.available ? m.label : `${m.label} (key unset)`,
      disabled: !m.available,
    })),
  ];

  if (isLoading) {
    return (
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
        <div className="h-5 w-44 animate-pulse rounded bg-[var(--surface-subtle)]" />
        <div className="mt-4 space-y-2">
          <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-subtle)]" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--surface-subtle)]" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--surface-subtle)]" />
        </div>
      </section>
    );
  }

  if (isError || !data) {
    return (
      <ErrorBanner
        title="Clinical summary unavailable"
        message={error instanceof Error ? error.message : 'Unable to generate patient summary.'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <section
      aria-labelledby="clinical-summary-heading"
      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="clinical-summary-heading"
            className="flex items-center gap-2 text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]"
          >
            <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            Clinical Summary
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)] tabular-nums">
            Synthesized {formatDateTime(data.generated_at)} ·{' '}
            <span className="font-mono">
              {data.source === 'llm' ? `LLM (${data.model})` : `Engine (${data.model})`}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ExtraBadge />
          <Select
            items={modelItems}
            value={selectedModel || DEFAULT_MODEL}
            onValueChange={(v) => v && setSelectedModel(v === DEFAULT_MODEL ? '' : v)}
          >
            <SelectTrigger aria-label="Select LLM model" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {modelItems.map((m) => (
                <SelectItem key={m.value} value={m.value} disabled={'disabled' in m && m.disabled}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            size="sm"
            onClick={() => regenerate.mutate()}
            disabled={isFetching || regenerate.isPending}
            title="Generate a fresh summary instead of the cached one"
          >
            <RefreshCw className={isFetching || regenerate.isPending ? 'animate-spin' : ''} />
            {regenerate.isPending ? 'Regenerating...' : 'Regenerate'}
          </Button>
        </div>
      </div>

      {regenerate.isError && (
        <p role="alert" className="mt-3 text-xs font-medium text-rose-600 dark:text-rose-400">
          Couldn't regenerate the summary:{' '}
          {regenerate.error instanceof Error ? regenerate.error.message : 'unknown error'}. Showing
          the previous one.
        </p>
      )}

      {/* Patient Identifiers Strip */}
      <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-[var(--surface-subtle)]/70 p-3.5 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-[var(--ink-muted)]">Patient</dt>
          <dd className="mt-0.5 font-semibold text-[var(--ink-primary)]">{data.patient_name}</dd>
        </div>
        <div>
          <dt className="text-[var(--ink-muted)]">Age</dt>
          <dd className="mt-0.5 font-semibold text-[var(--ink-primary)] tabular-nums">
            {data.age} years
          </dd>
        </div>
        <div>
          <dt className="text-[var(--ink-muted)]">Blood Type</dt>
          <dd className="mt-0.5 font-mono font-semibold text-[var(--ink-primary)]">
            {data.blood_type}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--ink-muted)]">Notes Analyzed</dt>
          <dd className="mt-0.5 font-semibold text-[var(--ink-primary)] tabular-nums">
            {data.note_count}
          </dd>
        </div>
      </dl>

      {/* Narrative */}
      <p
        data-testid="summary-narrative"
        className="mt-4 max-w-[72ch] text-sm leading-relaxed text-[var(--ink-primary)]"
      >
        {data.narrative}
      </p>

      {/* Risk Flags */}
      {data.risk_flags.length > 0 && (
        <div className="mt-4 space-y-1.5">
          <div className="text-xs font-semibold text-[var(--ink-secondary)]">Clinical Alerts</div>
          <ul className="space-y-1.5">
            {data.risk_flags.map((flag) => (
              <li
                key={flag}
                className="flex items-start gap-2 rounded-lg bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>{flag}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Conditions & Allergies */}
      <div className="mt-4 grid gap-4 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-2">
        <div>
          <div className="text-xs font-semibold text-[var(--ink-secondary)]">
            Active Conditions ({data.conditions.length})
          </div>
          {data.conditions.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {data.conditions.map((condition) => (
                <span
                  key={condition}
                  className="rounded-md bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)]"
                >
                  {condition}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-[var(--ink-muted)]">None documented</p>
          )}
        </div>

        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-secondary)]">
            <ShieldAlert className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
            Allergies ({data.allergies.length})
          </div>
          {data.allergies.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {data.allergies.map((allergy) => (
                <span
                  key={allergy}
                  className="rounded-md bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                >
                  {allergy}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-[var(--ink-muted)]">No allergies recorded</p>
          )}
        </div>
      </div>
    </section>
  );
}
