"""Tests for AI clinical agent jobs, guardrails, FHIR R4 export, Redis helpers, and telemetry."""

from unittest.mock import AsyncMock, patch

from httpx import AsyncClient

from app.core import redis_client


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
                "procedure_or_service": "MRI Brain with contrast",
                "clinical_context": "Evaluate recurrent syncope",
            },
        )
    assert res.status_code == 202
    task = res.json()
    assert task["status"] == "escalated"
    assert task["source"] == "llm"
    assert task["model"] == "gemini-2.5-flash"
    assert any("Allergy safety check" in f for f in task["guardrail_flags"])
    assert any("I10" in c for c in task["icd10_codes"])
    assert any("70553" in c for c in task["cpt_codes"])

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
