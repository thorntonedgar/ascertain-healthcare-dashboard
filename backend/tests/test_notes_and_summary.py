"""Tests for patient notes, clinical summary synthesis, and LLM integrations."""

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, patch

from httpx import AsyncClient

from app.core.config import Settings
from app.models.patient import Patient, PatientNote
from app.services import summary_service


async def _create_patient(client: AsyncClient, **overrides: object) -> str:
    payload: dict[str, object] = {
        "first_name": "Marcus",
        "last_name": "Okafor",
        "date_of_birth": "1948-02-20",
        "email": "marcus.okafor@example.org",
        "phone": "(206) 555-0199",
        "address": "100 Harbor View Dr, Seattle, WA 98101",
        "blood_type": "B+",
        "status": "critical",
        "allergies": ["Penicillin", "Sulfa drugs"],
        "conditions": [
            "Essential Hypertension",
            "Type 2 Diabetes Mellitus",
            "Atrial Fibrillation",
        ],
    }
    payload.update(overrides)
    res = await client.post("/patients", json=payload)
    assert res.status_code == 201
    return str(res.json()["id"])


async def test_notes_crud_and_cascade_delete(client: AsyncClient) -> None:
    patient_id = await _create_patient(client)

    # Empty summary before notes
    empty_sum = await client.get(f"/patients/{patient_id}/summary")
    assert empty_sum.status_code == 200
    body = empty_sum.json()
    assert body["note_count"] == 0
    assert body["source"] == "deterministic"
    assert "No clinical notes recorded yet" in body["risk_flags"]
    assert "Critical care status" in body["risk_flags"][0]

    # Add two notes (one with explicit naive timestamp, one with default timestamp)
    t1 = (datetime.now(UTC) - timedelta(days=5)).replace(tzinfo=None).isoformat()
    n1 = await client.post(
        f"/patients/{patient_id}/notes",
        json={
            "timestamp": t1,
            "content": "Initial cardiology evaluation completed. Started beta-blocker.",
            "author": "Dr. Sarah Chen, MD",
            "category": "consultation",
        },
    )
    assert n1.status_code == 201
    note1_id = n1.json()["id"]

    t2 = (datetime.now(UTC) + timedelta(minutes=5)).isoformat()
    n2 = await client.post(
        f"/patients/{patient_id}/notes",
        json={
            "timestamp": t2,
            "content": "A" * 240,
            "category": "progress",
        },
    )
    assert n2.status_code == 201

    # Blank note rejected
    bad_note = await client.post(f"/patients/{patient_id}/notes", json={"content": "   "})
    assert bad_note.status_code == 422

    # List notes ordered newest first
    notes_res = await client.get(f"/patients/{patient_id}/notes")
    assert notes_res.status_code == 200
    notes = notes_res.json()
    assert len(notes) == 2

    # Summary with multiple notes + truncation check
    summary_res = await client.get(f"/patients/{patient_id}/summary")
    assert summary_res.status_code == 200
    summary = summary_res.json()
    assert summary["patient_name"] == "Marcus Okafor"
    assert summary["blood_type"] == "B+"
    assert summary["note_count"] == 2
    assert "..." in summary["narrative"]
    assert "Longitudinal documentation spans" in summary["narrative"]
    assert any("Geriatric" in flag for flag in summary["risk_flags"])
    assert any("Complex comorbidity" in flag for flag in summary["risk_flags"])

    # SOAP Note Assist deterministic fallback
    assist_res = await client.post(
        f"/patients/{patient_id}/notes/assist",
        json={
            "raw_note": "Patient reports mild fatigue and improved morning BP readings.",
            "category": "progress",
        },
    )
    assert assist_res.status_code == 200
    assert "S (Subjective):" in assist_res.json()["structured_note"]
    assert assist_res.json()["source"] == "deterministic"

    # Delete specific note
    del_note = await client.delete(f"/patients/{patient_id}/notes/{note1_id}")
    assert del_note.status_code == 204

    # Deleting missing note -> 404
    missing_note = await client.delete(f"/patients/{patient_id}/notes/{note1_id}")
    assert missing_note.status_code == 404

    # Delete patient cascades cleanly
    del_pat = await client.delete(f"/patients/{patient_id}")
    assert del_pat.status_code == 204


async def test_llm_summary_and_assist_paths() -> None:
    """Exercise Gemini, OpenAI, and fallback error handling in summary_service."""
    patient = Patient(
        id="p-1",
        mrn="MRN-1",
        first_name="Priya",
        last_name="Patel",
        date_of_birth=datetime(1990, 5, 1, tzinfo=UTC).date(),
        email="priya@example.org",
        phone="555-123-4567",
        address="123 Main St",
        blood_type="A+",
        status="follow_up",
        allergies=["Peanuts"],
        conditions=["Mild Persistent Asthma"],
        last_visit=datetime.now(UTC),
    )
    note = PatientNote(
        id="n-1",
        patient_id="p-1",
        author="Dr. Park",
        category="progress",
        content="Asthma well controlled on daily inhaled corticosteroid.",
        note_timestamp=datetime.now(UTC),
        created_at=datetime.now(UTC),
    )

    # Gemini path
    gemini_settings = Settings(llm_provider="gemini", gemini_api_key="fake-key", gemini_model="gemini-2.5-flash")
    with patch(
        "app.services.summary_service._call_gemini",
        new=AsyncMock(return_value=("LLM Gemini summary narrative.", "gemini-2.5-flash")),
    ):
        res = await summary_service.generate_patient_summary(patient, [note], settings=gemini_settings)
        assert res.source == "llm"
        assert res.model == "gemini-2.5-flash"
        assert res.narrative == "LLM Gemini summary narrative."

        assist = await summary_service.assist_clinical_note(
            patient, "Wheezing improved", "progress", settings=gemini_settings
        )
        assert assist.source == "llm"

    # OpenAI path
    openai_settings = Settings(llm_provider="openai", openai_api_key="fake-key", openai_model="gpt-4o-mini")
    with patch(
        "app.services.summary_service._call_openai",
        new=AsyncMock(return_value=("LLM OpenAI summary.", "gpt-4o-mini")),
    ):
        res = await summary_service.generate_patient_summary(patient, [note], settings=openai_settings)
        assert res.source == "llm"
        assert res.model == "gpt-4o-mini"

    # LLM exception falls back cleanly to deterministic
    with patch(
        "app.services.summary_service._call_gemini",
        new=AsyncMock(side_effect=RuntimeError("Upstream timeout")),
    ):
        res = await summary_service.generate_patient_summary(patient, [note], settings=gemini_settings)
        assert res.source == "deterministic"
        assert "Priya Patel" in res.narrative

    # Explicit deterministic provider skips LLM
    det_settings = Settings(llm_provider="deterministic", gemini_api_key="fake-key")
    res = await summary_service.generate_patient_summary(patient, [note], settings=det_settings)
    assert res.source == "deterministic"


async def test_note_rejects_future_encounter_time(client: AsyncClient) -> None:
    created = await client.post(
        "/patients",
        json={
            "first_name": "Ivy",
            "last_name": "Stone",
            "date_of_birth": "1980-02-02",
            "email": "ivy@example.org",
            "phone": "(617) 555-0101",
            "address": "1 Main St, Boston, MA",
        },
    )
    pid = created.json()["id"]
    future = (datetime.now(UTC) + timedelta(days=365)).isoformat()
    res = await client.post(f"/patients/{pid}/notes", json={"content": "Seen.", "timestamp": future})
    assert res.status_code == 422
    assert "future" in res.json()["error"]["details"][0]["message"]
    patient = (await client.get(f"/patients/{pid}")).json()
    assert patient["last_visit"] < future
