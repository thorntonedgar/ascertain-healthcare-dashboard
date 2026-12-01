# Ascertain Health — Clinical Patient Management Dashboard

A production-ready full-stack healthcare patient management dashboard built with **React 19 (TypeScript)**, **FastAPI**, **PostgreSQL 18**, **Redis 7**, **Alembic**, **everystate (TLA+ formal verification)**, **Docker**, and **GCP Cloud Run** infrastructure.

---

## Highlights

- **Core Clinical Workflows**: Full patient CRUD, clinical notes timeline, synthesized patient summaries (live **Gemini 2.5 Flash** LLM with Redis TTL caching & automatic deterministic fallback + SOAP note structuring assistant), dashboard overview with acuity & blood group charts, **HL7 FHIR R4 Bundle export**, and 404 handling.
- **Redis Cache + Async AI Clinical Operations Agent Queue (`/agents`)**: Dedicated Redis-backed FIFO worker (`worker` service in Docker Compose) automating **Prior Authorization (X12 278)**, **Specialist Referrals**, **Eligibility Checks (X12 270/271)**, and **Chart Audits** with ICD-10/CPT code mapping, deterministic clinical safety guardrails, and human-in-the-loop escalation approval.
- **Interactive System Design Diagram (`/architecture`)**: Built-in clickable SVG architecture topology with live PostgreSQL, Redis, queue depth, and Gemini LLM telemetry.
- **Performance at Scale**: Seeds **120 realistic patients** with clinical notes on startup; renders 100+ patients smoothly via `@tanstack/react-virtual` (plus paginated mode), route-level `React.lazy` code splitting, memoized rows, and debounced/deferred non-blocking search.
- **Reliability & Concurrency**: Optimistic locking (`version`) on patient updates prevents lost concurrent clinician edits (returns `409 Conflict`), RFC-style structured JSON errors, structured JSON request logging middleware with `X-Request-ID` & latency headers, and Alembic PostgreSQL migrations.
- **Formal Verification (`everystate`)**: TLA+ specification ([formal/PatientWorkflow.tla](formal/PatientWorkflow.tla)) exhaustively model-checked with `everystate` (Rust TLA+ checker) — **3.7M+ states generated, 290k+ distinct states, 0 invariant violations** proving referential integrity (`NoOrphanedNotes`), optimistic lock safety (`PositiveVersions`), and summary consistency (`SummaryConsistency`).
- **Quality & Testing**:
  - Backend: `ruff` + `mypy --strict` + `pytest` (**97%+ branch & line coverage**)
  - Frontend: `tsc --noEmit` + `eslint` + `vitest` (**91%+ line coverage**)
  - E2E: Playwright browser journeys against the live Dockerized stack
  - CI/CD: GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) + Google Cloud Build ([deploy/gcp/cloudbuild.yaml](deploy/gcp/cloudbuild.yaml))
- **GCP Deployment Ready**: Multi-stage Cloud Run containers, Terraform IaC ([deploy/gcp/terraform/](deploy/gcp/terraform/)), and a one-command deployment script ([deploy/gcp/deploy.sh](deploy/gcp/deploy.sh)).

---

## Architecture

```text
┌────────────────────────────────────────────────────────────────────┐
│  React 19 + TypeScript + Vite + Tailwind CSS v4 (Nginx / Port 3000)│
│  TanStack Query · TanStack Virtual · React Hook Form + Zod · Charts│
└───────────────────────────────┬────────────────────────────────────┘
                                │ /api/* (reverse proxy)
                                ▼
┌────────────────────────────────────────────────────────────────────┐
│  FastAPI + SQLAlchemy 2.0 Async + Pydantic v2 (Port 8000)          │
│  Request Logging · Optimistic Locking · LLM Summary / SOAP Assist  │
└───────────────────────────────┬────────────────────────────────────┘
                                │ asyncpg + Alembic Migrations
                                ▼
┌────────────────────────────────────────────────────────────────────┐
│  PostgreSQL 18 (Port 5432) — 120 seeded patients + clinical notes  │
└────────────────────────────────────────────────────────────────────┘
```

---

## Quick Start (Docker Compose)

1. Copy the environment template (optional — sensible defaults work out of the box):
   ```bash
   cp .env.example .env
   ```
   *(Optionally set `GEMINI_API_KEY` or `OPENAI_API_KEY` in `.env` to enable live LLM clinical summaries; without a key, the built-in deterministic clinical synthesizer runs automatically.)*

2. Launch PostgreSQL, FastAPI, and the React dashboard:
   ```bash
   docker compose up --build
   ```

3. Open the application:
   - **Dashboard UI**: http://localhost:3000
   - **FastAPI OpenAPI Docs**: http://localhost:8000/docs
   - **Health Check**: http://localhost:8000/health (`{"status": "ok"}`)

### Hot-Reloading Development in Docker

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```
- Frontend Vite HMR: http://localhost:5173
- Backend auto-reload: http://localhost:8000

---

## Local Development (Without Docker)

### Backend
```bash
cd backend
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

---

## Testing, Linting & Formal Verification

Run the entire verification suite with `make test`, or individually:

```bash
# Backend: lint, strict mypy, pytest with coverage
cd backend && uv run ruff check app tests && uv run mypy app tests && uv run pytest

# Frontend: typecheck, eslint, vitest with coverage, production build
cd frontend && npm run typecheck && npm run lint && npm run test:coverage && npm run build

# Formal Verification: exhaustive TLA+ model checking via everystate
./formal/verify.sh

# End-to-End (against running Docker Compose stack on http://localhost:3000)
cd e2e && npm install && npx playwright install chromium && npx playwright test
```

---

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Liveness check (`{"status": "ok"}`) |
| `GET` | `/health/ready` | Readiness check verifying PostgreSQL connectivity |
| `GET` | `/patients` | Paginated list with `q`, `status`, `blood_type`, `sort_by`, `sort_dir` |
| `GET` | `/patients/stats` | Aggregated clinical telemetry & priority attention queue |
| `GET` | `/patients/{id}` | Retrieve single patient |
| `POST` | `/patients` | Create patient |
| `PUT` | `/patients/{id}` | Update patient (supports optimistic concurrency `version`) |
| `DELETE` | `/patients/{id}` | Delete patient (cascades to notes) |
| `GET` | `/patients/{id}/notes` | List patient clinical notes |
| `POST` | `/patients/{id}/notes` | Add clinical note (`timestamp`, `content`, `category`, `author`) |
| `DELETE` | `/patients/{id}/notes/{note_id}` | Delete clinical note |
| `GET` | `/patients/{id}/summary` | Synthesize clinical summary (LLM or deterministic fallback) |
| `POST` | `/patients/{id}/notes/assist` | Format rough note draft into SOAP structure |

---

## Agent-First CLI (`ascertain`) & `AGENTS.md`

Use the built-in CLI to drive patients, clinical summaries, Prior Auth jobs, X12 EDI exports, FHIR R4 bundles, and multi-model comparisons directly from a terminal or AI agent (Claude Code, Antigravity, Codex). Pass `--json` for machine-readable output:

```bash
uv run --directory backend ascertain --json health
uv run --directory backend ascertain --json patients list --status critical --limit 5
uv run --directory backend ascertain --json agents dispatch <PATIENT_ID> --payer "Aetna" --procedure "MRI Brain" --wait
uv run --directory backend ascertain agents edi <TASK_ID>
uv run --directory backend ascertain --json llm compare <PATIENT_ID> --model-a gemini:gemini-2.5-flash --model-b anthropic:claude-sonnet-4-6
```

See [AGENTS.md](AGENTS.md) for full AI agent operating instructions, verification gates, and architecture invariants.

---

## Deploying to Google Cloud Platform (GCP)

Two turnkey deployment paths are included:

### Option A: One-Command Cloud Run + Cloud SQL Script
```bash
gcloud auth login
export GCP_PROJECT_ID="your-gcp-project-id"
export GCP_REGION="us-central1"
export GEMINI_API_KEY="optional-gemini-key"
./deploy/gcp/deploy.sh
```

### Option B: Terraform + Cloud Build CI/CD
- Provision infrastructure with Terraform in [deploy/gcp/terraform/](deploy/gcp/terraform/):
  ```bash
  cd deploy/gcp/terraform
  terraform init
  terraform apply -var="project_id=your-gcp-project-id" -var="db_password=strong-password"
  ```
- Connect [deploy/gcp/cloudbuild.yaml](deploy/gcp/cloudbuild.yaml) to a Cloud Build trigger for automated deployments on push.
