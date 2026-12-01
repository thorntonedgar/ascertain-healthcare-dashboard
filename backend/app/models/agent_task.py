"""ORM model for asynchronous AI clinical operations agent tasks."""

import enum
import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class AgentWorkflowType(enum.StrEnum):
    """Supported Ascertain clinical administrative agent workflows."""

    PRIOR_AUTH = "prior_auth"
    REFERRAL = "referral"
    ELIGIBILITY = "eligibility"
    CHART_AUDIT = "chart_audit"


class AgentTaskStatus(enum.StrEnum):
    """Lifecycle states of an asynchronous agent job."""

    QUEUED = "queued"
    PROCESSING = "processing"
    COMPLETED = "completed"
    ESCALATED = "escalated"
    FAILED = "failed"


def _utc_now() -> datetime:
    return datetime.now(UTC)


class AgentTask(Base):
    """Persisted state and artifact of a Redis-queued AI agent workflow."""

    __tablename__ = "agent_tasks"
    __table_args__ = (
        Index("ix_agent_tasks_patient_id", "patient_id"),
        Index("ix_agent_tasks_status", "status"),
        Index("ix_agent_tasks_queued_at", "queued_at"),
    )

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    patient_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("patients.id", ondelete="CASCADE"),
        nullable=False,
    )
    workflow_type: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=AgentWorkflowType.PRIOR_AUTH.value,
    )
    payer_name: Mapped[str] = mapped_column(String(120), nullable=False)
    procedure_or_service: Mapped[str] = mapped_column(String(255), nullable=False)
    clinical_context: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default=AgentTaskStatus.QUEUED.value,
    )
    confidence_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    icd10_codes: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    cpt_codes: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    guardrail_flags: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    escalation_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    output_artifact: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str | None] = mapped_column(String(24), nullable=True)
    model: Mapped[str | None] = mapped_column(String(80), nullable=True)
    queued_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utc_now,
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
