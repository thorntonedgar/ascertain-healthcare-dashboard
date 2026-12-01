import { BookOpen, CheckCircle2, GitCommitHorizontal, ShieldAlert, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ExtraBanner } from '../components/Extra';

interface PromptEntry {
  step: number;
  title: string;
  prompt: string;
  outcome: string;
  artifacts: string[];
  commit?: string;
}

const PROMPT_LOG: PromptEntry[] = [
  {
    step: 1,
    title: 'Full-Stack Foundation, Core Clinical Workflows & GCP Readiness',
    prompt:
      'Build the full-stack Healthcare Dashboard (React TypeScript + FastAPI + PostgreSQL) to an extreme production standard: complete all core parts and stretch goals, target near-100% test coverage, strict typing, linting, Playwright E2E tests, integrated LLM clinical summaries, formal verification, clean git history, and GCP Cloud Run deployment configs.',
    outcome:
      'Scaffolded FastAPI async backend with SQLAlchemy 2.0, Alembic migrations, optimistic concurrency locking, 120-patient clinical seeder, structured JSON logging, and React 19 + TanStack Virtual + Recharts + Zod dashboard with Dark/Light themes, Docker Compose, GitHub Actions CI, Terraform, and Cloud Build.',
    artifacts: [
      '120 seeded patients + notes',
      'TanStack Virtual 100+ roster',
      'GCP Cloud Run + Terraform',
    ],
    commit: '1acf393',
  },
  {
    step: 2,
    title: 'Rust-Native Formal Verification with everystate',
    prompt: 'Use everystate instead of traditional Java TLC for the TLA+ formal verification.',
    outcome:
      'Authored PatientWorkflow.tla modeling concurrent clinician reads/updates, optimistic lock rejections (409 Conflict), cascade deletes, and summary consistency. Exhaustively model-checked with everystate (Rust) in 1 second: 3,716,819 states generated, 290,885 distinct states, depth 23, 0 invariant violations.',
    artifacts: ['formal/PatientWorkflow.tla', '3.7M states · 0 errors', 'NoOrphanedNotes proven'],
    commit: '1acf393',
  },
  {
    step: 3,
    title: 'Ascertain FDE Workflows, Live Gemini LLM, Redis Queue & System Design',
    prompt:
      'Wire in a live Gemini API key (<GEMINI_API_KEY_REDACTED>, stored only in gitignored .env) to power real LLM features tailored to Ascertain’s Forward Deployed Engineer mission (prior authorizations, referrals, eligibility, EHR/FHIR integrations, guardrails, escalation paths). Add Redis and an async job queue, plus an interactive System Design Diagram page in React.',
    outcome:
      'Added Redis 7 (TTL summary cache + FIFO job queue), a dedicated Python async worker container, Prior Auth (X12 278) / Referral / Eligibility / Chart Audit agent workflows with ICD-10/CPT mapping and human-in-the-loop escalation approval, HL7 FHIR R4 Bundle export, and the interactive /architecture SVG diagram with live telemetry.',
    artifacts: [
      'Redis 7 + Python worker',
      '/agents Prior Auth queue',
      '/architecture live SVG',
      'HL7 FHIR R4 export',
    ],
    commit: '3c16471',
  },
  {
    step: 4,
    title: 'State-of-the-Art Python (uv + ruff + ty) & TypeScript (Biome) Tooling',
    prompt:
      'What else can we do to 10x this project? Use uv, ty, and ruff for Python if not already configured, and adopt state-of-the-art tooling for TypeScript.',
    outcome:
      'Upgraded Python to the full Astral trifecta (uv + ruff + ty 0.0.115) and replaced legacy ESLint + Prettier with Biome 2.6.9 (linting and formatting all 30 TS/TSX/Tailwind v4 files in 8ms). Proposed five Ascertain-specific 10x capabilities.',
    artifacts: ['uv + ruff + ty (0 diagnostics)', 'Biome 2.6.9 (8ms check)'],
    commit: '07cf035',
  },
  {
    step: 5,
    title: 'PostgreSQL 18 Upgrade',
    prompt: 'Ensure the stack is running PostgreSQL 18 everywhere.',
    outcome:
      'Upgraded Docker Compose to postgres:18-alpine (with PG 18 /var/lib/postgresql volume layout), Cloud SQL Terraform & deploy scripts to POSTGRES_18, and verified PostgreSQL 18.7 live with Alembic migrations and 120 seeded records.',
    artifacts: ['PostgreSQL 18.7 live', 'Cloud SQL POSTGRES_18'],
    commit: '373d739',
  },
  {
    step: 6,
    title: 'Shipping All Five 10x Forward Deployed Engineer Capabilities',
    prompt: 'Build all five proposed 10x features end to end.',
    outcome:
      'Delivered (1) Redis Pub/Sub real-time SSE streaming on /agents, (2) ANSI X12 278/270 EDI payload generator + Referral Fax/PDF intake parser powered by Gemini 2.5 Flash, (3) 8-case clinical LLM & guardrails evaluation harness scoring 100% across escalation, coding, and faithfulness, (4) everystate conform proving real FastAPI runtime traces conform to PatientWorkflow.tla, and (5) OpenAPI → TypeScript contract generation via openapi-typescript.',
    artifacts: [
      'Redis Pub/Sub SSE',
      'X12 278/270 EDI + PDF intake',
      '8-case Eval Scorecard (100%)',
      'everystate conform (9/9 matched)',
      'openapi-typescript',
    ],
    commit: '2059cb1',
  },
  {
    step: 7,
    title: 'Latest Stable Dependencies & Zero Vulnerabilities',
    prompt: 'Upgrade all packages, dependencies, and base images to their latest versions.',
    outcome:
      'Upgraded frontend to Vite 8 (Rolldown), Vitest 5, Recharts 3, Zod 4, Lucide 1, and Biome 2.6.9 with 0 npm vulnerabilities (-218 legacy packages), updated backend packages via uv lock --upgrade, and bumped Docker/CI runtimes to Python 3.13 and Node 24.',
    artifacts: ['Vite 8 + Vitest 5 + Zod 4', '0 npm vulnerabilities', 'Python 3.13 + Node 24'],
    commit: 'a4c2259',
  },
  {
    step: 8,
    title: 'Transparent Build Log ("How I Built This")',
    prompt:
      'Create a dedicated "How I Built This" page inside the app that documents the cleaned-up prompt history and engineering decisions behind the project.',
    outcome:
      'Built this page (/how-i-built-this) with full prompt transparency, secret redaction, commit traceability, and a summary of real defects caught by the automated verification stack.',
    artifacts: ['/how-i-built-this', 'Full prompt & commit lineage'],
    commit: '113d2b4',
  },
  {
    step: 9,
    title: 'Multi-Model Switching & Head-to-Head Model Comparison Arena',
    prompt:
      'Add model switching and side-by-side comparison of two different models against each other, integrating an Anthropic API key (<ANTHROPIC_API_KEY_REDACTED>, stored only in gitignored .env).',
    outcome:
      'Integrated Anthropic Claude Sonnet 4.6 & Claude Haiku 4.5 alongside Google Gemini 3.5 Flash-Lite / Gemini 3 Flash Preview. Added live model switching on Patient Clinical Summaries and a parallel /compare Model Arena measuring latency, word count, and clinical groundedness side by side.',
    artifacts: [
      'Anthropic Claude 4.6 + Gemini 3.5',
      'Model switcher on patient charts',
      '/compare parallel Model Arena',
    ],
    commit: 'a23f8c8',
  },
  {
    step: 10,
    title: 'Agent-First CLI Wrapper & AGENTS.md',
    prompt:
      'Add a simple CLI wrapping the REST API so AI agents (like Antigravity and Claude Code) can easily operate the app, and add an AGENTS.md guide to the repository.',
    outcome:
      'Built the `ascertain` CLI (`backend/app/cli.py`, packaged via hatchling/uv) with `--json` output covering health, patients, summaries, FHIR R4, notes, Prior Auth dispatch `--wait`, X12 EDI, intake parsing, and LLM comparison, plus a comprehensive AGENTS.md contributor and agent operations guide.',
    artifacts: ['uv run ascertain --json ...', 'AGENTS.md', 'CLI unit tests'],
    commit: '4ed8dc4',
  },
  {
    step: 11,
    title: 'Eliminating Silent Fallback in Model Arena',
    prompt:
      'Flagged that `clinical-synthesizer-v1` appeared in Model A when Gemini hit a 429 rate limit: never show a deterministic template fallback in Model Arena — surface an explicit error message instead.',
    outcome:
      'Switched default Gemini model to `gemini-3.5-flash-lite` (fresh quota), removed the deterministic template from the Arena dropdowns, and changed `/llm/compare` to return explicit `source: "error"` states rendered as clear red alert cards on upstream failure.',
    artifacts: ['Explicit LLM error states', 'gemini-3.5-flash-lite live'],
    commit: 'baaacfd',
  },
  {
    step: 12,
    title: 'Clinical Specificity Rubric & Stress-Test Benchmark Presets',
    prompt:
      'Optimize the Model Arena so differences between models are unmistakable, with clear benchmark cases that highlight speed vs. clinical reasoning depth.',
    outcome:
      'Fixed a substring groundedness bug exposed by live comparison (Claude wrote "Chronic Kidney Disease (CKD) Stage 3" and was unfairly penalized to 67% — upgraded to token-aware matching for 100%), added a Clinical Specificity rubric (vitals, allergies, clinician citations, care plan), and added 3 one-click clinical stress-test presets.',
    artifacts: [
      'Token-aware groundedness',
      'Clinical Specificity rubric',
      '3 benchmark presets + Safety Audit task',
    ],
    commit: '18edd3c',
  },
  {
    step: 13,
    title: 'Review Pass: Fix Real Bugs, Label Extras, Correct the Docs',
    prompt:
      'Review this work against the brief and the job description. Then fix all of the bugs, fix the README and similar issues, and keep the extras but make it obvious in the UI and the README that they are extras.',
    outcome:
      'A review found that the concurrent-edit lock checked the version in Python before writing, so two edits holding the same version could both succeed. It also found CPT keywords matching inside words, an allergy check that ignored which allergy it was, placeholder ICD-10 codes, and evals that only tested the rules they were written for. This round fixes all five and adds a test for each. Extras now sit under their own sidebar heading with an Extra badge and a banner, and the README separates the brief from the extras.',
    artifacts: [
      'UPDATE ... WHERE version = :v',
      'Whole-word CPT rules',
      'Agent-specific contrast allergies',
      'Extra badges + README split',
    ],
    commit: '5d68931',
  },
  {
    step: 14,
    title: 'Second Review Pass on the Fixes',
    prompt: 'Review the fix commit at extra-high effort, then fix everything it finds.',
    outcome:
      'The review found that the new rules still coded "MRI brain with IV contrast" as a no-contrast study, escalated every eligibility check, missed "IV dye" allergies, coded transesophageal echos as transthoracic, and left uncoded prior auths with no way to reach a 278. Imaging codes now depend on the contrast the order states, coding rules apply only to prior auths, approvers can enter missing codes, and the LLM prompt tells the model not to invent codes. The pass also fixed list paging during filter changes, case-insensitive filters and the dashboard age date.',
    artifacts: ['Contrast-aware imaging codes', 'Coder codes on approval', '19 rule cases'],
    commit: '4bb786c',
  },
  {
    step: 15,
    title: 'Adopting shadcn/ui on Base UI',
    prompt:
      "What's the hot 2026 React design library, can we use it? What are we using now? ... Yeah, add shadcn.",
    outcome:
      "The app had no component library, only hand-written Tailwind. Added shadcn/ui on Base UI (its default since July 2026) where keyboard and focus handling matter most: form inputs, selects, the mobile navigation sheet and Sonner toasts behind the existing pushToast API. Pointed shadcn's color tokens at the existing teal palette so there is one theme and one dark mode, and kept the current font instead of the preset's Geist.",
    artifacts: ['shadcn/ui + Base UI', 'Mobile nav Sheet', 'Sonner toasts'],
    commit: '2ae2af2',
  },
  {
    step: 16,
    title: 'UX and User-Journey Review',
    prompt:
      'Find any remaining issues in the codebase, especially from a UX/UI user-journey perspective. ... Yes, fix all 15.',
    outcome:
      "Walking the journeys in a browser confirmed four bugs: the header search did nothing on the roster, Back from a chart lost the search, DOB showed a day early west of UTC, and the Agents picker could show one patient while submitting another. Roster state now lives in the URL. Allergies show in the chart header. Notes ask before deleting. Edit conflicts keep the user's changes and list what someone else changed. An error boundary keeps the sidebar on screen if a page fails to load.",
    artifacts: ['URL-driven roster', '409 conflict recovery', 'Error boundary'],
    commit: 'f759ee2',
  },
  {
    step: 17,
    title: 'Public GitHub Repository',
    prompt: 'Create a public GitHub repo and push it.',
    outcome:
      'Before publishing, scanned every commit for API keys and private keys and confirmed the real keys in the local .env never appear in history. Created the public repo and pushed main.',
    artifacts: ['Secret scan of full history', 'Public repo'],
  },
  {
    step: 18,
    title: 'First CI Run on GitHub',
    prompt: 'Check if CI passed and fix any failures.',
    outcome:
      "All 31 backend tests passed, but coverage read 84% against the 89% gate. Coverage on Python 3.13 was losing track of SQLAlchemy's greenlets after each awaited query; locally, Python 3.15 hid the gap. One coverage setting fixed it. Midway, the laptop disk filled up and Docker's build cache had become corrupt; pruning it freed 14 GB.",
    artifacts: ['concurrency = greenlet', 'All 4 CI jobs green'],
    commit: '8b08b34',
  },
  {
    step: 19,
    title: 'Current Versions, Zero Warnings',
    prompt: 'Update them ... fix all warnings please and all versions.',
    outcome:
      'Moved CI actions off Node 20, moved to Python 3.15, Node 26 LTS, nginx 1.30, Redis 8, ty 1.0 and TypeScript 7, and pinned uv. TypeScript 7 drops baseUrl and the compiler API that openapi-typescript needs, so codegen now runs from its own folder with TypeScript 5. Postgres stays on 18, the newest Cloud SQL offers. CI now shows no warnings.',
    artifacts: ['TypeScript 7', 'Python 3.15', '0 CI warnings'],
    commit: '6fa331c',
  },
  {
    step: 20,
    title: 'Low-Cost Deploy to Google Cloud',
    prompt:
      "I want to get this deployed on GCP, but I don't want to spend a lot. Is there an easy way? ... Cloud SQL. ... Billing is reopened, go ahead and deploy.",
    outcome:
      "Deployed to a new project on two Cloud Run services that scale to zero, plus the smallest Cloud SQL Postgres, for about $9 a month, with a $15 budget alert. The old script could not have worked: it asked for a tier that Postgres 18's default edition lacks, and it set a new database password on every run. Redis is now optional, so the deploy needs no Redis or worker, and the Agents page stops reconnecting when there is no live stream, so an open tab doesn't keep an instance billed. LLM keys go to Secret Manager.",
    artifacts: ['Cloud Run + Cloud SQL', 'Secret Manager', '~$9/month'],
    commit: '105c7c6',
  },
  {
    step: 21,
    title: 'Terraform to Match the Deploy Script',
    prompt: 'Update the Terraform to match the deploy script, and update the prompt history.',
    outcome:
      'Rewrote the Terraform to build the same low-cost setup as the script, on the current Google provider, and checked it with a read-only plan against the live project: 7 resources taken over, nothing destroyed. Fixed cloudbuild.yaml, which pointed at a secret that did not exist and left Redis on. Added steps 15 to 21 to this page.',
    artifacts: ['Terraform = deploy.sh', 'adopt_existing.tf.example', 'Plan: 0 to destroy'],
  },
];

const CAUGHT_BUGS = [
  {
    title: 'Coverage Gate Failed Only on CI',
    detector: 'GitHub Actions (first run)',
    detail:
      'Coverage read 84% on CI and 90% locally. Python 3.13 (CI) does not follow the greenlets SQLAlchemy\'s async engine runs queries in, so every line after an awaited query counted as missed. Python 3.15 (local) traces them anyway. Setting concurrency = ["greenlet", "thread"] fixed it.',
  },
  {
    title: 'Date of Birth Shown a Day Early',
    detector: 'UX review in the browser',
    detail:
      'new Date("1964-07-27") means UTC midnight, which displays as July 26 anywhere west of UTC. Date-only values are now parsed as local calendar dates.',
  },
  {
    title: 'Agents Page Could Submit a Different Patient Than It Showed',
    detector: 'UX review in the browser',
    detail:
      'The picker loaded only the first 120 patients. When a chart linked to patient 121+, the select displayed the first option while the form submitted the linked patient. The picker now searches the whole roster and always includes the linked patient.',
  },
  {
    title: 'Deploy Script Could Never Have Worked',
    detector: 'Review before the first real deploy',
    detail:
      'Cloud SQL Postgres 18 defaults to Enterprise Plus, which has no db-f1-micro tier, and the script made a new random database password on every run. It now asks for the Enterprise edition, keeps the URL in Secret Manager, and reuses it.',
  },
  {
    title: "Docker Build Copied the Host's node_modules",
    detector: 'Version upgrade review',
    detail:
      "The frontend Dockerfile ran npm ci and then COPY . ., overwriting the Linux install with the Mac's node_modules (native binaries included), plus coverage and dist. Added .dockerignore files.",
  },
  {
    title: 'Optimistic Lock Checked in Python, Not in the UPDATE',
    detector: 'Manual code review',
    detail:
      'update_patient compared the client version to the loaded row, then wrote without a version condition, so two edits holding version 1 could both succeed. The TLA+ model assumed an atomic check the code did not have. The version check now sits in the UPDATE WHERE clause, version is required, and a test commits a write behind the session to prove the stale edit gets 409.',
  },
  {
    title: 'CPT Keywords Matched Inside Words',
    detector: 'Manual code review',
    detail:
      'The keyword "ct" matched "Electrocardiogram", "cholecystectomy" and "injection", coding them as a contrast CT. Rules now use whole-word patterns, and any service the table cannot place is left uncoded and escalated instead of guessed.',
  },
  {
    title: 'Allergy Check Ignored the Allergy',
    detector: 'Manual code review',
    detail:
      'Any allergy plus the word "contrast" escalated the order, so penicillin blocked a contrast CT while an iodinated-contrast allergy blocked a gadolinium MRI. The check now matches iodinated allergies to CT, gadolinium allergies to MRI, and treats an unnamed "contrast" allergy as a conflict for both.',
  },
  {
    title: 'Placeholder Codes and Circular Evals',
    detector: 'Manual code review',
    detail:
      'Unmapped conditions were coded R69 ("illness, unspecified") and empty tasks fell back to Z00.00/99214 in the 278. Those placeholders are gone, and the 278 endpoint now refuses an uncoded task. I relabelled the eval cases, which only tested rules written for them, as rule regression cases and grew the set from 8 to 13.',
  },
  {
    title: 'Naive Substring Groundedness Penalizing Valid Clinical Abbreviations',
    detector: 'Live Side-by-Side Model Arena Review',
    detail:
      'Claude Sonnet 4.6 accurately wrote "Chronic Kidney Disease (CKD) Stage 3" and cited exact vitals and attending doctors, but substring matching scored it 67% because of the inserted "(CKD)". Replaced with token-aware matching plus a dedicated Clinical Specificity rubric.',
  },
  {
    title: 'Production Rollup Circular Chunk Split',
    detector: 'Playwright E2E against Docker Nginx',
    detail:
      'Manual chunk splitting between React and TanStack Query passed Vitest unit tests but caused a blank page in the production Nginx bundle. Playwright E2E caught it immediately and verified the fix.',
  },
  {
    title: 'Contrast Allergy Escalation Threshold Gap',
    detector: 'Golden Clinical Eval Harness (evals/run_evals.py)',
    detail:
      'Initial confidence penalty (-0.12 from 0.94 -> 0.82) left contrast-allergy MRI orders just above the 0.80 auto-escalation cutoff. The eval harness flagged 62% escalation accuracy and drove a hard safety rule that always escalates allergy conflicts (now 100%).',
  },
  {
    title: 'Background Worker Healthcheck Inheritance',
    detector: 'Docker Compose --wait',
    detail:
      'Reusing the backend image caused the Redis worker container to inherit the HTTP /health probe. Adding a dedicated Redis-ping healthcheck made all 5 containers report healthy reliably.',
  },
];

export default function HowIBuiltThisPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <ExtraBanner>
        The prompts I gave the AI coding agent, what came out, and the defects I caught in review.
      </ExtraBanner>
      {/* Header */}
      <header className="space-y-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300">
            <BookOpen className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            How I Built This
          </h1>
        </div>
        <p className="max-w-[70ch] text-sm leading-relaxed text-[var(--ink-secondary)]">
          This application was engineered through an iterative, human-directed AI workflow — pairing
          crisp architectural specifications with hard automated verification gates (
          <code className="font-mono text-xs">ty</code>,{' '}
          <code className="font-mono text-xs">ruff</code>,{' '}
          <code className="font-mono text-xs">Biome</code>,{' '}
          <code className="font-mono text-xs">everystate</code> TLA+ model checking &amp; trace
          conformance, clinical evals, and full-stack Playwright E2E tests). Below is the complete,
          cleaned-up prompt log (with credentials redacted) and what each iteration shipped.
        </p>

        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <Link
            to="/architecture"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
          >
            Inspect Live Architecture Diagram
          </Link>
          <Link
            to="/agents"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
          >
            Try the AI Prior Auth Queue
          </Link>
        </div>
      </header>

      {/* Prompt Timeline */}
      <section aria-labelledby="prompt-timeline-heading" className="space-y-4">
        <h2
          id="prompt-timeline-heading"
          className="text-lg font-semibold tracking-[-0.01em] text-[var(--ink-primary)]"
        >
          Prompt-by-Prompt Build Log
        </h2>

        <ol className="relative space-y-5 border-l border-[var(--border-subtle)] pl-6">
          {PROMPT_LOG.map((entry) => (
            <li key={entry.step} className="relative">
              <span
                aria-hidden="true"
                className="absolute -left-[33px] top-1 flex h-6 w-6 items-center justify-center rounded-full border border-teal-600/30 bg-[var(--surface-card)] font-mono text-[11px] font-semibold text-teal-700 tabular-nums dark:border-teal-400/30 dark:text-teal-300"
              >
                {entry.step}
              </span>

              <article className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                    {entry.title}
                  </h3>
                  {entry.commit && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink-secondary)]">
                      <GitCommitHorizontal className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                      {entry.commit}
                    </span>
                  )}
                </div>

                {/* Cleaned-up User Prompt */}
                <blockquote className="mt-3 rounded-lg bg-[var(--surface-canvas)] px-4 py-3 text-sm leading-relaxed text-[var(--ink-primary)]">
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                    <Sparkles className="h-3 w-3" />
                    Prompt
                  </div>
                  “{entry.prompt}”
                </blockquote>

                {/* Engineering Outcome */}
                <p className="mt-3 max-w-[70ch] text-sm leading-relaxed text-[var(--ink-secondary)]">
                  {entry.outcome}
                </p>

                {/* Key Deliverables */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {entry.artifacts.map((artifact) => (
                    <span
                      key={artifact}
                      className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink-primary)]"
                    >
                      <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      {artifact}
                    </span>
                  ))}
                </div>
              </article>
            </li>
          ))}
        </ol>
      </section>

      {/* Real Bugs Caught by Automated Verification */}
      <section
        aria-labelledby="verification-catches-heading"
        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
      >
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <h2
            id="verification-catches-heading"
            className="text-base font-semibold tracking-[-0.01em] text-[var(--ink-primary)]"
          >
            Real Defects Caught During Verification
          </h2>
        </div>
        <p className="mt-1 text-xs text-[var(--ink-muted)]">
          Why we layered unit tests, clinical evals, formal verification, and containerized E2E
          tests instead of relying on unit tests alone:
        </p>

        <div className="mt-4 divide-y divide-[var(--border-subtle)]">
          {CAUGHT_BUGS.map((bug) => (
            <div key={bug.title} className="py-3.5 first:pt-1 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--ink-primary)]">{bug.title}</span>
                <span className="rounded bg-amber-50 px-2 py-0.5 font-mono text-[11px] text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                  Caught by: {bug.detector}
                </span>
              </div>
              <p className="mt-1 max-w-[72ch] text-xs leading-relaxed text-[var(--ink-secondary)]">
                {bug.detail}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
