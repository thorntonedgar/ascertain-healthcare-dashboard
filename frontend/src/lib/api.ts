import type {
  AgentTask,
  AgentTaskCreatePayload,
  ApiErrorDetail,
  ApiErrorEnvelope,
  ClinicalNote,
  NoteAssistResponse,
  NoteCategory,
  NoteCreatePayload,
  Patient,
  PatientFormPayload,
  PatientListResponse,
  PatientStats,
  PatientSummary,
  SystemTelemetry,
} from '../types/patient';

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || '/api';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[];

  constructor(
    message: string,
    status: number,
    code = 'request_error',
    details: ApiErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Text for showing an error to a person. Validation errors carry the useful part
 * ("'X' is not a valid ICD-10-CM code") in `details`, not in the generic message.
 */
export function describeError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.details.length > 0) {
    return err.details.map((d) => d.message.replace(/^Value error, /, '')).join(' ');
  }
  return err instanceof Error ? err.message : fallback;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
      ...init,
    });
  } catch {
    throw new ApiError(
      'Unable to reach the clinical API server. Please check your network connection and retry.',
      0,
      'network_error',
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const body = isJson ? ((await response.json()) as unknown) : null;

  if (!response.ok) {
    const envelope = body as ApiErrorEnvelope | null;
    const message = envelope?.error?.message || `Request failed with status ${response.status}.`;
    const code = envelope?.error?.code || 'http_error';
    const details = envelope?.error?.details || [];
    throw new ApiError(message, response.status, code, details);
  }

  return body as T;
}

export interface PatientQueryParams {
  page?: number;
  page_size?: number;
  q?: string;
  status?: string;
  blood_type?: string;
  sort_by?: string;
  sort_dir?: 'asc' | 'desc';
}

export const api = {
  getStats(): Promise<PatientStats> {
    return request<PatientStats>('/patients/stats');
  },

  listPatients(params: PatientQueryParams = {}): Promise<PatientListResponse> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.page_size) search.set('page_size', String(params.page_size));
    if (params.q?.trim()) search.set('q', params.q.trim());
    if (params.status) search.set('status', params.status);
    if (params.blood_type) search.set('blood_type', params.blood_type);
    if (params.sort_by) search.set('sort_by', params.sort_by);
    if (params.sort_dir) search.set('sort_dir', params.sort_dir);
    const qs = search.toString();
    return request<PatientListResponse>(`/patients${qs ? `?${qs}` : ''}`);
  },

  getPatient(id: string): Promise<Patient> {
    return request<Patient>(`/patients/${encodeURIComponent(id)}`);
  },

  createPatient(payload: PatientFormPayload): Promise<Patient> {
    return request<Patient>('/patients', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updatePatient(id: string, payload: PatientFormPayload): Promise<Patient> {
    return request<Patient>(`/patients/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deletePatient(id: string): Promise<void> {
    return request<void>(`/patients/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  listNotes(patientId: string): Promise<ClinicalNote[]> {
    return request<ClinicalNote[]>(`/patients/${encodeURIComponent(patientId)}/notes`);
  },

  addNote(patientId: string, payload: NoteCreatePayload): Promise<ClinicalNote> {
    return request<ClinicalNote>(`/patients/${encodeURIComponent(patientId)}/notes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteNote(patientId: string, noteId: string): Promise<void> {
    return request<void>(
      `/patients/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}`,
      { method: 'DELETE' },
    );
  },

  getSummary(patientId: string, model?: string, refresh = false): Promise<PatientSummary> {
    const params = new URLSearchParams();
    if (model) params.set('model', model);
    // refresh=true makes the server regenerate instead of returning its cached copy.
    if (refresh) params.set('refresh', 'true');
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<PatientSummary>(`/patients/${encodeURIComponent(patientId)}/summary${qs}`);
  },

  assistNote(
    patientId: string,
    rawNote: string,
    category: NoteCategory,
  ): Promise<NoteAssistResponse> {
    return request<NoteAssistResponse>(`/patients/${encodeURIComponent(patientId)}/notes/assist`, {
      method: 'POST',
      body: JSON.stringify({ raw_note: rawNote, category }),
    });
  },

  listAgentTasks(params?: { patient_id?: string; status?: string }): Promise<AgentTask[]> {
    const search = new URLSearchParams();
    if (params?.patient_id) search.set('patient_id', params.patient_id);
    if (params?.status) search.set('status', params.status);
    const qs = search.toString();
    return request<AgentTask[]>(`/agents/tasks${qs ? `?${qs}` : ''}`);
  },

  enqueueAgentTask(payload: AgentTaskCreatePayload): Promise<AgentTask> {
    return request<AgentTask>('/agents/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  approveAgentTask(
    taskId: string,
    codes: { icd10_codes?: string[]; cpt_codes?: string[] } = {},
  ): Promise<AgentTask> {
    return request<AgentTask>(`/agents/tasks/${encodeURIComponent(taskId)}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        icd10_codes: codes.icd10_codes ?? [],
        cpt_codes: codes.cpt_codes ?? [],
      }),
    });
  },

  getPatientFhir(patientId: string): Promise<Record<string, unknown>> {
    return request<Record<string, unknown>>(`/patients/${encodeURIComponent(patientId)}/fhir`);
  },

  getSystemTelemetry(): Promise<SystemTelemetry> {
    return request<SystemTelemetry>('/system/telemetry');
  },

  getAgentTaskEdi(taskId: string): Promise<{
    transaction_set: string;
    version: string;
    control_number: string;
    edi_text: string;
  }> {
    return request(`/agents/tasks/${encodeURIComponent(taskId)}/edi`);
  },

  async parseIntakeDocument(payload: { text?: string; file?: File | null }): Promise<{
    patient_name: string | null;
    mrn: string | null;
    payer_name: string;
    procedure_or_service: string;
    workflow_type: 'prior_auth' | 'referral' | 'eligibility' | 'chart_audit';
    icd10_hints: string[];
    cpt_hints: string[];
    clinical_context: string;
    source: string;
    model: string;
  }> {
    const form = new FormData();
    if (payload.text) form.append('text', payload.text);
    if (payload.file) form.append('file', payload.file);
    const res = await fetch(`${API_BASE}/agents/intake/parse`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      throw new ApiError(`Intake parsing failed (${res.status}).`, res.status);
    }
    return res.json();
  },

  getEvalScorecard(): Promise<{
    generated_at?: string;
    mode?: string;
    total_cases: number;
    escalation_accuracy: number;
    coding_accuracy: number;
    faithfulness_score: number;
    passed_all?: boolean;
    cases: {
      id: string;
      name: string;
      escalation_pass: boolean;
      coding_pass: boolean;
      faithfulness_pass: boolean;
      rule_score: number;
    }[];
  }> {
    return request('/system/evals');
  },

  listLlmModels(): Promise<
    {
      id: string;
      provider: string;
      model: string;
      label: string;
      available: boolean;
    }[]
  > {
    return request('/llm/models');
  },

  compareLlmModels(payload: {
    patient_id: string;
    task_type: 'clinical_summary' | 'prior_auth' | 'safety_audit';
    model_a: string;
    model_b: string;
    payer_name?: string;
    procedure_or_service?: string;
  }): Promise<{
    patient_id: string;
    patient_name: string;
    patient_mrn: string;
    task_type: string;
    compared_at: string;
    model_a: {
      requested_model: string;
      provider: string;
      model: string;
      source: string;
      error?: string | null;
      latency_ms: number;
      word_count: number;
      groundedness_score: number;
      specificity_score?: number;
      rubric_checks?: Record<string, boolean>;
      output: string | null;
    };
    model_b: {
      requested_model: string;
      provider: string;
      model: string;
      source: string;
      error?: string | null;
      latency_ms: number;
      word_count: number;
      groundedness_score: number;
      specificity_score?: number;
      rubric_checks?: Record<string, boolean>;
      output: string | null;
    };
  }> {
    return request('/llm/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
