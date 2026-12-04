"""Pydantic v2 schemas for patients, clinical notes, and AI summaries."""

from datetime import UTC, date, datetime, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models.patient import VISIT_CATEGORIES, BloodType, NoteCategory, PatientStatus


def _clean_string_list(values: list[str]) -> list[str]:
    """Trim whitespace, remove blanks, and deduplicate preserving order."""
    seen: set[str] = set()
    cleaned: list[str] = []
    for item in values:
        normalized = item.strip()
        if normalized and normalized.lower() not in seen:
            seen.add(normalized.lower())
            cleaned.append(normalized)
    return cleaned


class PatientBase(BaseModel):
    """Shared patient fields and validation rules."""

    first_name: str = Field(..., min_length=1, max_length=100)
    last_name: str = Field(..., min_length=1, max_length=100)
    date_of_birth: date
    email: EmailStr
    phone: str = Field(..., min_length=7, max_length=40)
    address: str = Field(..., min_length=3, max_length=500)
    blood_type: BloodType = BloodType.UNKNOWN
    status: PatientStatus = PatientStatus.ACTIVE
    allergies: list[str] = Field(default_factory=list)
    conditions: list[str] = Field(default_factory=list)
    # No last_visit here: the server works it out from the notes (see
    # patient_service.refresh_last_visit), so a client can't set it or write back a
    # stale copy.

    @field_validator("first_name", "last_name", "phone", "address")
    @classmethod
    def strip_required_strings(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Field cannot be blank.")
        return stripped

    @field_validator("date_of_birth")
    @classmethod
    def validate_dob(cls, value: date) -> date:
        today = date.today()
        if value > today:
            raise ValueError("Date of birth cannot be in the future.")
        if value.year < 1900:
            raise ValueError("Date of birth must be after 1900.")
        return value

    @field_validator("allergies", "conditions")
    @classmethod
    def normalize_lists(cls, value: list[str]) -> list[str]:
        return _clean_string_list(value)


class PatientCreate(PatientBase):
    """Payload to create a new patient."""

    mrn: str | None = Field(default=None, min_length=3, max_length=32)

    @field_validator("mrn")
    @classmethod
    def strip_mrn(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip().upper()
        return stripped or None


class PatientUpdate(PatientBase):
    """Payload to update an existing patient.

    `version` is required: the update only applies if it matches the stored
    version, so a client cannot overwrite an edit it has not seen.
    """

    version: int = Field(..., ge=1)


class PatientResponse(BaseModel):
    """Serialized patient record returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    mrn: str
    first_name: str
    last_name: str
    full_name: str
    date_of_birth: date
    age: int
    email: str
    phone: str
    address: str
    blood_type: str
    status: str
    allergies: list[str]
    conditions: list[str]
    last_visit: datetime | None
    version: int
    note_count: int = 0
    created_at: datetime
    updated_at: datetime


class PatientListResponse(BaseModel):
    """Paginated list of patients."""

    items: list[PatientResponse]
    total: int
    page: int
    page_size: int
    total_pages: int


class StatusCount(BaseModel):
    """Count of patients in a single clinical status."""

    status: str
    count: int


class BloodTypeCount(BaseModel):
    """Count of patients for a blood group."""

    blood_type: str
    count: int


class PatientStatsResponse(BaseModel):
    """Aggregated telemetry for the clinical dashboard overview."""

    total_patients: int
    active_count: int
    critical_count: int
    follow_up_count: int
    inactive_count: int
    total_notes: int
    average_age: float
    status_breakdown: list[StatusCount]
    blood_type_breakdown: list[BloodTypeCount]
    attention_patients: list[PatientResponse]


class NoteCreate(BaseModel):
    """Payload to attach a clinical note to a patient."""

    content: str = Field(..., min_length=1, max_length=5000)
    note_timestamp: datetime | None = Field(default=None, alias="timestamp")
    author: str = Field(default="Attending Clinician", min_length=1, max_length=120)
    category: NoteCategory = NoteCategory.PROGRESS

    model_config = ConfigDict(populate_by_name=True)

    @field_validator("content", "author")
    @classmethod
    def strip_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Field cannot be blank.")
        return stripped

    @field_validator("note_timestamp")
    @classmethod
    def reject_future_timestamp(cls, value: datetime | None) -> datetime | None:
        """An encounter can't happen in the future; allow 5 minutes for clock drift."""
        if value is None:
            return None
        aware = value.replace(tzinfo=UTC) if value.tzinfo is None else value
        if aware > datetime.now(UTC) + timedelta(minutes=5):
            raise ValueError("Encounter time can't be in the future.")
        return value

    def records_visit(self) -> bool:
        """A note is a visit only if it has an encounter time and a visit category.

        A blank encounter time means the note was written outside a visit (a phone
        call, late charting, an admin note), so it must not move the last visit.
        """
        return self.note_timestamp is not None and self.category.value in VISIT_CATEGORIES

    def resolved_timestamp(self) -> datetime:
        """Return provided timestamp (UTC-normalized) or current UTC time."""
        if self.note_timestamp is None:
            return datetime.now(UTC)
        if self.note_timestamp.tzinfo is None:
            return self.note_timestamp.replace(tzinfo=UTC)
        return self.note_timestamp.astimezone(UTC)


class NoteResponse(BaseModel):
    """Serialized clinical note."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    patient_id: str
    author: str
    category: str
    content: str
    note_timestamp: datetime
    is_encounter: bool
    created_at: datetime


class PatientSummaryResponse(BaseModel):
    """Synthesized human-readable clinical summary for a patient."""

    patient_id: str
    mrn: str
    patient_name: str
    age: int
    blood_type: str
    status: str
    conditions: list[str]
    allergies: list[str]
    risk_flags: list[str]
    narrative: str
    note_count: int
    last_visit: datetime | None
    source: Literal["llm", "deterministic"]
    model: str
    generated_at: datetime


class NoteAssistRequest(BaseModel):
    """Request to structure a raw clinical note into SOAP format."""

    raw_note: str = Field(..., min_length=5, max_length=3000)
    category: NoteCategory = NoteCategory.PROGRESS


class NoteAssistResponse(BaseModel):
    """Structured clinical note suggestion."""

    structured_note: str
    source: Literal["llm", "deterministic"]
    model: str
