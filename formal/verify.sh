#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Running everystate TLA+ model checker on PatientWorkflow.tla..."
npx --yes everystate -config "${SCRIPT_DIR}/PatientWorkflow.cfg" "${SCRIPT_DIR}/PatientWorkflow.tla"
