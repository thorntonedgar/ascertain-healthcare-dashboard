import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Save, X } from 'lucide-react';
import type * as React from 'react';
import { type KeyboardEvent, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiError } from '../lib/api';
import type { BloodType, Patient, PatientFormPayload, PatientStatus } from '../types/patient';
import { ErrorBanner } from './ErrorBanner';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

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
  /** Fetches the current saved record; used to recover from an edit conflict (409). */
  onReloadLatest?: () => Promise<Patient | undefined>;
}

const CONFLICT_FIELDS: { key: keyof Patient; label: string }[] = [
  { key: 'first_name', label: 'First name' },
  { key: 'last_name', label: 'Last name' },
  { key: 'date_of_birth', label: 'Date of birth' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'address', label: 'Address' },
  { key: 'blood_type', label: 'Blood type' },
  { key: 'status', label: 'Care status' },
  { key: 'allergies', label: 'Allergies' },
  { key: 'conditions', label: 'Conditions' },
];

function describeChanges(before: Patient, after: Patient): string[] {
  const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') || 'none' : String(v ?? '—'));
  return CONFLICT_FIELDS.filter(({ key }) => show(before[key]) !== show(after[key])).map(
    ({ key, label }) => `${label}: ${show(before[key])} → ${show(after[key])}`,
  );
}

export function PatientForm({
  initialData,
  isSubmitting,
  onSubmit,
  onCancel,
  onReloadLatest,
}: PatientFormProps) {
  // The saved version these edits are based on. It only moves when the user loads the
  // latest version on purpose, so a background refetch can never silently turn a
  // stale edit into an overwrite.
  const [baseline, setBaseline] = useState<Patient | undefined>(initialData);
  const [conflict, setConflict] = useState<{ loaded: boolean; changes: string[] } | null>(null);
  const [reloading, setReloading] = useState(false);
  const [allergies, setAllergies] = useState<string[]>(initialData?.allergies ?? []);
  const [conditions, setConditions] = useState<string[]>(initialData?.conditions ?? []);
  const [allergyInput, setAllergyInput] = useState('');
  const [conditionInput, setConditionInput] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    control,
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
      // last_visit is not sent: the server derives it from visit notes.
      ...(baseline ? { version: baseline.version } : {}),
    };

    try {
      await onSubmit(payload);
      setConflict(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'conflict' && baseline) {
        setConflict({ loaded: false, changes: [] });
        return;
      }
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

  const textField = (
    name: Exclude<keyof PatientFormValues, 'blood_type' | 'status'>,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => {
    const error = errors[name]?.message;
    return (
      <Field id={name} label={label} error={error}>
        <Input id={name} aria-invalid={Boolean(error)} {...props} {...register(name)} />
      </Field>
    );
  };

  const handleReloadLatest = async () => {
    if (!onReloadLatest || !baseline) return;
    setReloading(true);
    try {
      const latest = await onReloadLatest();
      if (latest) {
        setConflict({ loaded: true, changes: describeChanges(baseline, latest) });
        setBaseline(latest);
      }
    } finally {
      setReloading(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(handleFormSubmit)(e)} noValidate className="space-y-6">
      {serverError && <ErrorBanner title="Could not save patient" message={serverError} />}
      {conflict && (
        <div
          role="alert"
          className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
        >
          {!conflict.loaded ? (
            <>
              <p className="font-semibold">
                Someone else saved this patient while you were editing.
              </p>
              <p>Your changes are still in the form. Load their version to see what changed.</p>
              {onReloadLatest && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleReloadLatest()}
                  disabled={reloading}
                >
                  {reloading ? 'Loading...' : 'Load latest version'}
                </Button>
              )}
            </>
          ) : (
            <>
              <p className="font-semibold">
                Latest version loaded. Your edits are still in the form.
              </p>
              {conflict.changes.length > 0 ? (
                <>
                  <p>They changed:</p>
                  <ul className="list-disc pl-5">
                    {conflict.changes.map((change) => (
                      <li key={change}>{change}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p>None of the fields shown here changed.</p>
              )}
              <p>Check the form, then save again to apply your version.</p>
            </>
          )}
        </div>
      )}

      {/* Personal Information */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
        <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
          Personal Information
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {textField('first_name', 'First Name *')}
          {textField('last_name', 'Last Name *')}
          {textField('date_of_birth', 'Date of Birth *', { type: 'date' })}
          {textField('mrn', 'MRN (optional — auto-generated if blank)', {
            disabled: Boolean(initialData),
            placeholder: 'MRN-10250',
            className: 'font-mono',
          })}
          {textField('email', 'Email Address *', { type: 'email' })}
          {textField('phone', 'Phone Number *', { type: 'tel', placeholder: '(617) 555-0192' })}
          <div className="sm:col-span-2">
            {textField('address', 'Residential Address *', {
              placeholder: '42 Beacon St, Boston, MA 02108',
            })}
          </div>
        </div>
      </section>

      {/* Medical Information */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
        <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
          Medical Information
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field id="blood_type" label="Blood Type">
            <Controller
              control={control}
              name="blood_type"
              render={({ field }) => (
                <Select
                  items={BLOOD_TYPES.map((bt) => ({ value: bt, label: bt }))}
                  value={field.value}
                  onValueChange={(v) => v && field.onChange(v)}
                >
                  <SelectTrigger id="blood_type" className="w-full" onBlur={field.onBlur}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BLOOD_TYPES.map((bt) => (
                      <SelectItem key={bt} value={bt}>
                        {bt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>

          <Field id="status" label="Care Status">
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <Select
                  items={STATUSES}
                  value={field.value}
                  onValueChange={(v) => v && field.onChange(v)}
                >
                  <SelectTrigger id="status" className="w-full" onBlur={field.onBlur}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((st) => (
                      <SelectItem key={st.value} value={st.value}>
                        {st.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>

          <TagField
            id="condition-input"
            label="Active Conditions"
            placeholder="e.g., Essential Hypertension"
            addLabel="Add condition"
            value={conditionInput}
            onValueChange={setConditionInput}
            onKeyDown={(e) =>
              handleTagKeyDown(e, conditionInput, conditions, setConditions, () =>
                setConditionInput(''),
              )
            }
            onAdd={() =>
              addTag(conditionInput, conditions, setConditions, () => setConditionInput(''))
            }
            tags={conditions}
            onRemove={(item) => setConditions(conditions.filter((c) => c !== item))}
            tagClassName="bg-[var(--surface-subtle)] text-[var(--ink-primary)]"
          />

          <TagField
            id="allergy-input"
            label="Allergies"
            placeholder="e.g., Penicillin"
            addLabel="Add allergy"
            value={allergyInput}
            onValueChange={setAllergyInput}
            onKeyDown={(e) =>
              handleTagKeyDown(e, allergyInput, allergies, setAllergies, () => setAllergyInput(''))
            }
            onAdd={() => addTag(allergyInput, allergies, setAllergies, () => setAllergyInput(''))}
            tags={allergies}
            onRemove={(item) => setAllergies(allergies.filter((a) => a !== item))}
            tagClassName="bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
          />
        </div>
      </section>

      {/* Form Actions */}
      <div className="flex items-center justify-end gap-3">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          <Save />
          {isSubmitting ? 'Saving...' : initialData ? 'Save Changes' : 'Register Patient'}
        </Button>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-[var(--ink-secondary)]">
        {label}
      </Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function TagField({
  id,
  label,
  placeholder,
  addLabel,
  value,
  onValueChange,
  onKeyDown,
  onAdd,
  tags,
  onRemove,
  tagClassName,
}: {
  id: string;
  label: string;
  placeholder: string;
  addLabel: string;
  value: string;
  onValueChange: (next: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  onAdd: () => void;
  tags: string[];
  onRemove: (item: string) => void;
  tagClassName: string;
}) {
  return (
    <Field id={id} label={label}>
      <div className="flex gap-2">
        <Input
          id={id}
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
        />
        <Button type="button" variant="outline" size="icon" onClick={onAdd} aria-label={addLabel}>
          <Plus />
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5 pt-1">
        {tags.map((item) => (
          <span
            key={item}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${tagClassName}`}
          >
            {item}
            <button
              type="button"
              onClick={() => onRemove(item)}
              aria-label={`Remove ${item}`}
              className="opacity-70 hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
    </Field>
  );
}
