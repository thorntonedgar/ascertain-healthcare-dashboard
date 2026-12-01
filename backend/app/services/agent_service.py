"""Asynchronous AI clinical operations agent pipeline, guardrails, and FHIR R4 export."""

import logging
import re
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.exceptions import AppError, NotFoundError
from app.core.redis_client import enqueue_agent_job, publish_agent_event
from app.models.agent_task import AgentTask, AgentTaskStatus, AgentWorkflowType
from app.models.patient import Patient, PatientNote, PatientStatus
from app.schemas.agent_task import AgentTaskApproval, AgentTaskCreate, AgentTaskResponse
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
    "chronic kidney disease stage 3": "N18.30 — Chronic kidney disease, stage 3 unspecified",
    "osteoarthritis": "M19.90 — Unspecified osteoarthritis, unspecified site",
    "gastroesophageal reflux disease": "K21.9 — GERD without esophagitis",
    "coronary artery disease": "I25.10 — Atherosclerotic heart disease of native coronary artery",
    "migraine without aura": "G43.009 — Migraine without aura, not intractable",
    "iron deficiency anemia": "D50.9 — Iron deficiency anemia, unspecified",
    "generalized anxiety disorder": "F41.1 — Generalized anxiety disorder",
    "obstructive sleep apnea": "G47.33 — Obstructive sleep apnea (adult)",
}

# Ordered CPT rules matched with whole-word regexes against the ordered service.
# This is a demo lookup, not a coding engine: anything it cannot place is left
# uncoded and the task is escalated for a human coder rather than guessed.
#
# Imaging codes depend on contrast, so `_contrast_mode` reads the order first and
# the rule keys include the mode. An imaging order that does not say whether it
# uses contrast is left uncoded.
_BOTH_RE = re.compile(r"\bwith\s+and\s+without\s+(iv\s+)?contrast\b|\bw\s*/\s*wo\b|\bw\s*/\s*and\s+w\s*/\s*o\b")
_WITHOUT_RE = re.compile(r"\bwithout\s+(iv\s+)?contrast\b|\bw\s*/\s*o\s+(iv\s+)?contrast\b|\bnon-?\s*contrast\b")
_CONTRAST_RE = re.compile(r"\b(contrast|gadolinium|gad)\b")
_ANGIO_RE = re.compile(r"\b(cta|mra|angiogra\w*)\b")
_MR_RE = re.compile(r"\b(mri|mra|magnetic\s+resonance)\b")


def _contrast_mode(procedure: str) -> str | None:
    """Return 'both', 'with', 'without' or None (order does not say)."""
    text = procedure.lower()
    if _BOTH_RE.search(text):
        return "both"
    if _WITHOUT_RE.search(text):
        return "without"
    if _CONTRAST_RE.search(text) or _ANGIO_RE.search(text):
        return "with"
    return None


# (patterns that must all match, contrast mode or "any", label or None).
# A None label means "recognised but deliberately not coded": the task escalates.
CPT_RULES: list[tuple[tuple[str, ...], str, str | None]] = [
    ((r"\bmri\b", r"\bbrain\b"), "both", "70553 — MRI brain without contrast, followed by with contrast"),
    ((r"\bmri\b", r"\bbrain\b"), "with", "70552 — MRI brain with contrast"),
    ((r"\bmri\b", r"\bbrain\b"), "without", "70551 — MRI brain without contrast"),
    ((r"\bct\b", r"\bchest\b"), "both", "71270 — CT thorax without contrast, followed by with contrast"),
    ((r"\bct\b", r"\bchest\b"), "with", "71260 — CT thorax with contrast"),
    ((r"\bct\b", r"\bchest\b"), "without", "71250 — CT thorax without contrast"),
    ((r"\bct\b", r"\bhead\b"), "both", "70470 — CT head/brain without contrast, followed by with contrast"),
    ((r"\bct\b", r"\bhead\b"), "with", "70460 — CT head/brain with contrast"),
    ((r"\bct\b", r"\bhead\b"), "without", "70450 — CT head/brain without contrast"),
    ((r"\bcardiology\b", r"\bconsult(ation)?\b"), "any", "99244 — Office consultation, moderate complexity"),
    ((r"\b(polysomnograph\w*|sleep\s+study)\b",), "any", "95810 — Polysomnography, attended, 4+ parameters"),
    # Transesophageal and stress echos have their own codes; send them to a coder.
    ((r"\b(transesophageal|tee|stress)\b", r"\becho\w*\b"), "any", None),
    (
        (r"\b(transthoracic\s+)?echocardiogra\w*\b|\becho\b",),
        "any",
        "93306 — Transthoracic echocardiography, complete",
    ),
    ((r"\b(electrocardiogra\w*|ecg|ekg)\b",), "any", "93000 — Electrocardiogram, 12-lead with interpretation"),
    ((r"\bcomprehensive\s+metabolic\b|\bcmp\b",), "any", "80053 — Comprehensive metabolic panel"),
    ((r"\b(hba1c|a1c|hemoglobin\s+a1c)\b",), "any", "83036 — Hemoglobin A1c"),
    ((r"\blipid\s+panel\b",), "any", "80061 — Lipid panel"),
]

_IODINATED_ALLERGY = re.compile(r"\b(iodin\w*|iohexol|iopamidol|iodixanol|omnipaque|isovue|visipaque)\b")
_GADOLINIUM_ALLERGY = re.compile(r"\b(gadolin\w*|gadobutrol|gadoterate|gadavist|dotarem|magnevist)\b")
# Contrast allergies are often charted without the agent: "IV dye", "X-ray dye", "contrast media".
_GENERIC_CONTRAST_ALLERGY = re.compile(r"\b(contrast|dye|dyes)\b")

# Only prior auth (X12 278) carries diagnosis and procedure codes; eligibility,
# referral and audit tasks do not need a mapped CPT or ICD-10 code to proceed.
CODED_WORKFLOWS = {AgentWorkflowType.PRIOR_AUTH.value}


def _matches_all(patterns: tuple[str, ...], text: str) -> bool:
    return all(re.search(pattern, text) for pattern in patterns)


def _map_cpt(procedure: str) -> str | None:
    """Return the first CPT rule that matches the ordered service, or None."""
    text = procedure.lower()
    mode = _contrast_mode(procedure)
    for patterns, rule_mode, label in CPT_RULES:
        if (rule_mode == "any" or rule_mode == mode) and _matches_all(patterns, text):
            return label
    return None


def _unmapped_conditions(patient: Patient) -> list[str]:
    return [c for c in patient.conditions or [] if c.lower() not in ICD10_MAP]


def _extract_codes(patient: Patient, procedure: str) -> tuple[list[str], list[str]]:
    """Map documented conditions to ICD-10-CM and the ordered service to CPT.

    Conditions or services the lookup cannot place are left out (never coded as
    a placeholder); `_evaluate_guardrails` escalates those tasks for manual coding.
    """
    icd10 = [ICD10_MAP[c.lower()] for c in patient.conditions or [] if c.lower() in ICD10_MAP]
    cpt_label = _map_cpt(procedure)
    return icd10, [cpt_label] if cpt_label else []


def _contrast_agent(procedure: str) -> str | None:
    """Return 'gadolinium', 'iodinated' or None for the contrast the service implies."""
    if _contrast_mode(procedure) not in ("with", "both"):
        return None
    return "gadolinium" if _MR_RE.search(procedure.lower()) else "iodinated"


def _allergy_conflicts(patient: Patient, procedure: str) -> list[str]:
    """Return allergies that conflict with the ordered service.

    Iodinated-contrast allergies matter for CT and angiography; gadolinium
    allergies matter for contrast MRI. An allergy that names no agent ("contrast",
    "IV dye") counts as a conflict for either, since a human has to find out which
    one it was. Any other allergy named outright in the ordered service (e.g. a
    drug) is also a conflict.
    """
    agent = _contrast_agent(procedure)
    text = procedure.lower()
    conflicts: list[str] = []
    for allergy in patient.allergies or []:
        a = allergy.lower()
        iodinated = bool(_IODINATED_ALLERGY.search(a))
        gadolinium = bool(_GADOLINIUM_ALLERGY.search(a))
        unnamed_contrast = bool(_GENERIC_CONTRAST_ALLERGY.search(a)) and not (iodinated or gadolinium)
        if iodinated or gadolinium or unnamed_contrast:
            # Contrast allergies are judged only against the contrast the order uses,
            # so "without contrast" in the order text never matches them.
            conflict = agent is not None and (
                unnamed_contrast or (agent == "iodinated" and iodinated) or (agent == "gadolinium" and gadolinium)
            )
        else:
            conflict = len(a) >= 4 and re.search(rf"\b{re.escape(a)}\b", text) is not None
        if conflict:
            conflicts.append(allergy)
    return conflicts


def _evaluate_guardrails(
    patient: Patient,
    notes: list[PatientNote],
    procedure: str,
    workflow_type: str = AgentWorkflowType.PRIOR_AUTH.value,
) -> tuple[list[str], str | None, float]:
    """Run deterministic rules that decide auto-complete vs human review.

    Safety rules (critical acuity, allergy conflicts, missing notes) apply to every
    workflow. Coding rules (no conditions, unmapped ICD-10 or CPT) apply only to
    workflows that submit codes (`CODED_WORKFLOWS`).

    The returned score is a hand-weighted rule score (start at 0.94, subtract a
    fixed penalty per flag). It is not a calibrated probability.
    """
    flags: list[str] = []
    score = 0.94
    must_escalate = False
    needs_codes = workflow_type in CODED_WORKFLOWS

    if patient.status == PatientStatus.CRITICAL.value:
        flags.append("Critical acuity patient — requires clinician co-signature before submission")
        score -= 0.16
        must_escalate = True

    if len(notes) == 0:
        flags.append("Missing supporting clinical encounter notes — high payer denial risk")
        score -= 0.25

    conflicts = _allergy_conflicts(patient, procedure)
    if conflicts:
        flags.append(f"Allergy conflict with ordered service: {', '.join(conflicts)}")
        score -= 0.18
        must_escalate = True

    if needs_codes:
        if not patient.conditions:
            flags.append("No documented conditions supporting medical necessity")
            score -= 0.15
            must_escalate = True

        unmapped = _unmapped_conditions(patient)
        if unmapped:
            flags.append(f"No ICD-10-CM mapping for: {', '.join(unmapped)} — needs manual coding")
            score -= 0.10
            must_escalate = True

        if _map_cpt(procedure) is None:
            flags.append(f"No CPT/HCPCS mapping for ordered service '{procedure}' — needs manual coding")
            score -= 0.10
            must_escalate = True

    score = round(max(0.35, min(0.99, score)), 2)
    escalation_reason = "; ".join(flags) if (score < 0.80 or must_escalate) else None
    return flags, escalation_reason, score


_NO_CODES = "none mapped — a human coder must assign codes"


def _codes_line(codes: list[str]) -> str:
    return ", ".join(codes) if codes else _NO_CODES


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
        f"Mapped ICD-10: {_codes_line(icd10)}\n"
        f"Mapped CPT: {_codes_line(cpt)}\n"
        f"Allergies: {', '.join(patient.allergies) or 'NKDA'}\n"
        f"Guardrail Alerts: {', '.join(guardrails) or 'None — cleared for submission'}\n"
        f"Recent Clinical Notes:\n{notes_excerpt}\n\n"
        "Output 3 short sections: (1) Clinical Justification, (2) Coding & Payer Criteria Alignment, "
        "(3) Recommended Next Action. Cite only the mapped codes above. If a code list says "
        "none mapped, say that a coder must assign it; never suggest or invent ICD-10, CPT or HCPCS codes."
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
        f"ICD-10: {_codes_line(icd10)}\nCPT: {_codes_line(cpt)}\n"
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
            task.workflow_type,
        )

        await publish_agent_event(
            {
                "task_id": task.id,
                "patient_id": task.patient_id,
                "stage": "drafting_with_llm",
                "status": task.status,
                "message": "Drafting submission packet (LLM if configured, else template)",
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


async def approve_escalated_task(
    db: AsyncSession,
    task_id: str,
    approval: AgentTaskApproval | None = None,
) -> AgentTaskResponse:
    """Human-in-the-loop sign-off clearing an escalated agent task.

    Codes sent with the approval replace the task's codes. A prior-auth task
    cannot be approved while it still lacks an ICD-10 or CPT/HCPCS code, because
    it could never produce a 278.
    """
    result = await db.execute(select(AgentTask).where(AgentTask.id == task_id))
    task = result.scalar_one_or_none()
    if task is None:
        raise NotFoundError("AgentTask", task_id)

    if approval is not None:
        if approval.icd10_codes:
            task.icd10_codes = [f"{code} — entered by coder" for code in approval.icd10_codes]
        if approval.cpt_codes:
            task.cpt_codes = [f"{code} — entered by coder" for code in approval.cpt_codes]

    if task.workflow_type in CODED_WORKFLOWS:
        missing = [
            label for label, codes in (("ICD-10", task.icd10_codes), ("CPT/HCPCS", task.cpt_codes)) if not codes
        ]
        if missing:
            await db.rollback()
            raise AppError(
                f"Add the missing {' and '.join(missing)} code(s) before approving this prior auth.",
                status_code=409,
                code="needs_manual_coding",
            )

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
