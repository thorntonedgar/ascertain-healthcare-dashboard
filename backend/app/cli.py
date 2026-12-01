"""Agent-friendly CLI wrapping the Ascertain Health REST API.

Designed for both human engineers and AI agents (Claude Code, Antigravity, Codex).
Pass `--json` on any command for clean, machine-readable stdout output.
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any

import httpx

DEFAULT_API_URL = os.environ.get("ASCERTAIN_API_URL", "http://localhost:8000")


def _request(
    base_url: str,
    method: str,
    path: str,
    *,
    params: dict[str, Any] | None = None,
    json_body: dict[str, Any] | None = None,
    data: dict[str, Any] | None = None,
    files: dict[str, Any] | None = None,
    timeout: float = 30.0,
) -> Any:
    url = f"{base_url.rstrip('/')}{path}"
    with httpx.Client(timeout=timeout) as client:
        response = client.request(
            method,
            url,
            params={k: v for k, v in (params or {}).items() if v is not None},
            json=json_body,
            data=data,
            files=files,
        )
    if response.status_code == 204:
        return {"status": "deleted"}
    if response.status_code >= 400:
        try:
            err = response.json()
        except Exception:
            err = {"detail": response.text}
        raise SystemExit(f"API error ({response.status_code}): {json.dumps(err)}")
    return response.json()


def _emit(payload: Any, *, as_json: bool) -> None:
    if as_json:
        print(json.dumps(payload, indent=2, default=str))
        return
    if isinstance(payload, dict):
        for key, value in payload.items():
            if isinstance(value, (dict, list)):
                print(f"{key}: {json.dumps(value, default=str)}")
            else:
                print(f"{key}: {value}")
    elif isinstance(payload, list):
        for item in payload:
            print(json.dumps(item, default=str))
    else:
        print(payload)


def build_parser() -> argparse.ArgumentParser:
    """Construct the CLI argument parser."""
    parser = argparse.ArgumentParser(
        prog="ascertain",
        description="Ascertain Health CLI — agent-friendly wrapper for patient, Prior Auth, EDI, FHIR, and LLM APIs.",
    )
    parser.add_argument(
        "--api-url",
        default=DEFAULT_API_URL,
        help=f"Base API URL (default: {DEFAULT_API_URL} or $ASCERTAIN_API_URL)",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        dest="as_json",
        help="Emit pure JSON output for scripting and AI agents",
    )

    sub = parser.add_subparsers(dest="group", required=True)

    # health
    sub.add_parser("health", help="Check API, PostgreSQL 18, Redis 7, and queue telemetry")

    # patients
    p_pat = sub.add_parser("patients", help="Manage patients, summaries, and FHIR R4 exports")
    pat_sub = p_pat.add_subparsers(dest="action", required=True)

    p_list = pat_sub.add_parser("list", help="List or search patients")
    p_list.add_argument("--q", default=None, help="Search by name, MRN, or email")
    p_list.add_argument("--status", default=None, help="Filter by status (active|critical|follow_up|inactive)")
    p_list.add_argument("--limit", type=int, default=10, help="Page size (default: 10)")

    p_get = pat_sub.add_parser("get", help="Get a single patient by ID")
    p_get.add_argument("patient_id")

    p_sum = pat_sub.add_parser("summary", help="Synthesize clinical summary for a patient")
    p_sum.add_argument("patient_id")
    p_sum.add_argument("--model", default=None, help="Optional model ID (e.g. anthropic:claude-sonnet-4-6)")
    p_sum.add_argument("--refresh", action="store_true", help="Bypass Redis summary cache")

    p_fhir = pat_sub.add_parser("fhir", help="Export patient chart as an HL7 FHIR R4 Bundle")
    p_fhir.add_argument("patient_id")

    # notes
    p_notes = sub.add_parser("notes", help="Manage clinical notes")
    notes_sub = p_notes.add_subparsers(dest="action", required=True)
    n_add = notes_sub.add_parser("add", help="Attach a clinical note to a patient")
    n_add.add_argument("patient_id")
    n_add.add_argument("--content", required=True)
    n_add.add_argument("--category", default="progress")
    n_add.add_argument("--author", default="AI Clinical Assistant")

    # agents
    p_ag = sub.add_parser("agents", help="Dispatch and inspect Redis-queued AI clinical operations agents")
    ag_sub = p_ag.add_subparsers(dest="action", required=True)

    a_disp = ag_sub.add_parser("dispatch", help="Enqueue a Prior Auth, Referral, Eligibility, or Audit job")
    a_disp.add_argument("patient_id")
    a_disp.add_argument("--payer", required=True, help="Payer name (e.g. Aetna Commercial)")
    a_disp.add_argument("--procedure", required=True, help="Ordered procedure or service")
    a_disp.add_argument(
        "--workflow", default="prior_auth", choices=["prior_auth", "referral", "eligibility", "chart_audit"]
    )
    a_disp.add_argument("--context", default="", help="Optional coordinator clinical context")
    a_disp.add_argument("--wait", action="store_true", help="Poll until worker finishes processing")

    a_list = ag_sub.add_parser("list", help="List recent agent tasks")
    a_list.add_argument("--patient-id", default=None)
    a_list.add_argument("--status", default=None)

    a_edi = ag_sub.add_parser("edi", help="Generate ANSI X12 278/270 EDI payload for a task")
    a_edi.add_argument("task_id")

    a_app = ag_sub.add_parser("approve", help="Approve and clear an escalated agent task")
    a_app.add_argument("task_id")
    a_app.add_argument("--icd10", default="", help="Comma-separated ICD-10-CM codes to add (e.g. L40.50)")
    a_app.add_argument("--cpt", default="", help="Comma-separated CPT/HCPCS codes to add (e.g. J0129)")

    a_in = ag_sub.add_parser("intake", help="Parse an inbound referral fax text or PDF file")
    a_in.add_argument("--text", default="", help="Raw fax/referral text")
    a_in.add_argument("--file", default=None, help="Path to PDF or text referral document")

    # llm
    p_llm = sub.add_parser("llm", help="Inspect available LLMs and compare models head-to-head")
    llm_sub = p_llm.add_subparsers(dest="action", required=True)
    llm_sub.add_parser("models", help="List available LLM models")
    l_cmp = llm_sub.add_parser("compare", help="Compare two models side-by-side on a patient chart")
    l_cmp.add_argument("patient_id")
    l_cmp.add_argument("--model-a", default="gemini:gemini-3.5-flash-lite")
    l_cmp.add_argument("--model-b", default="anthropic:claude-sonnet-4-6")
    l_cmp.add_argument("--task", default="clinical_summary", choices=["clinical_summary", "prior_auth"])

    return parser


def run_cli(argv: list[str] | None = None) -> int:
    """Parse arguments and execute the requested API command."""
    parser = build_parser()
    args = parser.parse_args(argv)
    base_url: str = args.api_url
    as_json: bool = args.as_json

    if args.group == "health":
        data = _request(base_url, "GET", "/system/telemetry")
        _emit(data, as_json=as_json)
        return 0

    if args.group == "patients":
        if args.action == "list":
            data = _request(
                base_url,
                "GET",
                "/patients",
                params={"q": args.q, "status": args.status, "page_size": args.limit},
            )
            _emit(data if as_json else data["items"], as_json=as_json)
        elif args.action == "get":
            _emit(_request(base_url, "GET", f"/patients/{args.patient_id}"), as_json=as_json)
        elif args.action == "summary":
            _emit(
                _request(
                    base_url,
                    "GET",
                    f"/patients/{args.patient_id}/summary",
                    params={"model": args.model, "refresh": str(args.refresh).lower()},
                ),
                as_json=as_json,
            )
        elif args.action == "fhir":
            _emit(_request(base_url, "GET", f"/patients/{args.patient_id}/fhir"), as_json=as_json)
        return 0

    if args.group == "notes":
        data = _request(
            base_url,
            "POST",
            f"/patients/{args.patient_id}/notes",
            json_body={
                "content": args.content,
                "category": args.category,
                "author": args.author,
            },
        )
        _emit(data, as_json=as_json)
        return 0

    if args.group == "agents":
        if args.action == "dispatch":
            task = _request(
                base_url,
                "POST",
                "/agents/tasks",
                json_body={
                    "patient_id": args.patient_id,
                    "workflow_type": args.workflow,
                    "payer_name": args.payer,
                    "procedure_or_service": args.procedure,
                    "clinical_context": args.context,
                },
            )
            if args.wait:
                for _ in range(30):
                    if task["status"] not in ("queued", "processing"):
                        break
                    time.sleep(0.5)
                    task = _request(base_url, "GET", f"/agents/tasks/{task['id']}")
            _emit(task, as_json=as_json)
        elif args.action == "list":
            _emit(
                _request(
                    base_url,
                    "GET",
                    "/agents/tasks",
                    params={"patient_id": args.patient_id, "status": args.status},
                ),
                as_json=as_json,
            )
        elif args.action == "edi":
            edi = _request(base_url, "GET", f"/agents/tasks/{args.task_id}/edi")
            if as_json:
                _emit(edi, as_json=True)
            else:
                print(edi["edi_text"])
        elif args.action == "approve":
            body = {
                "icd10_codes": [c for c in args.icd10.split(",") if c.strip()],
                "cpt_codes": [c for c in args.cpt.split(",") if c.strip()],
            }
            _emit(
                _request(base_url, "POST", f"/agents/tasks/{args.task_id}/approve", json_body=body),
                as_json=as_json,
            )
        elif args.action == "intake":
            files = None
            if args.file:
                p = Path(args.file)
                files = {"file": (p.name, p.read_bytes(), "application/octet-stream")}
            _emit(
                _request(
                    base_url,
                    "POST",
                    "/agents/intake/parse",
                    data={"text": args.text},
                    files=files,
                ),
                as_json=as_json,
            )
        return 0

    if args.group == "llm":
        if args.action == "models":
            _emit(_request(base_url, "GET", "/llm/models"), as_json=as_json)
        elif args.action == "compare":
            _emit(
                _request(
                    base_url,
                    "POST",
                    "/llm/compare",
                    json_body={
                        "patient_id": args.patient_id,
                        "task_type": args.task,
                        "model_a": args.model_a,
                        "model_b": args.model_b,
                    },
                ),
                as_json=as_json,
            )
        return 0

    return 0


def main() -> None:
    """Console script entrypoint."""
    sys.exit(run_cli())


if __name__ == "__main__":
    main()
