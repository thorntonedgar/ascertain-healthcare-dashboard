"""Clinical notes and AI summary API endpoints."""

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.redis_client import cache_delete, cache_get_json, cache_set_json
from app.schemas.patient import (
    NoteAssistRequest,
    NoteAssistResponse,
    NoteCreate,
    NoteResponse,
    PatientSummaryResponse,
)
from app.services import patient_service, summary_service

router = APIRouter(prefix="/patients/{patient_id}", tags=["Clinical Notes & Summaries"])


@router.get("/notes", response_model=list[NoteResponse])
async def list_notes(
    patient_id: str,
    db: AsyncSession = Depends(get_db),
) -> list[NoteResponse]:
    """List all clinical notes for a patient."""
    notes = await patient_service.list_patient_notes(db, patient_id)
    return [NoteResponse.model_validate(note) for note in notes]


@router.post("/notes", response_model=NoteResponse, status_code=status.HTTP_201_CREATED)
async def create_note(
    patient_id: str,
    payload: NoteCreate,
    db: AsyncSession = Depends(get_db),
) -> NoteResponse:
    """Attach a new clinical note to a patient."""
    note = await patient_service.add_patient_note(db, patient_id, payload)
    await cache_delete(f"ascertain:summary:{patient_id}*")
    return NoteResponse.model_validate(note)


@router.delete("/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_note(
    patient_id: str,
    note_id: str,
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Delete a clinical note from a patient."""
    await patient_service.delete_patient_note(db, patient_id, note_id)
    await cache_delete(f"ascertain:summary:{patient_id}*")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/summary", response_model=PatientSummaryResponse)
async def get_patient_summary(
    patient_id: str,
    refresh: bool = False,
    model: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> PatientSummaryResponse:
    """Synthesize a human-readable clinical summary for a patient (Redis-cached per model)."""
    cache_key = f"ascertain:summary:{patient_id}:{model or 'default'}"
    if not refresh:
        cached = await cache_get_json(cache_key)
        if cached is not None:
            return PatientSummaryResponse.model_validate(cached)

    patient = await patient_service.get_patient_or_404(db, patient_id)
    notes = await patient_service.list_patient_notes(db, patient_id)
    summary = await summary_service.generate_patient_summary(patient, notes, model_id=model)
    await cache_set_json(
        cache_key,
        summary.model_dump(mode="json"),
        ttl_seconds=get_settings().summary_cache_ttl_seconds,
    )
    return summary


@router.post("/notes/assist", response_model=NoteAssistResponse)
async def assist_note(
    patient_id: str,
    payload: NoteAssistRequest,
    db: AsyncSession = Depends(get_db),
) -> NoteAssistResponse:
    """Format a rough clinical note into structured SOAP format."""
    patient = await patient_service.get_patient_or_404(db, patient_id)
    return await summary_service.assist_clinical_note(
        patient,
        payload.raw_note,
        payload.category.value,
    )
