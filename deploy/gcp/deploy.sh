#!/usr/bin/env bash
set -euo pipefail

# One-command deployment to Google Cloud Run + Cloud SQL PostgreSQL.
# Prerequisites:
#   gcloud auth login
#   export GCP_PROJECT_ID="your-project-id"
#   export GCP_REGION="us-central1"          # optional
#   export DB_PASSWORD="strong-password"     # optional (auto-generated if unset)
#   export GEMINI_API_KEY="your-key"         # optional (enables live LLM summaries)

PROJECT_ID="${GCP_PROJECT_ID:?Set GCP_PROJECT_ID before running deploy.sh}"
REGION="${GCP_REGION:-us-central1}"
REPO="ascertain-health"
SQL_INSTANCE="ascertain-pg"
DB_NAME="ascertain_health"
DB_USER="ascertain"
DB_PASSWORD="${DB_PASSWORD:-$(openssl rand -hex 16)}"

echo "==> Targeting GCP project: ${PROJECT_ID} (${REGION})"
gcloud config set project "${PROJECT_ID}"

echo "==> Enabling required GCP APIs..."
gcloud services enable \
  run.googleapis.com \
  sqladmin.googleapis.com \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com \
  secretmanager.googleapis.com

echo "==> Ensuring Artifact Registry repository '${REPO}' exists..."
gcloud artifacts repositories describe "${REPO}" --location="${REGION}" >/dev/null 2>&1 || \
  gcloud artifacts repositories create "${REPO}" \
    --repository-format=docker \
    --location="${REGION}" \
    --description="Ascertain Health container images"

echo "==> Ensuring Cloud SQL PostgreSQL 16 instance '${SQL_INSTANCE}' exists..."
if ! gcloud sql instances describe "${SQL_INSTANCE}" >/dev/null 2>&1; then
  gcloud sql instances create "${SQL_INSTANCE}" \
    --database-version=POSTGRES_16 \
    --tier=db-f1-micro \
    --region="${REGION}" \
    --storage-auto-increase
  gcloud sql databases create "${DB_NAME}" --instance="${SQL_INSTANCE}"
  gcloud sql users create "${DB_USER}" --instance="${SQL_INSTANCE}" --password="${DB_PASSWORD}"
fi

CONN_NAME="${PROJECT_ID}:${REGION}:${SQL_INSTANCE}"
DATABASE_URL="postgresql+asyncpg://${DB_USER}:${DB_PASSWORD}@/${DB_NAME}?host=/cloudsql/${CONN_NAME}"

echo "==> Building and pushing container images via Cloud Build..."
BACKEND_IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/backend:latest"
FRONTEND_IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/frontend:latest"

gcloud builds submit ./backend --tag "${BACKEND_IMAGE}"
gcloud builds submit ./frontend --tag "${FRONTEND_IMAGE}"

echo "==> Deploying FastAPI backend to Cloud Run..."
gcloud run deploy ascertain-backend \
  --image "${BACKEND_IMAGE}" \
  --region "${REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --add-cloudsql-instances "${CONN_NAME}" \
  --set-env-vars "DATABASE_URL=${DATABASE_URL},APP_ENV=production,SEED_PATIENT_COUNT=120,AUTO_MIGRATE=false,GEMINI_API_KEY=${GEMINI_API_KEY:-}"

BACKEND_URL="$(gcloud run services describe ascertain-backend --region "${REGION}" --format 'value(status.url)')"
echo "==> Backend live at: ${BACKEND_URL}"

echo "==> Deploying React frontend to Cloud Run..."
gcloud run deploy ascertain-frontend \
  --image "${FRONTEND_IMAGE}" \
  --region "${REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --set-env-vars "API_UPSTREAM=${BACKEND_URL}"

FRONTEND_URL="$(gcloud run services describe ascertain-frontend --region "${REGION}" --format 'value(status.url)')"
echo ""
echo "============================================================"
echo "Ascertain Health deployed successfully to GCP Cloud Run!"
echo "  Frontend: ${FRONTEND_URL}"
echo "  Backend:  ${BACKEND_URL}/docs"
echo "============================================================"
