"""Clinical summary synthesis and note structuring service (LLM + deterministic fallback)."""

import logging
from datetime import UTC, datetime

import httpx

from app.core.config import Settings, get_settings
from app.models.patient import Patient, PatientNote, PatientStatus
from app.schemas.patient import NoteAssistResponse, PatientSummaryResponse

logger = logging.getLogger("ascertain.llm")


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


async def _call_gemini(prompt: str, settings: Settings) -> tuple[str, str]:
    """Call Google Gemini generateContent REST API."""
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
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
        return text, settings.gemini_model


async def _call_openai(prompt: str, settings: Settings) -> tuple[str, str]:
    """Call OpenAI Chat Completions REST API."""
    async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
        response = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {settings.openai_api_key}"},
            json={
                "model": settings.openai_model,
                "temperature": 0.2,
                "max_tokens": 400,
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
        return text, settings.openai_model


async def _invoke_llm_if_configured(
    prompt: str,
    settings: Settings,
) -> tuple[str, str] | None:
    """Attempt configured LLM provider; return (text, model) or None on fallback."""
    provider = settings.llm_provider.lower()
    if provider == "deterministic":
        return None

    try:
        if provider in ("auto", "gemini") and settings.gemini_api_key:
            return await _call_gemini(prompt, settings)
        if provider in ("auto", "openai") and settings.openai_api_key:
            return await _call_openai(prompt, settings)
    except Exception as exc:
        logger.warning(
            "LLM synthesis failed; falling back to deterministic clinical synthesizer",
            extra={"extra_fields": {"error": str(exc), "provider": provider}},
        )
    return None


async def generate_patient_summary(
    patient: Patient,
    notes: list[PatientNote],
    settings: Settings | None = None,
) -> PatientSummaryResponse:
    """Synthesize a clinical summary via LLM when configured, with deterministic fallback."""
    cfg = settings or get_settings()
    prompt = _build_summary_prompt(patient, notes)
    llm_result = await _invoke_llm_if_configured(prompt, cfg)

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
    llm_result = await _invoke_llm_if_configured(prompt, cfg)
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
