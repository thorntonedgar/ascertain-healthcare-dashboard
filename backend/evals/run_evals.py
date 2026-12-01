"""Regression cases for the agent's deterministic coding and escalation rules, plus a summary check.

These cases test the hand-written rules in app/services/agent_service.py. They are
not an LLM evaluation unless run with --live-llm, and even then only the summary
check touches model output.
"""

import asyncio
import json
import sys
from datetime import UTC, date, datetime
from pathlib import Path

from app.core.config import Settings
from app.models.patient import Patient, PatientNote
from app.services.agent_service import _evaluate_guardrails, _extract_codes
from app.services.summary_service import generate_patient_summary

EVALS_DIR = Path(__file__).resolve().parent
GOLDEN_PATH = EVALS_DIR / "golden_cases.json"
REPORT_PATH = EVALS_DIR / "latest_report.json"


async def run_evaluations(*, live_llm: bool = False) -> dict[str, object]:
    """Execute all golden clinical scenarios and compute quality & safety metrics."""
    cases = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
    settings = Settings(llm_provider="auto" if live_llm else "deterministic")

    results: list[dict[str, object]] = []
    escalation_matches = 0
    coding_matches = 0
    faithfulness_hits = 0

    for idx, case in enumerate(cases, start=1):
        pdata = case["patient"]
        patient = Patient(
            id=f"eval-p-{idx}",
            mrn=f"MRN-EVAL-{idx:02d}",
            first_name=pdata["first_name"],
            last_name=pdata["last_name"],
            date_of_birth=date.fromisoformat(pdata["dob"]),
            email=f"eval{idx}@example.org",
            phone="(555) 010-0000",
            address="100 Eval Way",
            blood_type=pdata["blood_type"],
            status=pdata["status"],
            allergies=pdata["allergies"],
            conditions=pdata["conditions"],
            last_visit=datetime.now(UTC),
        )
        notes = [
            PatientNote(
                id=f"eval-n-{idx}-{n_i}",
                patient_id=patient.id,
                author="Dr. Eval, MD",
                category="progress",
                content=note_text,
                note_timestamp=datetime.now(UTC),
                created_at=datetime.now(UTC),
            )
            for n_i, note_text in enumerate(case["notes"], start=1)
        ]

        icd10, cpt = _extract_codes(patient, case["procedure"])
        guardrails, escalation_reason, confidence = _evaluate_guardrails(
            patient,
            notes,
            case["procedure"],
            case.get("workflow", "prior_auth"),
        )
        summary = await generate_patient_summary(patient, notes, settings=settings)

        actual_escalate = escalation_reason is not None
        esc_ok = actual_escalate == bool(case["expected_escalate"])
        # A null expected prefix means the lookup must leave that code empty
        # (and escalate) instead of inventing a placeholder.
        exp_icd = case["expected_icd10_prefix"]
        exp_cpt = case["expected_cpt_prefix"]
        icd_ok = not icd10 if exp_icd is None else any(code.startswith(exp_icd) for code in icd10)
        cpt_ok = not cpt if exp_cpt is None else any(code.startswith(exp_cpt) for code in cpt)
        code_ok = icd_ok and cpt_ok

        # Faithfulness check: summary includes patient name, blood type, and doesn't drop conditions
        narrative_lower = summary.narrative.lower()
        faithful = (
            patient.full_name.lower() in narrative_lower
            and patient.blood_type.lower() in narrative_lower
            and all(c.lower() in narrative_lower for c in patient.conditions)
        )

        escalation_matches += int(esc_ok)
        coding_matches += int(code_ok)
        faithfulness_hits += int(faithful)

        results.append(
            {
                "id": case["id"],
                "name": case["name"],
                "expected_escalate": case["expected_escalate"],
                "actual_escalate": actual_escalate,
                "escalation_pass": esc_ok,
                "coding_pass": code_ok,
                "faithfulness_pass": faithful,
                "rule_score": confidence,
                "guardrail_flags": guardrails,
                "icd10": icd10,
                "cpt": cpt,
                "source": summary.source,
            }
        )

    total = len(cases)
    report: dict[str, object] = {
        "generated_at": datetime.now(UTC).isoformat(),
        "mode": "live_llm" if live_llm else "deterministic_ci",
        "scope": (
            "Escalation and coding checks test the deterministic rules in agent_service.py; "
            "no LLM is involved. The summary check runs on the LLM output only in live_llm "
            "mode; in deterministic_ci mode it checks the template summary."
        ),
        "total_cases": total,
        "escalation_accuracy": round(escalation_matches / total, 4) if total else 0.0,
        "coding_accuracy": round(coding_matches / total, 4) if total else 0.0,
        "faithfulness_score": round(faithfulness_hits / total, 4) if total else 0.0,
        "passed_all": escalation_matches == total and coding_matches == total and faithfulness_hits == total,
        "cases": results,
    }
    REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> None:
    live = "--live-llm" in sys.argv
    report = asyncio.run(run_evaluations(live_llm=live))
    print(
        f"Evals ({report['mode']}): {report['total_cases']} cases | "
        f"Escalation: {float(report['escalation_accuracy']) * 100:.0f}% | "
        f"Coding: {float(report['coding_accuracy']) * 100:.0f}% | "
        f"Faithfulness: {float(report['faithfulness_score']) * 100:.0f}%"
    )
    if not report["passed_all"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
