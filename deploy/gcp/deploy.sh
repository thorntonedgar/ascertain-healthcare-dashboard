#!/usr/bin/env bash
set -euo pipefail

# Low-cost deploy to Google Cloud: two Cloud Run services (scale to zero) and the
# smallest Cloud SQL Postgres instance. Expected cost is roughly $9-12/month, almost
# all of it the database; pause it between demos with deploy/gcp/db.sh stop.
#
# Prerequisites (one-time, see README "Deploying to Google Cloud"):
#   - a dedicated project with billing linked, e.g. ascertain-demo
#   - gcloud auth login
#
# Usage:
#   GCP_PROJECT_ID=ascertain-demo ./deploy/gcp/deploy.sh
#
# Optional:
#   GCP_REGION=us-central1        region for every resource
#   INCLUDE_LLM_KEYS=1            also deploy GEMINI_API_KEY / ANTHROPIC_API_KEY /
#                                 OPENAI_API_KEY from your shell or ../../.env, stored
#                                 in Secret Manager. Off by default: the public demo
#                                 uses the template summaries so nobody can run up
#                                 your LLM bill.
#
# What it leaves out on purpose: Redis and the background worker. With REDIS_URL
# empty the backend runs agent jobs inline and skips summary caching, so nothing
# needs to stay running between requests.

PROJECT_ID="${GCP_PROJECT_ID:?Set GCP_PROJECT_ID to a dedicated project (e.g. ascertain-demo)}"
REGION="${GCP_REGION:-us-central1}"
REPO="ascertain-health"
SQL_INSTANCE="ascertain-pg"
DB_NAME="ascertain_health"
DB_USER="ascertain"
DB_SECRET="ascertain-database-url"
ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
TAG="$(git -C "${ROOT_DIR}" rev-parse --short HEAD)"

case "${PROJECT_ID}" in
  *prod*)
    echo "Refusing to deploy a demo into '${PROJECT_ID}': the ID contains 'prod'." >&2
    echo "Create a dedicated project (see README) and pass its ID." >&2
    exit 1
    ;;
esac

gc() { gcloud --project "${PROJECT_ID}" --quiet "$@"; }

echo "==> Project ${PROJECT_ID}, region ${REGION}, image tag ${TAG}"

echo "==> Enabling APIs"
gc services enable \
  run.googleapis.com \
  sqladmin.googleapis.com \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com \
  secretmanager.googleapis.com

PROJECT_NUMBER="$(gc projects describe "${PROJECT_ID}" --format 'value(projectNumber)')"
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

echo "==> Artifact Registry repository (keeps the 3 newest images per service)"
if ! gc artifacts repositories describe "${REPO}" --location "${REGION}" >/dev/null 2>&1; then
  gc artifacts repositories create "${REPO}" \
    --repository-format docker \
    --location "${REGION}" \
    --description "Ascertain Health images"
fi
POLICY_FILE="$(mktemp)"
cat >"${POLICY_FILE}" <<'JSON'
[
  {"name": "keep-newest-3", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 3}},
  {"name": "delete-older", "action": {"type": "Delete"}, "condition": {"tagState": "any"}}
]
JSON
gc artifacts repositories set-cleanup-policies "${REPO}" --location "${REGION}" \
  --policy "${POLICY_FILE}" --no-dry-run >/dev/null
rm -f "${POLICY_FILE}"

echo "==> Cloud SQL: PostgreSQL 18, smallest shared-core tier"
if ! gc sql instances describe "${SQL_INSTANCE}" >/dev/null 2>&1; then
  # Postgres 16+ defaults to the Enterprise Plus edition, which has no shared-core
  # tiers; ask for Enterprise explicitly to get db-f1-micro. 10 GB HDD without
  # auto-grow or backups keeps the bill flat for a demo.
  gc sql instances create "${SQL_INSTANCE}" \
    --database-version POSTGRES_18 \
    --edition ENTERPRISE \
    --tier db-f1-micro \
    --region "${REGION}" \
    --availability-type zonal \
    --storage-type HDD \
    --storage-size 10 \
    --no-storage-auto-increase \
    --no-backup
  gc sql databases create "${DB_NAME}" --instance "${SQL_INSTANCE}"
fi

CONN_NAME="${PROJECT_ID}:${REGION}:${SQL_INSTANCE}"

echo "==> Database URL in Secret Manager"
if ! gc secrets describe "${DB_SECRET}" >/dev/null 2>&1; then
  # First run only: make the user and store the URL. Re-runs reuse the stored
  # secret, so the password never drifts from the database user.
  DB_PASSWORD="$(openssl rand -hex 24)"
  if gc sql users describe "${DB_USER}" --instance "${SQL_INSTANCE}" >/dev/null 2>&1; then
    gc sql users set-password "${DB_USER}" --instance "${SQL_INSTANCE}" --password "${DB_PASSWORD}"
  else
    gc sql users create "${DB_USER}" --instance "${SQL_INSTANCE}" --password "${DB_PASSWORD}"
  fi
  printf '%s' "postgresql+asyncpg://${DB_USER}:${DB_PASSWORD}@/${DB_NAME}?host=/cloudsql/${CONN_NAME}" |
    gc secrets create "${DB_SECRET}" --replication-policy automatic --data-file=-
  unset DB_PASSWORD
fi

SECRET_FLAGS="DATABASE_URL=${DB_SECRET}:latest"
SECRETS_TO_GRANT=("${DB_SECRET}")

if [[ "${INCLUDE_LLM_KEYS:-0}" == "1" ]]; then
  if [[ -f "${ROOT_DIR}/.env" ]]; then
    set -a
    # shellcheck disable=SC1091
    source "${ROOT_DIR}/.env"
    set +a
  fi
  for KEY in GEMINI_API_KEY ANTHROPIC_API_KEY OPENAI_API_KEY; do
    VALUE="${!KEY:-}"
    [[ -z "${VALUE}" ]] && continue
    SECRET_NAME="ascertain-$(echo "${KEY}" | tr '[:upper:]_' '[:lower:]-')"
    if gc secrets describe "${SECRET_NAME}" >/dev/null 2>&1; then
      printf '%s' "${VALUE}" | gc secrets versions add "${SECRET_NAME}" --data-file=- >/dev/null
    else
      printf '%s' "${VALUE}" | gc secrets create "${SECRET_NAME}" --replication-policy automatic --data-file=- >/dev/null
    fi
    SECRET_FLAGS="${SECRET_FLAGS},${KEY}=${SECRET_NAME}:latest"
    SECRETS_TO_GRANT+=("${SECRET_NAME}")
    echo "    ${KEY} stored as ${SECRET_NAME}"
  done
fi

echo "==> Letting the Cloud Run runtime account read secrets and reach Cloud SQL"
for SECRET in "${SECRETS_TO_GRANT[@]}"; do
  gc secrets add-iam-policy-binding "${SECRET}" \
    --member "serviceAccount:${RUNTIME_SA}" \
    --role roles/secretmanager.secretAccessor >/dev/null
done
gc projects add-iam-policy-binding "${PROJECT_ID}" \
  --member "serviceAccount:${RUNTIME_SA}" \
  --role roles/cloudsql.client --condition None >/dev/null

echo "==> Building images with Cloud Build"
BACKEND_IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/backend:${TAG}"
FRONTEND_IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/frontend:${TAG}"
gc builds submit "${ROOT_DIR}/backend" --region "${REGION}" --tag "${BACKEND_IMAGE}"
gc builds submit "${ROOT_DIR}/frontend" --region "${REGION}" --tag "${FRONTEND_IMAGE}"

echo "==> Deploying backend"
gc run deploy ascertain-backend \
  --image "${BACKEND_IMAGE}" \
  --region "${REGION}" \
  --allow-unauthenticated \
  --add-cloudsql-instances "${CONN_NAME}" \
  --set-secrets "${SECRET_FLAGS}" \
  --set-env-vars "APP_ENV=production,REDIS_URL=,SEED_PATIENT_COUNT=120,AUTO_MIGRATE=false,LLM_PROVIDER=auto" \
  --memory 512Mi --cpu 1 \
  --min-instances 0 --max-instances 2 \
  --timeout 300

BACKEND_URL="$(gc run services describe ascertain-backend --region "${REGION}" --format 'value(status.url)')"

echo "==> Deploying frontend"
gc run deploy ascertain-frontend \
  --image "${FRONTEND_IMAGE}" \
  --region "${REGION}" \
  --allow-unauthenticated \
  --set-env-vars "API_UPSTREAM=${BACKEND_URL}" \
  --memory 256Mi --cpu 1 \
  --min-instances 0 --max-instances 2

FRONTEND_URL="$(gc run services describe ascertain-frontend --region "${REGION}" --format 'value(status.url)')"

echo ""
echo "Deployed."
echo "  App:      ${FRONTEND_URL}"
echo "  API docs: ${BACKEND_URL}/docs"
echo "  Pause the database between demos: ./deploy/gcp/db.sh stop"
