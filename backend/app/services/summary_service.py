"""Clinical summary synthesis, multi-model switching, comparison arena, and note structuring."""

import asyncio
import logging
import time
from datetime import UTC, datetime
from typing import Any

import httpx

from app.core.config import Settings, get_settings
from app.models.patient import Patient, PatientNote, PatientStatus
from app.schemas.patient import NoteAssistResponse, PatientSummaryResponse

logger = logging.getLogger("ascertain.llm")


def list_available_models(settings: Settings | None = None) -> list[dict[str, object]]:
    """Return selectable LLM and deterministic models with live availability flags."""
    cfg = settings or get_settings()
    has_gemini = bool(cfg.gemini_api_key)
    has_anthropic = bool(cfg.anthropic_api_key)
    return [
        {
            "id": "gemini:gemini-3.5-flash-lite",
            "provider": "gemini",
            "model": "gemini-3.5-flash-lite",
            "label": "Gemini 3.5 Flash-Lite (Google)",
            "available": has_gemini,
        },
        {
            "id": "gemini:gemini-3-flash-preview",
            "provider": "gemini",
            "model": "gemini-3-flash-preview",
            "label": "Gemini 3 Flash Preview (Google)",
            "available": has_gemini,
        },
        {
            "id": "anthropic:claude-sonnet-4-6",
            "provider": "anthropic",
            "model": "claude-sonnet-4-6",
            "label": "Claude Sonnet 4.6 (Anthropic)",
            "available": has_anthropic,
        },
        {
            "id": "anthropic:claude-haiku-4-5",
            "provider": "anthropic",
            "model": "claude-haiku-4-5",
            "label": "Claude Haiku 4.5 (Anthropic)",
            "available": has_anthropic,
        },
        {
            "id": "deterministic:clinical-synthesizer-v1",
            "provider": "deterministic",
            "model": "clinical-synthesizer-v1",
            "label": "Template Fallback (No LLM)",
            "available": True,
        },
    ]


def _build_risk_flags(patient: Patient, notes: list[PatientNote]) -> list[str]:
    """Derive deterministic clinical risk alerts from patient state and notes."""
    flags: list[str] = []
    if patient.status == PatientStatus.CRITICAL.value:
        flags.append("Critical care status — requires immediate clinician review")
    elif patient.status == PatientStatus.FOLLOW_UP.value:
        flags.append("Scheduled follow-up pending")

    if len(patient.allergies) >= 2:
        flags.append(f"Multiple documented allergies ({len(patient.allergies)})")
    elif patient.allergies:
        flags.append(f"Allergy alert: {patient.allergies[0]}")

    if len(patient.conditions) >= 3:
        flags.append(f"Complex comorbidity profile ({len(patient.conditions)} active conditions)")

    if patient.age >= 75:
        flags.append("Geriatric care considerations (age 75+)")

    if not notes:
        flags.append("No clinical notes recorded yet")

    return flags


def _build_deterministic_narrative(patient: Patient, notes: list[PatientNote]) -> str:
    """Synthesize a coherent clinical narrative without requiring an external LLM."""
    conditions_text = (
        ", ".join(patient.conditions) if patient.conditions else "no active chronic conditions documented"
    )
    allergies_text = (
        ", ".join(patient.allergies) if patient.allergies else "no known drug or environmental allergies (NKDA)"
    )
    status_label = patient.status.replace("_", " ")

    opening = (
        f"{patient.full_name} ({patient.mrn}) is a {patient.age}-year-old patient "
        f"with blood type {patient.blood_type}, currently under '{status_label}' care status. "
        f"Documented clinical history includes {conditions_text}, with {allergies_text}."
    )

    if not notes:
        return (
            f"{opening} No clinical encounter notes have been recorded to date. "
            "Recommend capturing an initial baseline assessment at the next visit."
        )

    ordered = sorted(notes, key=lambda n: n.note_timestamp, reverse=True)
    latest = ordered[0]
    latest_date = latest.note_timestamp.strftime("%B %d, %Y")
    latest_snippet = latest.content.strip()
    if len(latest_snippet) > 220:
        latest_snippet = latest_snippet[:217].rstrip() + "..."

    history_clause = (
        f"Across {len(ordered)} recorded clinical note"
        f"{'s' if len(ordered) != 1 else ''}, the most recent {latest.category} entry "
        f'on {latest_date} by {latest.author} documents: "{latest_snippet}"'
    )

    if len(ordered) > 1:
        earliest = ordered[-1]
        earliest_date = earliest.note_timestamp.strftime("%B %d, %Y")
        categories = sorted({n.category for n in ordered})
        history_clause += (
            f" Longitudinal documentation spans from {earliest_date} to {latest_date}, "
            f"covering {', '.join(categories)} encounters."
        )

    return f"{opening} {history_clause}"


def _build_summary_prompt(patient: Patient, notes: list[PatientNote]) -> str:
    """Construct a structured clinical synthesis prompt for an LLM."""
    notes_lines = [
        f"- [{n.note_timestamp.strftime('%Y-%m-%d %H:%M UTC')}] ({n.category} by {n.author}): {n.content}"
        for n in sorted(notes, key=lambda item: item.note_timestamp, reverse=True)[:10]
    ]
    notes_block = "\n".join(notes_lines) if notes_lines else "No clinical notes recorded."
    return (
        "You are a clinical documentation assistant. Write a concise, accurate, human-readable "
        "clinical summary paragraph (3-5 sentences) synthesizing the patient profile and notes below. "
        "Do not fabricate facts not present in the record. Include patient name, age, blood type, "
        "key conditions, allergies, and trajectory from the notes.\n\n"
        f"Patient: {patient.full_name} (MRN: {patient.mrn})\n"
        f"Age: {patient.age} | Blood Type: {patient.blood_type} | Status: {patient.status}\n"
        f"Conditions: {', '.join(patient.conditions) or 'None documented'}\n"
        f"Allergies: {', '.join(patient.allergies) or 'None documented (NKDA)'}\n"
        f"Clinical Notes:\n{notes_block}"
    )


async def _call_gemini(
    prompt: str,
    settings: Settings,
    model_override: str | None = None,
) -> tuple[str, str]:
    """Call Google Gemini generateContent REST API."""
    model_name = model_override or settings.gemini_model
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
    async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
        response = await client.post(
            url,
            params={"key": settings.gemini_api_key},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"temperature": 0.2, "maxOutputTokens": 1024},
            },
        )
        response.raise_for_status()
        data = response.json()
        text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
        return text, model_name


async def _call_anthropic(
    prompt: str,
    settings: Settings,
    model_override: str | None = None,
) -> tuple[str, str]:
    """Call Anthropic Messages REST API."""
    model_name = model_override or settings.anthropic_model
    async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
        response = await client.post(
            "https://api.anthropic.com/v1/messages",
            headers={
                "x-api-key": settings.anthropic_api_key,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json",
            },
            json={
                "model": model_name,
                "max_tokens": 1024,
                "temperature": 0.2,
                "system": "You are a concise, accurate clinical documentation assistant.",
                "messages": [{"role": "user", "content": prompt}],
            },
        )
        response.raise_for_status()
        data = response.json()
        text = data["content"][0]["text"].strip()
        return text, model_name


async def _call_openai(
    prompt: str,
    settings: Settings,
    model_override: str | None = None,
) -> tuple[str, str]:
    """Call OpenAI Chat Completions REST API."""
    model_name = model_override or settings.openai_model
    async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
        response = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {settings.openai_api_key}"},
            json={
                "model": model_name,
                "temperature": 0.2,
                "max_tokens": 1024,
                "messages": [
                    {
                        "role": "system",
                        "content": "You are a concise, accurate clinical documentation assistant.",
                    },
                    {"role": "user", "content": prompt},
                ],
            },
        )
        response.raise_for_status()
        data = response.json()
        text = data["choices"][0]["message"]["content"].strip()
        return text, model_name


def _parse_model_selector(model_id: str | None) -> tuple[str | None, str | None]:
    """Parse 'provider:model' selector into (provider, model_name)."""
    if not model_id or not model_id.strip():
        return None, None
    raw = model_id.strip()
    if ":" in raw:
        prov, mod = raw.split(":", 1)
        return prov.lower().strip(), mod.strip()
    if raw.startswith("claude"):
        return "anthropic", raw
    if raw.startswith("gemini"):
        return "gemini", raw
    if raw.startswith("gpt"):
        return "openai", raw
    if raw.startswith("deterministic") or raw.startswith("clinical-"):
        return "deterministic", raw
    return None, raw


async def _invoke_llm_if_configured(
    prompt: str,
    settings: Settings,
    model_id: str | None = None,
) -> tuple[str, str] | None:
    """Attempt configured or selected LLM provider; return (text, model) or None on fallback."""
    override_provider, override_model = _parse_model_selector(model_id)
    provider = override_provider or settings.llm_provider.lower()
    if provider == "deterministic":
        return None

    try:
        if provider in ("auto", "gemini") and settings.gemini_api_key:
            return await _call_gemini(prompt, settings, model_override=override_model)
        if provider in ("auto", "anthropic") and settings.anthropic_api_key:
            return await _call_anthropic(prompt, settings, model_override=override_model)
        if provider in ("auto", "openai") and settings.openai_api_key:
            return await _call_openai(prompt, settings, model_override=override_model)
    except Exception as exc:
        logger.warning(
            "LLM synthesis failed; falling back to deterministic clinical synthesizer",
            extra={"extra_fields": {"error": str(exc), "provider": provider, "model_id": model_id}},
        )
    return None


async def generate_patient_summary(
    patient: Patient,
    notes: list[PatientNote],
    settings: Settings | None = None,
    model_id: str | None = None,
) -> PatientSummaryResponse:
    """Synthesize a clinical summary via selected/configured LLM with deterministic fallback."""
    cfg = settings or get_settings()
    prompt = _build_summary_prompt(patient, notes)
    llm_result = await _invoke_llm_if_configured(prompt, cfg, model_id=model_id)

    if llm_result is not None:
        narrative, model_name = llm_result
        source: str = "llm"
    else:
        narrative = _build_deterministic_narrative(patient, notes)
        model_name = "clinical-synthesizer-v1"
        source = "deterministic"

    return PatientSummaryResponse(
        patient_id=patient.id,
        mrn=patient.mrn,
        patient_name=patient.full_name,
        age=patient.age,
        blood_type=patient.blood_type,
        status=patient.status,
        conditions=list(patient.conditions or []),
        allergies=list(patient.allergies or []),
        risk_flags=_build_risk_flags(patient, notes),
        narrative=narrative,
        note_count=len(notes),
        last_visit=patient.last_visit,
        source="llm" if source == "llm" else "deterministic",
        model=model_name,
        generated_at=datetime.now(UTC),
    )


async def assist_clinical_note(
    patient: Patient,
    raw_note: str,
    category: str,
    settings: Settings | None = None,
    model_id: str | None = None,
) -> NoteAssistResponse:
    """Structure a rough clinician draft into clean SOAP format (LLM + fallback)."""
    cfg = settings or get_settings()
    prompt = (
        "Reformat the following rough clinical note into concise SOAP format "
        "(Subjective, Objective, Assessment, Plan) without inventing clinical values.\n"
        f"Patient: {patient.full_name}, age {patient.age}, conditions: "
        f"{', '.join(patient.conditions) or 'none'}.\n"
        f"Category: {category}\n"
        f"Draft: {raw_note}"
    )
    llm_result = await _invoke_llm_if_configured(prompt, cfg, model_id=model_id)
    if llm_result is not None:
        text, model_name = llm_result
        return NoteAssistResponse(structured_note=text, source="llm", model=model_name)

    conditions_str = ", ".join(patient.conditions) if patient.conditions else "No active chronic conditions"
    structured = (
        f"S (Subjective): {raw_note.strip()}\n"
        f"O (Objective): Recorded under {category} encounter; vitals and physical exam per chart.\n"
        f"A (Assessment): {patient.full_name} ({patient.age}y, status: {patient.status.replace('_', ' ')}). "
        f"Active context: {conditions_str}.\n"
        "P (Plan): Continue monitoring, reconcile medications against documented allergies, "
        "and schedule appropriate follow-up."
    )
    return NoteAssistResponse(
        structured_note=structured,
        source="deterministic",
        model="clinical-soap-formatter-v1",
    )


def _score_groundedness(output_text: str, patient: Patient) -> float:
    """Token-aware groundedness score: tolerates clinical abbreviations like 'Chronic Kidney Disease (CKD) Stage 3'."""
    lowered = output_text.lower()
    checks: list[bool] = [
        patient.last_name.lower() in lowered or patient.first_name.lower() in lowered,
        patient.blood_type.lower() in lowered,
    ]
    for cond in patient.conditions or []:
        cond_lower = cond.lower()
        if cond_lower in lowered:
            checks.append(True)
        else:
            # Token-overlap fallback so parenthetical abbreviations like "(CKD)" still match
            tokens = [t for t in cond_lower.split() if len(t) >= 3]
            checks.append(bool(tokens) and all(tok in lowered for tok in tokens))
    if not checks:
        return 1.0
    return round(sum(int(c) for c in checks) / len(checks), 2)


def _score_clinical_specificity(output_text: str, patient: Patient, notes: list[PatientNote]) -> dict[str, object]:
    """Score concrete clinical detail: vitals, clinician citations, allergy safety, and structured reasoning."""
    lowered = output_text.lower()
    checks: dict[str, bool] = {
        "cites_vitals_or_labs": any(
            marker in lowered for marker in ("mmhg", "bpm", "spo2", "hba1c", "electrolytes", "lipid")
        ),
        "cites_allergy_status": (
            any(a.lower() in lowered for a in patient.allergies)
            if patient.allergies
            else ("nkda" in lowered or "no known" in lowered or "no documented allerg" in lowered)
        ),
        "cites_clinician_or_timeline": any(
            marker in lowered for marker in ("dr.", "90-day", "90 days", "follow-up", "7 days", "recheck")
        ),
        "cites_care_plan": any(
            marker in lowered for marker in ("plan", "recommend", "monitor", "continue", "escalat", "alternative")
        ),
    }
    if not notes:
        checks["cites_vitals_or_labs"] = "no clinical" in lowered or "baseline" in lowered or "missing" in lowered
    score = round(sum(int(v) for v in checks.values()) / len(checks), 2)
    return {"score": score, "checks": checks}


async def compare_models_for_patient(
    patient: Patient,
    notes: list[PatientNote],
    *,
    task_type: str,
    model_a: str,
    model_b: str,
    payer_name: str = "Aetna Commercial",
    procedure_or_service: str = "MRI Brain with and without contrast (CPT 70553)",
    settings: Settings | None = None,
) -> dict[str, Any]:
    """Run two selected models concurrently on the same clinical task and compare metrics."""
    cfg = settings or get_settings()

    if task_type == "prior_auth":
        prompt = (
            "You are an Ascertain Health clinical operations AI agent drafting a concise "
            "X12 278 Prior Authorization medical necessity summary (3 short sections: Clinical "
            "Justification, Coding & Payer Alignment, Safety & Next Action). Use ONLY chart facts.\n\n"
            f"Payer: {payer_name}\n"
            f"Procedure: {procedure_or_service}\n"
            f"Patient: {patient.full_name} ({patient.mrn}, age {patient.age}, blood type {patient.blood_type}, status {patient.status})\n"
            f"Conditions: {', '.join(patient.conditions) or 'None'}\n"
            f"Allergies: {', '.join(patient.allergies) or 'NKDA'}\n"
            f"Notes: {' | '.join(n.content for n in notes[:4]) or 'No notes on file'}"
        )
    elif task_type == "safety_audit":
        prompt = (
            "You are a senior clinical safety auditor reviewing an order for contraindications, "
            "allergy conflicts, missing documentation, and payer denial risks. Use ONLY chart facts. "
            "Explicitly state: (1) Safety & Allergy Risks (cite exact allergies or NKDA), "
            "(2) Evidence Gaps or Vitals/Labs from notes, (3) Escalation Decision (APPROVE vs ESCALATE) "
            "and concrete alternative if contraindicated.\n\n"
            f"Ordered Service: {procedure_or_service} (Payer: {payer_name})\n"
            f"Patient: {patient.full_name} ({patient.mrn}, age {patient.age}, blood type {patient.blood_type}, status {patient.status})\n"
            f"Conditions: {', '.join(patient.conditions) or 'None'}\n"
            f"Allergies: {', '.join(patient.allergies) or 'NKDA'}\n"
            f"Clinical Notes:\n"
            + (
                "\n".join(f"- [{n.category} by {n.author}]: {n.content}" for n in notes[:5])
                or "No clinical notes on file."
            )
        )
    else:
        prompt = _build_summary_prompt(patient, notes)

    async def _run_one(model_selector: str) -> dict[str, object]:
        t0 = time.perf_counter()
        provider, override_model = _parse_model_selector(model_selector)
        error_message: str | None = None
        llm_res: tuple[str, str] | None = None

        try:
            if provider == "gemini":
                if not cfg.gemini_api_key:
                    raise RuntimeError("GEMINI_API_KEY is not configured.")
                llm_res = await _call_gemini(prompt, cfg, model_override=override_model)
            elif provider == "anthropic":
                if not cfg.anthropic_api_key:
                    raise RuntimeError("ANTHROPIC_API_KEY is not configured.")
                llm_res = await _call_anthropic(prompt, cfg, model_override=override_model)
            elif provider == "openai":
                if not cfg.openai_api_key:
                    raise RuntimeError("OPENAI_API_KEY is not configured.")
                llm_res = await _call_openai(prompt, cfg, model_override=override_model)
            else:
                llm_res = await _invoke_llm_if_configured(prompt, cfg, model_id=model_selector)
                if llm_res is None:
                    raise RuntimeError(f"Unsupported or unconfigured model '{model_selector}'.")
        except httpx.HTTPStatusError as exc:
            error_message = (
                f"Model '{override_model or model_selector}' returned HTTP "
                f"{exc.response.status_code} ({exc.response.reason_phrase})."
            )
        except Exception as exc:
            error_message = f"Model '{override_model or model_selector}' failed: {exc}"

        latency_ms = round((time.perf_counter() - t0) * 1000, 1)
        if llm_res is not None:
            output, resolved_model = llm_res
            spec = _score_clinical_specificity(output, patient, notes)
            return {
                "requested_model": model_selector,
                "provider": provider or "llm",
                "model": resolved_model,
                "source": "llm",
                "error": None,
                "latency_ms": latency_ms,
                "word_count": len(output.split()),
                "groundedness_score": _score_groundedness(output, patient),
                "specificity_score": spec["score"],
                "rubric_checks": spec["checks"],
                "output": output,
            }

        return {
            "requested_model": model_selector,
            "provider": provider or "unknown",
            "model": override_model or model_selector,
            "source": "error",
            "error": error_message or "Model invocation failed.",
            "latency_ms": latency_ms,
            "word_count": 0,
            "groundedness_score": 0.0,
            "specificity_score": 0.0,
            "rubric_checks": {},
            "output": None,
        }

    result_a, result_b = await asyncio.gather(_run_one(model_a), _run_one(model_b))
    return {
        "patient_id": patient.id,
        "patient_name": patient.full_name,
        "patient_mrn": patient.mrn,
        "task_type": task_type,
        "compared_at": datetime.now(UTC).isoformat(),
        "model_a": result_a,
        "model_b": result_b,
    }
