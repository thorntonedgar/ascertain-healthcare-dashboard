import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Save, X } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiError } from '../lib/api';
import type { BloodType, Patient, PatientFormPayload, PatientStatus } from '../types/patient';
import { ErrorBanner } from './ErrorBanner';

const BLOOD_TYPES: BloodType[] = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'Unknown'];
const STATUSES: { value: PatientStatus; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'follow_up', label: 'Follow-up' },
  { value: 'critical', label: 'Critical' },
  { value: 'inactive', label: 'Inactive' },
];

const patientSchema = z.object({
  mrn: z.string().max(32, 'MRN must be at most 32 characters').optional().or(z.literal('')),
  first_name: z.string().trim().min(1, 'First name is required').max(100),
  last_name: z.string().trim().min(1, 'Last name is required').max(100),
  date_of_birth: z
    .string()
    .min(1, 'Date of birth is required')
    .refine((val) => {
      const parsed = new Date(val);
      return (
        !Number.isNaN(parsed.getTime()) && parsed <= new Date() && parsed.getFullYear() >= 1900
      );
    }, 'Enter a valid past date of birth after 1900'),
  email: z.string().trim().email('Enter a valid email address'),
  phone: z.string().trim().min(7, 'Phone number must be at least 7 characters').max(40),
  address: z.string().trim().min(3, 'Street address is required').max(500),
  blood_type: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown']),
  status: z.enum(['active', 'follow_up', 'critical', 'inactive']),
});

type PatientFormValues = z.infer<typeof patientSchema>;

interface PatientFormProps {
  initialData?: Patient;
  isSubmitting: boolean;
  onSubmit: (payload: PatientFormPayload) => Promise<void>;
  onCancel: () => void;
}

export function PatientForm({ initialData, isSubmitting, onSubmit, onCancel }: PatientFormProps) {
  const [allergies, setAllergies] = useState<string[]>(initialData?.allergies ?? []);
  const [conditions, setConditions] = useState<string[]>(initialData?.conditions ?? []);
  const [allergyInput, setAllergyInput] = useState('');
  const [conditionInput, setConditionInput] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PatientFormValues>({
    resolver: zodResolver(patientSchema),
    defaultValues: {
      mrn: initialData?.mrn ?? '',
      first_name: initialData?.first_name ?? '',
      last_name: initialData?.last_name ?? '',
      date_of_birth: initialData?.date_of_birth ?? '',
      email: initialData?.email ?? '',
      phone: initialData?.phone ?? '',
      address: initialData?.address ?? '',
      blood_type: initialData?.blood_type ?? 'Unknown',
      status: initialData?.status ?? 'active',
    },
  });

  const addTag = (
    raw: string,
    list: string[],
    setter: (next: string[]) => void,
    clearInput: () => void,
  ) => {
    const cleaned = raw.trim();
    if (!cleaned) return;
    if (!list.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
      setter([...list, cleaned]);
    }
    clearInput();
  };

  const handleTagKeyDown = (
    e: KeyboardEvent<HTMLInputElement>,
    raw: string,
    list: string[],
    setter: (next: string[]) => void,
    clearInput: () => void,
  ) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addTag(raw, list, setter, clearInput);
    }
  };

  const handleFormSubmit = async (values: PatientFormValues) => {
    setServerError(null);
    const payload: PatientFormPayload = {
      first_name: values.first_name,
      last_name: values.last_name,
      date_of_birth: values.date_of_birth,
      email: values.email,
      phone: values.phone,
      address: values.address,
      blood_type: values.blood_type,
      status: values.status,
      allergies,
      conditions,
      ...(values.mrn?.trim() ? { mrn: values.mrn.trim() } : {}),
      ...(initialData ? { version: initialData.version, last_visit: initialData.last_visit } : {}),
    };

    try {
      await onSubmit(payload);
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.message);
        for (const detail of err.details) {
          if (detail.field in values) {
            setError(detail.field as keyof PatientFormValues, {
              type: 'server',
              message: detail.message,
            });
          }
        }
      } else {
        setServerError(err instanceof Error ? err.message : 'An unexpected error occurred.');
      }
    }
  };

  const inputBase =
    'mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-teal-600 dark:focus:border-teal-400';

  return (
    <form onSubmit={(e) => void handleSubmit(handleFormSubmit)(e)} noValidate className="space-y-6">
      {serverError && <ErrorBanner title="Could not save patient" message={serverError} />}

      {/* Personal Information */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
        <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
          Personal Information
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="first_name"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              First Name *
            </label>
            <input id="first_name" {...register('first_name')} className={inputBase} />
            {errors.first_name && (
              <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                {errors.first_name.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="last_name"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Last Name *
            </label>
            <input id="last_name" {...register('last_name')} className={inputBase} />
            {errors.last_name && (
              <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                {errors.last_name.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="date_of_birth"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Date of Birth *
            </label>
            <input
              id="date_of_birth"
              type="date"
              {...register('date_of_birth')}
              className={inputBase}
            />
            {errors.date_of_birth && (
              <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                {errors.date_of_birth.message}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="mrn" className="block text-xs font-medium text-[var(--ink-secondary)]">
              MRN (optional — auto-generated if blank)
            </label>
            <input
              id="mrn"
              {...register('mrn')}
              disabled={Boolean(initialData)}
              placeholder="MRN-10250"
              className={`${inputBase} font-mono disabled:opacity-60`}
            />
            {errors.mrn && (
              <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{errors.mrn.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="email"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Email Address *
            </label>
            <input id="email" type="email" {...register('email')} className={inputBase} />
            {errors.email && (
              <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                {errors.email.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="phone"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Phone Number *
            </label>
            <input
              id="phone"
              type="tel"
              placeholder="(617) 555-0192"
              {...register('phone')}
              className={inputBase}
            />
            {errors.phone && (
              <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                {errors.phone.message}
              </p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="address"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Residential Address *
            </label>
            <input
              id="address"
              placeholder="42 Beacon St, Boston, MA 02108"
              {...register('address')}
              className={inputBase}
            />
            {errors.address && (
              <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                {errors.address.message}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Medical Information */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
        <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
          Medical Information
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="blood_type"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Blood Type
            </label>
            <select id="blood_type" {...register('blood_type')} className={inputBase}>
              {BLOOD_TYPES.map((bt) => (
                <option key={bt} value={bt}>
                  {bt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="status"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Care Status
            </label>
            <select id="status" {...register('status')} className={inputBase}>
              {STATUSES.map((st) => (
                <option key={st.value} value={st.value}>
                  {st.label}
                </option>
              ))}
            </select>
          </div>

          {/* Conditions */}
          <div>
            <label
              htmlFor="condition-input"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Active Conditions
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="condition-input"
                type="text"
                value={conditionInput}
                onChange={(e) => setConditionInput(e.target.value)}
                onKeyDown={(e) =>
                  handleTagKeyDown(e, conditionInput, conditions, setConditions, () =>
                    setConditionInput(''),
                  )
                }
                placeholder="e.g., Essential Hypertension"
                className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
              />
              <button
                type="button"
                onClick={() =>
                  addTag(conditionInput, conditions, setConditions, () => setConditionInput(''))
                }
                aria-label="Add condition"
                className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {conditions.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)]"
                >
                  {item}
                  <button
                    type="button"
                    onClick={() => setConditions(conditions.filter((c) => c !== item))}
                    aria-label={`Remove ${item}`}
                    className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Allergies */}
          <div>
            <label
              htmlFor="allergy-input"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Allergies
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="allergy-input"
                type="text"
                value={allergyInput}
                onChange={(e) => setAllergyInput(e.target.value)}
                onKeyDown={(e) =>
                  handleTagKeyDown(e, allergyInput, allergies, setAllergies, () =>
                    setAllergyInput(''),
                  )
                }
                placeholder="e.g., Penicillin"
                className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--ink-primary)]"
              />
              <button
                type="button"
                onClick={() =>
                  addTag(allergyInput, allergies, setAllergies, () => setAllergyInput(''))
                }
                aria-label="Add allergy"
                className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {allergies.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                >
                  {item}
                  <button
                    type="button"
                    onClick={() => setAllergies(allergies.filter((a) => a !== item))}
                    aria-label={`Remove ${item}`}
                    className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Form Actions */}
      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-[var(--border-subtle)] px-4 py-2 text-sm font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
        >
          <Save className="h-4 w-4" />
          {isSubmitting ? 'Saving...' : initialData ? 'Save Changes' : 'Register Patient'}
        </button>
      </div>
    </form>
  );
}
