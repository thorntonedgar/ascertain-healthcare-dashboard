import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '../App';
import { PatientForm } from '../components/PatientForm';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { ApiError, api } from '../lib/api';
import type {
  ClinicalNote,
  Patient,
  PatientListResponse,
  PatientStats,
  PatientSummary,
} from '../types/patient';

const samplePatient: Patient = {
  id: 'pat-1',
  mrn: 'MRN-10001',
  first_name: 'Elena',
  last_name: 'Vance',
  full_name: 'Elena Vance',
  date_of_birth: '1984-06-15',
  age: 42,
  email: 'elena.vance@example.org',
  phone: '(617) 555-0142',
  address: '42 Beacon St, Boston, MA 02108',
  blood_type: 'O+',
  status: 'critical',
  allergies: ['Penicillin'],
  conditions: ['Essential Hypertension'],
  last_visit: '2026-11-28T10:00:00Z',
  version: 1,
  note_count: 1,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-11-28T10:00:00Z',
};

const sampleNote: ClinicalNote = {
  id: 'note-1',
  patient_id: 'pat-1',
  author: 'Dr. Sarah Chen, MD',
  category: 'progress',
  content: 'Patient responding well to antihypertensive regimen.',
  note_timestamp: '2026-11-28T10:00:00Z',
  is_encounter: true,
  created_at: '2026-11-28T10:00:00Z',
};

const sampleSummary: PatientSummary = {
  patient_id: 'pat-1',
  mrn: 'MRN-10001',
  patient_name: 'Elena Vance',
  age: 42,
  blood_type: 'O+',
  status: 'critical',
  conditions: ['Essential Hypertension'],
  allergies: ['Penicillin'],
  risk_flags: ['Critical care status — requires immediate clinician review'],
  narrative: 'Elena Vance (MRN-10001) is a 42-year-old patient with blood type O+.',
  note_count: 1,
  last_visit: '2026-11-28T10:00:00Z',
  source: 'deterministic',
  model: 'clinical-synthesizer-v1',
  generated_at: '2026-12-01T10:00:00Z',
};

const sampleStats: PatientStats = {
  total_patients: 120,
  active_count: 68,
  critical_count: 12,
  follow_up_count: 26,
  inactive_count: 14,
  total_notes: 310,
  average_age: 51.4,
  status_breakdown: [
    { status: 'active', count: 68 },
    { status: 'follow_up', count: 26 },
    { status: 'critical', count: 12 },
    { status: 'inactive', count: 14 },
  ],
  blood_type_breakdown: [{ blood_type: 'O+', count: 40 }],
  attention_patients: [samplePatient],
};

const sampleList: PatientListResponse = {
  items: [samplePatient],
  total: 1,
  page: 1,
  page_size: 250,
  total_pages: 1,
};

function renderWithProviders(ui: ReactNode, initialEntries: string[] = ['/']) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('Ascertain Health UI workflows', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.spyOn(api, 'getStats').mockResolvedValue(sampleStats);
    vi.spyOn(api, 'listPatients').mockResolvedValue(sampleList);
    vi.spyOn(api, 'getPatient').mockResolvedValue(samplePatient);
    vi.spyOn(api, 'listNotes').mockResolvedValue([sampleNote]);
    vi.spyOn(api, 'getSummary').mockResolvedValue(sampleSummary);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders dashboard overview, attention queue, and toggles dark theme', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AppRoutes />, ['/']);

    expect(await screen.findByRole('heading', { name: 'Clinical Overview' })).toBeInTheDocument();
    expect(await screen.findByText('120')).toBeInTheDocument();
    expect(await screen.findByText('Elena Vance')).toBeInTheDocument();

    const themeBtn = screen.getByRole('button', { name: /switch to dark theme/i });
    await user.click(themeBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('renders patient roster, switches to paginated mode, filters and sorts', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AppRoutes />, ['/patients']);

    expect(await screen.findByRole('heading', { name: 'Patient Roster' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /paginated/i }));
    expect(await screen.findByText('Elena Vance')).toBeInTheDocument();

    const searchInput = screen.getByLabelText(/filter patient roster/i);
    await user.type(searchInput, 'Elena');
    await waitFor(() => {
      expect(api.listPatients).toHaveBeenCalledWith(expect.objectContaining({ q: 'Elena' }));
    });

    await user.click(screen.getByRole('button', { name: /patient/i }));
    // shadcn/Base UI select: open the trigger, then pick the option by role.
    await user.click(screen.getByRole('combobox', { name: /filter by status/i }));
    await user.click(await screen.findByRole('option', { name: 'Critical' }));
    await waitFor(() => {
      expect(api.listPatients).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'critical' }),
      );
    });
    await user.click(screen.getByRole('button', { name: /reset filters/i }));
  });

  it('sends no encounter time, so no visit, when the clinician clears the field', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'addNote').mockResolvedValue({
      ...sampleNote,
      id: 'note-3',
      is_encounter: false,
    });

    renderWithProviders(<AppRoutes />, ['/patients/pat-1']);
    const time = await screen.findByLabelText(/encounter time/i);
    expect(time).not.toHaveValue('');
    expect(screen.getByText(/counts as a visit/i)).toBeInTheDocument();
    // The note already on file is a visit and is tagged as one.
    expect(await screen.findByText('Visit')).toBeInTheDocument();

    await user.clear(time);
    expect(screen.getByText(/won't change the last visit/i)).toBeInTheDocument();
    await user.type(
      screen.getByLabelText(/clinical observation/i),
      'Called to review lab results.',
    );
    await user.click(screen.getByRole('button', { name: /^add note$/i }));
    await waitFor(() => {
      expect(api.addNote).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.addNote).mock.calls[0]?.[1].timestamp).toBeUndefined();
  });

  it('displays patient chart, summary, adds SOAP-assisted note, and deletes note', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'assistNote').mockResolvedValue({
      structured_note: 'S (Subjective): Mild dizziness.\nO (Objective): BP 118/74.',
      source: 'deterministic',
      model: 'clinical-soap-formatter-v1',
    });
    vi.spyOn(api, 'addNote').mockResolvedValue({
      ...sampleNote,
      id: 'note-2',
      content: 'S (Subjective): Mild dizziness.\nO (Objective): BP 118/74.',
    });
    vi.spyOn(api, 'deleteNote').mockResolvedValue(undefined);

    renderWithProviders(<AppRoutes />, ['/patients/pat-1']);

    expect(await screen.findByRole('heading', { name: 'Elena Vance' })).toBeInTheDocument();
    expect(await screen.findByTestId('summary-narrative')).toHaveTextContent('42-year-old patient');
    expect(await screen.findByText(/responding well/i)).toBeInTheDocument();

    const textarea = screen.getByLabelText(/clinical observation/i);
    await user.type(textarea, 'Mild dizziness noted in morning');
    await user.click(screen.getByRole('button', { name: /structure as soap/i }));

    await waitFor(() => {
      expect(textarea).toHaveValue('S (Subjective): Mild dizziness.\nO (Objective): BP 118/74.');
    });

    await user.click(screen.getByRole('button', { name: /^add note$/i }));
    await waitFor(() => {
      expect(api.addNote).toHaveBeenCalledTimes(1);
    });
    // Encounter time is prefilled, so by default the note records a visit at save time.
    const sent = vi.mocked(api.addNote).mock.calls[0]?.[1];
    expect(sent?.timestamp).toEqual(expect.any(String));
    expect(Date.now() - new Date(sent?.timestamp as string).getTime()).toBeLessThan(60_000);

    // Deleting a note now asks first; nothing is sent until the user confirms.
    await user.click(screen.getByRole('button', { name: /^delete .* note from /i }));
    expect(api.deleteNote).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete note' }));
    await waitFor(() => {
      expect(api.deleteNote).toHaveBeenCalledWith('pat-1', 'note-1');
    });
  });

  it('validates patient form client-side and surfaces server errors', async () => {
    const user = userEvent.setup();
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError('Email already exists', 422, 'validation_error', [
          { field: 'email', message: 'Email is invalid' },
        ]),
      )
      .mockResolvedValueOnce(undefined);
    const onCancel = vi.fn();

    renderWithProviders(
      <PatientForm isSubmitting={false} onSubmit={onSubmit} onCancel={onCancel} />,
    );

    // Submit empty -> client-side validation messages
    await user.click(screen.getByRole('button', { name: /register patient/i }));
    expect(await screen.findByText('First name is required')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    // Fill valid values + tags
    await user.type(screen.getByLabelText(/first name/i), 'Noah');
    await user.type(screen.getByLabelText(/last name/i), 'Brooks');
    await user.type(screen.getByLabelText(/date of birth/i), '1991-04-12');
    await user.type(screen.getByLabelText(/email address/i), 'noah@example.org');
    await user.type(screen.getByLabelText(/phone number/i), '555-010-2020');
    await user.type(screen.getByLabelText(/residential address/i), '12 Oak St, Austin, TX');
    await user.type(screen.getByLabelText(/active conditions/i), 'Asthma{Enter}');
    await user.type(screen.getByLabelText(/allergies/i), 'Latex{Enter}');
    await user.click(screen.getByLabelText(/care status/i));
    await user.click(await screen.findByRole('option', { name: 'Critical' }));
    await user.click(screen.getByLabelText(/blood type/i));
    await user.click(await screen.findByRole('option', { name: 'AB-' }));

    // First submit triggers mocked server error
    await user.click(screen.getByRole('button', { name: /register patient/i }));
    expect(await screen.findByText('Email already exists')).toBeInTheDocument();

    // Second submit succeeds
    await user.click(screen.getByRole('button', { name: /register patient/i }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(2);
    });
    expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'critical', blood_type: 'AB-', allergies: ['Latex'] }),
    );
  });

  it('header search filters the roster even when the roster is already open', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AppRoutes />, ['/patients']);
    const rosterBox = await screen.findByLabelText(/filter patient roster/i);
    expect(rosterBox).toHaveValue('');

    await user.type(screen.getByLabelText(/global patient search/i), 'Vance{Enter}');
    await waitFor(() => expect(rosterBox).toHaveValue('Vance'));
    await waitFor(() => {
      expect(api.listPatients).toHaveBeenCalledWith(expect.objectContaining({ q: 'Vance' }));
    });
  });

  it("recovers from an edit conflict without losing the user's changes", async () => {
    const user = userEvent.setup();
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('modified by someone else', 409, 'conflict'))
      .mockResolvedValueOnce(undefined);
    const base: Patient = { ...samplePatient, status: 'active', version: 1 };
    const latest: Patient = { ...base, status: 'critical', version: 2 };
    const onReloadLatest = vi.fn().mockResolvedValue(latest);

    renderWithProviders(
      <PatientForm
        initialData={base}
        isSubmitting={false}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
        onReloadLatest={onReloadLatest}
      />,
    );

    const phone = screen.getByLabelText(/phone number/i);
    await user.clear(phone);
    await user.type(phone, '617-555-9999');
    await user.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText(/someone else saved this patient/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /load latest version/i }));
    expect(await screen.findByText(/care status: active → critical/i)).toBeInTheDocument();
    expect(phone).toHaveValue('617-555-9999');

    await user.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({ version: 2, phone: '617-555-9999' }),
    );
  });

  it('renders 404 page for unknown routes', async () => {
    renderWithProviders(<AppRoutes />, ['/does-not-exist']);
    expect(await screen.findByRole('heading', { name: /page not found/i })).toBeInTheDocument();
  });

  it('creates and edits patients through PatientFormPage and deletes from detail page', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'createPatient').mockResolvedValue(samplePatient);
    vi.spyOn(api, 'updatePatient').mockResolvedValue({ ...samplePatient, first_name: 'Eleanor' });
    vi.spyOn(api, 'deletePatient').mockResolvedValue(undefined);

    // New patient route
    renderWithProviders(<AppRoutes />, ['/patients/new']);
    expect(
      await screen.findByRole('heading', { name: /register new patient/i }),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText(/first name/i), 'Elena');
    await user.type(screen.getByLabelText(/last name/i), 'Vance');
    await user.type(screen.getByLabelText(/date of birth/i), '1984-06-15');
    await user.type(screen.getByLabelText(/email address/i), 'elena@example.org');
    await user.type(screen.getByLabelText(/phone number/i), '617-555-0142');
    await user.type(screen.getByLabelText(/residential address/i), '42 Beacon St, Boston');
    await user.click(screen.getByRole('button', { name: /register patient/i }));
    await waitFor(() => expect(api.createPatient).toHaveBeenCalledTimes(1));

    // Delete from detail page with inline confirmation
    expect(await screen.findByRole('heading', { name: 'Elena Vance' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^delete$/i }));
    await user.click(screen.getByRole('button', { name: /yes, delete/i }));
    await waitFor(() => expect(api.deletePatient).toHaveBeenCalledWith('pat-1'));
  });

  it('edits an existing patient and handles dashboard/detail error banners', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'updatePatient').mockResolvedValue(samplePatient);

    renderWithProviders(<AppRoutes />, ['/patients/pat-1/edit']);
    expect(await screen.findByRole('heading', { name: /edit elena vance/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(api.updatePatient).toHaveBeenCalledTimes(1));

    // Quick search in header
    const globalSearch = screen.getByLabelText(/global patient search/i);
    await user.type(globalSearch, 'MRN-10001{Enter}');
    expect(await screen.findByRole('heading', { name: 'Patient Roster' })).toBeInTheDocument();
  });

  it('renders AI Clinical Operations Queue and dispatches + approves escalated job', async () => {
    const user = userEvent.setup();
    const escalatedTask = {
      id: 'task-1',
      patient_id: 'pat-1',
      patient_name: 'Elena Vance',
      patient_mrn: 'MRN-10001',
      workflow_type: 'prior_auth' as const,
      payer_name: 'Aetna Commercial',
      procedure_or_service: 'MRI Brain with contrast',
      clinical_context: '',
      status: 'escalated' as const,
      confidence_score: 0.72,
      icd10_codes: ['I10 — Essential hypertension'],
      cpt_codes: ['70553 — MRI with contrast'],
      guardrail_flags: ['Critical acuity patient — requires clinician co-signature'],
      escalation_reason: 'Critical acuity patient',
      output_artifact: '1. Clinical Justification\nMedical necessity verified.',
      source: 'llm' as const,
      model: 'gemini-2.5-flash',
      queued_at: '2026-12-01T11:00:00Z',
      started_at: '2026-12-01T11:00:01Z',
      completed_at: '2026-12-01T11:00:03Z',
    };

    vi.spyOn(api, 'listAgentTasks').mockResolvedValue([escalatedTask]);
    vi.spyOn(api, 'enqueueAgentTask').mockResolvedValue(escalatedTask);
    vi.spyOn(api, 'approveAgentTask').mockResolvedValue({ ...escalatedTask, status: 'completed' });
    vi.spyOn(api, 'parseIntakeDocument').mockResolvedValue({
      patient_name: 'Elena Vance',
      mrn: 'MRN-10001',
      payer_name: 'BlueCross BlueShield',
      procedure_or_service: 'MRI Brain with contrast',
      workflow_type: 'prior_auth',
      icd10_hints: ['I10'],
      cpt_hints: ['70553'],
      clinical_context: 'Headaches',
      source: 'llm',
      model: 'gemini-2.5-flash',
    });
    vi.spyOn(api, 'getAgentTaskEdi').mockResolvedValue({
      transaction_set: 'X12 278',
      version: '005010X217',
      control_number: '123456789',
      edi_text: 'ISA*00*...~',
    });

    renderWithProviders(<AppRoutes />, ['/agents']);

    expect(
      await screen.findByRole('heading', { name: /ai clinical operations queue/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Escalated for Review/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /load sample referral fax/i }));
    await user.click(screen.getByRole('button', { name: /parse document/i }));
    await waitFor(() => expect(api.parseIntakeDocument).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: /enqueue agent job/i }));
    await waitFor(() => expect(api.enqueueAgentTask).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: /view x12 edi/i }));
    expect(await screen.findByText(/ISA\*00\*/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /approve & clear escalation/i }));
    await waitFor(() => expect(api.approveAgentTask).toHaveBeenCalledWith('task-1', undefined));
  });

  it('renders interactive System Design Architecture page with live telemetry', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'getEvalScorecard').mockResolvedValue({
      total_cases: 1,
      escalation_accuracy: 1,
      coding_accuracy: 1,
      faithfulness_score: 1,
      cases: [
        {
          id: 'eval-1',
          name: 'Contrast Allergy MRI',
          escalation_pass: true,
          coding_pass: true,
          faithfulness_pass: true,
          rule_score: 0.76,
        },
      ],
    });
    vi.spyOn(api, 'getSystemTelemetry').mockResolvedValue({
      api_status: 'ok',
      database_status: 'connected',
      redis_status: 'connected',
      redis_queue_depth: 0,
      llm_provider: 'gemini',
      llm_model: 'gemini-2.5-flash',
      llm_configured: true,
      total_patients: 120,
      total_notes: 286,
      agent_tasks_total: 2,
      agent_tasks_queued: 0,
      agent_tasks_escalated: 1,
      agent_tasks_completed: 1,
    });

    renderWithProviders(<AppRoutes />, ['/architecture']);

    expect(
      await screen.findByRole('heading', { name: /system design & live architecture/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText('gemini-2.5-flash')).toBeInTheDocument();

    await user.click(screen.getByText('Redis 8 Cache & Queue'));
    expect(screen.getByText(/Caching & Messaging Tier/i)).toBeInTheDocument();
  });

  it('renders How I Built This prompt log page', async () => {
    renderWithProviders(<AppRoutes />, ['/how-i-built-this']);
    expect(await screen.findByRole('heading', { name: 'How I Built This' })).toBeInTheDocument();
    expect(screen.getByText(/Prompt-by-Prompt Build Log/i)).toBeInTheDocument();
    expect(screen.getByText(/Real Defects Caught During Verification/i)).toBeInTheDocument();
  });

  it('renders Multi-Model Comparison Arena and runs head-to-head comparison', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'listLlmModels').mockResolvedValue([
      {
        id: 'gemini:gemini-2.5-flash',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        label: 'Gemini 2.5 Flash (Google)',
        available: true,
      },
      {
        id: 'anthropic:claude-sonnet-4-6',
        provider: 'anthropic',
        model: 'claude-sonnet-4-6',
        label: 'Claude Sonnet 4.6 (Anthropic)',
        available: true,
      },
    ]);
    vi.spyOn(api, 'compareLlmModels').mockResolvedValue({
      patient_id: 'pat-1',
      patient_name: 'Elena Vance',
      patient_mrn: 'MRN-10001',
      task_type: 'clinical_summary',
      compared_at: '2026-12-01T11:45:00Z',
      model_a: {
        requested_model: 'gemini:gemini-2.5-flash',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        source: 'llm',
        latency_ms: 420,
        word_count: 45,
        groundedness_score: 1.0,
        output: 'Gemini summary output.',
      },
      model_b: {
        requested_model: 'anthropic:claude-sonnet-4-6',
        provider: 'anthropic',
        model: 'claude-sonnet-4-6',
        source: 'llm',
        latency_ms: 680,
        word_count: 52,
        groundedness_score: 1.0,
        output: 'Claude summary output.',
      },
    });

    renderWithProviders(<AppRoutes />, ['/compare']);
    expect(
      await screen.findByRole('heading', { name: /multi-model comparison arena/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /contrast allergy safety audit/i }));
    await user.click(screen.getByRole('button', { name: /critical acuity prior auth/i }));
    await user.click(screen.getByRole('button', { name: /multi-condition chart synthesis/i }));
    await user.click(screen.getByRole('button', { name: /swap models/i }));
    await user.click(screen.getByRole('button', { name: /run side-by-side comparison/i }));
    expect(await screen.findByText('Gemini summary output.')).toBeInTheDocument();
    expect(screen.getByText('Claude summary output.')).toBeInTheDocument();
  });
});
