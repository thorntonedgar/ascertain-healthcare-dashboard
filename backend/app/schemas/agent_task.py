"""Pydantic schemas for AI clinical agent jobs and live system telemetry."""

import re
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


_ICD10_RE = re.compile(r"^[A-TV-Z][0-9][0-9A-Z](\.[0-9A-Z]{1,4})?$")
_CPT_HCPCS_RE = re.compile(r"^([0-9]{4}[0-9A-Z]|[A-V][0-9]{4})$")


def _clean_codes(values: list[str], pattern: re.Pattern[str], kind: str) -> list[str]:
    cleaned: list[str] = []
    for raw in values:
        code = raw.strip().upper()
        if not code:
            continue
        if not pattern.match(code):
            raise ValueError(f"'{raw}' is not a valid {kind} code.")
        if code not in cleaned:
            cleaned.append(code)
    return cleaned


class AgentTaskApproval(BaseModel):
    """Optional coder-entered codes sent with a human approval.

    Prior-auth tasks the lookup could not code must get their missing ICD-10 or
    CPT/HCPCS codes here before they can be approved and turned into a 278.
    """

    icd10_codes: list[str] = Field(default_factory=list, max_length=12)
    cpt_codes: list[str] = Field(default_factory=list, max_length=12)

    @field_validator("icd10_codes")
    @classmethod
    def validate_icd10(cls, value: list[str]) -> list[str]:
        return _clean_codes(value, _ICD10_RE, "ICD-10-CM")

    @field_validator("cpt_codes")
    @classmethod
    def validate_cpt(cls, value: list[str]) -> list[str]:
        return _clean_codes(value, _CPT_HCPCS_RE, "CPT/HCPCS")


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
