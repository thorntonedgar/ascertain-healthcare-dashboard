import { CheckCircle2, Cpu, Database, Layers, Radio, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { ExtraBanner } from '../components/Extra';
import { useEvalScorecard, useSystemTelemetry } from '../hooks/usePatients';

interface ArchNodeInfo {
  id: string;
  title: string;
  layer: string;
  tech: string;
  summary: string;
  guarantees: string[];
}

const ARCH_NODES: Record<string, ArchNodeInfo> = {
  client: {
    id: 'client',
    title: 'React 19 Clinical SPA',
    layer: 'Presentation Tier',
    tech: 'React 19 · TypeScript Strict · TanStack Query & Virtual · Tailwind v4 · Zod',
    summary:
      'Route-split single-page clinical workspace engineered for 100+ patient rosters via DOM virtualization, non-blocking debounced/deferred search, and optimistic UX feedback.',
    guarantees: [
      'Client-side Zod validation mirrored by Pydantic v2 on the API',
      'Code-split route chunks via React.lazy + Suspense',
      'WCAG-compliant Light & Dark shift themes',
    ],
  },
  proxy: {
    id: 'proxy',
    title: 'Nginx Edge Reverse Proxy',
    layer: 'Edge / Ingress',
    tech: 'Nginx 1.27 Alpine · Gzip · Security Headers · Cloud Run $PORT',
    summary:
      'Serves immutable hashed static bundles with 1-year caching and proxies /api/* traffic to FastAPI without CORS preflight overhead in production.',
    guarantees: [
      'Dynamic upstream routing via API_UPSTREAM envsubst for Docker & GCP Cloud Run',
      'SPA fallback routing for deep links (/patients/:id, /agents, /architecture)',
    ],
  },
  api: {
    id: 'api',
    title: 'FastAPI Async Core API',
    layer: 'Application Tier',
    tech: 'FastAPI · SQLAlchemy 2.0 Async · Pydantic v2 · Structured JSON Logs',
    summary:
      'Stateless async REST API handling patient CRUD, clinical notes, FHIR R4 Bundle exports, Redis summary caching, and asynchronous agent job dispatch.',
    guarantees: [
      'Version check inside the UPDATE statement, so a stale edit gets HTTP 409 instead of overwriting',
      'Correlation X-Request-ID & X-Process-Time-Ms headers on every request',
      '~90% branch and line test coverage, mypy --strict',
    ],
  },
  postgres: {
    id: 'postgres',
    title: 'PostgreSQL 18 Primary Store',
    layer: 'Persistence Tier',
    tech: 'PostgreSQL 18 · asyncpg · Alembic Migrations · Foreign Key Cascades',
    summary:
      'Authoritative relational store for patients, clinical notes, and persisted AI agent task artifacts with indexed search/sort columns and strict referential integrity.',
    guarantees: [
      'ON DELETE CASCADE guarantees zero orphaned clinical notes or agent tasks',
      'Deterministic 120-patient clinical seeder on empty bootstrap',
      'Cloud SQL ready via Unix domain socket on GCP',
    ],
  },
  redis: {
    id: 'redis',
    title: 'Redis 7 Cache & FIFO Queue',
    layer: 'Caching & Messaging Tier',
    tech: 'Redis 7 Alpine · TTL Summary Cache · RPUSH / BLPOP Work Queue',
    summary:
      'Dual-purpose low-latency store: caches expensive LLM clinical summaries (auto-invalidated on chart/note writes) and decouples long-running AI agent jobs via a FIFO queue.',
    guarantees: [
      'Sub-millisecond cache hits for repeated clinical summary reads',
      'Graceful degradation if Redis is temporarily unreachable',
    ],
  },
  worker: {
    id: 'worker',
    title: 'Async AI Clinical Agent Worker',
    layer: 'Background Compute',
    tech: 'Python Async Worker · BLPOP Consumer · Clinical Guardrails Engine',
    summary:
      'Dedicated container consuming Prior Auth (X12 278), Referral, Eligibility (X12 270/271), and Chart Audit jobs from Redis, mapping ICD-10/CPT codes, running safety guardrails, and escalating high-risk cases.',
    guarantees: [
      'Human review when the patient is critical, an allergy conflicts, a code cannot be mapped, or the rule score is low',
      'Clean SIGTERM/SIGINT graceful shutdown',
    ],
  },
  llm: {
    id: 'llm',
    title: 'LLM Providers + FHIR R4 Export',
    layer: 'Intelligence & Healthcare Interop',
    tech: 'Gemini · Claude · OpenAI · Template Fallback · HL7 FHIR R4 Bundles',
    summary:
      'Synthesizes longitudinal clinical summaries, structures rough drafts into SOAP notes, drafts payer medical necessity packets, and exports HL7 FHIR R4 Patient/Condition/Allergy/DocumentReference bundles.',
    guarantees: [
      'Automatic deterministic clinical fallback on LLM timeout or missing key',
      'Prompt restricts the model to chart data; output is spot-checked by string match, not clinically validated',
    ],
  },
  formal: {
    id: 'formal',
    title: 'everystate TLA+ Formal Verification',
    layer: 'Correctness & Cloud Infra',
    tech: 'everystate (Rust TLA+ Checker) · GitHub Actions CI · GCP Cloud Run + Terraform',
    summary:
      'Exhaustively verifies the patient lifecycle, optimistic concurrency lock, cascade delete referential integrity, and summary consistency across 3.7M+ generated states (290k+ distinct states) with 0 violations.',
    guarantees: [
      'Model checks NoOrphanedNotes, PositiveVersions and SummaryConsistency on the design (not the code)',
      'One-command Cloud Run + Cloud SQL deployment via deploy.sh or Terraform',
    ],
  },
};

export default function ArchitecturePage() {
  const { data: telemetry } = useSystemTelemetry();
  const { data: evals } = useEvalScorecard();
  const [selectedId, setSelectedId] = useState<string>('api');
  const activeNode = ARCH_NODES[selectedId] ?? ARCH_NODES.api!;

  const nodeStyle = (id: string) =>
    selectedId === id
      ? 'cursor-pointer stroke-teal-600 dark:stroke-teal-400 stroke-[2.2] fill-teal-50/90 dark:fill-teal-950/60'
      : 'cursor-pointer stroke-slate-300 dark:stroke-slate-700 stroke-[1.3] fill-white dark:fill-slate-900 hover:stroke-teal-500';

  return (
    <div className="space-y-6">
      <ExtraBanner>
        A diagram of how the services fit together, with live health readings from each one.
      </ExtraBanner>
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
          System Design &amp; Live Architecture
        </h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Interactive production topology of Ascertain Health. Click any node to inspect design
          decisions, failure modes, and invariants.
        </p>
      </div>

      {/* Live Infrastructure Telemetry Bar */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3">
          <Database className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <div>
            <div className="text-[11px] text-[var(--ink-muted)]">PostgreSQL 18</div>
            <div className="text-xs font-semibold text-[var(--ink-primary)] capitalize">
              {telemetry?.database_status ?? 'checking...'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3">
          <Layers className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          <div>
            <div className="text-[11px] text-[var(--ink-muted)]">Redis Cache &amp; Queue</div>
            <div className="text-xs font-semibold text-[var(--ink-primary)] capitalize">
              {telemetry?.redis_status ?? 'checking...'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3">
          <Radio className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <div>
            <div className="text-[11px] text-[var(--ink-muted)]">Redis Queue Depth</div>
            <div className="font-mono text-xs font-semibold text-[var(--ink-primary)] tabular-nums">
              {telemetry?.redis_queue_depth ?? 0} pending · {telemetry?.agent_tasks_total ?? 0}{' '}
              total
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3">
          <Cpu className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <div>
            <div className="text-[11px] text-[var(--ink-muted)]">Active LLM Engine</div>
            <div className="font-mono text-xs font-semibold text-[var(--ink-primary)]">
              {telemetry?.llm_model ?? 'loading...'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3">
          <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <div>
            <div className="text-[11px] text-[var(--ink-muted)]">everystate TLA+</div>
            <div className="font-mono text-xs font-semibold text-[var(--ink-primary)] tabular-nums">
              290,885 states · 0 errors
            </div>
          </div>
        </div>
      </div>

      {/* Interactive SVG Diagram + Node Inspector */}
      <div className="grid gap-6 xl:grid-cols-12">
        <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 xl:col-span-8">
          <svg
            viewBox="0 0 860 470"
            role="img"
            aria-label="Ascertain Health System Architecture Diagram"
            className="h-auto w-full min-w-[640px]"
          >
            <defs>
              <marker
                id="arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" className="text-slate-400" />
              </marker>
            </defs>

            {/* Connectors */}
            <g
              stroke="currentColor"
              strokeWidth="1.5"
              fill="none"
              className="text-slate-400 dark:text-slate-600"
            >
              {/* Client -> Nginx */}
              <line x1="205" y1="75" x2="265" y2="75" markerEnd="url(#arrow)" />
              {/* Nginx -> FastAPI */}
              <line x1="445" y1="75" x2="505" y2="75" markerEnd="url(#arrow)" />
              {/* FastAPI -> Postgres */}
              <path d="M 565 115 L 565 160 L 210 160 L 210 190" markerEnd="url(#arrow)" />
              {/* FastAPI -> Redis */}
              <line x1="600" y1="115" x2="600" y2="190" markerEnd="url(#arrow)" />
              {/* Redis -> Worker */}
              <line x1="600" y1="275" x2="600" y2="330" markerEnd="url(#arrow)" />
              {/* Worker -> Postgres */}
              <path
                d="M 480 372 L 210 372 L 210 278"
                markerEnd="url(#arrow)"
                strokeDasharray="4 3"
              />
              {/* FastAPI / Worker -> LLM */}
              <line x1="720" y1="75" x2="760" y2="75" />
              <path d="M 760 75 L 760 232 L 735 232" />
              <line x1="720" y1="372" x2="760" y2="372" />
              <path d="M 760 372 L 760 232" />
            </g>

            {/* Connector Labels */}
            <g className="fill-slate-500 text-[10px] font-mono dark:fill-slate-400">
              <text x="214" y="67">
                HTTPS
              </text>
              <text x="454" y="67">
                /api/*
              </text>
              <text x="295" y="152">
                asyncpg · Alembic
              </text>
              <text x="610" y="158">
                Cache + RPUSH
              </text>
              <text x="610" y="308">
                BLPOP Job
              </text>
              <text x="295" y="364">
                Persist Artifacts &amp; Guardrails
              </text>
            </g>

            {/* Node: React Client */}
            <g onClick={() => setSelectedId('client')}>
              <rect x="25" y="35" width="180" height="80" rx="10" className={nodeStyle('client')} />
              <text x="40" y="62" className="fill-current text-[13px] font-semibold">
                React 19 SPA
              </text>
              <text x="40" y="80" className="fill-slate-500 text-[11px] dark:fill-slate-400">
                TanStack Virtual · Zod
              </text>
              <text
                x="40"
                y="97"
                className="fill-teal-700 text-[10px] font-mono dark:fill-teal-400"
              >
                Port 3000 / Cloud Run
              </text>
            </g>

            {/* Node: Nginx Proxy */}
            <g onClick={() => setSelectedId('proxy')}>
              <rect x="268" y="35" width="177" height="80" rx="10" className={nodeStyle('proxy')} />
              <text x="283" y="62" className="fill-current text-[13px] font-semibold">
                Nginx Proxy
              </text>
              <text x="283" y="80" className="fill-slate-500 text-[11px] dark:fill-slate-400">
                Gzip · SPA · Security
              </text>
              <text
                x="283"
                y="97"
                className="fill-teal-700 text-[10px] font-mono dark:fill-teal-400"
              >
                /api/* → FastAPI
              </text>
            </g>

            {/* Node: FastAPI Backend */}
            <g onClick={() => setSelectedId('api')}>
              <rect x="508" y="35" width="212" height="80" rx="10" className={nodeStyle('api')} />
              <text x="523" y="62" className="fill-current text-[13px] font-semibold">
                FastAPI Async API
              </text>
              <text x="523" y="80" className="fill-slate-500 text-[11px] dark:fill-slate-400">
                CRUD · FHIR R4 · Locking
              </text>
              <text
                x="523"
                y="97"
                className="fill-teal-700 text-[10px] font-mono dark:fill-teal-400"
              >
                Port 8000 · 90% cov
              </text>
            </g>

            {/* Node: PostgreSQL */}
            <g onClick={() => setSelectedId('postgres')}>
              <rect
                x="95"
                y="192"
                width="230"
                height="84"
                rx="10"
                className={nodeStyle('postgres')}
              />
              <text x="112" y="220" className="fill-current text-[13px] font-semibold">
                PostgreSQL 18
              </text>
              <text x="112" y="238" className="fill-slate-500 text-[11px] dark:fill-slate-400">
                patients · notes · agent_tasks
              </text>
              <text
                x="112"
                y="256"
                className="fill-emerald-700 text-[10px] font-mono dark:fill-emerald-400"
              >
                {telemetry
                  ? `${telemetry.total_patients} patients · ${telemetry.total_notes} notes`
                  : 'Alembic · Cloud SQL'}
              </text>
            </g>

            {/* Node: Redis */}
            <g onClick={() => setSelectedId('redis')}>
              <rect
                x="480"
                y="192"
                width="240"
                height="84"
                rx="10"
                className={nodeStyle('redis')}
              />
              <text x="496" y="220" className="fill-current text-[13px] font-semibold">
                Redis 7 Cache &amp; Queue
              </text>
              <text x="496" y="238" className="fill-slate-500 text-[11px] dark:fill-slate-400">
                Summary TTL · FIFO Job Queue
              </text>
              <text
                x="496"
                y="256"
                className="fill-rose-700 text-[10px] font-mono dark:fill-rose-400"
              >
                {telemetry
                  ? `Status: ${telemetry.redis_status} · Depth: ${telemetry.redis_queue_depth}`
                  : 'ascertain:agent_queue'}
              </text>
            </g>

            {/* Node: Async Worker */}
            <g onClick={() => setSelectedId('worker')}>
              <rect
                x="480"
                y="332"
                width="240"
                height="84"
                rx="10"
                className={nodeStyle('worker')}
              />
              <text x="496" y="360" className="fill-current text-[13px] font-semibold">
                AI Clinical Agent Worker
              </text>
              <text x="496" y="378" className="fill-slate-500 text-[11px] dark:fill-slate-400">
                Prior Auth · Referrals · Guardrails
              </text>
              <text
                x="496"
                y="396"
                className="fill-amber-700 text-[10px] font-mono dark:fill-amber-400"
              >
                {telemetry
                  ? `${telemetry.agent_tasks_completed} done · ${telemetry.agent_tasks_escalated} escalated`
                  : 'python -m app.worker'}
              </text>
            </g>

            {/* Node: Gemini LLM + FHIR */}
            <g onClick={() => setSelectedId('llm')}>
              <rect x="742" y="175" width="108" height="114" rx="10" className={nodeStyle('llm')} />
              <text x="754" y="205" className="fill-current text-[12px] font-semibold">
                LLMs
              </text>
              <text x="754" y="222" className="fill-current text-[12px] font-semibold">
                Flash LLM
              </text>
              <text x="754" y="244" className="fill-slate-500 text-[10px] dark:fill-slate-400">
                SOAP · Auth
              </text>
              <text x="754" y="259" className="fill-slate-500 text-[10px] dark:fill-slate-400">
                FHIR R4
              </text>
              <text
                x="754"
                y="276"
                className="fill-teal-700 text-[10px] font-mono dark:fill-teal-400"
              >
                {telemetry?.llm_configured ? 'LIVE API' : 'FALLBACK'}
              </text>
            </g>

            {/* Node: Formal Verification & GCP */}
            <g onClick={() => setSelectedId('formal')}>
              <rect
                x="25"
                y="396"
                width="385"
                height="60"
                rx="10"
                className={nodeStyle('formal')}
              />
              <text x="40" y="420" className="fill-current text-[12px] font-semibold">
                everystate TLA+ Formal Verification &amp; GCP Cloud Run
              </text>
              <text
                x="40"
                y="439"
                className="fill-slate-500 text-[10px] font-mono dark:fill-slate-400"
              >
                3.7M states checked · 0 invariant violations · Terraform + Cloud Build
              </text>
            </g>
          </svg>
        </div>

        {/* Selected Node Inspector */}
        <aside className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 xl:col-span-4">
          <div className="text-xs font-medium text-teal-700 dark:text-teal-400">
            {activeNode.layer}
          </div>
          <h2 className="mt-1 text-lg font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
            {activeNode.title}
          </h2>
          <p className="mt-1 font-mono text-[11px] text-[var(--ink-muted)]">{activeNode.tech}</p>

          <p className="mt-4 text-sm leading-relaxed text-[var(--ink-secondary)]">
            {activeNode.summary}
          </p>

          <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
            <div className="text-xs font-semibold text-[var(--ink-primary)]">
              Production Guarantees
            </div>
            <ul className="mt-2.5 space-y-2">
              {activeNode.guarantees.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-xs text-[var(--ink-secondary)]"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {/* Clinical LLM & Guardrails Eval Scorecard */}
      {evals && evals.total_cases > 0 && (
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                Agent Rule Regression Cases
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                Hand-written cases that check the agent&apos;s deterministic coding and escalation
                rules. They test the rules, not an LLM. The summary check runs on the template
                summary unless the harness runs with --live-llm.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 font-mono text-xs tabular-nums">
              <span className="rounded-md bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                Escalation: {Math.round(evals.escalation_accuracy * 100)}%
              </span>
              <span className="rounded-md bg-teal-50 px-2.5 py-1 font-semibold text-teal-800 dark:bg-teal-500/15 dark:text-teal-300">
                ICD-10/CPT: {Math.round(evals.coding_accuracy * 100)}%
              </span>
              <span className="rounded-md bg-[var(--surface-subtle)] px-2.5 py-1 font-semibold text-[var(--ink-primary)]">
                Faithfulness: {Math.round(evals.faithfulness_score * 100)}%
              </span>
            </div>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {evals.cases.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-3 text-xs"
              >
                <div className="font-medium text-[var(--ink-primary)]">{item.name}</div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                  <span>
                    {item.escalation_pass && item.coding_pass && item.faithfulness_pass
                      ? 'PASS'
                      : 'CHECK'}
                  </span>
                  <span className="text-[var(--ink-muted)]">
                    rule score {Math.round(item.rule_score * 100)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
