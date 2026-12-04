"""Patient and clinical note ORM models."""

import enum
import uuid
from datetime import UTC, date, datetime

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy import false as sa_false
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class PatientStatus(enum.StrEnum):
    """Clinical care status for a patient."""

    ACTIVE = "active"
    FOLLOW_UP = "follow_up"
    CRITICAL = "critical"
    INACTIVE = "inactive"


class BloodType(enum.StrEnum):
    """ABO / Rh blood group."""

    A_POS = "A+"
    A_NEG = "A-"
    B_POS = "B+"
    B_NEG = "B-"
    AB_POS = "AB+"
    AB_NEG = "AB-"
    O_POS = "O+"
    O_NEG = "O-"
    UNKNOWN = "Unknown"


class NoteCategory(enum.StrEnum):
    """Clinical note classification."""

    PROGRESS = "progress"
    CONSULTATION = "consultation"
    LAB = "lab"
    MEDICATION = "medication"
    DISCHARGE = "discharge"


# Note categories that record the patient being seen. Lab results and medication
# changes are often charted without a visit, so they never count as one.
VISIT_CATEGORIES: frozenset[str] = frozenset(
    {NoteCategory.PROGRESS.value, NoteCategory.CONSULTATION.value, NoteCategory.DISCHARGE.value}
)


def age_on(date_of_birth: date, today: date) -> int:
    """Whole years between date_of_birth and today (never negative)."""
    years = today.year - date_of_birth.year
    if (today.month, today.day) < (date_of_birth.month, date_of_birth.day):
        years -= 1
    return max(years, 0)


def utc_now() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(UTC)


class Patient(Base):
    """Patient medical record entity."""

    __tablename__ = "patients"
    __table_args__ = (
        Index("ix_patients_status", "status"),
        Index("ix_patients_last_name_first_name", "last_name", "first_name"),
        Index("ix_patients_last_visit", "last_visit"),
    )

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    mrn: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    date_of_birth: Mapped[date] = mapped_column(Date, nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    phone: Mapped[str] = mapped_column(String(40), nullable=False)
    address: Mapped[str] = mapped_column(String(500), nullable=False)
    blood_type: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=BloodType.UNKNOWN.value,
    )
    status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default=PatientStatus.ACTIVE.value,
    )
    allergies: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    conditions: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    last_visit: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
    )

    notes: Mapped[list["PatientNote"]] = relationship(
        "PatientNote",
        back_populates="patient",
        cascade="all, delete-orphan",
        order_by="desc(PatientNote.note_timestamp)",
        # Notes are loaded explicitly (list_patient_notes) and counted with a
        # GROUP BY query, so never lazy-load the whole collection.
        lazy="raise",
        passive_deletes=True,
    )

    @property
    def full_name(self) -> str:
        """Return formatted full name."""
        return f"{self.first_name} {self.last_name}"

    @property
    def age(self) -> int:
        """Compute patient age in whole years as of today."""
        return age_on(self.date_of_birth, date.today())


class PatientNote(Base):
    """Timestamped clinical note attached to a patient."""

    __tablename__ = "patient_notes"
    __table_args__ = (Index("ix_patient_notes_patient_ts", "patient_id", "note_timestamp"),)

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    patient_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("patients.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    author: Mapped[str] = mapped_column(
        String(120),
        nullable=False,
        default="Attending Clinician",
    )
    category: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=NoteCategory.PROGRESS.value,
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    note_timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
    )
    # True when this note records a visit: the clinician gave an encounter time and
    # the category is in VISIT_CATEGORIES. Patient.last_visit is the latest of these.
    is_encounter: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=sa_false(),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
    )

    patient: Mapped[Patient] = relationship("Patient", back_populates="notes")
