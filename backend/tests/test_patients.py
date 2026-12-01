"""Tests for health probes and Patient CRUD, filtering, sorting, and concurrency."""

from datetime import date, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError
from app.models.patient import Patient
from app.schemas.patient import PatientUpdate
from app.services import patient_service


def _sample_patient_payload(**overrides: object) -> dict[str, object]:
    base: dict[str, object] = {
        "first_name": "Elena",
        "last_name": "Vance",
        "date_of_birth": "1984-06-15",
        "email": "elena.vance@example.org",
        "phone": "(617) 555-0142",
        "address": "42 Beacon St, Boston, MA 02108",
        "blood_type": "O+",
        "status": "active",
        "allergies": ["Penicillin", "Penicillin", "  Latex "],
        "conditions": ["Essential Hypertension", ""],
    }
    base.update(overrides)
    return base


async def test_health_and_readiness(client: AsyncClient) -> None:
    res = await client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}
    assert "X-Request-ID" in res.headers
    assert "X-Process-Time-Ms" in res.headers

    ready = await client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json()["status"] == "ok"
    assert ready.json()["database"] == "connected"


async def test_patient_crud_lifecycle(client: AsyncClient) -> None:
    # Create
    create_res = await client.post("/patients", json=_sample_patient_payload(mrn="mrn-9001"))
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["mrn"] == "MRN-9001"
    assert created["full_name"] == "Elena Vance"
    assert created["allergies"] == ["Penicillin", "Latex"]
    assert created["conditions"] == ["Essential Hypertension"]
    assert created["version"] == 1
    patient_id = created["id"]

    # Duplicate MRN conflict
    dup_res = await client.post("/patients", json=_sample_patient_payload(mrn="MRN-9001"))
    assert dup_res.status_code == 409
    assert dup_res.json()["error"]["code"] == "conflict"

    # Read single
    get_res = await client.get(f"/patients/{patient_id}")
    assert get_res.status_code == 200
    assert get_res.json()["email"] == "elena.vance@example.org"

    # Update with matching optimistic version
    update_payload = _sample_patient_payload(
        status="critical",
        conditions=["Essential Hypertension", "Atrial Fibrillation"],
        version=1,
    )
    put_res = await client.put(f"/patients/{patient_id}", json=update_payload)
    assert put_res.status_code == 200
    updated = put_res.json()
    assert updated["status"] == "critical"
    assert updated["version"] == 2

    # Update with stale version -> 409 Conflict
    stale_res = await client.put(
        f"/patients/{patient_id}",
        json=_sample_patient_payload(status="inactive", version=1),
    )
    assert stale_res.status_code == 409
    assert stale_res.json()["error"]["code"] == "conflict"

    # Delete
    del_res = await client.delete(f"/patients/{patient_id}")
    assert del_res.status_code == 204

    # Read deleted -> 404
    missing_res = await client.get(f"/patients/{patient_id}")
    assert missing_res.status_code == 404
    assert missing_res.json()["error"]["code"] == "not_found"


async def test_patient_validation_errors(client: AsyncClient) -> None:
    future_dob = (date.today() + timedelta(days=30)).isoformat()
    res = await client.post(
        "/patients",
        json=_sample_patient_payload(
            first_name="   ",
            date_of_birth=future_dob,
            email="not-an-email",
        ),
    )
    assert res.status_code == 422
    body = res.json()
    assert body["error"]["code"] == "validation_error"
    fields = {d["field"] for d in body["error"]["details"]}
    assert "first_name" in fields
    assert "date_of_birth" in fields
    assert "email" in fields

    # Pre-1900 DOB rejected
    old_res = await client.post(
        "/patients",
        json=_sample_patient_payload(date_of_birth="1890-01-01"),
    )
    assert old_res.status_code == 422


async def test_list_search_filter_sort_pagination_and_stats(client: AsyncClient) -> None:
    await client.post(
        "/patients",
        json=_sample_patient_payload(
            first_name="Alice",
            last_name="Anderson",
            date_of_birth="1950-01-01",
            blood_type="A+",
            status="critical",
            mrn="MRN-A1",
        ),
    )
    await client.post(
        "/patients",
        json=_sample_patient_payload(
            first_name="Bob",
            last_name="Baker",
            date_of_birth="1995-05-05",
            blood_type="O-",
            status="follow_up",
            mrn="MRN-B2",
        ),
    )
    await client.post(
        "/patients",
        json=_sample_patient_payload(
            first_name="Clara",
            last_name="Clark",
            date_of_birth="1975-03-10",
            blood_type="A+",
            status="active",
            mrn="MRN-C3",
        ),
    )

    # Search by name
    search_res = await client.get("/patients", params={"q": "Alice"})
    assert search_res.status_code == 200
    assert search_res.json()["total"] == 1
    assert search_res.json()["items"][0]["mrn"] == "MRN-A1"

    # Filter by status and blood type
    filter_res = await client.get(
        "/patients",
        params={"status": "critical", "blood_type": "A+"},
    )
    assert filter_res.status_code == 200
    assert filter_res.json()["total"] == 1

    # Sort by age asc (youngest first: Bob -> Clara -> Alice)
    age_asc = await client.get(
        "/patients",
        params={"sort_by": "age", "sort_dir": "asc"},
    )
    names = [p["first_name"] for p in age_asc.json()["items"]]
    assert names == ["Bob", "Clara", "Alice"]

    # Pagination
    page1 = await client.get("/patients", params={"page": 1, "page_size": 2, "sort_by": "name", "sort_dir": "asc"})
    assert page1.status_code == 200
    assert len(page1.json()["items"]) == 2
    assert page1.json()["total_pages"] == 2

    # Stats endpoint
    stats_res = await client.get("/patients/stats")
    assert stats_res.status_code == 200
    stats = stats_res.json()
    assert stats["total_patients"] == 3
    assert stats["critical_count"] == 1
    assert stats["follow_up_count"] == 1
    assert stats["active_count"] == 1
    assert stats["attention_patients"][0]["first_name"] == "Alice"


@pytest.mark.parametrize("mrn_val", ["   ", None])
async def test_patient_auto_mrn_generation(client: AsyncClient, mrn_val: str | None) -> None:
    payload = _sample_patient_payload()
    if mrn_val is not None:
        payload["mrn"] = mrn_val
    res = await client.post("/patients", json=payload)
    assert res.status_code == 201
    assert res.json()["mrn"].startswith("MRN-")


async def test_update_requires_version_and_rejects_unknown_patient(client: AsyncClient) -> None:
    created = (await client.post("/patients", json=_sample_patient_payload())).json()

    missing_version = await client.put(f"/patients/{created['id']}", json=_sample_patient_payload())
    assert missing_version.status_code == 422
    assert any(d["field"] == "version" for d in missing_version.json()["error"]["details"])

    unknown = await client.put("/patients/does-not-exist", json=_sample_patient_payload(version=1))
    assert unknown.status_code == 404


async def test_update_rejects_write_that_raced_ahead(client: AsyncClient, db_session: AsyncSession) -> None:
    """A write committed between our read and our update must win; ours gets 409.

    The session's identity map still holds the patient at version 1 after the
    raw UPDATE below, so a check done in Python against the loaded object would
    wrongly pass. The check has to happen in the UPDATE's WHERE clause.
    """
    created = (await client.post("/patients", json=_sample_patient_payload())).json()
    loaded = await patient_service.get_patient_or_404(db_session, created["id"])
    assert loaded.version == 1

    await db_session.execute(
        update(Patient).where(Patient.id == created["id"]).values(version=2, status="critical")
    )
    await db_session.commit()

    with pytest.raises(ConflictError):
        await patient_service.update_patient(
            db_session,
            created["id"],
            PatientUpdate.model_validate(_sample_patient_payload(status="inactive", version=1)),
        )
    current = (await client.get(f"/patients/{created['id']}")).json()
    assert current["status"] == "critical"
    assert current["version"] == 2


async def test_list_rejects_unknown_status_filter(client: AsyncClient) -> None:
    res = await client.get("/patients", params={"status": "discharged"})
    assert res.status_code == 422


async def test_list_filters_ignore_case_and_whitespace(client: AsyncClient) -> None:
    await client.post("/patients", json=_sample_patient_payload(status="critical", blood_type="A+"))
    res = await client.get("/patients", params={"status": " Critical ", "blood_type": "a+"})
    assert res.status_code == 200
    assert res.json()["total"] == 1
