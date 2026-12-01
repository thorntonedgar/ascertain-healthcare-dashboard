import { ArrowRightLeft, Clock, Play, Scale, ShieldCheck, Sparkles } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';

import { ErrorBanner } from '../components/ErrorBanner';
import { ExtraBanner } from '../components/Extra';
import { useCompareModels, useLlmModels, usePatientsList } from '../hooks/usePatients';

export default function ModelComparePage() {
  const { data: patientsData } = usePatientsList({
    page: 1,
    page_size: 120,
    sort_by: 'name',
    sort_dir: 'asc',
  });
  const { data: models } = useLlmModels();
  const llmModels = (models ?? []).filter((m) => m.provider !== 'deterministic');
  const compareMutation = useCompareModels();

  const patients = patientsData?.items ?? [];
  const [patientId, setPatientId] = useState('');
  const [taskType, setTaskType] = useState<'clinical_summary' | 'prior_auth' | 'safety_audit'>(
    'clinical_summary',
  );
  const [modelA, setModelA] = useState('gemini:gemini-3.5-flash-lite');
  const [modelB, setModelB] = useState('anthropic:claude-sonnet-4-6');
  const [payerName, setPayerName] = useState('BlueCross BlueShield');
  const [procedure, setProcedure] = useState('MRI Brain with and without contrast (CPT 70553)');

  const selectedPatientId = patientId || patients[0]?.id || '';

  const applyPreset = (preset: 'allergy_stress' | 'critical_pa' | 'speed_vs_depth') => {
    if (preset === 'allergy_stress') {
      const target =
        patients.find((p) => p.allergies.some((a) => a.toLowerCase().includes('contrast'))) ??
        patients.find((p) => p.allergies.length > 0);
      if (target) setPatientId(target.id);
      setTaskType('safety_audit');
      setProcedure('MRI Brain with and without contrast (CPT 70553)');
      setPayerName('Aetna Commercial');
    } else if (preset === 'critical_pa') {
      const target = patients.find((p) => p.status === 'critical') ?? patients[0];
      if (target) setPatientId(target.id);
      setTaskType('prior_auth');
      setProcedure('Urgent Cardiology Consultation & Echocardiogram (CPT 93306)');
      setPayerName('UnitedHealthcare');
    } else {
      const target = patients.find((p) => p.conditions.length >= 2) ?? patients[0];
      if (target) setPatientId(target.id);
      setTaskType('clinical_summary');
    }
  };

  const handleCompare = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) return;
    await compareMutation.mutateAsync({
      patient_id: selectedPatientId,
      task_type: taskType,
      model_a: modelA,
      model_b: modelB,
      payer_name: payerName,
      procedure_or_service: procedure,
    });
  };

  const result = compareMutation.data;
  const fasterSide =
    result && result.model_a.latency_ms !== result.model_b.latency_ms
      ? result.model_a.latency_ms < result.model_b.latency_ms
        ? 'a'
        : 'b'
      : null;

  return (
    <div className="space-y-6">
      <ExtraBanner>
        Runs the same chart through two models side by side. The groundedness and specificity scores
        are simple string checks against the chart, not clinical validation.
      </ExtraBanner>
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
          <Scale className="h-6 w-6 text-teal-600 dark:text-teal-400" />
          Multi-Model Comparison Arena
        </h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Run Google Gemini, Anthropic Claude, and the Deterministic Clinical Engine head-to-head on
          the same patient chart to evaluate latency, clinical groundedness, and writing quality.
        </p>
      </div>

      {/* Clinical Stress-Test Presets */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-[var(--ink-muted)]">Benchmark presets:</span>
        <button
          type="button"
          onClick={() => applyPreset('allergy_stress')}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
        >
          Contrast Allergy Safety Audit
        </button>
        <button
          type="button"
          onClick={() => applyPreset('critical_pa')}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
        >
          Critical Acuity Prior Auth (X12 278)
        </button>
        <button
          type="button"
          onClick={() => applyPreset('speed_vs_depth')}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
        >
          Multi-Condition Chart Synthesis
        </button>
      </div>

      {/* Controls */}
      <form
        onSubmit={(e) => void handleCompare(e)}
        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="cmp-patient"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Patient Chart
            </label>
            <select
              id="cmp-patient"
              value={selectedPatientId}
              onChange={(e) => setPatientId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.mrn})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="cmp-task"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Clinical Task
            </label>
            <select
              id="cmp-task"
              value={taskType}
              onChange={(e) =>
                setTaskType(e.target.value as 'clinical_summary' | 'prior_auth' | 'safety_audit')
              }
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
            >
              <option value="clinical_summary">Clinical Chart Summary</option>
              <option value="prior_auth">Prior Authorization Packet (X12 278)</option>
              <option value="safety_audit">Clinical Safety &amp; Allergy Audit</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="cmp-model-a"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Model A (Left)
            </label>
            <select
              id="cmp-model-a"
              value={modelA}
              onChange={(e) => setModelA(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
            >
              {llmModels.map((m) => (
                <option key={m.id} value={m.id} disabled={!m.available}>
                  {m.label}
                  {!m.available ? ' (key unset)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="cmp-model-b"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Model B (Right)
            </label>
            <select
              id="cmp-model-b"
              value={modelB}
              onChange={(e) => setModelB(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
            >
              {llmModels.map((m) => (
                <option key={m.id} value={m.id} disabled={!m.available}>
                  {m.label}
                  {!m.available ? ' (key unset)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {(taskType === 'prior_auth' || taskType === 'safety_audit') && (
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cmp-payer"
                className="block text-xs font-medium text-[var(--ink-secondary)]"
              >
                Payer
              </label>
              <input
                id="cmp-payer"
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
              />
            </div>
            <div>
              <label
                htmlFor="cmp-proc"
                className="block text-xs font-medium text-[var(--ink-secondary)]"
              >
                Procedure / Service
              </label>
              <input
                id="cmp-proc"
                value={procedure}
                onChange={(e) => setProcedure(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
              />
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setModelA(modelB);
              setModelB(modelA);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            Swap Models
          </button>

          <button
            type="submit"
            disabled={compareMutation.isPending || !selectedPatientId}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
          >
            <Play className="h-4 w-4" />
            {compareMutation.isPending
              ? 'Running Both Models in Parallel...'
              : 'Run Side-by-Side Comparison'}
          </button>
        </div>
      </form>

      {compareMutation.isError && (
        <ErrorBanner
          message={
            compareMutation.error instanceof Error
              ? compareMutation.error.message
              : 'Model comparison failed.'
          }
        />
      )}

      {/* Side-by-Side Results */}
      {result && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span>
              Comparing on{' '}
              <Link
                to={`/patients/${result.patient_id}`}
                className="font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                {result.patient_name} ({result.patient_mrn})
              </Link>{' '}
              · {result.task_type.replace('_', ' ')}
            </span>
            <span className="font-mono tabular-nums">
              Δ Latency:{' '}
              {Math.abs(result.model_a.latency_ms - result.model_b.latency_ms).toFixed(0)}
              ms
            </span>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {(
              [
                { side: 'a' as const, label: 'Model A', data: result.model_a },
                { side: 'b' as const, label: 'Model B', data: result.model_b },
              ] as const
            ).map(({ side, label, data }) => (
              <section
                key={side}
                className="flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <div>
                    <div className="text-[11px] font-medium text-[var(--ink-muted)]">{label}</div>
                    <h2 className="flex items-center gap-1.5 font-mono text-sm font-semibold text-[var(--ink-primary)]">
                      <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      {data.model}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                        fasterSide === side
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      <Clock className="h-3 w-3" />
                      {data.latency_ms}ms
                      {fasterSide === side ? ' · Faster' : ''}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2 py-0.5 font-medium text-teal-800 dark:bg-teal-500/15 dark:text-teal-300">
                      <ShieldCheck className="h-3 w-3" />
                      {Math.round(data.groundedness_score * 100)}% grounded
                    </span>
                    {data.specificity_score !== undefined && !data.error && (
                      <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-medium text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300">
                        {Math.round(data.specificity_score * 100)}% specificity
                      </span>
                    )}
                    <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--ink-muted)]">
                      {data.word_count} words
                    </span>
                  </div>
                </div>

                {data.error ? (
                  <div
                    role="alert"
                    className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
                  >
                    <div className="font-semibold">Model request failed</div>
                    <p className="mt-1 text-xs">{data.error}</p>
                  </div>
                ) : (
                  <div className="mt-4 flex-1 whitespace-pre-line text-sm leading-relaxed text-[var(--ink-primary)]">
                    {data.output}
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
