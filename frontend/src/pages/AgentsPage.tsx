import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Code2,
  FileUp,
  Loader2,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { ErrorBanner } from '../components/ErrorBanner';
import { ExtraBanner } from '../components/Extra';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { useToast } from '../context/ToastContext';
import { useDebounce } from '../hooks/useDebounce';
import {
  useAgentTasks,
  useApproveAgentTask,
  useEnqueueAgentTask,
  usePatient,
  usePatientsList,
} from '../hooks/usePatients';
import { API_BASE, api, describeError } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { AgentTask, AgentWorkflowType, Patient } from '../types/patient';

const WORKFLOW_OPTIONS: { value: AgentWorkflowType; label: string }[] = [
  { value: 'prior_auth', label: 'Prior Authorization (X12 278)' },
  { value: 'referral', label: 'Specialist Referral Packet' },
  { value: 'eligibility', label: 'Eligibility & Benefits (X12 270/271)' },
  { value: 'chart_audit', label: 'Clinical Coding & Guardrail Audit' },
];

const PAYERS = [
  'Aetna Commercial',
  'UnitedHealthcare',
  'BlueCross BlueShield',
  'Cigna Healthcare',
  'Medicare Part B',
];

const SAMPLE_FAX = `INBOUND CLINICAL REFERRAL FAX
Patient: Elena Vance (MRN-10001)
Payer: BlueCross BlueShield
Requested Service: MRI Brain with and without contrast (CPT 70553)
Diagnosis: Essential Hypertension (I10), Migraine without Aura (G43.009)
Clinical Note: Patient experiencing 6 weeks of worsening occipital headaches refractory to first-line therapy. Requesting prior authorization for outpatient MRI Brain.`;

interface LiveStreamEvent {
  task_id: string;
  stage: string;
  status: string;
  message: string;
}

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

function dedupePatients(list: Patient[]): Patient[] {
  const seen = new Set<string>();
  return list.filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}

export default function AgentsPage() {
  const [searchParams] = useSearchParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  // Patient picker: search the whole roster by name or MRN (not just the first page),
  // and always include the patient passed in the URL and the one already picked.
  const urlPatientId = searchParams.get('patientId') ?? '';
  const [patientSearch, setPatientSearch] = useState('');
  const debouncedPatientSearch = useDebounce(patientSearch, 200);
  const { data: patientsData } = usePatientsList({
    page: 1,
    page_size: 50,
    q: debouncedPatientSearch,
    sort_by: 'name',
    sort_dir: 'asc',
  });
  const { data: urlPatient } = usePatient(urlPatientId || undefined);
  const [pickedPatient, setPickedPatient] = useState<Patient | null>(null);
  const { data: tasks, isLoading, isError, error, refetch } = useAgentTasks();
  const enqueueMutation = useEnqueueAgentTask();
  const approveMutation = useApproveAgentTask();

  const patients = dedupePatients([
    ...(pickedPatient ? [pickedPatient] : []),
    ...(urlPatient ? [urlPatient] : []),
    ...(patientsData?.items ?? []),
  ]);
  const [patientId, setPatientId] = useState(urlPatientId);
  const [workflowType, setWorkflowType] = useState<AgentWorkflowType>('prior_auth');
  const [payerName, setPayerName] = useState(PAYERS[0] ?? 'Aetna Commercial');
  const [procedure, setProcedure] = useState('MRI Brain with and without contrast (CPT 70553)');
  const [context, setContext] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Live SSE streaming state from Redis Pub/Sub
  const [sseConnected, setSseConnected] = useState(false);
  const [latestEvent, setLatestEvent] = useState<LiveStreamEvent | null>(null);

  // Fax / PDF intake state
  const [faxText, setFaxText] = useState('');
  const [faxFile, setFaxFile] = useState<File | null>(null);
  const [parsingIntake, setParsingIntake] = useState(false);

  // X12 EDI viewer state keyed by taskId
  const [ediByTask, setEdiByTask] = useState<
    Record<string, { transaction_set: string; version: string; edi_text: string }>
  >({});
  const [loadingEdiId, setLoadingEdiId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    const source = new EventSource(`${API_BASE}/agents/tasks/stream`);
    source.addEventListener('connected', () => setSseConnected(true));
    source.addEventListener('agent_progress', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent<string>).data) as LiveStreamEvent;
        setLatestEvent(parsed);
        if (
          parsed.stage === 'completed' ||
          parsed.stage === 'escalated' ||
          parsed.stage === 'failed'
        ) {
          void queryClient.invalidateQueries({ queryKey: ['agents'] });
          void queryClient.invalidateQueries({ queryKey: ['system', 'telemetry'] });
        }
      } catch {
        // Ignore malformed SSE frame
      }
    });
    // The server sends "degraded" when it has no Redis Pub/Sub. Stop listening rather
    // than let EventSource reconnect every few seconds; jobs still finish and the list
    // refreshes when a dispatch returns.
    source.addEventListener('degraded', () => {
      setSseConnected(false);
      source.close();
    });
    source.onerror = () => setSseConnected(false);
    return () => source.close();
  }, [queryClient]);

  const selectedPatientId = patientId || patients[0]?.id || '';

  const handleParseIntake = async () => {
    if (!faxText.trim() && !faxFile) {
      pushToast('Paste fax text, load sample fax, or select a PDF/TXT file first.', 'error');
      return;
    }
    setParsingIntake(true);
    try {
      const parsed = await api.parseIntakeDocument({ text: faxText, file: faxFile });
      if (parsed.payer_name) setPayerName(parsed.payer_name);
      if (parsed.procedure_or_service) setProcedure(parsed.procedure_or_service);
      if (parsed.workflow_type) setWorkflowType(parsed.workflow_type);
      if (parsed.clinical_context) setContext(parsed.clinical_context);

      // Match the document's patient by MRN (or exact name) across the whole roster.
      const lookup = parsed.mrn || parsed.patient_name;
      if (lookup) {
        const found = await api.listPatients({ q: lookup, page_size: 5 });
        const matched = found.items.find(
          (p) =>
            (parsed.mrn && p.mrn.toLowerCase() === parsed.mrn.toLowerCase()) ||
            (parsed.patient_name &&
              p.full_name.toLowerCase() === parsed.patient_name.toLowerCase()),
        );
        if (matched) {
          setPickedPatient(matched);
          setPatientId(matched.id);
        }
      }

      pushToast(
        `Parsed inbound document via ${parsed.model} — dispatch form populated.`,
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to parse intake document.', 'error');
    } finally {
      setParsingIntake(false);
    }
  };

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
      setFormError(describeError(err, 'Unable to enqueue agent job.'));
    }
  };

  // Coder-entered codes for prior-auth tasks the lookup could not code.
  const [codeDrafts, setCodeDrafts] = useState<Record<string, { icd10: string; cpt: string }>>({});
  const splitCodes = (raw: string) =>
    raw
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

  const handleApprove = async (taskId: string) => {
    const draft = codeDrafts[taskId];
    try {
      await approveMutation.mutateAsync({
        taskId,
        codes: draft
          ? { icd10_codes: splitCodes(draft.icd10), cpt_codes: splitCodes(draft.cpt) }
          : undefined,
      });
      pushToast('Escalation reviewed and approved for payer submission.', 'success');
    } catch (err) {
      // Show the specific reason (e.g. which code is malformed), not the generic 422 text.
      pushToast(describeError(err, 'Unable to approve task.'), 'error');
    }
  };

  const handleToggleEdi = async (taskId: string) => {
    if (ediByTask[taskId]) {
      const next = { ...ediByTask };
      delete next[taskId];
      setEdiByTask(next);
      return;
    }
    setLoadingEdiId(taskId);
    try {
      const edi = await api.getAgentTaskEdi(taskId);
      setEdiByTask((prev) => ({ ...prev, [taskId]: edi }));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to generate X12 EDI.', 'error');
    } finally {
      setLoadingEdiId(null);
    }
  };

  return (
    <div className="space-y-6">
      <ExtraBanner>
        A demo of the prior-auth work Ascertain does. Codes come from a small lookup table and
        escalation from hand-written rules. Anything the table cannot code goes to a person instead
        of guessed. The X12 278/270 output is a sample envelope; nothing goes to a payer.
      </ExtraBanner>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            AI Clinical Operations Queue
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Redis-backed async worker + Pub/Sub SSE streaming for Prior Authorizations (X12 278),
            Referrals, Eligibility (X12 270/271), Fax/PDF intake, and clinical guardrails.
          </p>
        </div>

        {/* Live SSE Telemetry Pill */}
        <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs">
          <Radio
            className={`h-3.5 w-3.5 ${sseConnected ? 'text-emerald-500' : 'text-[var(--ink-muted)]'}`}
          />
          <span className="font-medium text-[var(--ink-primary)]">
            {sseConnected ? 'SSE Stream Live' : 'Polling Fallback'}
          </span>
          {latestEvent && (
            <span className="hidden font-mono text-[11px] text-[var(--ink-muted)] sm:inline">
              · {latestEvent.stage}: {latestEvent.message}
            </span>
          )}
        </div>
      </div>

      {/* Inbound Referral Fax / PDF Document Intake */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
            <FileUp className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            Inbound Referral Fax / PDF Document Intake
          </div>
          <button
            type="button"
            onClick={() => setFaxText(SAMPLE_FAX)}
            className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
          >
            Load Sample Referral Fax
          </button>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-12">
          <textarea
            rows={3}
            value={faxText}
            onChange={(e) => setFaxText(e.target.value)}
            aria-label="Referral fax text"
            placeholder="Paste raw inbound referral fax text or upload a PDF/TXT document to auto-extract payer, procedure, ICD-10/CPT hints, and pre-fill the agent dispatch form..."
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--ink-primary)] lg:col-span-8"
          />
          <div className="flex flex-col justify-between gap-2 lg:col-span-4">
            <input
              type="file"
              accept=".pdf,.txt"
              aria-label="Upload referral PDF or text file"
              onChange={(e) => setFaxFile(e.target.files?.[0] ?? null)}
              className="block w-full rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--ink-secondary)] file:mr-2 file:rounded file:border-0 file:bg-[var(--surface-subtle)] file:px-2 file:py-1 file:text-xs file:font-medium"
            />
            <button
              type="button"
              onClick={() => void handleParseIntake()}
              disabled={parsingIntake}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-teal-600/30 bg-teal-50 px-3.5 py-2 text-xs font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50 dark:border-teal-400/30 dark:bg-teal-500/15 dark:text-teal-300 dark:hover:bg-teal-500/25"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {parsingIntake ? 'Extracting with Gemini...' : 'Parse Document & Pre-Fill'}
            </button>
          </div>
        </div>
      </section>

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
          <div className="space-y-1.5">
            <Label htmlFor="agent-patient" className="text-xs text-[var(--ink-secondary)]">
              Patient
            </Label>
            <Input
              aria-label="Search patients for this job"
              placeholder="Search by name or MRN..."
              value={patientSearch}
              onChange={(e) => setPatientSearch(e.target.value)}
              className="h-8 bg-[var(--surface-canvas)]"
            />
            <Select
              items={patients.map((p) => ({ value: p.id, label: `${p.full_name} (${p.mrn})` }))}
              value={selectedPatientId || null}
              onValueChange={(v) => {
                if (!v) return;
                setPatientId(v);
                setPickedPatient(patients.find((p) => p.id === v) ?? null);
              }}
            >
              <SelectTrigger id="agent-patient" className="w-full bg-[var(--surface-canvas)]">
                <SelectValue placeholder="No matching patients" />
              </SelectTrigger>
              <SelectContent>
                {patients.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.full_name} ({p.mrn})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="agent-workflow" className="text-xs text-[var(--ink-secondary)]">
              Workflow Type
            </Label>
            <Select
              items={WORKFLOW_OPTIONS}
              value={workflowType}
              onValueChange={(v) => v && setWorkflowType(v as AgentWorkflowType)}
            >
              <SelectTrigger id="agent-workflow" className="w-full bg-[var(--surface-canvas)]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WORKFLOW_OPTIONS.map((wf) => (
                  <SelectItem key={wf.value} value={wf.value}>
                    {wf.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="agent-payer" className="text-xs text-[var(--ink-secondary)]">
              Payer / Plan
            </Label>
            <Input
              id="agent-payer"
              list="payer-suggestions"
              value={payerName}
              onChange={(e) => setPayerName(e.target.value)}
              className="bg-[var(--surface-canvas)]"
            />
            <datalist id="payer-suggestions">
              {PAYERS.map((payer) => (
                <option key={payer} value={payer} />
              ))}
            </datalist>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="agent-procedure" className="text-xs text-[var(--ink-secondary)]">
              Ordered Procedure / Service
            </Label>
            <Input
              id="agent-procedure"
              value={procedure}
              onChange={(e) => setProcedure(e.target.value)}
              className="bg-[var(--surface-canvas)]"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="agent-context" className="text-xs text-[var(--ink-secondary)]">
              Coordinator Context (optional)
            </Label>
            <Input
              id="agent-context"
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="e.g., Urgent outpatient diagnostic workup prior to cardiology consult"
              className="bg-[var(--surface-canvas)]"
            />
          </div>
          <Button type="submit" disabled={enqueueMutation.isPending || !selectedPatientId}>
            <Play />
            {enqueueMutation.isPending ? 'Enqueuing...' : 'Enqueue Agent Job'}
          </Button>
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
          tasks.map((task) => {
            const ediData = ediByTask[task.id];
            return (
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

                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)] tabular-nums">
                    {task.confidence_score !== null && (
                      <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-1 font-mono font-medium text-[var(--ink-primary)]">
                        <span title="Hand-weighted rule score: starts at 94 and loses points per flag. Not a probability.">
                          Rule score: {Math.round(task.confidence_score * 100)}
                        </span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleToggleEdi(task.id)}
                      disabled={loadingEdiId === task.id}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
                    >
                      <Code2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                      {ediData ? 'Hide X12 EDI' : 'View X12 EDI'}
                    </button>
                    <span>{formatDateTime(task.queued_at)}</span>
                  </div>
                </div>

                {/* X12 278 / 270 EDI Drawer */}
                {ediData && (
                  <div className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-slate-950 p-3.5 text-slate-100">
                    <div className="flex items-center justify-between text-[11px] font-mono text-teal-300">
                      <span>
                        ANSI {ediData.transaction_set} ({ediData.version})
                      </span>
                      <span>EDI Interchange Envelope</span>
                    </div>
                    <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-200">
                      {ediData.edi_text}
                    </pre>
                  </div>
                )}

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
                    {task.status === 'escalated' &&
                      task.workflow_type === 'prior_auth' &&
                      (task.icd10_codes.length === 0 || task.cpt_codes.length === 0) && (
                        <div className="flex flex-wrap items-end gap-2">
                          {task.icd10_codes.length === 0 && (
                            <div className="text-[11px] font-medium">
                              <Label htmlFor={`icd10-${task.id}`} className="text-[11px]">
                                ICD-10 (coder)
                              </Label>
                              <Input
                                id={`icd10-${task.id}`}
                                value={codeDrafts[task.id]?.icd10 ?? ''}
                                onChange={(e) =>
                                  setCodeDrafts((prev) => ({
                                    ...prev,
                                    [task.id]: {
                                      icd10: e.target.value,
                                      cpt: prev[task.id]?.cpt ?? '',
                                    },
                                  }))
                                }
                                placeholder="e.g. L40.50"
                                className="mt-0.5 h-7 w-32 bg-white font-mono text-xs dark:bg-slate-900"
                              />
                            </div>
                          )}
                          {task.cpt_codes.length === 0 && (
                            <div className="text-[11px] font-medium">
                              <Label htmlFor={`cpt-${task.id}`} className="text-[11px]">
                                CPT/HCPCS (coder)
                              </Label>
                              <Input
                                id={`cpt-${task.id}`}
                                value={codeDrafts[task.id]?.cpt ?? ''}
                                onChange={(e) =>
                                  setCodeDrafts((prev) => ({
                                    ...prev,
                                    [task.id]: {
                                      icd10: prev[task.id]?.icd10 ?? '',
                                      cpt: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="e.g. J0129"
                                className="mt-0.5 h-7 w-32 bg-white font-mono text-xs dark:bg-slate-900"
                              />
                            </div>
                          )}
                        </div>
                      )}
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
                      {task.source === 'llm'
                        ? `Live Gemini LLM · ${task.model}`
                        : `Deterministic Engine · ${task.model}`}
                      )
                    </div>
                    <div className="mt-2 max-w-[75ch] whitespace-pre-line text-sm leading-relaxed text-[var(--ink-primary)]">
                      {task.output_artifact}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
