"""Patient and clinical note CRUD, filtering, pagination, and telemetry service."""

import math
import uuid
from datetime import UTC, datetime

from sqlalchemy import asc, case, desc, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.models.patient import Patient, PatientNote, PatientStatus
from app.schemas.patient import (
    BloodTypeCount,
    NoteCreate,
    PatientCreate,
    PatientListResponse,
    PatientResponse,
    PatientStatsResponse,
    PatientUpdate,
    StatusCount,
)

SORT_COLUMNS = {
    "name": (Patient.last_name, Patient.first_name),
    "last_name": (Patient.last_name, Patient.first_name),
    "age": (Patient.date_of_birth,),  # older age = earlier DOB
    "date_of_birth": (Patient.date_of_birth,),
    "last_visit": (Patient.last_visit,),
    "status": (Patient.status,),
    "created_at": (Patient.created_at,),
    "mrn": (Patient.mrn,),
}


async def _note_counts(db: AsyncSession, patient_ids: list[str]) -> dict[str, int]:
    """Return note counts for the given patients in one GROUP BY query."""
    if not patient_ids:
        return {}
    result = await db.execute(
        select(PatientNote.patient_id, func.count(PatientNote.id))
        .where(PatientNote.patient_id.in_(patient_ids))
        .group_by(PatientNote.patient_id)
    )
    return {pid: int(count) for pid, count in result.all()}


async def note_count_for(db: AsyncSession, patient_id: str) -> int:
    """Return the number of notes attached to one patient."""
    return (await _note_counts(db, [patient_id])).get(patient_id, 0)


def serialize_patient(patient: Patient, note_count: int = 0) -> PatientResponse:
    """Convert ORM Patient to PatientResponse."""
    return PatientResponse(
        id=patient.id,
        mrn=patient.mrn,
        first_name=patient.first_name,
        last_name=patient.last_name,
        full_name=patient.full_name,
        date_of_birth=patient.date_of_birth,
        age=patient.age,
        email=patient.email,
        phone=patient.phone,
        address=patient.address,
        blood_type=patient.blood_type,
        status=patient.status,
        allergies=list(patient.allergies or []),
        conditions=list(patient.conditions or []),
        last_visit=patient.last_visit,
        version=patient.version,
        note_count=note_count,
        created_at=patient.created_at,
        updated_at=patient.updated_at,
    )


def _generate_mrn() -> str:
    """Generate a unique medical record number."""
    suffix = uuid.uuid4().hex[:6].upper()
    return f"MRN-{suffix}"


async def list_patients(
    db: AsyncSession,
    *,
    page: int = 1,
    page_size: int = 25,
    q: str | None = None,
    status: str | None = None,
    blood_type: str | None = None,
    sort_by: str = "last_visit",
    sort_dir: str = "desc",
) -> PatientListResponse:
    """List patients with search, filtering, sorting, and pagination."""
    stmt = select(Patient)
    count_stmt = select(func.count(Patient.id))

    filters = []
    if q and q.strip():
        term = f"%{q.strip()}%"
        filters.append(
            or_(
                Patient.first_name.ilike(term),
                Patient.last_name.ilike(term),
                (Patient.first_name + " " + Patient.last_name).ilike(term),
                Patient.mrn.ilike(term),
                Patient.email.ilike(term),
            )
        )
    if status:
        filters.append(Patient.status == status)
    if blood_type:
        filters.append(Patient.blood_type == blood_type)

    if filters:
        stmt = stmt.where(*filters)
        count_stmt = count_stmt.where(*filters)

    total_result = await db.execute(count_stmt)
    total = int(total_result.scalar_one())

    cols = SORT_COLUMNS.get(sort_by, SORT_COLUMNS["last_visit"])
    # For "age", ascending age means descending date_of_birth
    effective_desc = sort_dir.lower() == "desc"
    if sort_by == "age":
        effective_desc = not effective_desc

    order_clauses = [desc(col).nulls_last() if effective_desc else asc(col).nulls_last() for col in cols]
    order_clauses.append(asc(Patient.id))

    offset = (page - 1) * page_size
    stmt = stmt.order_by(*order_clauses).offset(offset).limit(page_size)
    result = await db.execute(stmt)
    patients = list(result.scalars().all())
    counts = await _note_counts(db, [p.id for p in patients])

    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1

    return PatientListResponse(
        items=[serialize_patient(p, counts.get(p.id, 0)) for p in patients],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


async def get_patient_or_404(db: AsyncSession, patient_id: str) -> Patient:
    """Fetch a patient by ID or raise NotFoundError."""
    result = await db.execute(select(Patient).where(Patient.id == patient_id))
    patient = result.scalar_one_or_none()
    if patient is None:
        raise NotFoundError("Patient", patient_id)
    return patient


async def create_patient(db: AsyncSession, payload: PatientCreate) -> Patient:
    """Create and persist a new patient record."""
    now = datetime.now(UTC)
    patient = Patient(
        mrn=payload.mrn or _generate_mrn(),
        first_name=payload.first_name,
        last_name=payload.last_name,
        date_of_birth=payload.date_of_birth,
        email=str(payload.email),
        phone=payload.phone,
        address=payload.address,
        blood_type=payload.blood_type.value,
        status=payload.status.value,
        allergies=payload.allergies,
        conditions=payload.conditions,
        last_visit=payload.last_visit or now,
        version=1,
        created_at=now,
        updated_at=now,
    )
    db.add(patient)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise ConflictError(f"A patient with MRN '{patient.mrn}' already exists.") from exc
    await db.refresh(patient)
    return patient


async def update_patient(
    db: AsyncSession,
    patient_id: str,
    payload: PatientUpdate,
) -> Patient:
    """Update a patient only if the caller's version matches the stored one.

    The version check and the write happen in one UPDATE ... WHERE version = :v
    statement, so two clients holding the same version cannot both succeed.
    """
    now = datetime.now(UTC)
    stmt = (
        update(Patient)
        .where(Patient.id == patient_id, Patient.version == payload.version)
        .values(
            first_name=payload.first_name,
            last_name=payload.last_name,
            date_of_birth=payload.date_of_birth,
            email=str(payload.email),
            phone=payload.phone,
            address=payload.address,
            blood_type=payload.blood_type.value,
            status=payload.status.value,
            allergies=payload.allergies,
            conditions=payload.conditions,
            last_visit=payload.last_visit,
            version=Patient.version + 1,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    result = await db.execute(stmt)
    if getattr(result, "rowcount", 0) == 0:
        await db.rollback()
        current = await get_patient_or_404(db, patient_id)
        raise ConflictError(
            f"Patient record was modified by someone else (you sent version {payload.version}, "
            f"current version is {current.version}). Refresh and try again."
        )
    await db.commit()
    refreshed = await db.execute(
        select(Patient).where(Patient.id == patient_id).execution_options(populate_existing=True)
    )
    return refreshed.scalar_one()


async def delete_patient(db: AsyncSession, patient_id: str) -> None:
    """Delete a patient and cascade-delete all attached clinical notes."""
    patient = await get_patient_or_404(db, patient_id)
    await db.delete(patient)
    await db.commit()


async def list_patient_notes(db: AsyncSession, patient_id: str) -> list[PatientNote]:
    """Return all clinical notes for a patient ordered newest first."""
    await get_patient_or_404(db, patient_id)
    stmt = (
        select(PatientNote)
        .where(PatientNote.patient_id == patient_id)
        .order_by(desc(PatientNote.note_timestamp), desc(PatientNote.created_at))
    )
    result = await db.execute(stmt)
    return list(result.scalars().all())


async def add_patient_note(
    db: AsyncSession,
    patient_id: str,
    payload: NoteCreate,
) -> PatientNote:
    """Attach a new clinical note to a patient and refresh last_visit if newer."""
    patient = await get_patient_or_404(db, patient_id)
    note_ts = payload.resolved_timestamp()
    note = PatientNote(
        patient_id=patient.id,
        author=payload.author,
        category=payload.category.value,
        content=payload.content,
        note_timestamp=note_ts,
        created_at=datetime.now(UTC),
    )
    db.add(note)

    # Update patient last_visit if this note is more recent
    current_last = patient.last_visit
    if current_last is None:
        patient.last_visit = note_ts
    else:
        comparable_last = (
            current_last.replace(tzinfo=UTC) if current_last.tzinfo is None else current_last.astimezone(UTC)
        )
        if note_ts > comparable_last:
            patient.last_visit = note_ts

    patient.updated_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(note)
    return note


async def delete_patient_note(db: AsyncSession, patient_id: str, note_id: str) -> None:
    """Delete a specific note belonging to a patient."""
    await get_patient_or_404(db, patient_id)
    result = await db.execute(
        select(PatientNote).where(
            PatientNote.id == note_id,
            PatientNote.patient_id == patient_id,
        )
    )
    note = result.scalar_one_or_none()
    if note is None:
        raise NotFoundError("Note", note_id)
    await db.delete(note)
    await db.commit()


async def get_dashboard_stats(db: AsyncSession) -> PatientStatsResponse:
    """Compute dashboard counts in SQL and return the priority attention queue."""
    status_rows = await db.execute(select(Patient.status, func.count(Patient.id)).group_by(Patient.status))
    status_counts: dict[str, int] = {s.value: 0 for s in PatientStatus}
    for status_value, count in status_rows.all():
        status_counts[status_value] = int(count)

    blood_rows = await db.execute(
        select(Patient.blood_type, func.count(Patient.id))
        .group_by(Patient.blood_type)
        .order_by(desc(func.count(Patient.id)), asc(Patient.blood_type))
    )
    blood_breakdown = [BloodTypeCount(blood_type=bt, count=int(c)) for bt, c in blood_rows.all()]

    total_notes = int((await db.execute(select(func.count(PatientNote.id)))).scalar_one())
    total_patients = sum(status_counts.values())

    # Age is derived from date_of_birth; average the DOBs in SQL would need
    # dialect-specific date math, so fetch only that one column.
    dob_rows = await db.execute(select(Patient.date_of_birth))
    today = datetime.now(UTC).date()
    ages = [today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day)) for (dob,) in dob_rows.all()]
    average_age = round(sum(ages) / len(ages), 1) if ages else 0.0

    # Priority attention queue: critical first, then follow_up, most recent visit first.
    priority = case(
        (Patient.status == PatientStatus.CRITICAL.value, 0),
        (Patient.status == PatientStatus.FOLLOW_UP.value, 1),
        else_=2,
    )
    attention_rows = await db.execute(
        select(Patient)
        .where(Patient.status.in_([PatientStatus.CRITICAL.value, PatientStatus.FOLLOW_UP.value]))
        .order_by(priority, desc(Patient.last_visit).nulls_last(), asc(Patient.id))
        .limit(8)
    )
    attention = list(attention_rows.scalars().all())
    attention_counts = await _note_counts(db, [p.id for p in attention])

    return PatientStatsResponse(
        total_patients=total_patients,
        active_count=status_counts.get(PatientStatus.ACTIVE.value, 0),
        critical_count=status_counts.get(PatientStatus.CRITICAL.value, 0),
        follow_up_count=status_counts.get(PatientStatus.FOLLOW_UP.value, 0),
        inactive_count=status_counts.get(PatientStatus.INACTIVE.value, 0),
        total_notes=total_notes,
        average_age=average_age,
        status_breakdown=[StatusCount(status=k, count=v) for k, v in status_counts.items()],
        blood_type_breakdown=blood_breakdown,
        attention_patients=[serialize_patient(p, attention_counts.get(p.id, 0)) for p in attention],
    )
