"""last_visit is derived from visit notes, never set by clients.

Rule: a note is a visit when it has an encounter time and its category is progress,
consultation or discharge. last_visit is the newest such note's time, or None.
"""

from datetime import UTC, datetime, timedelta

from httpx import AsyncClient

PATIENT = {
    "first_name": "Nora",
    "last_name": "Vance",
    "date_of_birth": "1975-05-05",
    "email": "nora.vance@example.org",
    "phone": "(617) 555-0199",
    "address": "9 Elm St, Boston, MA",
}
EDITABLE = [*PATIENT, "blood_type", "status", "allergies", "conditions", "version"]


def _iso(days_ago: float) -> str:
    return (datetime.now(UTC) - timedelta(days=days_ago)).isoformat()


def _as_utc(value: str) -> datetime:
    parsed = datetime.fromisoformat(value)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


async def _new_patient(client: AsyncClient) -> str:
    res = await client.post("/patients", json=PATIENT)
    assert res.status_code == 201
    return str(res.json()["id"])


async def _last_visit(client: AsyncClient, pid: str) -> datetime | None:
    value = (await client.get(f"/patients/{pid}")).json()["last_visit"]
    return _as_utc(value) if value else None


async def _note(client: AsyncClient, pid: str, **body: object) -> dict[str, object]:
    res = await client.post(f"/patients/{pid}/notes", json={"content": "Note.", **body})
    assert res.status_code == 201, res.text
    data: dict[str, object] = res.json()
    return data


async def test_new_patient_has_no_visit(client: AsyncClient) -> None:
    pid = await _new_patient(client)
    assert await _last_visit(client, pid) is None


async def test_create_ignores_client_last_visit(client: AsyncClient) -> None:
    res = await client.post("/patients", json={**PATIENT, "last_visit": "2026-01-01T00:00:00Z"})
    assert res.status_code == 201
    assert res.json()["last_visit"] is None


async def test_note_without_encounter_time_is_not_a_visit(client: AsyncClient) -> None:
    pid = await _new_patient(client)
    note = await _note(client, pid, category="progress")
    assert note["is_encounter"] is False
    assert await _last_visit(client, pid) is None


async def test_lab_and_medication_notes_are_never_visits(client: AsyncClient) -> None:
    pid = await _new_patient(client)
    for category in ("lab", "medication"):
        note = await _note(client, pid, category=category, timestamp=_iso(1))
        assert note["is_encounter"] is False
    assert await _last_visit(client, pid) is None


async def test_visit_note_sets_last_visit_and_older_visit_does_not_move_it(client: AsyncClient) -> None:
    pid = await _new_patient(client)
    recent = _iso(2)
    note = await _note(client, pid, category="consultation", timestamp=recent)
    assert note["is_encounter"] is True
    assert await _last_visit(client, pid) == _as_utc(recent)

    await _note(client, pid, category="progress", timestamp=_iso(30))
    assert await _last_visit(client, pid) == _as_utc(recent)


async def test_deleting_the_latest_visit_falls_back_to_the_previous_one(client: AsyncClient) -> None:
    pid = await _new_patient(client)
    older, newer = _iso(20), _iso(3)
    await _note(client, pid, category="progress", timestamp=older)
    latest = await _note(client, pid, category="progress", timestamp=newer)
    assert await _last_visit(client, pid) == _as_utc(newer)

    assert (await client.delete(f"/patients/{pid}/notes/{latest['id']}")).status_code == 204
    assert await _last_visit(client, pid) == _as_utc(older)


async def test_deleting_the_only_visit_clears_last_visit(client: AsyncClient) -> None:
    pid = await _new_patient(client)
    note = await _note(client, pid, category="discharge", timestamp=_iso(1))
    assert await _last_visit(client, pid) is not None
    await client.delete(f"/patients/{pid}/notes/{note['id']}")
    assert await _last_visit(client, pid) is None


async def test_stale_edit_form_cannot_roll_back_last_visit(client: AsyncClient) -> None:
    """Bug report 2026-12-04: Tab A opens Edit, Tab B adds a note, Tab A saves."""
    pid = await _new_patient(client)
    await _note(client, pid, category="progress", timestamp=_iso(60))
    tab_a = (await client.get(f"/patients/{pid}")).json()

    today = _iso(0.01)
    await _note(client, pid, category="progress", timestamp=today)

    stale_save = {k: tab_a[k] for k in EDITABLE} | {"last_visit": tab_a["last_visit"], "phone": "(617) 555-0000"}
    res = await client.put(f"/patients/{pid}", json=stale_save)
    assert res.status_code == 200
    assert res.json()["phone"] == "(617) 555-0000"
    assert await _last_visit(client, pid) == _as_utc(today)


async def test_note_writes_do_not_bump_version(client: AsyncClient) -> None:
    """last_visit is server-owned, so a note must not make an open edit form 409."""
    pid = await _new_patient(client)
    version = (await client.get(f"/patients/{pid}")).json()["version"]
    note = await _note(client, pid, category="progress", timestamp=_iso(1))
    await client.delete(f"/patients/{pid}/notes/{note['id']}")
    assert (await client.get(f"/patients/{pid}")).json()["version"] == version


async def test_note_on_missing_patient_is_404(client: AsyncClient) -> None:
    res = await client.post("/patients/00000000-0000-0000-0000-000000000000/notes", json={"content": "x"})
    assert res.status_code == 404
