"""Patient CRUD and telemetry API endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import BeforeValidator
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.redis_client import cache_delete
from app.models.patient import BloodType, PatientStatus
from app.schemas.patient import (
    PatientCreate,
    PatientListResponse,
    PatientResponse,
    PatientStatsResponse,
    PatientUpdate,
)
from app.services import patient_service

router = APIRouter(prefix="/patients", tags=["Patients"])


def _normalize_status(value: object) -> object:
    """Accept 'Critical', ' critical ' etc.; unknown values still fail with 422."""
    return value.strip().lower() if isinstance(value, str) else value


def _normalize_blood_type(value: object) -> object:
    """Trim and uppercase ('a+' -> 'A+'); keep 'Unknown' spelled as the enum does."""
    if not isinstance(value, str):
        return value
    cleaned = value.strip()
    return "Unknown" if cleaned.lower() == "unknown" else cleaned.upper()


StatusFilter = Annotated[PatientStatus | None, BeforeValidator(_normalize_status)]
BloodTypeFilter = Annotated[BloodType | None, BeforeValidator(_normalize_blood_type)]


@router.get("/stats", response_model=PatientStatsResponse)
async def get_stats(db: AsyncSession = Depends(get_db)) -> PatientStatsResponse:
    """Return aggregated dashboard statistics and priority attention queue."""
    return await patient_service.get_dashboard_stats(db)


@router.get("", response_model=PatientListResponse)
async def list_patients(
    page: int = Query(default=1, ge=1, description="1-indexed page number"),
    page_size: int = Query(default=25, ge=1, le=500, description="Items per page"),
    q: str | None = Query(default=None, description="Search by name, MRN, or email"),
    status_filter: Annotated[
        StatusFilter,
        Query(alias="status", description="Filter by clinical status (case-insensitive)"),
    ] = None,
    blood_type: Annotated[
        BloodTypeFilter,
        Query(description="Filter by blood type (case-insensitive)"),
    ] = None,
    sort_by: str = Query(
        default="last_visit",
        pattern="^(name|last_name|age|date_of_birth|last_visit|status|created_at|mrn)$",
    ),
    sort_dir: str = Query(default="desc", pattern="^(asc|desc)$"),
    db: AsyncSession = Depends(get_db),
) -> PatientListResponse:
    """List patients with pagination, search, filtering, and sorting."""
    return await patient_service.list_patients(
        db,
        page=page,
        page_size=page_size,
        q=q,
        status=status_filter.value if status_filter else None,
        blood_type=blood_type.value if blood_type else None,
        sort_by=sort_by,
        sort_dir=sort_dir,
    )


@router.get("/{patient_id}", response_model=PatientResponse)
async def get_patient(
    patient_id: str,
    db: AsyncSession = Depends(get_db),
) -> PatientResponse:
    """Retrieve a single patient by ID."""
    patient = await patient_service.get_patient_or_404(db, patient_id)
    return patient_service.serialize_patient(
        patient, note_count=await patient_service.note_count_for(db, patient_id)
    )


@router.post("", response_model=PatientResponse, status_code=status.HTTP_201_CREATED)
async def create_patient(
    payload: PatientCreate,
    db: AsyncSession = Depends(get_db),
) -> PatientResponse:
    """Create a new patient record."""
    patient = await patient_service.create_patient(db, payload)
    return patient_service.serialize_patient(patient, note_count=0)


@router.put("/{patient_id}", response_model=PatientResponse)
async def update_patient(
    patient_id: str,
    payload: PatientUpdate,
    db: AsyncSession = Depends(get_db),
) -> PatientResponse:
    """Update an existing patient record."""
    patient = await patient_service.update_patient(db, patient_id, payload)
    await cache_delete(f"ascertain:summary:{patient_id}*")
    return patient_service.serialize_patient(
        patient, note_count=await patient_service.note_count_for(db, patient_id)
    )


@router.delete("/{patient_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_patient(
    patient_id: str,
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Delete a patient and cascade-remove associated clinical notes."""
    await patient_service.delete_patient(db, patient_id)
    await cache_delete(f"ascertain:summary:{patient_id}*")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
