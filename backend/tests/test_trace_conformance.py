"""Runtime trace conformance test: proves FastAPI mutations conform to PatientWorkflow.tla."""

import asyncio
import json
from pathlib import Path

from httpx import AsyncClient

REPO_ROOT = Path(__file__).resolve().parents[2]
FORMAL_DIR = REPO_ROOT / "formal"
TRACE_PATH = FORMAL_DIR / "trace.jsonl"


def _payload(status: str = "active", version: int | None = None) -> dict[str, object]:
    data: dict[str, object] = {
        "first_name": "Elena",
        "last_name": "Vance",
        "date_of_birth": "1984-06-15",
        "email": "elena@example.org",
        "phone": "(617) 555-0142",
        "address": "42 Beacon St, Boston, MA",
        "blood_type": "O+",
        "status": status,
        "allergies": ["Penicillin"],
        "conditions": ["Essential Hypertension"],
    }
    if version is not None:
        data["version"] = version
    return data


async def test_runtime_trace_conforms_to_tla_spec(client: AsyncClient) -> None:
    """Execute real FastAPI CRUD/concurrency/note/summary calls and verify via everystate conform."""
    observations: list[dict[str, object]] = [
        # Initial empty state
        {
            "state": {
                "patients": [],
                "notes": {},
                "summaries": {},
            }
        }
    ]

    # 1. CreatePatient("p1")
    res = await client.post("/patients", json=_payload())
    assert res.status_code == 201
    p1 = res.json()
    p1_id = p1["id"]
    observations.append(
        {
            "action": "CreatePatient",
            "params": {"p": "p1"},
            "state": {
                "patients": ["p1"],
                "status": {"p1": p1["status"]},
                "version": {"p1": p1["version"]},
            },
        }
    )

    # 2. Clinician c1 reads p1 at version 1
    r1 = await client.get(f"/patients/{p1_id}")
    assert r1.status_code == 200
    c1_ver = r1.json()["version"]
    observations.append(
        {
            "action": "ClinicianRead",
            "params": {"c": "c1", "p": "p1"},
            "state": {"version": {"p1": c1_ver}},
        }
    )

    # 3. Clinician c2 also reads p1 at version 1 (concurrent read)
    r2 = await client.get(f"/patients/{p1_id}")
    assert r2.status_code == 200
    c2_ver = r2.json()["version"]
    observations.append(
        {
            "action": "ClinicianRead",
            "params": {"c": "c2", "p": "p1"},
            "state": {"version": {"p1": c2_ver}},
        }
    )

    # 4. Clinician c1 updates p1 status -> "critical" (version 1 -> 2)
    u1 = await client.put(f"/patients/{p1_id}", json=_payload(status="critical", version=c1_ver))
    assert u1.status_code == 200
    updated = u1.json()
    observations.append(
        {
            "action": "UpdatePatientStatus",
            "params": {"c": "c1", "p": "p1", "newStatus": updated["status"]},
            "state": {
                "status": {"p1": updated["status"]},
                "version": {"p1": updated["version"]},
            },
        }
    )

    # 5. Clinician c2 tries stale update with version 1 -> rejected with 409 Conflict!
    stale = await client.put(f"/patients/{p1_id}", json=_payload(status="inactive", version=c2_ver))
    assert stale.status_code == 409
    after_stale = (await client.get(f"/patients/{p1_id}")).json()
    observations.append(
        {
            "action": "RejectStaleUpdate",
            "params": {"c": "c2", "p": "p1"},
            "state": {
                "status": {"p1": after_stale["status"]},
                "version": {"p1": after_stale["version"]},
            },
        }
    )

    # 6. AddNote("n1", "p1")
    note_res = await client.post(
        f"/patients/{p1_id}/notes",
        json={"content": "Stabilized in outpatient clinic.", "category": "progress"},
    )
    assert note_res.status_code == 201
    observations.append(
        {
            "action": "AddNote",
            "params": {"n": "n1", "p": "p1"},
            "state": {"notes": {"n1": "p1"}},
        }
    )

    # 7. GenerateSummary("p1")
    sum_res = await client.get(f"/patients/{p1_id}/summary")
    assert sum_res.status_code == 200
    observations.append(
        {
            "action": "GenerateSummary",
            "params": {"p": "p1"},
            "state": {"summaries": {"p1": after_stale["version"]}},
        }
    )

    # 8. DeletePatient("p1") -> cascades to notes and summary!
    del_res = await client.delete(f"/patients/{p1_id}")
    assert del_res.status_code == 204
    observations.append(
        {
            "action": "DeletePatient",
            "params": {"p": "p1"},
            "state": {
                "patients": [],
                "notes": {},
                "summaries": {},
            },
        }
    )

    TRACE_PATH.write_text(
        "\n".join(json.dumps(obs) for obs in observations) + "\n",
        encoding="utf-8",
    )

    # Verify recorded runtime trace against PatientWorkflow.tla using everystate conform
    proc = await asyncio.create_subprocess_exec(
        "npx",
        "--yes",
        "everystate",
        "conform",
        "-config",
        str(FORMAL_DIR / "PatientWorkflow.cfg"),
        "-trace",
        str(TRACE_PATH),
        str(FORMAL_DIR / "PatientWorkflow.tla"),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout_bytes, stderr_bytes = await proc.communicate()
    assert proc.returncode == 0, f"everystate conform failed:\n{stdout_bytes.decode()}\n{stderr_bytes.decode()}"
