"""Asynchronous AI clinical operations agent pipeline, guardrails, and FHIR R4 export."""

import logging
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.exceptions import NotFoundError
from app.core.redis_client import enqueue_agent_job, publish_agent_event
from app.models.agent_task import AgentTask, AgentTaskStatus, AgentWorkflowType
from app.models.patient import Patient, PatientNote, PatientStatus
from app.schemas.agent_task import AgentTaskCreate, AgentTaskResponse
from app.services import patient_service
from app.services.summary_service import _invoke_llm_if_configured

logger = logging.getLogger("ascertain.agent")

ICD10_MAP: dict[str, str] = {
    "essential hypertension": "I10 — Essential (primary) hypertension",
    "type 2 diabetes mellitus": "E11.9 — Type 2 diabetes mellitus without complications",
    "hyperlipidemia": "E78.5 — Hyperlipidemia, unspecified",
    "mild persistent asthma": "J45.30 — Mild persistent asthma, uncomplicated",
    "atrial fibrillation": "I48.91 — Unspecified atrial fibrillation",
    "hypothyroidism": "E03.9 — Hypothyroidism, unspecified",
    "chronic kidney disease stage 3": "N18.30 — Chronic kidney disease, stage 3",
    "osteoarthritis": "M19.90 — Unspecified osteoarthritis",
    "gastroesophageal reflux disease": "K21.9 — GERD without esophagitis",
    "coronary artery disease": "I25.10 — Atherosclerotic heart disease",
    "migraine without aura": "G43.009 — Migraine without aura",
    "iron deficiency anemia": "D50.9 — Iron deficiency anemia, unspecified",
    "generalized anxiety disorder": "F41.1 — Generalized anxiety disorder",
    "obstructive sleep apnea": "G47.33 — Obstructive sleep apnea",
}

CPT_HINTS: list[tuple[str, str]] = [
    ("mri", "70553 — MRI with and without contrast"),
    ("ct", "71260 — Computed tomography with contrast"),
    ("cardiology", "99244 — Outpatient cardiology consultation"),
    ("biologic", "J0129 — Specialty biologic infusion/injection"),
    ("sleep", "95810 — Polysomnography (sleep study)"),
    ("echo", "93306 — Transthoracic echocardiography"),
    ("lab", "80053 — Comprehensive metabolic panel"),
]


def _extract_codes(patient: Patient, procedure: str) -> tuple[list[str], list[str]]:
    """Map documented patient conditions to ICD-10-CM and procedure text to CPT codes."""
    icd10: list[str] = []
    for cond in patient.conditions or []:
        code = ICD10_MAP.get(cond.lower())
        icd10.append(code if code else f"R69 — {cond}")
    if not icd10:
        icd10.append("Z00.00 — General adult medical examination")

    proc_lower = procedure.lower()
    cpt = [label for keyword, label in CPT_HINTS if keyword in proc_lower]
    if not cpt:
        cpt.append("99214 — Established patient outpatient evaluation & management")
    return icd10, cpt


def _evaluate_guardrails(
    patient: Patient,
    notes: list[PatientNote],
    procedure: str,
) -> tuple[list[str], str | None, float]:
    """Run deterministic clinical & payer guardrails to decide auto-complete vs escalation."""
    flags: list[str] = []
    confidence = 0.94

    if patient.status == PatientStatus.CRITICAL.value:
        flags.append("Critical acuity patient — requires clinician co-signature before submission")
        confidence -= 0.16

    if len(notes) == 0:
        flags.append("Missing supporting clinical encounter notes — high payer denial risk")
        confidence -= 0.25

    allergy_conflict = bool(
        patient.allergies and ("contrast" in procedure.lower() or "biologic" in procedure.lower())
    )
    if allergy_conflict:
        flags.append(f"Allergy safety check triggered ({', '.join(patient.allergies)}) for ordered service")
        confidence -= 0.18

    if not patient.conditions:
        flags.append("No documented active ICD-10 conditions supporting medical necessity")
        confidence -= 0.15

    confidence = round(max(0.35, min(0.99, confidence)), 2)
    escalation_reason = (
        "; ".join(flags)
        if (confidence < 0.80 or patient.status == PatientStatus.CRITICAL.value or allergy_conflict)
        else None
    )
    return flags, escalation_reason, confidence


def _build_agent_prompt(
    task: AgentTask,
    patient: Patient,
    notes: list[PatientNote],
    icd10: list[str],
    cpt: list[str],
    guardrails: list[str],
) -> str:
    """Build structured prompt for Gemini to draft the clinical-ops artifact."""
    workflow_titles = {
        AgentWorkflowType.PRIOR_AUTH.value: "X12 278 Prior Authorization Medical Necessity Packet",
        AgentWorkflowType.REFERRAL.value: "Specialist Referral Clinical Handoff Packet",
        AgentWorkflowType.ELIGIBILITY.value: "X12 270/271 Eligibility & Benefit Readiness Summary",
        AgentWorkflowType.CHART_AUDIT.value: "Clinical Documentation & Coding Integrity Audit",
    }
    title = workflow_titles.get(task.workflow_type, "Clinical Operations Packet")
    notes_excerpt = (
        "\n".join(f"- [{n.note_timestamp.strftime('%Y-%m-%d')}] ({n.category}): {n.content}" for n in notes[:5])
        or "No encounter notes on file."
    )
    return (
        f"You are an Ascertain Health clinical operations AI agent generating a concise, "
        f"submission-ready {title}. Use only facts present in the chart below.\n\n"
        f"Payer: {task.payer_name}\n"
        f"Requested Service: {task.procedure_or_service}\n"
        f"Coordinator Context: {task.clinical_context or 'Standard submission'}\n"
        f"Patient: {patient.full_name} (MRN: {patient.mrn}, Age: {patient.age}, Blood Type: {patient.blood_type}, Status: {patient.status})\n"
        f"Mapped ICD-10: {', '.join(icd10)}\n"
        f"Mapped CPT: {', '.join(cpt)}\n"
        f"Allergies: {', '.join(patient.allergies) or 'NKDA'}\n"
        f"Guardrail Alerts: {', '.join(guardrails) or 'None — cleared for submission'}\n"
        f"Recent Clinical Notes:\n{notes_excerpt}\n\n"
        "Output 3 short sections: (1) Clinical Justification, (2) Coding & Payer Criteria Alignment, "
        "(3) Recommended Next Action."
    )


def _build_deterministic_artifact(
    task: AgentTask,
    patient: Patient,
    notes: list[PatientNote],
    icd10: list[str],
    cpt: list[str],
    guardrails: list[str],
) -> str:
    """Fallback deterministic submission packet if LLM is unavailable."""
    latest_note = notes[0].content if notes else "No encounter note attached; chart review recommended."
    guardrail_line = (
        "Escalated for coordinator review due to: " + "; ".join(guardrails)
        if guardrails
        else "All automated payer and clinical safety guardrails passed."
    )
    return (
        f"1. Clinical Justification\n"
        f"Requesting {task.procedure_or_service} through {task.payer_name} for {patient.full_name} "
        f'({patient.mrn}, age {patient.age}). Recent chart evidence: "{latest_note}"\n\n'
        f"2. Coding & Payer Criteria Alignment\n"
        f"ICD-10: {', '.join(icd10)}\nCPT: {', '.join(cpt)}\n"
        f"Allergies verified: {', '.join(patient.allergies) or 'NKDA'}.\n\n"
        f"3. Recommended Next Action\n{guardrail_line}"
    )


def serialize_task(task: AgentTask, patient: Patient | None = None) -> AgentTaskResponse:
    """Serialize ORM AgentTask to AgentTaskResponse."""
    return AgentTaskResponse(
        id=task.id,
        patient_id=task.patient_id,
        patient_name=patient.full_name if patient else None,
        patient_mrn=patient.mrn if patient else None,
        workflow_type=task.workflow_type,
        payer_name=task.payer_name,
        procedure_or_service=task.procedure_or_service,
        clinical_context=task.clinical_context,
        status=task.status,
        confidence_score=task.confidence_score,
        icd10_codes=list(task.icd10_codes or []),
        cpt_codes=list(task.cpt_codes or []),
        guardrail_flags=list(task.guardrail_flags or []),
        escalation_reason=task.escalation_reason,
        output_artifact=task.output_artifact,
        source=task.source,
        model=task.model,
        queued_at=task.queued_at,
        started_at=task.started_at,
        completed_at=task.completed_at,
    )


async def create_and_enqueue_task(
    db: AsyncSession,
    payload: AgentTaskCreate,
    *,
    execute_inline_if_no_redis: bool = True,
) -> AgentTaskResponse:
    """Persist an agent job and enqueue it on Redis (with inline fallback if Redis is offline)."""
    patient = await patient_service.get_patient_or_404(db, payload.patient_id)
    task = AgentTask(
        patient_id=patient.id,
        workflow_type=payload.workflow_type.value,
        payer_name=payload.payer_name,
        procedure_or_service=payload.procedure_or_service,
        clinical_context=payload.clinical_context,
        status=AgentTaskStatus.QUEUED.value,
        icd10_codes=[],
        cpt_codes=[],
        guardrail_flags=[],
        queued_at=datetime.now(UTC),
    )
    db.add(task)
    await db.commit()
    await db.refresh(task)

    enqueued = await enqueue_agent_job(task.id)
    await publish_agent_event(
        {
            "task_id": task.id,
            "patient_id": patient.id,
            "stage": "queued",
            "status": task.status,
            "message": f"Queued {task.workflow_type} for {patient.full_name} in Redis",
        }
    )
    if not enqueued and execute_inline_if_no_redis:
        task = await process_agent_task(db, task.id)

    return serialize_task(task, patient)


async def process_agent_task(
    db: AsyncSession,
    task_id: str,
    settings: Settings | None = None,
) -> AgentTask:
    """Execute the full AI agent workflow + clinical guardrails for a queued task."""
    result = await db.execute(select(AgentTask).where(AgentTask.id == task_id))
    task = result.scalar_one_or_none()
    if task is None:
        raise NotFoundError("AgentTask", task_id)

    task.status = AgentTaskStatus.PROCESSING.value
    task.started_at = datetime.now(UTC)
    await db.commit()
    await publish_agent_event(
        {
            "task_id": task.id,
            "patient_id": task.patient_id,
            "stage": "fetching_chart",
            "status": task.status,
            "message": "Loading patient chart & clinical notes",
        }
    )

    try:
        patient = await patient_service.get_patient_or_404(db, task.patient_id)
        notes = await patient_service.list_patient_notes(db, task.patient_id)

        await publish_agent_event(
            {
                "task_id": task.id,
                "patient_id": task.patient_id,
                "stage": "extracting_codes",
                "status": task.status,
                "message": "Mapping ICD-10-CM & CPT clinical codes",
            }
        )
        icd10, cpt = _extract_codes(patient, task.procedure_or_service)

        await publish_agent_event(
            {
                "task_id": task.id,
                "patient_id": task.patient_id,
                "stage": "evaluating_guardrails",
                "status": task.status,
                "message": "Running payer policy & clinical safety guardrails",
            }
        )
        guardrails, escalation_reason, confidence = _evaluate_guardrails(
            patient,
            notes,
            task.procedure_or_service,
        )

        await publish_agent_event(
            {
                "task_id": task.id,
                "patient_id": task.patient_id,
                "stage": "drafting_with_llm",
                "status": task.status,
                "message": "Synthesizing submission packet with Gemini LLM",
            }
        )
        cfg = settings or get_settings()
        prompt = _build_agent_prompt(task, patient, notes, icd10, cpt, guardrails)
        llm_res = await _invoke_llm_if_configured(prompt, cfg)
        if llm_res is not None:
            artifact, model_name = llm_res
            source = "llm"
        else:
            artifact = _build_deterministic_artifact(task, patient, notes, icd10, cpt, guardrails)
            model_name = "ascertain-agent-rules-v1"
            source = "deterministic"

        task.icd10_codes = icd10
        task.cpt_codes = cpt
        task.guardrail_flags = guardrails
        task.escalation_reason = escalation_reason
        task.confidence_score = confidence
        task.output_artifact = artifact
        task.source = source
        task.model = model_name
        task.status = AgentTaskStatus.ESCALATED.value if escalation_reason else AgentTaskStatus.COMPLETED.value
        task.completed_at = datetime.now(UTC)
        await db.commit()
        await db.refresh(task)
        await publish_agent_event(
            {
                "task_id": task.id,
                "patient_id": task.patient_id,
                "stage": task.status,
                "status": task.status,
                "message": f"Workflow {task.status} ({model_name})",
            }
        )
        return task
    except Exception as exc:
        task.status = AgentTaskStatus.FAILED.value
        task.escalation_reason = f"Agent execution failed: {exc}"
        task.completed_at = datetime.now(UTC)
        await db.commit()
        await db.refresh(task)
        await publish_agent_event(
            {
                "task_id": task.id,
                "patient_id": task.patient_id,
                "stage": "failed",
                "status": task.status,
                "message": f"Workflow failed: {exc}",
            }
        )
        return task


async def list_agent_tasks(
    db: AsyncSession,
    *,
    patient_id: str | None = None,
    status: str | None = None,
    limit: int = 50,
) -> list[AgentTaskResponse]:
    """List agent tasks joined with basic patient identifiers."""
    stmt = select(AgentTask, Patient).join(Patient, AgentTask.patient_id == Patient.id)
    if patient_id:
        stmt = stmt.where(AgentTask.patient_id == patient_id)
    if status:
        stmt = stmt.where(AgentTask.status == status)
    stmt = stmt.order_by(desc(AgentTask.queued_at)).limit(limit)
    rows = (await db.execute(stmt)).all()
    return [serialize_task(task, patient) for task, patient in rows]


async def get_agent_task_or_404(db: AsyncSession, task_id: str) -> AgentTaskResponse:
    """Fetch a single agent task with patient context."""
    stmt = (
        select(AgentTask, Patient).join(Patient, AgentTask.patient_id == Patient.id).where(AgentTask.id == task_id)
    )
    row = (await db.execute(stmt)).one_or_none()
    if row is None:
        raise NotFoundError("AgentTask", task_id)
    task, patient = row
    return serialize_task(task, patient)


async def approve_escalated_task(db: AsyncSession, task_id: str) -> AgentTaskResponse:
    """Human-in-the-loop sign-off clearing an escalated agent task."""
    result = await db.execute(select(AgentTask).where(AgentTask.id == task_id))
    task = result.scalar_one_or_none()
    if task is None:
        raise NotFoundError("AgentTask", task_id)

    task.status = AgentTaskStatus.COMPLETED.value
    task.escalation_reason = None
    task.completed_at = datetime.now(UTC)
    await db.commit()
    return await get_agent_task_or_404(db, task_id)


async def get_agent_task_counts(db: AsyncSession) -> dict[str, int]:
    """Return counts of agent tasks grouped by status."""
    rows = (await db.execute(select(AgentTask.status, func.count(AgentTask.id)).group_by(AgentTask.status))).all()
    counts = {str(st): int(cnt) for st, cnt in rows}
    counts["total"] = sum(counts.values())
    return counts


def build_fhir_r4_bundle(patient: Patient, notes: list[PatientNote]) -> dict[str, Any]:
    """Build an interoperable HL7 FHIR R4 Bundle for EHR/payer integration."""
    entries: list[dict[str, Any]] = [
        {
            "resource": {
                "resourceType": "Patient",
                "id": patient.id,
                "identifier": [
                    {
                        "system": "urn:ascertain:mrn",
                        "value": patient.mrn,
                    }
                ],
                "active": patient.status != PatientStatus.INACTIVE.value,
                "name": [
                    {
                        "use": "official",
                        "family": patient.last_name,
                        "given": [patient.first_name],
                    }
                ],
                "telecom": [
                    {"system": "phone", "value": patient.phone},
                    {"system": "email", "value": patient.email},
                ],
                "birthDate": patient.date_of_birth.isoformat(),
                "address": [{"text": patient.address}],
            }
        }
    ]

    for idx, cond in enumerate(patient.conditions or [], start=1):
        entries.append(
            {
                "resource": {
                    "resourceType": "Condition",
                    "id": f"{patient.id}-cond-{idx}",
                    "clinicalStatus": {
                        "coding": [
                            {
                                "system": "http://terminology.hl7.org/CodeSystem/condition-clinical",
                                "code": "active",
                            }
                        ]
                    },
                    "code": {"text": cond},
                    "subject": {"reference": f"Patient/{patient.id}"},
                }
            }
        )

    for idx, allergy in enumerate(patient.allergies or [], start=1):
        entries.append(
            {
                "resource": {
                    "resourceType": "AllergyIntolerance",
                    "id": f"{patient.id}-allergy-{idx}",
                    "code": {"text": allergy},
                    "patient": {"reference": f"Patient/{patient.id}"},
                }
            }
        )

    for note in notes:
        entries.append(
            {
                "resource": {
                    "resourceType": "DocumentReference",
                    "id": note.id,
                    "status": "current",
                    "type": {"text": note.category},
                    "subject": {"reference": f"Patient/{patient.id}"},
                    "date": note.note_timestamp.isoformat(),
                    "author": [{"display": note.author}],
                    "description": note.content,
                }
            }
        )

    return {
        "resourceType": "Bundle",
        "type": "collection",
        "timestamp": datetime.now(UTC).isoformat(),
        "total": len(entries),
        "entry": entries,
    }
