import { FileText, Plus, Trash2, Wand2 } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { useToast } from '../context/ToastContext';
import { useAddNote, useAssistNote, useDeleteNote, usePatientNotes } from '../hooks/usePatients';
import { formatCategoryLabel, formatDateTime } from '../lib/format';
import type { NoteCategory } from '../types/patient';
import { ErrorBanner } from './ErrorBanner';
import { ExtraBadge } from './Extra';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Textarea } from './ui/textarea';

const CATEGORIES: NoteCategory[] = ['progress', 'consultation', 'lab', 'medication', 'discharge'];
const ALL = 'all';

/** Local "YYYY-MM-DDTHH:mm" for the datetime-local max, so future times can't be picked. */
const VISIT_CATEGORIES: ReadonlySet<NoteCategory> = new Set([
  'progress',
  'consultation',
  'discharge',
]);

function nowForDateTimeInput(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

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
  // Prefilled with "now" so the usual case, writing up a visit straight away, records
  // a visit. Clearing it means the note was written outside a visit.
  const [timestamp, setTimestamp] = useState(nowForDateTimeInput);
  // Until the clinician touches the field, send the time of saving rather than the
  // time the panel opened.
  const [timestampEdited, setTimestampEdited] = useState(false);
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  // Keep the clinician's own wording so "Structure as SOAP" can be undone.
  const [draftBeforeSoap, setDraftBeforeSoap] = useState<string | null>(null);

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
        timestamp: !timestampEdited
          ? new Date().toISOString()
          : timestamp
            ? new Date(timestamp).toISOString()
            : undefined,
      });
      setContent('');
      setTimestamp(nowForDateTimeInput());
      setTimestampEdited(false);
      setDraftBeforeSoap(null);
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
      setDraftBeforeSoap(content);
      setContent(result.structured_note);
      pushToast(`Formatted into SOAP structure (${result.source}).`, 'info');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'SOAP assistant failed.');
    }
  };

  const handleDelete = async (noteId: string) => {
    try {
      await deleteNote.mutateAsync(noteId);
      setConfirmingDeleteId(null);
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

        <Select
          items={[
            { value: ALL, label: 'All categories' },
            ...CATEGORIES.map((cat) => ({ value: cat, label: formatCategoryLabel(cat) })),
          ]}
          value={filterCategory || ALL}
          onValueChange={(v) => v && setFilterCategory(v === ALL ? '' : v)}
        >
          <SelectTrigger aria-label="Filter notes by category" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All categories</SelectItem>
            {CATEGORIES.map((cat) => (
              <SelectItem key={cat} value={cat}>
                {formatCategoryLabel(cat)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Add Note Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="mt-4 space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-4"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="note-category" className="text-xs text-[var(--ink-secondary)]">
              Category
            </Label>
            <Select
              items={CATEGORIES.map((cat) => ({ value: cat, label: formatCategoryLabel(cat) }))}
              value={category}
              onValueChange={(v) => v && setCategory(v as NoteCategory)}
            >
              <SelectTrigger id="note-category" className="w-full bg-[var(--surface-card)]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {formatCategoryLabel(cat)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="note-author" className="text-xs text-[var(--ink-secondary)]">
              Author
            </Label>
            <Input
              id="note-author"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="bg-[var(--surface-card)]"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="note-timestamp" className="text-xs text-[var(--ink-secondary)]">
              Encounter Time
            </Label>
            <Input
              id="note-timestamp"
              type="datetime-local"
              value={timestamp}
              max={nowForDateTimeInput()}
              onChange={(e) => {
                setTimestamp(e.target.value);
                setTimestampEdited(true);
              }}
              aria-describedby="note-timestamp-hint"
              className="bg-[var(--surface-card)]"
            />
            <p id="note-timestamp-hint" className="text-xs text-[var(--ink-muted)]">
              {!VISIT_CATEGORIES.has(category)
                ? "Lab and medication notes don't count as visits."
                : timestamp
                  ? 'Counts as a visit. Clear it for notes written outside a visit.'
                  : "No encounter time: this note won't change the last visit."}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="note-content" className="text-xs text-[var(--ink-secondary)]">
            Clinical Observation
          </Label>
          <Textarea
            id="note-content"
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Document encounter findings, vitals, medication changes, or follow-up instructions..."
            className="bg-[var(--surface-card)]"
          />
          {draftBeforeSoap !== null && (
            <button
              type="button"
              onClick={() => {
                setContent(draftBeforeSoap);
                setDraftBeforeSoap(null);
              }}
              className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              Undo SOAP formatting
            </button>
          )}
        </div>

        {formError && (
          <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
            {formError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleSoapAssist()}
            disabled={assistNote.isPending}
          >
            <Wand2 className="text-teal-600 dark:text-teal-400" />
            {assistNote.isPending ? 'Structuring...' : 'Structure as SOAP'}
            <ExtraBadge className="ml-0.5" />
          </Button>

          <Button type="submit" disabled={addNote.isPending}>
            <Plus />
            {addNote.isPending ? 'Saving...' : 'Add Note'}
          </Button>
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
                    {note.is_encounter && (
                      <span className="rounded bg-teal-50 px-2 py-0.5 font-medium text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                        Visit
                      </span>
                    )}
                    <span className="font-medium text-[var(--ink-secondary)]">{note.author}</span>
                    <span className="font-mono text-[var(--ink-muted)] tabular-nums">
                      {formatDateTime(note.note_timestamp)}
                    </span>
                  </div>

                  {confirmingDeleteId === note.id ? (
                    <div className="flex shrink-0 items-center gap-1.5 text-xs">
                      <span className="font-medium text-rose-700 dark:text-rose-300">
                        Delete this note?
                      </span>
                      <Button
                        size="xs"
                        variant="destructive"
                        onClick={() => void handleDelete(note.id)}
                        disabled={deleteNote.isPending}
                      >
                        {deleteNote.isPending ? 'Deleting...' : 'Delete note'}
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => setConfirmingDeleteId(null)}>
                        Keep
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingDeleteId(note.id)}
                      aria-label={`Delete ${formatCategoryLabel(note.category).toLowerCase()} note from ${formatDateTime(note.note_timestamp)}`}
                      className="rounded-md p-1.5 text-[var(--ink-muted)] transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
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
