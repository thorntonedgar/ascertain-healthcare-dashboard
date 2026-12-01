import { FileText, Plus, Trash2, Wand2 } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { useToast } from '../context/ToastContext';
import { useAddNote, useAssistNote, useDeleteNote, usePatientNotes } from '../hooks/usePatients';
import { formatCategoryLabel, formatDateTime } from '../lib/format';
import type { NoteCategory } from '../types/patient';
import { ErrorBanner } from './ErrorBanner';
import { ExtraBadge } from './Extra';

const CATEGORIES: NoteCategory[] = ['progress', 'consultation', 'lab', 'medication', 'discharge'];

interface PatientNotesPanelProps {
  patientId: string;
}

export function PatientNotesPanel({ patientId }: PatientNotesPanelProps) {
  const { pushToast } = useToast();
  const { data: notes, isLoading, isError, error, refetch } = usePatientNotes(patientId);
  const addNote = useAddNote(patientId);
  const deleteNote = useDeleteNote(patientId);
  const assistNote = useAssistNote(patientId);

  const [content, setContent] = useState('');
  const [author, setAuthor] = useState('Attending Clinician');
  const [category, setCategory] = useState<NoteCategory>('progress');
  const [timestamp, setTimestamp] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  const filteredNotes = useMemo(() => {
    if (!notes) return [];
    if (!filterCategory) return notes;
    return notes.filter((n) => n.category === filterCategory);
  }, [notes, filterCategory]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) {
      setFormError('Please enter clinical note content before saving.');
      return;
    }
    setFormError(null);
    try {
      await addNote.mutateAsync({
        content: trimmed,
        author: author.trim() || 'Attending Clinician',
        category,
        timestamp: timestamp ? new Date(timestamp).toISOString() : undefined,
      });
      setContent('');
      setTimestamp('');
      pushToast('Clinical note added to patient record.', 'success');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save clinical note.');
    }
  };

  const handleSoapAssist = async () => {
    const trimmed = content.trim();
    if (trimmed.length < 5) {
      setFormError('Enter at least a short draft note before formatting as SOAP.');
      return;
    }
    setFormError(null);
    try {
      const result = await assistNote.mutateAsync({ rawNote: trimmed, category });
      setContent(result.structured_note);
      pushToast(`Formatted into SOAP structure (${result.source}).`, 'info');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'SOAP assistant failed.');
    }
  };

  const handleDelete = async (noteId: string) => {
    try {
      await deleteNote.mutateAsync(noteId);
      pushToast('Clinical note removed.', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to delete note.', 'error');
    }
  };

  return (
    <section
      aria-labelledby="clinical-notes-heading"
      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="clinical-notes-heading"
          className="flex items-center gap-2 text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]"
        >
          <FileText className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          Clinical Notes
          <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--ink-secondary)] tabular-nums">
            {notes?.length ?? 0}
          </span>
        </h2>

        <select
          aria-label="Filter notes by category"
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs text-[var(--ink-primary)]"
        >
          <option value="">All categories</option>
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {formatCategoryLabel(cat)}
            </option>
          ))}
        </select>
      </div>

      {/* Add Note Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="mt-4 space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-4"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="note-category"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Category
            </label>
            <select
              id="note-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as NoteCategory)}
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-sm text-[var(--ink-primary)]"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {formatCategoryLabel(cat)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="note-author"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Author
            </label>
            <input
              id="note-author"
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-sm text-[var(--ink-primary)]"
            />
          </div>

          <div>
            <label
              htmlFor="note-timestamp"
              className="block text-xs font-medium text-[var(--ink-secondary)]"
            >
              Encounter Time (optional)
            </label>
            <input
              id="note-timestamp"
              type="datetime-local"
              value={timestamp}
              onChange={(e) => setTimestamp(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-sm text-[var(--ink-primary)]"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="note-content"
            className="block text-xs font-medium text-[var(--ink-secondary)]"
          >
            Clinical Observation
          </label>
          <textarea
            id="note-content"
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Document encounter findings, vitals, medication changes, or follow-up instructions..."
            className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
          />
        </div>

        {formError && (
          <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
            {formError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handleSoapAssist()}
            disabled={assistNote.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50"
          >
            <Wand2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            {assistNote.isPending ? 'Structuring...' : 'Structure as SOAP'}
            <ExtraBadge className="ml-0.5" />
          </button>

          <button
            type="submit"
            disabled={addNote.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
          >
            <Plus className="h-3.5 w-3.5" />
            {addNote.isPending ? 'Saving...' : 'Add Note'}
          </button>
        </div>
      </form>

      {/* Notes Timeline */}
      <div className="mt-5">
        {isError && (
          <ErrorBanner
            message={error instanceof Error ? error.message : 'Unable to load clinical notes.'}
            onRetry={() => void refetch()}
          />
        )}

        {isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-20 animate-pulse rounded-lg bg-[var(--surface-subtle)]" />
            ))}
          </div>
        ) : filteredNotes.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--ink-muted)]">
            No clinical notes found
            {filterCategory ? ` in ${formatCategoryLabel(filterCategory)}` : ''}.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {filteredNotes.map((note) => (
              <li key={note.id} className="py-4 first:pt-1 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded bg-[var(--surface-subtle)] px-2 py-0.5 font-medium text-[var(--ink-primary)]">
                      {formatCategoryLabel(note.category)}
                    </span>
                    <span className="font-medium text-[var(--ink-secondary)]">{note.author}</span>
                    <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                      {formatDateTime(note.note_timestamp)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDelete(note.id)}
                    disabled={deleteNote.isPending}
                    aria-label="Delete clinical note"
                    className="rounded-md p-1.5 text-[var(--ink-muted)] transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-2 max-w-[72ch] whitespace-pre-line text-sm leading-relaxed text-[var(--ink-primary)]">
                  {note.content}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
