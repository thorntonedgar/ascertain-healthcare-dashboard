import { AlertCircle, ArrowRight, ClipboardList, HeartPulse, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { ErrorBanner } from '../components/ErrorBanner';
import { StatusBadge } from '../components/StatusBadge';
import { usePatientStats } from '../hooks/usePatients';
import { formatDate, formatStatusLabel } from '../lib/format';

const STATUS_COLORS: Record<string, string> = {
  active: '#0d9488',
  follow_up: '#d97706',
  critical: '#e11d48',
  inactive: '#64748b',
};

export default function DashboardPage() {
  const { data, isLoading, isError, error, refetch } = usePatientStats();

  if (isError) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">Clinical Overview</h1>
        <ErrorBanner
          message={error instanceof Error ? error.message : 'Unable to load dashboard telemetry.'}
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  const statusChartData =
    data?.status_breakdown.map((entry) => ({
      name: formatStatusLabel(entry.status),
      status: entry.status,
      count: entry.count,
    })) ?? [];

  const bloodChartData = data?.blood_type_breakdown ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            Clinical Overview
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Real-time patient census, acuity distribution, and priority follow-up queue.
          </p>
        </div>
        <Link
          to="/patients"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
        >
          Open full patient roster
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {/* Key Clinical Telemetry Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'Total Patients',
            value: data?.total_patients,
            sub: data ? `Avg. age ${data.average_age}y` : '—',
            icon: Users,
            tone: 'text-teal-700 dark:text-teal-400',
          },
          {
            label: 'Active Care',
            value: data?.active_count,
            sub: 'Routine outpatient monitoring',
            icon: HeartPulse,
            tone: 'text-emerald-700 dark:text-emerald-400',
          },
          {
            label: 'Critical Acuity',
            value: data?.critical_count,
            sub: data ? `${data.follow_up_count} pending follow-up` : '—',
            icon: AlertCircle,
            tone: 'text-rose-600 dark:text-rose-400',
          },
          {
            label: 'Clinical Notes',
            value: data?.total_notes,
            sub: 'Documented encounters',
            icon: ClipboardList,
            tone: 'text-slate-700 dark:text-slate-300',
          },
        ].map((metric) => (
          <div
            key={metric.label}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ink-muted)]">{metric.label}</span>
              <metric.icon className={`h-4 w-4 ${metric.tone}`} strokeWidth={1.8} />
            </div>
            <div className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)] tabular-nums">
              {isLoading ? (
                <span className="inline-block h-7 w-16 animate-pulse rounded bg-[var(--surface-subtle)]" />
              ) : (
                (metric.value ?? 0).toLocaleString()
              )}
            </div>
            <div className="mt-1 text-xs text-[var(--ink-muted)]">{metric.sub}</div>
          </div>
        ))}
      </div>

      {/* Data Visualizations */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
              Patient Status Distribution
            </h2>
            <span className="text-xs text-[var(--ink-muted)]">By care acuity</span>
          </div>
          <div className="mt-4 h-64 w-full">
            {isLoading ? (
              <div className="h-full animate-pulse rounded-lg bg-[var(--surface-subtle)]" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={statusChartData}
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(148,163,184,0.2)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 12, fill: 'currentColor' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: 'currentColor' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                    contentStyle={{
                      borderRadius: '0.5rem',
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--surface-card)',
                      color: 'var(--ink-primary)',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={52}>
                    {statusChartData.map((entry) => (
                      <Cell key={entry.status} fill={STATUS_COLORS[entry.status] ?? '#0d9488'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
              Blood Group Registry
            </h2>
            <span className="text-xs text-[var(--ink-muted)]">ABO / Rh breakdown</span>
          </div>
          <div className="mt-4 h-64 w-full">
            {isLoading ? (
              <div className="h-full animate-pulse rounded-lg bg-[var(--surface-subtle)]" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={bloodChartData}
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(148,163,184,0.2)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="blood_type"
                    tick={{ fontSize: 12, fill: 'currentColor' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: 'currentColor' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                    contentStyle={{
                      borderRadius: '0.5rem',
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--surface-card)',
                      color: 'var(--ink-primary)',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" fill="#0f766e" radius={[6, 6, 0, 0]} maxBarSize={40} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      {/* Priority Attention Queue */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
              Priority Clinical Attention Queue
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Critical and follow-up patients prioritized by recent encounter activity.
            </p>
          </div>
          <Link
            to="/patients?status=critical"
            className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
          >
            View all critical
          </Link>
        </div>

        {isLoading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-lg bg-[var(--surface-subtle)]" />
            ))}
          </div>
        ) : data && data.attention_patients.length > 0 ? (
          <div className="divide-y divide-[var(--border-subtle)]">
            {data.attention_patients.map((patient) => (
              <Link
                key={patient.id}
                to={`/patients/${patient.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--surface-subtle)]/70"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span className="font-medium text-[var(--ink-primary)]">
                      {patient.full_name}
                    </span>
                    <span className="font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                      {patient.mrn}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                    {patient.conditions.length > 0
                      ? patient.conditions.join(' · ')
                      : 'No documented conditions'}
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                    Last visit {formatDate(patient.last_visit)}
                  </span>
                  <StatusBadge status={patient.status} />
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <p className="p-6 text-center text-sm text-[var(--ink-muted)]">
            No critical or follow-up patients require immediate attention.
          </p>
        )}
      </section>
    </div>
  );
}
