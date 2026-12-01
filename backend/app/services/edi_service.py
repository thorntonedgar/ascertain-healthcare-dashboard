"""ANSI X12 278/270 EDI transaction builder and Referral Fax/PDF intake parser."""

import io
import json
import re
from datetime import UTC, datetime

from pypdf import PdfReader

from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.models.agent_task import AgentTask, AgentWorkflowType
from app.models.patient import Patient
from app.services.summary_service import _invoke_llm_if_configured


def _code_prefix(label: str) -> str:
    """Extract bare ICD-10 or CPT code before em-dash."""
    return label.split("—")[0].strip().split()[0].strip()


def build_x12_edi_payload(task: AgentTask, patient: Patient) -> dict[str, str]:
    """Generate a standards-formatted ANSI X12 278 (Prior Auth) or X12 270 (Eligibility) payload."""
    now = datetime.now(UTC)
    isa_date = now.strftime("%y%m%d")
    isa_time = now.strftime("%H%M")
    gs_date = now.strftime("%Y%m%d")
    dob_str = patient.date_of_birth.strftime("%Y%m%d")
    ctrl = task.id.replace("-", "")[:9].upper()

    is_eligibility = task.workflow_type == AgentWorkflowType.ELIGIBILITY.value
    tx_set = "270" if is_eligibility else "278"
    gs_code = "HS" if is_eligibility else "HI"
    version_tag = "005010X279A1" if is_eligibility else "005010X217"

    payer_clean = re.sub(r"[^A-Za-z0-9 ]", "", task.payer_name).upper()[:35] or "PAYER"
    first = re.sub(r"[^A-Za-z]", "", patient.first_name).upper() or "PATIENT"
    last = re.sub(r"[^A-Za-z]", "", patient.last_name).upper() or "UNKNOWN"

    icd_codes = [_code_prefix(c) for c in (task.icd10_codes or [])]
    cpt_codes = [_code_prefix(c) for c in (task.cpt_codes or [])]
    if not is_eligibility and (not icd_codes or not cpt_codes):
        raise AppError(
            "This task has no ICD-10 or CPT code yet. A coder must assign codes before a 278 can be built.",
            status_code=409,
            code="needs_manual_coding",
        )
    # HI: first diagnosis is principal (ABK), the rest are other diagnoses (ABF).
    hi_elements = "*".join(
        f"{'ABK' if i == 0 else 'ABF'}:{code.replace('.', '')}" for i, code in enumerate(icd_codes[:12])
    )

    body_segments = [
        f"ST*{tx_set}*0001*{version_tag}~",
        f"BHT*{'0022' if is_eligibility else '0007'}*13*{ctrl}*{gs_date}*{isa_time}~",
        "HL*1**20*1~",
        f"NM1*{'PR' if is_eligibility else 'X3'}*2*{payer_clean}*****PI*PAYER001~",
        "HL*2*1*21*1~",
        "NM1*1P*2*ASCERTAIN HEALTH CLINIC*****XX*1234567893~",
        "HL*3*2*22*0~",
        f"NM1*IL*1*{last}*{first}****MI*{patient.mrn}~",
        f"DMG*D8*{dob_str}~",
    ]
    if is_eligibility:
        body_segments.append("EQ*30~")
    else:
        body_segments.extend(
            [
                f"HI*{hi_elements}~",
                f"SV1*HC:{cpt_codes[0]}***1*UN~",
                "UM*HS*I*1~",
            ]
        )
    seg_count = len(body_segments) + 1
    body_segments.append(f"SE*{seg_count}*0001~")

    envelope = [
        f"ISA*00*          *00*          *ZZ*ASCERTAIN01    *ZZ*PAYER001       *{isa_date}*{isa_time}*^*00501*{ctrl}*0*P*:~",
        f"GS*{gs_code}*ASCERTAIN01*PAYER001*{gs_date}*{isa_time}*1*X*{version_tag}~",
        *body_segments,
        "GE*1*1~",
        f"IEA*1*{ctrl}~",
    ]
    return {
        "transaction_set": f"X12 {tx_set}",
        "version": version_tag,
        "control_number": ctrl,
        "edi_text": "\n".join(envelope),
    }


def extract_text_from_pdf(pdf_bytes: bytes) -> str:
    """Extract text content from an uploaded referral PDF."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    chunks = [(page.extract_text() or "").strip() for page in reader.pages]
    return "\n".join(c for c in chunks if c)


def _deterministic_parse_intake(raw_text: str) -> dict[str, object]:
    """Regex-based deterministic extraction fallback for clinical referral/fax documents."""

    def _find(pattern: str, default: str = "") -> str:
        match = re.search(pattern, raw_text, flags=re.IGNORECASE)
        return match.group(1).strip() if match else default

    patient_name = _find(r"(?:patient|name)\s*[:\-]\s*([A-Z][a-z]+(?:\s+[A-Z][a-z\-']+)+)")
    payer = _find(
        r"(?:payer|insurance|plan)\s*[:\-]\s*([^\n,;]+)",
        default="Aetna Commercial",
    )
    procedure = _find(
        r"(?:procedure|service|order|requested|referral for)\s*[:\-]\s*([^\n]+)",
        default="Outpatient Specialist Evaluation",
    )
    mrn = _find(r"(MRN[\-\s]?[A-Z0-9]+)")
    icd10 = re.findall(r"\b([A-TV-Z][0-9]{2}(?:\.[0-9A-Z]{1,4})?)\b", raw_text)
    cpt = re.findall(r"\b(?:CPT\s*[:#]?\s*)?([0-9]{5})\b", raw_text)

    workflow = "prior_auth"
    lowered = raw_text.lower()
    if "referral" in lowered and "prior auth" not in lowered:
        workflow = "referral"
    elif "eligibility" in lowered or "270" in lowered:
        workflow = "eligibility"

    return {
        "patient_name": patient_name or None,
        "mrn": mrn or None,
        "payer_name": payer,
        "procedure_or_service": procedure,
        "workflow_type": workflow,
        "icd10_hints": sorted(set(icd10))[:5],
        "cpt_hints": sorted(set(cpt))[:5],
        "clinical_context": raw_text.strip()[:500],
        "source": "deterministic",
        "model": "ascertain-intake-parser-v1",
    }


async def parse_intake_document(
    raw_text: str,
    settings: Settings | None = None,
) -> dict[str, object]:
    """Parse an inbound clinical fax/referral document using Gemini LLM with deterministic fallback."""
    cfg = settings or get_settings()
    prompt = (
        "Extract structured clinical intake fields from this inbound referral/fax document. "
        "Return ONLY valid JSON with keys: patient_name (string or null), mrn (string or null), "
        "payer_name (string), procedure_or_service (string), workflow_type "
        "(one of prior_auth, referral, eligibility, chart_audit), icd10_hints (array of strings), "
        "cpt_hints (array of strings), clinical_context (concise 1-2 sentence summary).\n\n"
        f"Document:\n{raw_text[:3000]}"
    )
    llm_res = await _invoke_llm_if_configured(prompt, cfg)
    if llm_res is not None:
        text, model_name = llm_res
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.IGNORECASE)
        try:
            parsed = json.loads(cleaned)
            if isinstance(parsed, dict) and parsed.get("procedure_or_service"):
                parsed["source"] = "llm"
                parsed["model"] = model_name
                parsed.setdefault("payer_name", "Aetna Commercial")
                parsed.setdefault("workflow_type", "prior_auth")
                parsed.setdefault("icd10_hints", [])
                parsed.setdefault("cpt_hints", [])
                parsed.setdefault("clinical_context", raw_text.strip()[:300])
                return parsed
        except json.JSONDecodeError:
            pass

    return _deterministic_parse_intake(raw_text)
