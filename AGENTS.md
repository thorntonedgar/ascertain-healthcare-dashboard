# AGENTS.md — Ascertain Health Agent & Contributor Guide

This repository is designed to be operated, tested, and extended by both human engineers and AI coding/operations agents (Claude Code, Antigravity, Codex, Cursor).

---

## 1. Repository Layout

- `backend/` — FastAPI async API, SQLAlchemy 2.0 ORM, PostgreSQL 18 + Alembic migrations, Redis 8 cache & FIFO queue, async AI agent worker (`app/worker.py`), ANSI X12 278/270 EDI & Fax/PDF intake (`app/services/edi_service.py`), clinical eval harness (`evals/`), and the `ascertain` CLI (`app/cli.py`).
- `frontend/` — React 19 + TypeScript + Vite 8 (Rolldown) + Tailwind CSS v4 + TanStack Query/Virtual + Biome 2.6.9 + Vitest 5.
- `formal/` — `everystate` (Rust TLA+) specification (`PatientWorkflow.tla`), model config (`PatientWorkflow.cfg`), and runtime trace conformance (`trace.jsonl`).
- `e2e/` — Playwright end-to-end browser tests targeting the full Docker Compose stack.
- `deploy/gcp/` — Google Cloud Run + Cloud SQL (`POSTGRES_18`) Terraform IaC, Cloud Build CI/CD, and one-command `deploy.sh`.

---

## 2. Operating the Live App with the `ascertain` CLI

When the stack is running (`docker compose up -d --build --wait`), agents can drive every clinical workflow directly from the shell using `uv run --directory backend ascertain` with `--json` for structured output:

```bash
# 1. Check PostgreSQL 18, Redis 8, queue depth, and active LLM models
uv run --directory backend ascertain --json health

# 2. Search critical patients
uv run --directory backend ascertain --json patients list --status critical --limit 5

# 3. Synthesize a clinical summary with a specific LLM
uv run --directory backend ascertain --json patients summary <PATIENT_ID> --model anthropic:claude-sonnet-4-6

# 4. Dispatch a Prior Auth (X12 278) job onto Redis and wait for the worker
uv run --directory backend ascertain --json agents dispatch <PATIENT_ID> \
  --payer "BlueCross BlueShield" \
  --procedure "MRI Brain with and without contrast (CPT 70553)" \
  --workflow prior_auth \
  --wait

# 5. Export the ANSI X12 278 EDI interchange envelope for a completed task
uv run --directory backend ascertain agents edi <TASK_ID>

# 6. Parse an inbound referral fax or PDF document
uv run --directory backend ascertain --json agents intake --file /path/to/referral.pdf

# 7. Compare Google Gemini vs Anthropic Claude head-to-head on a patient chart
uv run --directory backend ascertain --json llm compare <PATIENT_ID> \
  --model-a gemini:gemini-3.5-flash-lite \
  --model-b anthropic:claude-sonnet-4-6 \
  --task clinical_summary

# 8. Export a patient chart as an HL7 FHIR R4 Bundle
uv run --directory backend ascertain --json patients fhir <PATIENT_ID>
```

Set `ASCERTAIN_API_URL=http://localhost:3000/api` (or `--api-url`) to target the Nginx proxy or a deployed GCP Cloud Run URL.

---

## 3. Verification & Quality Gates (Run Before Every Commit)

```bash
# Full local verification (backend + evals + frontend + everystate model check & trace conform)
make test

# Regenerate OpenAPI JSON & TypeScript contracts after any FastAPI schema change
make gen-types

# Individual toolchains
cd backend && uv run ruff check app tests && uv run ty check app tests && uv run mypy app tests && uv run pytest
cd backend && PYTHONPATH=. uv run python evals/run_evals.py
cd frontend && npm run typecheck && npm run lint && npm run test:coverage && npm run build
./formal/verify.sh
cd e2e && BASE_URL=http://localhost:3000 npx playwright test
```

---

## 4. Engineering Invariants & Guardrails for Agents

1. **Secrets Hygiene**: NEVER commit `.env` or hardcode API keys (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) in source files, tests, or UI copy.
2. **Optimistic Concurrency**: Patient updates use monotonic integer `version` locking; the check lives in the `UPDATE ... WHERE version = :v` statement, never in Python, and stale updates MUST return `409 Conflict`. `formal/PatientWorkflow.tla` models this design; it does not check the code itself.
3. **Referential Integrity**: Deleting a patient cascades to `patient_notes` and `agent_tasks` (`NoOrphanedNotes` invariant).
4. **Clinical Safety Guardrails**: Critical patients, allergy conflicts (iodinated contrast for CT, gadolinium for MRI, unnamed "contrast" for either), missing conditions, and any condition or service the code lookup cannot map MUST escalate to a human. Never emit a placeholder ICD-10 or CPT code. `backend/evals/run_evals.py` holds regression cases for these rules; it tests the rules, not an LLM.
5. **Derived Fields Stay Server-Owned**: `patients.last_visit` is the newest note with `is_encounter = true` (an encounter time and a progress, consultation or discharge category). Only `patient_service.refresh_last_visit` writes it, after every note add or delete; create and update payloads must not accept it, so a stale client copy can't write it back.
6. **Toolchain Standards**:
   - Python: `uv` + `ruff` + `ty` + `mypy --strict` + `pytest`
   - TypeScript: `Biome` (`biome check`) + `tsc --noEmit` + `Vitest` + `Vite 8`
   - Formal Verification: `everystate` (exhaustive model check + `everystate conform` trace check)
