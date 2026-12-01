"""API endpoints for Redis-queued AI clinical agents, SSE streaming, X12 EDI, intake, FHIR R4, and evals."""

import asyncio
import json
from collections.abc import AsyncGenerator
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, Depends, File, Form, Query, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import check_db_health, get_db
from app.core.exceptions import AppError, NotFoundError
from app.core.redis_client import check_redis_health, get_redis_client, redis_enabled
from app.models.agent_task import AgentTask
from app.models.patient import Patient, PatientNote
from app.schemas.agent_task import (
    AgentTaskApproval,
    AgentTaskCreate,
    AgentTaskResponse,
    SystemTelemetryResponse,
)
from app.services import agent_service, edi_service, patient_service, summary_service

router = APIRouter(tags=["AI Agents & Interoperability"])

EVAL_REPORT_PATH = Path(__file__).resolve().parents[2] / "evals" / "latest_report.json"


@router.post(
    "/agents/tasks",
    response_model=AgentTaskResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def enqueue_agent_task(
    payload: AgentTaskCreate,
    db: AsyncSession = Depends(get_db),
) -> AgentTaskResponse:
    """Enqueue an asynchronous Prior Auth, Referral, Eligibility, or Chart Audit agent job."""
    return await agent_service.create_and_enqueue_task(db, payload)


@router.get("/agents/tasks", response_model=list[AgentTaskResponse])
async def list_agent_tasks(
    patient_id: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> list[AgentTaskResponse]:
    """List recent AI clinical agent jobs."""
    return await agent_service.list_agent_tasks(
        db,
        patient_id=patient_id,
        status=status_filter,
        limit=limit,
    )


@router.get("/agents/tasks/stream")
async def stream_agent_events(request: Request) -> StreamingResponse:
    """Server-Sent Events (SSE) stream of live AI agent progress from Redis Pub/Sub."""
    settings = get_settings()

    async def event_generator() -> AsyncGenerator[str]:
        if not redis_enabled():
            # No Pub/Sub without Redis. Say so once; the page then stops reconnecting,
            # so an open tab doesn't keep a Cloud Run instance busy.
            yield 'event: degraded\ndata: {"status": "redis_disabled"}\n\n'
            return
        yield 'event: connected\ndata: {"status": "subscribed"}\n\n'
        pubsub = None
        try:
            pubsub = get_redis_client().pubsub()
            await pubsub.subscribe(settings.redis_events_channel)
            while not await request.is_disconnected():
                msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
                if msg and msg.get("data"):
                    yield f"event: agent_progress\ndata: {msg['data']}\n\n"
                else:
                    yield ": heartbeat\n\n"
                    await asyncio.sleep(0.5)
        except Exception:
            yield 'event: degraded\ndata: {"status": "polling_fallback"}\n\n'
        finally:
            if pubsub is not None:
                try:
                    await pubsub.unsubscribe(settings.redis_events_channel)
                    await pubsub.aclose()
                except Exception:
                    pass

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/agents/tasks/{task_id}", response_model=AgentTaskResponse)
async def get_agent_task(
    task_id: str,
    db: AsyncSession = Depends(get_db),
) -> AgentTaskResponse:
    """Retrieve a single agent task and its generated artifact."""
    return await agent_service.get_agent_task_or_404(db, task_id)


@router.get("/agents/tasks/{task_id}/edi")
async def get_agent_task_edi(
    task_id: str,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Generate an ANSI X12 278 (Prior Auth) or X12 270 (Eligibility) EDI payload for a task."""
    row = (
        await db.execute(
            select(AgentTask, Patient)
            .join(Patient, AgentTask.patient_id == Patient.id)
            .where(AgentTask.id == task_id)
        )
    ).one_or_none()
    if row is None:
        raise NotFoundError("AgentTask", task_id)
    task, patient = row
    return edi_service.build_x12_edi_payload(task, patient)


@router.post("/agents/tasks/{task_id}/approve", response_model=AgentTaskResponse)
async def approve_agent_task(
    task_id: str,
    approval: AgentTaskApproval | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
) -> AgentTaskResponse:
    """Clinician / coordinator sign-off resolving an escalated agent task.

    Send `icd10_codes` / `cpt_codes` to fill in codes the lookup could not map.
    Uncoded prior-auth tasks return 409 `needs_manual_coding` until they have both.
    """
    return await agent_service.approve_escalated_task(db, task_id, approval)


@router.post("/agents/intake/parse")
async def parse_referral_intake(
    text: str = Form(default=""),
    file: UploadFile | None = File(default=None),
) -> dict[str, object]:
    """Parse an uploaded clinical referral PDF or pasted fax text into structured intake fields."""
    raw_text = text.strip()
    if file is not None:
        content = await file.read()
        filename = (file.filename or "").lower()
        if filename.endswith(".pdf"):
            extracted = edi_service.extract_text_from_pdf(content)
            raw_text = f"{raw_text}\n{extracted}".strip()
        else:
            decoded = content.decode("utf-8", errors="ignore").strip()
            raw_text = f"{raw_text}\n{decoded}".strip()

    if len(raw_text) < 10:
        raise AppError(
            "Provide at least 10 characters of referral fax text or upload a readable PDF/text file.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="validation_error",
        )
    return await edi_service.parse_intake_document(raw_text)


@router.get("/patients/{patient_id}/fhir")
async def export_patient_fhir(
    patient_id: str,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Export patient record, conditions, allergies, and notes as an HL7 FHIR R4 Bundle."""
    patient = await patient_service.get_patient_or_404(db, patient_id)
    notes = await patient_service.list_patient_notes(db, patient_id)
    return agent_service.build_fhir_r4_bundle(patient, notes)


class ModelCompareRequest(BaseModel):
    """Payload to compare two LLMs side-by-side on the same clinical task."""

    patient_id: str = Field(..., min_length=1, max_length=36)
    task_type: str = Field(
        default="clinical_summary",
        pattern="^(clinical_summary|prior_auth|safety_audit)$",
    )
    model_a: str = Field(default="gemini:gemini-3.5-flash-lite")
    model_b: str = Field(default="anthropic:claude-sonnet-4-6")
    payer_name: str = Field(default="Aetna Commercial")
    procedure_or_service: str = Field(default="MRI Brain with and without contrast (CPT 70553)")


@router.get("/llm/models")
async def list_llm_models() -> list[dict[str, object]]:
    """List available LLM providers & models for switching and side-by-side comparison."""
    return summary_service.list_available_models()


@router.post("/llm/compare")
async def compare_llm_models(
    payload: ModelCompareRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Run two selected models concurrently on a patient chart and compare latency & groundedness."""
    patient = await patient_service.get_patient_or_404(db, payload.patient_id)
    notes = await patient_service.list_patient_notes(db, payload.patient_id)
    return await summary_service.compare_models_for_patient(
        patient,
        notes,
        task_type=payload.task_type,
        model_a=payload.model_a,
        model_b=payload.model_b,
        payer_name=payload.payer_name,
        procedure_or_service=payload.procedure_or_service,
    )


@router.get("/system/evals")
async def get_eval_scorecard() -> dict[str, Any]:
    """Return the latest clinical LLM & guardrails evaluation scorecard."""
    if EVAL_REPORT_PATH.exists():
        data = json.loads(EVAL_REPORT_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return data
    return {
        "total_cases": 0,
        "escalation_accuracy": 0.0,
        "coding_accuracy": 0.0,
        "faithfulness_score": 0.0,
        "cases": [],
    }


@router.get("/system/telemetry", response_model=SystemTelemetryResponse)
async def get_system_telemetry(
    db: AsyncSession = Depends(get_db),
) -> SystemTelemetryResponse:
    """Return live health and queue metrics for the interactive System Architecture view."""
    settings = get_settings()
    db_ok = await check_db_health(db)
    redis_ok, queue_depth = await check_redis_health()

    total_patients = int((await db.execute(select(func.count(Patient.id)))).scalar_one())
    total_notes = int((await db.execute(select(func.count(PatientNote.id)))).scalar_one())
    task_counts = await agent_service.get_agent_task_counts(db)

    has_gemini = bool(settings.gemini_api_key)
    has_openai = bool(settings.openai_api_key)
    if settings.llm_provider == "deterministic" or (not has_gemini and not has_openai):
        active_provider = "deterministic"
        active_model = "clinical-synthesizer-v1"
        llm_configured = False
    elif settings.llm_provider in ("auto", "gemini") and has_gemini:
        active_provider = "gemini"
        active_model = settings.gemini_model
        llm_configured = True
    else:
        active_provider = "openai"
        active_model = settings.openai_model
        llm_configured = True

    return SystemTelemetryResponse(
        api_status="ok",
        database_status="connected" if db_ok else "unreachable",
        redis_status="connected" if redis_ok else ("unavailable" if redis_enabled() else "disabled"),
        redis_queue_depth=queue_depth,
        llm_provider=active_provider,
        llm_model=active_model,
        llm_configured=llm_configured,
        total_patients=total_patients,
        total_notes=total_notes,
        agent_tasks_total=task_counts.get("total", 0),
        agent_tasks_queued=task_counts.get("queued", 0) + task_counts.get("processing", 0),
        agent_tasks_escalated=task_counts.get("escalated", 0),
        agent_tasks_completed=task_counts.get("completed", 0),
    )
