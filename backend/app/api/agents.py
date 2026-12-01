"""API endpoints for Redis-queued AI clinical agents, FHIR R4 export, and live telemetry."""

from typing import Any

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import check_db_health, get_db
from app.core.redis_client import check_redis_health
from app.models.patient import Patient, PatientNote
from app.schemas.agent_task import (
    AgentTaskCreate,
    AgentTaskResponse,
    SystemTelemetryResponse,
)
from app.services import agent_service, patient_service

router = APIRouter(tags=["AI Agents & Interoperability"])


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


@router.get("/agents/tasks/{task_id}", response_model=AgentTaskResponse)
async def get_agent_task(
    task_id: str,
    db: AsyncSession = Depends(get_db),
) -> AgentTaskResponse:
    """Retrieve a single agent task and its generated artifact."""
    return await agent_service.get_agent_task_or_404(db, task_id)


@router.post("/agents/tasks/{task_id}/approve", response_model=AgentTaskResponse)
async def approve_agent_task(
    task_id: str,
    db: AsyncSession = Depends(get_db),
) -> AgentTaskResponse:
    """Clinician / coordinator sign-off resolving an escalated agent task."""
    return await agent_service.approve_escalated_task(db, task_id)


@router.get("/patients/{patient_id}/fhir")
async def export_patient_fhir(
    patient_id: str,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Export patient record, conditions, allergies, and notes as an HL7 FHIR R4 Bundle."""
    patient = await patient_service.get_patient_or_404(db, patient_id)
    notes = await patient_service.list_patient_notes(db, patient_id)
    return agent_service.build_fhir_r4_bundle(patient, notes)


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
        redis_status="connected" if redis_ok else "unavailable",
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
