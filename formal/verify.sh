#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "1) Exhaustive TLA+ model checking via everystate..."
npx --yes everystate -config "${SCRIPT_DIR}/PatientWorkflow.cfg" "${SCRIPT_DIR}/PatientWorkflow.tla"

if [ -f "${SCRIPT_DIR}/trace.jsonl" ]; then
  echo "2) Runtime trace conformance via everystate conform..."
  npx --yes everystate conform \
    -config "${SCRIPT_DIR}/PatientWorkflow.cfg" \
    -trace "${SCRIPT_DIR}/trace.jsonl" \
    "${SCRIPT_DIR}/PatientWorkflow.tla"
fi
