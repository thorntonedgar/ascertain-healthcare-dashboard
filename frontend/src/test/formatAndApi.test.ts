import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError, api, describeError } from '../lib/api';
import {
  formatCategoryLabel,
  formatDate,
  formatDateTime,
  formatStatusLabel,
  getStatusBadgeClasses,
} from '../lib/format';

describe('format utilities', () => {
  it('formats dates and handles empty or invalid inputs', () => {
    expect(formatDate(null)).toBe('No visit recorded');
    expect(formatDate('not-a-date')).toBe('not-a-date');
    expect(formatDate('2026-06-15T12:00:00Z')).toContain('2026');
    // Date-only values (DOB) are calendar dates, not UTC midnight: no off-by-one day.
    expect(formatDate('1964-07-27')).toBe('Jul 27, 1964');

    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime('invalid')).toBe('invalid');
    expect(formatDateTime('2026-06-15T14:30:00Z')).toContain('2026');
  });

  it('formats statuses, categories, and badge classes', () => {
    expect(formatStatusLabel('active')).toBe('Active');
    expect(formatStatusLabel('follow_up')).toBe('Follow-up');
    expect(formatStatusLabel('critical')).toBe('Critical');
    expect(formatStatusLabel('inactive')).toBe('Inactive');
    expect(formatStatusLabel('custom')).toBe('custom');

    expect(formatCategoryLabel('progress')).toBe('Progress');
    expect(formatCategoryLabel('consultation')).toBe('Consultation');
    expect(formatCategoryLabel('lab')).toBe('Lab Result');
    expect(formatCategoryLabel('medication')).toBe('Medication');
    expect(formatCategoryLabel('discharge')).toBe('Discharge');
    expect(formatCategoryLabel('other')).toBe('other');

    expect(getStatusBadgeClasses('active')).toContain('emerald');
    expect(getStatusBadgeClasses('critical')).toContain('rose');
    expect(getStatusBadgeClasses('follow_up')).toContain('amber');
    expect(getStatusBadgeClasses('inactive')).toContain('slate');
  });
});

describe('api client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds query strings and parses JSON responses', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(
          JSON.stringify({ items: [], total: 0, page: 1, page_size: 20, total_pages: 1 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const res = await api.listPatients({
      page: 2,
      page_size: 20,
      q: 'Elena',
      status: 'active',
      blood_type: 'O+',
      sort_by: 'name',
      sort_dir: 'asc',
    });
    expect(res.total).toBe(0);
    expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining('q=Elena'), expect.any(Object));
  });

  it('handles 204 No Content on delete', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    await expect(api.deletePatient('p-1')).resolves.toBeUndefined();
    await expect(api.deleteNote('p-1', 'n-1')).resolves.toBeUndefined();
  });

  it('throws ApiError with structured details on HTTP failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'validation_error',
            message: 'Validation failed',
            details: [{ field: 'email', message: 'Invalid email' }],
          },
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(api.getPatient('bad')).rejects.toMatchObject({
      name: 'ApiError',
      status: 422,
      code: 'validation_error',
      details: [{ field: 'email', message: 'Invalid email' }],
    });
  });

  it('throws network_error ApiError when fetch rejects', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(api.getStats()).rejects.toBeInstanceOf(ApiError);
    await expect(api.getStats()).rejects.toMatchObject({ code: 'network_error', status: 0 });
  });

  it('calls create, update, notes, summary, and assist endpoints', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );

    const formPayload = {
      first_name: 'A',
      last_name: 'B',
      date_of_birth: '1990-01-01',
      email: 'a@b.com',
      phone: '555-1234',
      address: '123 Main',
      blood_type: 'O+' as const,
      status: 'active' as const,
      allergies: [],
      conditions: [],
    };
    await api.createPatient(formPayload);
    await api.updatePatient('p-1', formPayload);
    await api.listNotes('p-1');
    await api.addNote('p-1', { content: 'Note', category: 'progress' });
    await api.getSummary('p-1');
    await api.assistNote('p-1', 'Draft text', 'progress');
    await api.listAgentTasks({ patient_id: 'p-1', status: 'completed' });
    await api.enqueueAgentTask({
      patient_id: 'p-1',
      workflow_type: 'prior_auth',
      payer_name: 'Aetna',
      procedure_or_service: 'MRI',
    });
    await api.approveAgentTask('t-1');
    await api.getPatientFhir('p-1');
    await api.getSystemTelemetry();
    expect(fetchSpy).toHaveBeenCalledTimes(11);
  });
});

describe('describeError', () => {
  it('prefers validation details over the generic message', () => {
    const err = new ApiError('Request validation failed.', 422, 'validation_error', [
      { field: 'icd10_codes', message: "Value error, 'X1' is not a valid ICD-10-CM code." },
    ]);
    expect(describeError(err, 'fallback')).toBe("'X1' is not a valid ICD-10-CM code.");
    expect(describeError(new Error('boom'), 'fallback')).toBe('boom');
    expect(describeError('nope', 'fallback')).toBe('fallback');
  });
});
