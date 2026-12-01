"""Unit tests for the agent-friendly `ascertain` CLI wrapper."""

import json
from unittest.mock import MagicMock, patch

import pytest

from app.cli import run_cli


def _mock_client(payload: object, status_code: int = 200) -> MagicMock:
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    resp.text = json.dumps(payload)

    client = MagicMock()
    client.__enter__.return_value = client
    client.__exit__.return_value = None
    client.request.return_value = resp
    return client


def test_cli_health_and_patients_json(capsys: pytest.CaptureFixture[str]) -> None:
    mock = _mock_client({"api_status": "ok", "database_status": "connected"})
    with patch("app.cli.httpx.Client", return_value=mock):
        assert run_cli(["--json", "health"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["api_status"] == "ok"

    mock_list = _mock_client({"items": [{"id": "p1", "full_name": "Elena Vance"}], "total": 1})
    with patch("app.cli.httpx.Client", return_value=mock_list):
        assert run_cli(["--json", "patients", "list", "--status", "critical"]) == 0
    assert "Elena Vance" in capsys.readouterr().out


def test_cli_agents_dispatch_edi_and_llm_compare(capsys: pytest.CaptureFixture[str]) -> None:
    mock_task = _mock_client({"id": "t1", "status": "completed"})
    with patch("app.cli.httpx.Client", return_value=mock_task):
        assert (
            run_cli(
                [
                    "--json",
                    "agents",
                    "dispatch",
                    "p1",
                    "--payer",
                    "Aetna",
                    "--procedure",
                    "MRI",
                    "--wait",
                ]
            )
            == 0
        )
    assert '"status": "completed"' in capsys.readouterr().out

    mock_edi = _mock_client({"transaction_set": "X12 278", "edi_text": "ISA*00*~"})
    with patch("app.cli.httpx.Client", return_value=mock_edi):
        assert run_cli(["agents", "edi", "t1"]) == 0
    assert "ISA*00*~" in capsys.readouterr().out

    mock_cmp = _mock_client({"model_a": {"model": "gemini-2.5-flash"}, "model_b": {"model": "claude-sonnet-4-6"}})
    with patch("app.cli.httpx.Client", return_value=mock_cmp):
        assert run_cli(["--json", "llm", "compare", "p1"]) == 0
    assert "claude-sonnet-4-6" in capsys.readouterr().out
