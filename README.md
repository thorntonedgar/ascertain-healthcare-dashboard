# Ascertain Health: Patient Dashboard

A patient management dashboard for a medical practice. React 19 + TypeScript on the front, FastAPI + PostgreSQL on the back, all started by one `docker compose up`.

The repo has two layers:

1. **The take-home brief.** Parts 1 to 5 plus a few stretch goals. This is the part to grade.
2. **Extras.** Work beyond the brief, aimed at the Forward Deployed Engineer role: a prior-auth agent, X12 output, FHIR export, a model comparison page and more. The UI marks every extra with an amber **Extra** badge, groups the extra pages under their own sidebar heading, and puts a banner on each one. You can ignore all of it and the brief still stands on its own.

## Quick start

```bash
cp .env.example .env        # optional; defaults work without it
docker compose up --build
```

- Dashboard: http://localhost:3000
- API docs: http://localhost:8000/docs
- Health check: http://localhost:8000/health returns `{"status": "ok"}`

The backend runs Alembic migrations, then seeds 120 patients with notes if the database is empty. No API key is needed: without one, summaries come from a template. Add `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` to `.env` to use an LLM.

Hot reload for both apps:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

Frontend on http://localhost:5173, backend on http://localhost:8000.

## The brief

### What maps to what

| Brief | Where |
|---|---|
| Vite + React + TS, UI, state, routing, styling | Vite 8; [shadcn/ui](https://ui.shadcn.com) on Base UI for form controls, selects, the mobile sidebar and toasts; Tailwind CSS v4; TanStack Query for server state; React Router 7 |
| Lint, format, TS config | Biome (lint + format), `tsc --strict` |
| `GET /health` | [backend/app/api/health.py](backend/app/api/health.py) |
| Schema others can recreate | Alembic migrations in [backend/alembic/versions/](backend/alembic/versions/) |
| Seed 15–20 patients on startup | 120 patients, [backend/app/services/seed.py](backend/app/services/seed.py) |
| Patient CRUD with pagination | [backend/app/api/patients.py](backend/app/api/patients.py) |
| Header, sidebar, main area, responsive | [frontend/src/components/AppLayout.tsx](frontend/src/components/AppLayout.tsx) |
| PatientList: search, filter, sort, pagination | [frontend/src/components/PatientList.tsx](frontend/src/components/PatientList.tsx) |
| Routes `/`, `/patients`, `/patients/:id`, 404 | [frontend/src/App.tsx](frontend/src/App.tsx) |
| Notes endpoints + summary endpoint | [backend/app/api/notes.py](backend/app/api/notes.py), [summary_service.py](backend/app/services/summary_service.py) |
| Notes and summary in the detail view | `PatientNotesPanel`, `PatientSummaryPanel` |
| Patient form, client + server validation | React Hook Form + Zod; server 422 errors map back onto fields |
| Dockerfiles, compose, `.env.example` | [backend/Dockerfile](backend/Dockerfile), [frontend/Dockerfile](frontend/Dockerfile), [docker-compose.yml](docker-compose.yml) |

### Stretch goals done

- **Performance:** a virtualized list (TanStack Virtual) that loads 100 rows at a time as you scroll, with a paginated mode beside it; route-level code splitting; memoized rows.
- **Backend:** sort and filter query parameters, request logging middleware (JSON lines with `X-Request-ID` and latency), Alembic.
- **UI:** dark/light theme, filters for status and blood type, dashboard charts.
- **Testing:** pytest API tests, Vitest component tests, Playwright journeys.
- **DX:** GitHub Actions CI, hot reload in Docker.

The brief asked for one or two of these. I did more, and the extras go further still. I've kept them separate so the core is easy to judge alone.

### Design choices worth knowing

- **UI components.** shadcn/ui copies component source into `frontend/src/components/ui/`, so the code is ours to read and change, and Base UI underneath supplies keyboard handling, focus management and ARIA. I used it where those matter most: inputs, selects, the mobile navigation sheet and toasts. The list, charts and page layouts stay plain Tailwind. shadcn's color tokens point at the app's existing teal palette in `index.css`, so both share one theme and one dark mode.

- **Search doesn't block typing.** Input is debounced (200 ms) and passed through `useDeferredValue`; TanStack Query keeps the previous results on screen while the next page loads.
- **Concurrent edits.** Every patient has a `version`. `PUT` must send it, and the check happens inside the SQL statement (`UPDATE ... WHERE id = :id AND version = :v`). If someone else saved first, no row matches and the API returns `409`, so neither edit is lost.
- **Errors.** Every error has the same shape: `{"error": {"code", "message", "details", "request_id"}}`. Validation errors return 422 with one entry per field, and the form shows each one under its input. Unknown filter values return 422 rather than an empty list.
- **Summaries.** `GET /patients/{id}/summary` builds identifiers, conditions, allergies, risk flags and a narrative from the notes. It uses an LLM if a key is set and falls back to a template if not, or if the call fails. Redis caches results, and any patient or note change clears the cache.
- **Dashboard counts** come from SQL `GROUP BY` queries, and list pages count notes in one grouped query rather than loading every note.

### API (brief)

| Method | Path | Notes |
|---|---|---|
| GET | `/health`, `/health/ready` | `ready` also checks the database |
| GET | `/patients` | `page`, `page_size` (≤500), `q`, `status`, `blood_type`, `sort_by`, `sort_dir` |
| GET | `/patients/stats` | Dashboard counts and attention queue |
| GET / PUT / DELETE | `/patients/{id}` | `PUT` requires `version`; stale version → 409 |
| POST | `/patients` | 201; duplicate MRN → 409 |
| GET / POST | `/patients/{id}/notes` | Note takes `timestamp`, `content`, optional `category`, `author` |
| DELETE | `/patients/{id}/notes/{note_id}` | 204 |
| GET | `/patients/{id}/summary` | `refresh=true` skips the cache |

## Extras (beyond the brief)

The UI marks every extra with an **Extra** badge. They are demos, not production features, and each comes with a caveat:

| Extra | What it does | Caveat |
|---|---|---|
| **Prior Auth Agent** (`/agents`) | Queues prior-auth, referral, eligibility and audit jobs on Redis; a worker maps ICD-10/CPT codes, runs safety rules, drafts a packet and streams progress over SSE. Escalated jobs wait for a person to approve them; for an uncoded prior auth, the approver types in the missing ICD-10 or CPT/HCPCS code. | Codes come from small lookup tables (14 conditions, 17 CPT rules). Anything it can't map stays uncoded and escalates, never guessed. Imaging orders must say whether they use contrast. The "rule score" is a hand-weighted number, not a probability. |
| **Allergy and escalation rules** | Escalates critical patients and contrast allergies (iodinated for CT and angiography, gadolinium for MRI, an unnamed "contrast" or "IV dye" allergy for both). Prior auths also escalate for missing conditions or unmapped codes; eligibility, referral and audit jobs do not need codes. | Hand-written rules, not a clinical decision system. |
| **X12 278 / 270** | Builds a sample interchange for a finished job. | Placeholder sender/receiver IDs; nothing goes to a payer. Refuses to build a 278 for an uncoded job. |
| **Fax / PDF intake** | Pulls patient, payer and procedure from a referral PDF or text, by LLM or regex. | No OCR; scanned faxes need a text layer. |
| **FHIR R4 export** | `GET /patients/{id}/fhir` returns a Bundle with Patient, Condition, AllergyIntolerance and DocumentReference resources. | Not checked against a FHIR validator. |
| **SOAP assist and model picker** | Restructures a rough note as SOAP; lets you choose the summary model. | |
| **Model Arena** (`/compare`) | Runs two models on the same chart side by side. | Groundedness and specificity scores are string checks against the chart. |
| **Rule regression cases** | `backend/evals/` holds 19 cases for the coding and escalation rules. | They test the rules, not an LLM. Only `--live-llm` sends the summary check through a model. |
| **TLA+ model** (`formal/`) | Models the patient lifecycle and version check; `everystate` explores 3.7M states with no violations, and `everystate conform` checks a recorded API run against the model. | Checks the design, not the code. Needs the `everystate` binary. |
| **CLI** | `uv run --directory backend ascertain --json ...` drives the API from a shell or an AI agent. See [AGENTS.md](AGENTS.md). | |
| **GCP deploy** (`deploy/gcp/`) | Ran on Cloud Run and Cloud SQL for the demo, then taken down to stop billing. One command brings it back; see "Deploying to Google Cloud" below. | Runs without Redis or the worker to keep cost down. |
| **Architecture** and **How I Built This** pages | A system diagram with live health readings, and the prompt log from building this with an AI coding agent, including the defects caught in review. | |

## Tests and checks

```bash
make test       # everything below except Playwright
make gen-types  # regenerate openapi.json and the TypeScript API types
```

- Backend: `ruff`, `ty`, `mypy --strict`, `pytest` (26 tests, about 90% branch + line coverage, gate at 89%), then the 19 rule cases.
- Frontend: `tsc --noEmit`, `biome check`, `vitest` (18 tests), `vite build`.
- Formal: `everystate` model check and trace check.
- End to end, against the running compose stack:

  ```bash
  cd e2e && npm install && npx playwright install chromium
  BASE_URL=http://localhost:3000 npx playwright test
  ```

## Running without Docker

You need PostgreSQL and Redis running locally; set `DATABASE_URL` and `REDIS_URL` to match.

```bash
cd backend && uv sync && uv run alembic upgrade head && uv run uvicorn app.main:app --reload
cd frontend && npm install && npm run dev
```

## Deploying to Google Cloud

`deploy/gcp/deploy.sh` puts the app on two Cloud Run services and the smallest Cloud SQL Postgres 18 instance. It costs about $9 a month, nearly all of it the database, and about $1 a month with the database paused.

The demo deploy is no longer running. To bring it back, create a project, link billing, and run the deploy command below; it creates everything from scratch and prints the new URLs. To take it down again, delete the project:

```bash
gcloud projects delete ascertain-demo-XXXX
```

One-time setup, in a project of its own:

```bash
gcloud projects create ascertain-demo-XXXX
gcloud billing projects link ascertain-demo-XXXX --billing-account=YOUR_ACCOUNT_ID
```

Deploy, or redeploy after changes:

```bash
GCP_PROJECT_ID=ascertain-demo-XXXX ./deploy/gcp/deploy.sh
```

Add `INCLUDE_LLM_KEYS=1` to send the Gemini, Anthropic and OpenAI keys from `.env` to Secret Manager. Without it, the live demo uses the template summaries, so nobody can spend your LLM credit.

Pause the database between demos, and start it again before showing the app:

```bash
GCP_PROJECT_ID=ascertain-demo-XXXX ./deploy/gcp/db.sh stop
```

```bash
GCP_PROJECT_ID=ascertain-demo-XXXX ./deploy/gcp/db.sh start
```

What the script does to keep cost down:

- **Database:** Cloud SQL Enterprise edition `db-f1-micro`, a 10 GB HDD that doesn't grow on its own, no backups, one zone.
- **Cloud Run:** both services scale to zero, CPU is billed only during requests, and each service is capped at 2 instances.
- **No Redis or worker:** `REDIS_URL` is empty, so agent jobs run inside the request and summaries aren't cached.
- **Images:** tagged with the commit SHA, and only the 3 newest per service are kept.
- **Secrets:** the database URL and any LLM keys live in Secret Manager, not in plain environment variables.

### Terraform and Cloud Build

`deploy/gcp/terraform/` builds the same setup as Terraform. Terraform doesn't build images, so push them first, then apply with the same tag:

```bash
gcloud builds submit backend --tag us-central1-docker.pkg.dev/ascertain-demo-XXXX/ascertain-health/backend:$(git rev-parse --short HEAD)
```

```bash
gcloud builds submit frontend --tag us-central1-docker.pkg.dev/ascertain-demo-XXXX/ascertain-health/frontend:$(git rev-parse --short HEAD)
```

```bash
cd deploy/gcp/terraform && terraform init && terraform apply -var project_id=ascertain-demo-XXXX -var image_tag=$(git rev-parse --short HEAD)
```

Pass `-var 'llm_api_keys={GEMINI_API_KEY="..."}'` to store LLM keys, and `-var db_running=false` to pause the database. To manage a project that `deploy.sh` already set up, copy `adopt_existing.tf.example` to `adopt_existing.tf` before the first apply. Terraform then takes over the existing resources instead of recreating them. A dry run (`terraform plan`) against the live project shows no deletions.

`deploy/gcp/cloudbuild.yaml` rebuilds both images and redeploys with the same settings, keeping any LLM key secrets the service already has:

```bash
gcloud builds submit --config deploy/gcp/cloudbuild.yaml --substitutions SHORT_SHA=$(git rev-parse --short HEAD)
```

## What I'd do next, and what I left out

- **Auth and audit.** No login, roles or PHI access log. Those come first before any real data.
- **Coding.** The lookup tables are a stand-in. A real deployment needs a licensed code set, payer-specific rules, and a person to review anything uncoded.
- **Questions for a practice before building prior auth for real:** which payers and services cause the most denials, where staff rekey data today, which EHR holds the source of truth, and who signs off an escalation.
