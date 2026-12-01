"""Pydantic schemas for AI clinical agent jobs and live system telemetry."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.agent_task import AgentWorkflowType


class AgentTaskCreate(BaseModel):
    """Payload to enqueue an asynchronous AI clinical operations agent task."""

    patient_id: str = Field(..., min_length=1, max_length=36)
    workflow_type: AgentWorkflowType = AgentWorkflowType.PRIOR_AUTH
    payer_name: str = Field(..., min_length=2, max_length=120)
    procedure_or_service: str = Field(..., min_length=3, max_length=255)
    clinical_context: str = Field(default="", max_length=2000)

    @field_validator("payer_name", "procedure_or_service", "clinical_context")
    @classmethod
    def strip_fields(cls, value: str) -> str:
        return value.strip()


class AgentTaskResponse(BaseModel):
    """Serialized agent task state and generated artifact."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    patient_id: str
    patient_name: str | None = None
    patient_mrn: str | None = None
    workflow_type: str
    payer_name: str
    procedure_or_service: str
    clinical_context: str
    status: str
    confidence_score: float | None
    icd10_codes: list[str]
    cpt_codes: list[str]
    guardrail_flags: list[str]
    escalation_reason: str | None
    output_artifact: str | None
    source: str | None
    model: str | None
    queued_at: datetime
    started_at: datetime | None
    completed_at: datetime | None


class SystemTelemetryResponse(BaseModel):
    """Real-time infrastructure health and queue metrics for the architecture dashboard."""

    api_status: str
    database_status: str
    redis_status: str
    redis_queue_depth: int
    llm_provider: str
    llm_model: str
    llm_configured: bool
    total_patients: int
    total_notes: int
    agent_tasks_total: int
    agent_tasks_queued: int
    agent_tasks_escalated: int
    agent_tasks_completed: int
