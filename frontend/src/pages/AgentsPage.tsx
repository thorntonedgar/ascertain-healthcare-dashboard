import { AlertTriangle, Bot, CheckCircle2, Clock, Loader2, Play, ShieldCheck } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { ErrorBanner } from '../components/ErrorBanner';
import { useToast } from '../context/ToastContext';
import {
  useAgentTasks,
  useApproveAgentTask,
  useEnqueueAgentTask,
  usePatientsList,
} from '../hooks/usePatients';
import { formatDateTime } from '../lib/format';
import type { AgentTask, AgentWorkflowType } from '../types/patient';

const WORKFLOW_OPTIONS: { value: AgentWorkflowType; label: string; tag: string }[] = [
  { value: 'prior_auth', label: 'Prior Authorization (X12 278)', tag: 'X12 278' },
  { value: 'referral', label: 'Specialist Referral Packet', tag: 'Referral' },
  { value: 'eligibility', label: 'Eligibility & Benefits (X12 270/271)', tag: 'X12 270' },
  { value: 'chart_audit', label: 'Clinical Coding & Guardrail Audit', tag: 'Audit' },
];

const PAYERS = [
  'Aetna Commercial',
  'UnitedHealthcare',
  'BlueCross BlueShield',
  'Cigna Healthcare',
  'Medicare Part B',
];

function taskStatusBadge(status: AgentTask['status']) {
  switch (status) {
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          Completed
        </span>
      );
    case 'escalated':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-600/25 dark:bg-amber-500/15 dark:text-amber-300">
          <AlertTriangle className="h-3 w-3" />
          Escalated for Review
        </span>
      );
    case 'processing':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-700 ring-1 ring-inset ring-teal-600/20 dark:bg-teal-500/15 dark:text-teal-300">
          <Loader2 className="h-3 w-3 animate-spin" />
          Processing
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700 ring-1 ring-inset ring-rose-600/25 dark:bg-rose-500/15 dark:text-rose-300">
          Failed
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-500/20 dark:bg-slate-700/50 dark:text-slate-200">
          <Clock className="h-3 w-3" />
          Queued in Redis
        </span>
      );
  }
}

export default function AgentsPage() {
  const [searchParams] = useSearchParams();
  const { pushToast } = useToast();

  const { data: patientsData } = usePatientsList({
    page: 1,
    page_size: 120,
    sort_by: 'name',
    sort_dir: 'asc',
  });
  const { data: tasks, isLoading, isError, error, refetch } = useAgentTasks();
  const enqueueMutation = useEnqueueAgentTask();
  const approveMutation = useApproveAgentTask();

  const patients = patientsData?.items ?? [];
  const [patientId, setPatientId] = useState(searchParams.get('patientId') ?? '');
  const [workflowType, setWorkflowType] = useState<AgentWorkflowType>('prior_auth');
  const [payerName, setPayerName] = useState(PAYERS[0] ?? 'Aetna Commercial');
  const [procedure, setProcedure] = useState('MRI Brain with and without contrast (CPT 70553)');
  const [context, setContext] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const selectedPatientId = patientId || patients[0]?.id || '';

  const handleEnqueue = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId) {
      setFormError('Select a patient to run an administrative agent workflow.');
      return;
    }
    if (procedure.trim().length < 3) {
      setFormError('Enter a procedure or service description.');
      return;
    }
    setFormError(null);
    try {
      await enqueueMutation.mutateAsync({
        patient_id: selectedPatientId,
        workflow_type: workflowType,
        payer_name: payerName,
        procedure_or_service: procedure.trim(),
        clinical_context: context.trim(),
      });
      setContext('');
      pushToast('Agent workflow enqueued onto Redis worker queue.', 'success');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to enqueue agent job.');
    }
  };

  const handleApprove = async (taskId: string) => {
    try {
      await approveMutation.mutateAsync(taskId);
      pushToast('Escalation reviewed and approved for payer submission.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to approve task.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
          AI Clinical Operations Queue
        </h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Redis-backed asynchronous worker queue automating prior authorizations, referrals,
          eligibility checks, ICD-10/CPT coding, and human-in-the-loop clinical guardrails.
        </p>
      </div>

      {/* Enqueue Form */}
      <form
        onSubmit={(e) => void handleEnqueue(e)}
        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
      >
        <div className="flex items-center gap-2 text-base font-semibold text-[var(--ink-primary)]">
          <Bot className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          Dispatch New Agent Job
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="agent-patient"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Patient
            </label>
            <select
              id="agent-patient"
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
              htmlFor="agent-workflow"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Workflow Type
            </label>
            <select
              id="agent-workflow"
              value={workflowType}
              onChange={(e) => setWorkflowType(e.target.value as AgentWorkflowType)}
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
            >
              {WORKFLOW_OPTIONS.map((wf) => (
                <option key={wf.value} value={wf.value}>
                  {wf.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="agent-payer"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Payer / Plan
            </label>
            <select
              id="agent-payer"
              value={payerName}
              onChange={(e) => setPayerName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
            >
              {PAYERS.map((payer) => (
                <option key={payer} value={payer}>
                  {payer}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="agent-procedure"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Ordered Procedure / Service
            </label>
            <input
              id="agent-procedure"
              type="text"
              value={procedure}
              onChange={(e) => setProcedure(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label
              htmlFor="agent-context"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Coordinator Context (optional)
            </label>
            <input
              id="agent-context"
              type="text"
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="e.g., Urgent outpatient diagnostic workup prior to cardiology consult"
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
            />
          </div>
          <button
            type="submit"
            disabled={enqueueMutation.isPending || !selectedPatientId}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
          >
            <Play className="h-4 w-4" />
            {enqueueMutation.isPending ? 'Enqueuing...' : 'Enqueue Agent Job'}
          </button>
        </div>

        {formError && (
          <p role="alert" className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-400">
            {formError}
          </p>
        )}
      </form>

      {/* Queue History & Artifacts */}
      {isError && (
        <ErrorBanner
          message={error instanceof Error ? error.message : 'Unable to load agent queue.'}
          onRetry={() => void refetch()}
        />
      )}

      <div className="space-y-4">
        {isLoading ? (
          <div className="h-32 animate-pulse rounded-xl bg-[var(--surface-subtle)]" />
        ) : !tasks || tasks.length === 0 ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-6 py-14 text-center">
            <Bot className="mx-auto h-8 w-8 text-[var(--ink-muted)]" strokeWidth={1.6} />
            <h2 className="mt-3 text-base font-semibold text-[var(--ink-primary)]">
              No agent jobs dispatched yet
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Dispatch a Prior Authorization or Referral job above to watch the Redis worker +
              Gemini pipeline synthesize a submission packet with automated guardrails.
            </p>
          </div>
        ) : (
          tasks.map((task) => (
            <article
              key={task.id}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Link
                      to={`/patients/${task.patient_id}`}
                      className="text-base font-semibold text-[var(--ink-primary)] hover:text-teal-700 dark:hover:text-teal-400"
                    >
                      {task.patient_name ?? task.patient_id}
                    </Link>
                    {task.patient_mrn && (
                      <span className="font-mono text-xs text-[var(--ink-muted)]">
                        {task.patient_mrn}
                      </span>
                    )}
                    {taskStatusBadge(task.status)}
                  </div>
                  <div className="mt-1 text-xs text-[var(--ink-secondary)]">
                    <span className="font-medium uppercase">
                      {task.workflow_type.replace('_', ' ')}
                    </span>
                    {' · '}
                    <span>{task.payer_name}</span>
                    {' · '}
                    <span>{task.procedure_or_service}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs text-[var(--ink-muted)] tabular-nums">
                  {task.confidence_score !== null && (
                    <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-1 font-mono font-medium text-[var(--ink-primary)]">
                      Confidence: {Math.round(task.confidence_score * 100)}%
                    </span>
                  )}
                  {task.model && <span className="font-mono">{task.model}</span>}
                  <span>{formatDateTime(task.queued_at)}</span>
                </div>
              </div>

              {/* Guardrails & Escalation Banner */}
              {task.guardrail_flags.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                  <div className="space-y-1">
                    <div className="font-semibold">Clinical Guardrails Triggered:</div>
                    <ul className="list-disc pl-4">
                      {task.guardrail_flags.map((flag) => (
                        <li key={flag}>{flag}</li>
                      ))}
                    </ul>
                  </div>
                  {task.status === 'escalated' && (
                    <button
                      type="button"
                      onClick={() => void handleApprove(task.id)}
                      disabled={approveMutation.isPending}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-50"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Approve &amp; Clear Escalation
                    </button>
                  )}
                </div>
              )}

              {/* ICD-10 & CPT Code Chips */}
              {(task.icd10_codes.length > 0 || task.cpt_codes.length > 0) && (
                <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                  {task.icd10_codes.map((code) => (
                    <span
                      key={code}
                      className="rounded bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[var(--ink-primary)]"
                    >
                      ICD-10: {code}
                    </span>
                  ))}
                  {task.cpt_codes.map((code) => (
                    <span
                      key={code}
                      className="rounded bg-teal-50 px-2 py-0.5 font-mono text-teal-800 dark:bg-teal-500/15 dark:text-teal-300"
                    >
                      CPT: {code}
                    </span>
                  ))}
                </div>
              )}

              {/* Synthesized Artifact */}
              {task.output_artifact && (
                <div className="mt-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-4">
                  <div className="text-xs font-semibold text-[var(--ink-secondary)]">
                    Generated Submission Packet (
                    {task.source === 'llm' ? 'Live Gemini LLM' : 'Deterministic Engine'})
                  </div>
                  <div className="mt-2 max-w-[75ch] whitespace-pre-line text-sm leading-relaxed text-[var(--ink-primary)]">
                    {task.output_artifact}
                  </div>
                </div>
              )}
            </article>
          ))
        )}
      </div>
    </div>
  );
}
