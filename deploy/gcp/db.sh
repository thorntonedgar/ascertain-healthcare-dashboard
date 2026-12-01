#!/usr/bin/env bash
set -euo pipefail

# Pause or resume the Cloud SQL instance. A stopped instance bills only for its
# 10 GB disk (about $1/month); the app shows an error until you start it again.
#
#   GCP_PROJECT_ID=ascertain-demo ./deploy/gcp/db.sh stop|start|status

PROJECT_ID="${GCP_PROJECT_ID:?Set GCP_PROJECT_ID}"
SQL_INSTANCE="ascertain-pg"

case "${1:-status}" in
  stop)
    gcloud --project "${PROJECT_ID}" --quiet sql instances patch "${SQL_INSTANCE}" --activation-policy NEVER
    ;;
  start)
    gcloud --project "${PROJECT_ID}" --quiet sql instances patch "${SQL_INSTANCE}" --activation-policy ALWAYS
    ;;
  status)
    gcloud --project "${PROJECT_ID}" sql instances describe "${SQL_INSTANCE}" \
      --format 'value(state,settings.activationPolicy,settings.tier)'
    ;;
  *)
    echo "usage: $0 stop|start|status" >&2
    exit 2
    ;;
esac
