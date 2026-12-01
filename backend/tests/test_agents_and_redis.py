"""Tests for AI clinical agent jobs, guardrails, FHIR R4 export, Redis helpers, and telemetry."""

from unittest.mock import AsyncMock, patch

from httpx import AsyncClient

from app.core import redis_client
from app.core.config import Settings


async def _create_patient(client: AsyncClient, **overrides: object) -> str:
    payload: dict[str, object] = {
        "first_name": "Sophia",
        "last_name": "Reyes",
        "date_of_birth": "1979-08-14",
        "email": "sophia.reyes@example.org",
        "phone": "(312) 555-0188",
        "address": "250 Riverfront Pkwy, Chicago, IL 60601",
        "blood_type": "A+",
        "status": "critical",
        "allergies": ["Iodinated contrast"],
        "conditions": ["Essential Hypertension", "Atrial Fibrillation"],
    }
    payload.update(overrides)
    res = await client.post("/patients", json=payload)
    assert res.status_code == 201
    return str(res.json()["id"])


async def test_agent_task_enqueue_guardrails_escalation_and_approval(client: AsyncClient) -> None:
    patient_id = await _create_patient(client)

    # Enqueue Prior Auth with inline fallback when Redis is unavailable
    with (
        patch("app.services.agent_service.enqueue_agent_job", new=AsyncMock(return_value=False)),
        patch(
            "app.services.agent_service._invoke_llm_if_configured",
            new=AsyncMock(return_value=("Gemini Prior Auth Packet", "gemini-2.5-flash")),
        ),
    ):
        res = await client.post(
            "/agents/tasks",
            json={
                "patient_id": patient_id,
                "workflow_type": "prior_auth",
                "payer_name": "Aetna Commercial",
                "procedure_or_service": "CT Chest with contrast",
                "clinical_context": "Evaluate persistent cough",
            },
        )
    assert res.status_code == 202
    task = res.json()
    assert task["status"] == "escalated"
    assert task["source"] == "llm"
    assert task["model"] == "gemini-2.5-flash"
    assert any("Allergy conflict" in f and "Iodinated" in f for f in task["guardrail_flags"])
    assert any("I10" in c for c in task["icd10_codes"])
    assert any("71260" in c for c in task["cpt_codes"])

    task_id = task["id"]

    # List & get task
    listed = await client.get("/agents/tasks", params={"patient_id": patient_id})
    assert listed.status_code == 200
    assert len(listed.json()) == 1

    fetched = await client.get(f"/agents/tasks/{task_id}")
    assert fetched.status_code == 200
    assert fetched.json()["id"] == task_id

    # Human-in-the-loop approval clears escalation
    approved = await client.post(f"/agents/tasks/{task_id}/approve")
    assert approved.status_code == 200
    assert approved.json()["status"] == "completed"
    assert approved.json()["escalation_reason"] is None

    # 404 on unknown task
    missing = await client.get("/agents/tasks/does-not-exist")
    assert missing.status_code == 404

    # X12 278 EDI payload generation
    edi_res = await client.get(f"/agents/tasks/{task_id}/edi")
    assert edi_res.status_code == 200
    edi = edi_res.json()
    assert edi["transaction_set"] == "X12 278"
    assert "ISA*00*" in edi["edi_text"]
    assert "ST*278*0001*005010X217~" in edi["edi_text"]
    assert "HI*ABK:I10*ABF:I4891~" in edi["edi_text"]

    # Fax / referral intake parser (deterministic fallback + validation)
    with patch(
        "app.services.edi_service._invoke_llm_if_configured",
        new=AsyncMock(return_value=None),
    ):
        intake_res = await client.post(
            "/agents/intake/parse",
            data={
                "text": "Patient: Sophia Reyes (MRN-10001)\nPayer: Cigna\nProcedure: MRI Brain with contrast CPT 70553\nDiagnosis: I10"
            },
        )
    assert intake_res.status_code == 200
    parsed = intake_res.json()
    assert parsed["payer_name"] == "Cigna"
    assert "70553" in parsed["cpt_hints"]
    assert "I10" in parsed["icd10_hints"]

    bad_intake = await client.post("/agents/intake/parse", data={"text": "short"})
    assert bad_intake.status_code == 422

    # Eval scorecard endpoint
    eval_res = await client.get("/system/evals")
    assert eval_res.status_code == 200
    assert "total_cases" in eval_res.json()

    # File upload + LLM JSON extraction path for referral intake
    llm_json = (
        '```json\n{"patient_name": "Sophia Reyes", "mrn": "MRN-10001", '
        '"payer_name": "UnitedHealthcare", "procedure_or_service": "Cardiology Consult", '
        '"workflow_type": "referral", "icd10_hints": ["I10"], "cpt_hints": ["99244"], '
        '"clinical_context": "Routine consult"}\n```'
    )
    with patch(
        "app.services.edi_service._invoke_llm_if_configured",
        new=AsyncMock(return_value=(llm_json, "gemini-2.5-flash")),
    ):
        upload_res = await client.post(
            "/agents/intake/parse",
            files={"file": ("referral.txt", b"Referral fax for Sophia Reyes Cardiology Consult", "text/plain")},
        )
    assert upload_res.status_code == 200
    assert upload_res.json()["source"] == "llm"
    assert upload_res.json()["payer_name"] == "UnitedHealthcare"

    # Model registry & side-by-side LLM comparison endpoint
    models_res = await client.get("/llm/models")
    assert models_res.status_code == 200
    model_ids = {m["id"] for m in models_res.json()}
    assert "anthropic:claude-sonnet-4-6" in model_ids

    with (
        patch(
            "app.services.summary_service._call_gemini",
            new=AsyncMock(
                return_value=("Gemini summary for Sophia Reyes A+ Essential Hypertension", "gemini-3.5-flash-lite")
            ),
        ),
        patch(
            "app.services.summary_service._call_anthropic",
            new=AsyncMock(
                return_value=("Claude summary for Sophia Reyes A+ Essential Hypertension", "claude-sonnet-4-6")
            ),
        ),
        patch(
            "app.services.summary_service.get_settings",
            return_value=Settings(gemini_api_key="g", anthropic_api_key="a"),
        ),
    ):
        cmp_res = await client.post(
            "/llm/compare",
            json={
                "patient_id": patient_id,
                "task_type": "clinical_summary",
                "model_a": "gemini:gemini-3.5-flash-lite",
                "model_b": "anthropic:claude-sonnet-4-6",
            },
        )
    assert cmp_res.status_code == 200
    cmp_body = cmp_res.json()
    assert cmp_body["model_a"]["model"] == "gemini-3.5-flash-lite"
    assert cmp_body["model_b"]["model"] == "claude-sonnet-4-6"
    assert cmp_body["model_a"]["error"] is None

    # Failed LLM call in /llm/compare returns explicit error (never deterministic fallback)
    with patch(
        "app.services.summary_service.get_settings",
        return_value=Settings(gemini_api_key="", anthropic_api_key=""),
    ):
        err_cmp = await client.post(
            "/llm/compare",
            json={
                "patient_id": patient_id,
                "task_type": "clinical_summary",
                "model_a": "gemini:gemini-3.5-flash-lite",
                "model_b": "anthropic:claude-sonnet-4-6",
            },
        )
    assert err_cmp.status_code == 200
    assert err_cmp.json()["model_a"]["source"] == "error"
    assert err_cmp.json()["model_a"]["output"] is None
    assert "GEMINI_API_KEY" in err_cmp.json()["model_a"]["error"]


async def test_agent_task_completes_cleanly_for_active_patient_with_notes(client: AsyncClient) -> None:
    patient_id = await _create_patient(
        client,
        status="active",
        allergies=[],
        conditions=["Type 2 Diabetes Mellitus"],
    )
    await client.post(
        f"/patients/{patient_id}/notes",
        json={"content": "HbA1c 7.4%, stable on metformin.", "category": "lab"},
    )

    with (
        patch("app.services.agent_service.enqueue_agent_job", new=AsyncMock(return_value=False)),
        patch(
            "app.services.agent_service._invoke_llm_if_configured",
            new=AsyncMock(return_value=None),
        ),
    ):
        res = await client.post(
            "/agents/tasks",
            json={
                "patient_id": patient_id,
                "workflow_type": "referral",
                "payer_name": "UnitedHealthcare",
                "procedure_or_service": "Cardiology Consultation",
            },
        )
    assert res.status_code == 202
    body = res.json()
    assert body["status"] == "completed"
    assert body["source"] == "deterministic"
    assert body["confidence_score"] >= 0.9


async def test_fhir_r4_bundle_and_system_telemetry(client: AsyncClient) -> None:
    patient_id = await _create_patient(client)
    await client.post(
        f"/patients/{patient_id}/notes",
        json={"content": "Cardiology follow-up documented.", "category": "progress"},
    )

    fhir_res = await client.get(f"/patients/{patient_id}/fhir")
    assert fhir_res.status_code == 200
    bundle = fhir_res.json()
    assert bundle["resourceType"] == "Bundle"
    resource_types = {entry["resource"]["resourceType"] for entry in bundle["entry"]}
    assert {"Patient", "Condition", "AllergyIntolerance", "DocumentReference"} <= resource_types

    with patch("app.api.agents.check_redis_health", new=AsyncMock(return_value=(True, 2))):
        tel_res = await client.get("/system/telemetry")
    assert tel_res.status_code == 200
    tel = tel_res.json()
    assert tel["api_status"] == "ok"
    assert tel["database_status"] == "connected"
    assert tel["redis_status"] == "connected"
    assert tel["redis_queue_depth"] == 2
    assert tel["total_patients"] == 1


async def test_redis_client_helpers_mocked() -> None:
    fake_redis = AsyncMock()
    fake_redis.ping.return_value = True
    fake_redis.llen.return_value = 3
    fake_redis.get.return_value = '{"cached": true}'
    fake_redis.blpop.return_value = ("ascertain:agent_queue", "task-42")

    with patch("app.core.redis_client.get_redis_client", return_value=fake_redis):
        ok, depth = await redis_client.check_redis_health()
        assert ok is True
        assert depth == 3
        assert await redis_client.cache_get_json("k") == {"cached": True}
        await redis_client.cache_set_json("k", {"a": 1}, 60)
        await redis_client.cache_delete("k")
        assert await redis_client.enqueue_agent_job("task-42") is True
        assert await redis_client.dequeue_agent_job(1) == "task-42"


async def test_rules_do_not_guess_codes_or_misread_allergies(client: AsyncClient) -> None:
    """Whole-word CPT matching, agent-specific contrast allergies, no placeholder codes."""
    from app.models.patient import Patient, PatientNote
    from app.services.agent_service import _evaluate_guardrails, _extract_codes

    notes = [PatientNote(content="Encounter documented.")]

    def patient(**kw: object) -> Patient:
        base: dict[str, object] = {
            "status": "active",
            "allergies": [],
            "conditions": ["Essential Hypertension"],
        }
        base.update(kw)
        return Patient(**base)

    # "ct" inside a word must not map to a CT code.
    assert _extract_codes(patient(), "Electrocardiogram")[1][0].startswith("93000")
    assert _extract_codes(patient(), "Laparoscopic cholecystectomy")[1] == []

    # Iodinated allergy does not conflict with gadolinium MRI; gadolinium allergy does.
    flags, reason, _ = _evaluate_guardrails(
        patient(allergies=["Iodinated contrast"]),
        notes,
        "MRI Brain with and without contrast",
    )
    assert not any("Allergy" in f for f in flags) and reason is None
    flags, reason, _ = _evaluate_guardrails(
        patient(allergies=["Gadolinium"]),
        notes,
        "MRI Brain with contrast",
    )
    assert any("Allergy conflict" in f for f in flags) and reason is not None
    # Unrelated allergy does not conflict with contrast CT; a vague "contrast dye" allergy does.
    flags, _, _ = _evaluate_guardrails(patient(allergies=["Penicillin"]), notes, "CT Chest with contrast")
    assert not any("Allergy" in f for f in flags)
    flags, _, _ = _evaluate_guardrails(patient(allergies=["Contrast dye"]), notes, "MRI Brain with contrast")
    assert any("Allergy conflict" in f for f in flags)
    # "Without contrast" means no contrast.
    flags, _, _ = _evaluate_guardrails(patient(allergies=["Iodine"]), notes, "CT Head without contrast")
    assert not any("Allergy" in f for f in flags)

    # Unmapped condition: no placeholder ICD-10 code, and the task escalates.
    icd10, _ = _extract_codes(patient(conditions=["Psoriatic Arthritis"]), "Lipid panel")
    assert icd10 == []
    flags, reason, _ = _evaluate_guardrails(patient(conditions=["Psoriatic Arthritis"]), notes, "Lipid panel")
    assert reason is not None and any("manual coding" in f for f in flags)


async def test_edi_278_refuses_uncoded_task(client: AsyncClient) -> None:
    patient_id = await _create_patient(client, status="active", conditions=["Psoriatic Arthritis"], allergies=[])
    with (
        patch("app.services.agent_service.enqueue_agent_job", new=AsyncMock(return_value=False)),
        patch("app.services.agent_service._invoke_llm_if_configured", new=AsyncMock(return_value=None)),
    ):
        task = (
            await client.post(
                "/agents/tasks",
                json={
                    "patient_id": patient_id,
                    "workflow_type": "prior_auth",
                    "payer_name": "Aetna",
                    "procedure_or_service": "Specialty biologic injection",
                },
            )
        ).json()
    assert task["status"] == "escalated"
    assert task["icd10_codes"] == [] and task["cpt_codes"] == []
    edi = await client.get(f"/agents/tasks/{task['id']}/edi")
    assert edi.status_code == 409
    assert edi.json()["error"]["code"] == "needs_manual_coding"
