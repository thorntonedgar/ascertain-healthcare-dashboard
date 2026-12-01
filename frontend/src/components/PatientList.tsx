import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  List,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { useDebounce } from '../hooks/useDebounce';
import { usePatientsInfinite, usePatientsList } from '../hooks/usePatients';
import { formatDate } from '../lib/format';
import type { BloodType, Patient, PatientStatus } from '../types/patient';
import { ErrorBanner } from './ErrorBanner';
import { StatusBadge } from './StatusBadge';
import { Input } from './ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

const STATUS_OPTIONS: { value: '' | PatientStatus; label: string }[] = [
  { value: '', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'critical', label: 'Critical' },
  { value: 'follow_up', label: 'Follow-up' },
  { value: 'inactive', label: 'Inactive' },
];

const BLOOD_TYPES: BloodType[] = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'Unknown'];

/** Select value standing in for "no filter" (Base UI items need a non-empty value). */
const ALL = 'all';

function FilterSelect({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select items={items} value={value} onValueChange={(v) => v && onChange(v)}>
      <SelectTrigger aria-label={label} className="h-9 min-w-36 bg-[var(--surface-canvas)]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type SortField = 'name' | 'age' | 'last_visit' | 'status' | 'mrn';

interface PatientRowProps {
  patient: Patient;
}

const PatientRow = memo(function PatientRow({ patient }: PatientRowProps) {
  return (
    <Link
      to={`/patients/${patient.id}`}
      className="grid grid-cols-1 gap-2 border-b border-[var(--border-subtle)] px-4 py-3.5 transition-colors hover:bg-[var(--surface-subtle)]/70 md:grid-cols-[minmax(200px,2.2fr)_110px_80px_130px_130px_110px] md:items-center md:gap-4"
    >
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2 md:block">
          <span className="truncate font-medium text-[var(--ink-primary)]">
            {patient.full_name}
          </span>
          <span className="md:hidden">
            <StatusBadge status={patient.status} />
          </span>
        </div>
        <div className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
          {patient.conditions.length > 0
            ? patient.conditions.slice(0, 2).join(' · ')
            : patient.email}
        </div>
      </div>

      <div className="font-mono text-xs text-[var(--ink-secondary)] tabular-nums">
        {patient.mrn}
      </div>

      <div className="text-sm text-[var(--ink-secondary)] tabular-nums">
        <span className="text-[var(--ink-muted)] md:hidden">Age: </span>
        {patient.age}y
      </div>

      <div className="font-mono text-xs font-medium text-[var(--ink-secondary)]">
        <span className="font-sans text-[var(--ink-muted)] md:hidden">Blood: </span>
        {patient.blood_type}
      </div>

      <div className="text-sm text-[var(--ink-secondary)] tabular-nums">
        <span className="text-[var(--ink-muted)] md:hidden">Last visit: </span>
        {formatDate(patient.last_visit)}
      </div>

      <div className="hidden md:flex md:justify-end">
        <StatusBadge status={patient.status} />
      </div>
    </Link>
  );
});

/** Offset pages can overlap when rows shift between fetches; keep the first copy of each id. */
function dedupeById(patients: Patient[]): Patient[] {
  const seen = new Set<string>();
  return patients.filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}

export function PatientList() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchInput, setSearchInput] = useState(searchParams.get('q') ?? '');
  const [statusFilter, setStatusFilter] = useState<string>(searchParams.get('status') ?? '');
  const [bloodTypeFilter, setBloodTypeFilter] = useState<string>(
    searchParams.get('blood_type') ?? '',
  );
  const [sortBy, setSortBy] = useState<SortField>('last_visit');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<'virtual' | 'paginated'>('virtual');

  const debouncedSearch = useDebounce(searchInput, 200);
  const deferredSearch = useDeferredValue(debouncedSearch);

  const baseParams = useMemo(
    () => ({
      q: deferredSearch,
      status: statusFilter || undefined,
      blood_type: bloodTypeFilter || undefined,
      sort_by: sortBy,
      sort_dir: sortDir,
    }),
    [deferredSearch, statusFilter, bloodTypeFilter, sortBy, sortDir],
  );

  // Virtual mode loads 100 rows at a time as the user scrolls; paginated mode loads 20 per page.
  const isVirtual = viewMode === 'virtual';
  const paged = usePatientsList({ ...baseParams, page, page_size: 20 }, !isVirtual);
  const infinite = usePatientsInfinite({ ...baseParams, page_size: 100 }, isVirtual);
  const active = isVirtual ? infinite : paged;
  const { isLoading, isFetching, isError, error, refetch } = active;
  const data = isVirtual ? infinite.data?.pages.at(-1) : paged.data;
  const items = useMemo(
    () =>
      isVirtual
        ? dedupeById(infinite.data?.pages.flatMap((p) => p.items) ?? [])
        : (paged.data?.items ?? []),
    [isVirtual, infinite.data, paged.data],
  );

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 68,
    overscan: 10,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();
  const lastVisibleIndex = virtualRows.at(-1)?.index ?? -1;
  const {
    hasNextPage,
    isFetching: isFetchingInfinite,
    isPlaceholderData,
    fetchNextPage,
  } = infinite;
  useEffect(() => {
    // Wait until the current query has real data and no request is in flight, so a
    // filter or sort change never asks for page 2 before its own page 1 arrives.
    if (
      isVirtual &&
      hasNextPage &&
      !isFetchingInfinite &&
      !isPlaceholderData &&
      lastVisibleIndex >= items.length - 20
    ) {
      void fetchNextPage();
    }
  }, [
    isVirtual,
    hasNextPage,
    isFetchingInfinite,
    isPlaceholderData,
    lastVisibleIndex,
    items.length,
    fetchNextPage,
  ]);

  const handleSort = useCallback(
    (field: SortField) => {
      setPage(1);
      if (sortBy === field) {
        setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortBy(field);
        setSortDir(field === 'name' || field === 'mrn' ? 'asc' : 'desc');
      }
    },
    [sortBy],
  );

  const handleClearFilters = useCallback(() => {
    setSearchInput('');
    setStatusFilter('');
    setBloodTypeFilter('');
    setPage(1);
    setSearchParams({});
  }, [setSearchParams]);

  const hasActiveFilters = Boolean(searchInput || statusFilter || bloodTypeFilter);

  const renderSortIcon = (field: SortField) => {
    if (sortBy !== field) return <ArrowUpDown className="h-3.5 w-3.5 opacity-45" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
    );
  };

  return (
    <div className="space-y-4">
      {/* Filter & Search Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
              placeholder="Search patients by name, MRN, or email..."
              aria-label="Filter patient roster"
              className="h-9 bg-[var(--surface-canvas)] pr-9 pl-9"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setPage(1);
                }}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect
              label="Filter by status"
              items={STATUS_OPTIONS.map((o) => ({ value: o.value || ALL, label: o.label }))}
              value={statusFilter || ALL}
              onChange={(v) => {
                setStatusFilter(v === ALL ? '' : v);
                setPage(1);
              }}
            />

            <FilterSelect
              label="Filter by blood type"
              items={[
                { value: ALL, label: 'All blood types' },
                ...BLOOD_TYPES.map((bt) => ({ value: bt, label: bt })),
              ]}
              value={bloodTypeFilter || ALL}
              onChange={(v) => {
                setBloodTypeFilter(v === ALL ? '' : v);
                setPage(1);
              }}
            />

            <fieldset
              aria-label="List display mode"
              className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('virtual')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === 'virtual'
                    ? 'bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Virtualized
              </button>
              <button
                type="button"
                onClick={() => setViewMode('paginated')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === 'paginated'
                    ? 'bg-[var(--surface-card)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                Paginated
              </button>
            </fieldset>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <div className="flex items-center gap-2 tabular-nums">
            <span>
              Showing <strong className="text-[var(--ink-primary)]">{items.length}</strong> of{' '}
              <strong className="text-[var(--ink-primary)]">{data?.total ?? 0}</strong> patients
            </span>
            {isFetching && !isLoading && (
              <span className="text-teal-600 dark:text-teal-400">Updating...</span>
            )}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {isError && (
        <ErrorBanner
          message={error instanceof Error ? error.message : 'Failed to fetch patient roster.'}
          onRetry={() => void refetch()}
        />
      )}

      {/* Table Container */}
      <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]">
        {/* Column Headers (Desktop) */}
        <div className="hidden border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/60 px-4 py-2.5 text-xs font-semibold tracking-wide text-[var(--ink-muted)] uppercase md:grid md:grid-cols-[minmax(200px,2.2fr)_110px_80px_130px_130px_110px] md:gap-4">
          <button
            type="button"
            onClick={() => handleSort('name')}
            className="inline-flex items-center gap-1 text-left hover:text-[var(--ink-primary)]"
          >
            Patient {renderSortIcon('name')}
          </button>
          <button
            type="button"
            onClick={() => handleSort('mrn')}
            className="inline-flex items-center gap-1 text-left hover:text-[var(--ink-primary)]"
          >
            MRN {renderSortIcon('mrn')}
          </button>
          <button
            type="button"
            onClick={() => handleSort('age')}
            className="inline-flex items-center gap-1 text-left hover:text-[var(--ink-primary)]"
          >
            Age {renderSortIcon('age')}
          </button>
          <span>Blood Type</span>
          <button
            type="button"
            onClick={() => handleSort('last_visit')}
            className="inline-flex items-center gap-1 text-left hover:text-[var(--ink-primary)]"
          >
            Last Visit {renderSortIcon('last_visit')}
          </button>
          <button
            type="button"
            onClick={() => handleSort('status')}
            className="inline-flex items-center justify-end gap-1 hover:text-[var(--ink-primary)]"
          >
            Status {renderSortIcon('status')}
          </button>
        </div>

        {/* Loading Skeleton */}
        {isLoading ? (
          <div className="divide-y divide-[var(--border-subtle)]">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 px-4 py-4">
                <div className="h-4 w-48 animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="h-4 w-24 animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="ml-auto h-5 w-16 animate-pulse rounded-full bg-[var(--surface-subtle)]" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <UserPlus className="h-9 w-9 text-[var(--ink-muted)]" strokeWidth={1.5} />
            <h3 className="mt-3 text-base font-semibold text-[var(--ink-primary)]">
              No matching patients
            </h3>
            <p className="mt-1 max-w-sm text-sm text-[var(--ink-muted)]">
              {hasActiveFilters
                ? 'Try clearing or broadening your search and status filters.'
                : 'Register your first patient to begin managing clinical records.'}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={handleClearFilters}
                className="mt-4 rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
              >
                Clear filters
              </button>
            ) : (
              <Link
                to="/patients/new"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800"
              >
                Add Patient
              </Link>
            )}
          </div>
        ) : viewMode === 'virtual' ? (
          <div
            ref={scrollContainerRef}
            data-testid="virtualized-patient-list"
            className="max-h-[640px] overflow-y-auto"
          >
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {virtualRows.map((virtualRow) => {
                const patient = items[virtualRow.index];
                if (!patient) return null;
                return (
                  <div
                    key={patient.id}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <PatientRow patient={patient} />
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div>
            {items.map((patient) => (
              <PatientRow key={patient.id} patient={patient} />
            ))}
          </div>
        )}

        {/* Pagination Footer */}
        {viewMode === 'paginated' && data && data.total_pages > 1 && (
          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-3 text-sm">
            <span className="text-xs text-[var(--ink-muted)] tabular-nums">
              Page {data.page} of {data.total_pages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous
              </button>
              <button
                type="button"
                disabled={page >= data.total_pages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
