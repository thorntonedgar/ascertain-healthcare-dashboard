# Same low-cost setup as deploy/gcp/deploy.sh, as Terraform: two Cloud Run services
# that scale to zero and the smallest Cloud SQL Postgres 18 instance. No Redis or
# worker; REDIS_URL is empty, so agent jobs run inside the request.
#
# Terraform does not build images. Build and push them first (see README), then:
#   terraform apply -var project_id=ascertain-demo-XXXX -var image_tag=$(git rev-parse --short HEAD)

terraform {
  required_version = ">= 1.6.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

locals {
  apis = [
    "run.googleapis.com",
    "sqladmin.googleapis.com",
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com",
    "secretmanager.googleapis.com",
  ]
  db_name    = "ascertain_health"
  db_user    = "ascertain"
  image_base = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.repository_id}"
  runtime_sa = "${data.google_project.this.number}-compute@developer.gserviceaccount.com"
  # Secret names match deploy.sh, e.g. GEMINI_API_KEY -> ascertain-gemini-api-key.
  llm_key_names = toset(nonsensitive(keys(var.llm_api_keys)))
  llm_secret_id = { for k in local.llm_key_names : k => "ascertain-${lower(replace(k, "_", "-"))}" }
}

data "google_project" "this" {
  project_id = var.project_id
}

resource "google_project_service" "apis" {
  for_each           = toset(local.apis)
  service            = each.value
  disable_on_destroy = false
}

# --- Images -----------------------------------------------------------------

resource "google_artifact_registry_repository" "repo" {
  location      = var.region
  repository_id = "ascertain-health"
  format        = "DOCKER"
  description   = "Ascertain Health images"

  # Keep the 3 newest images per service; delete the rest.
  cleanup_policy_dry_run = false
  cleanup_policies {
    id     = "keep-newest-3"
    action = "KEEP"
    most_recent_versions {
      keep_count = 3
    }
  }
  cleanup_policies {
    id     = "delete-older"
    action = "DELETE"
    condition {
      tag_state = "ANY"
    }
  }

  depends_on = [google_project_service.apis]
}

# --- Database ---------------------------------------------------------------

resource "google_sql_database_instance" "postgres" {
  name             = "ascertain-pg"
  database_version = "POSTGRES_18"
  region           = var.region
  # A demo: allow `terraform destroy`. Turn this on for anything holding real data.
  deletion_protection = false

  settings {
    # Postgres 16+ defaults to Enterprise Plus, which has no shared-core tiers.
    edition           = "ENTERPRISE"
    tier              = var.db_tier
    availability_type = "ZONAL"
    disk_type         = "PD_HDD"
    disk_size         = 10
    disk_autoresize   = false
    activation_policy = var.db_running ? "ALWAYS" : "NEVER"

    backup_configuration {
      enabled = false
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_sql_database" "app_db" {
  name     = local.db_name
  instance = google_sql_database_instance.postgres.name
}

resource "random_password" "db" {
  length  = 48
  special = false
}

resource "google_sql_user" "app_user" {
  name     = local.db_user
  instance = google_sql_database_instance.postgres.name
  password = random_password.db.result
}

# --- Secrets ----------------------------------------------------------------
# The password also sits in Terraform state; keep the state somewhere private.

resource "google_secret_manager_secret" "database_url" {
  secret_id = "ascertain-database-url"
  replication {
    auto {}
  }
  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "database_url" {
  secret      = google_secret_manager_secret.database_url.id
  secret_data = "postgresql+asyncpg://${local.db_user}:${random_password.db.result}@/${local.db_name}?host=/cloudsql/${google_sql_database_instance.postgres.connection_name}"
}

resource "google_secret_manager_secret" "llm" {
  for_each  = local.llm_secret_id
  secret_id = each.value
  replication {
    auto {}
  }
  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "llm" {
  for_each    = local.llm_secret_id
  secret      = google_secret_manager_secret.llm[each.key].id
  secret_data = var.llm_api_keys[each.key]
}

resource "google_secret_manager_secret_iam_member" "runtime_reads_database_url" {
  secret_id = google_secret_manager_secret.database_url.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${local.runtime_sa}"
}

resource "google_secret_manager_secret_iam_member" "runtime_reads_llm" {
  for_each  = local.llm_secret_id
  secret_id = google_secret_manager_secret.llm[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${local.runtime_sa}"
}

resource "google_project_iam_member" "runtime_cloudsql_client" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${local.runtime_sa}"
}

# --- Cloud Run --------------------------------------------------------------

resource "google_cloud_run_v2_service" "backend" {
  name                = "ascertain-backend"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = false

  template {
    timeout = "300s"

    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [google_sql_database_instance.postgres.connection_name]
      }
    }

    containers {
      image = "${local.image_base}/backend:${var.image_tag}"

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        # Bill CPU only while a request is being handled; boost CPU during cold
        # starts (gcloud's default, so the script and Terraform match).
        cpu_idle          = true
        startup_cpu_boost = true
      }

      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.database_url.secret_id
            version = "latest"
          }
        }
      }

      dynamic "env" {
        for_each = local.llm_secret_id
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.llm[env.key].secret_id
              version = "latest"
            }
          }
        }
      }

      env {
        name  = "APP_ENV"
        value = "production"
      }
      env {
        # Empty turns Redis off: no cache, jobs run inline, no live-updates stream.
        name  = "REDIS_URL"
        value = ""
      }
      env {
        name  = "SEED_PATIENT_COUNT"
        value = "120"
      }
      env {
        name  = "AUTO_MIGRATE"
        value = "false"
      }
      env {
        name  = "LLM_PROVIDER"
        value = "auto"
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }
    }
  }

  depends_on = [
    google_secret_manager_secret_version.database_url,
    google_secret_manager_secret_version.llm,
    google_secret_manager_secret_iam_member.runtime_reads_database_url,
    google_secret_manager_secret_iam_member.runtime_reads_llm,
    google_project_iam_member.runtime_cloudsql_client,
  ]
}

resource "google_cloud_run_v2_service" "frontend" {
  name                = "ascertain-frontend"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = false

  template {
    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }

    containers {
      image = "${local.image_base}/frontend:${var.image_tag}"

      resources {
        limits = {
          cpu    = "1"
          memory = "256Mi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      env {
        name  = "API_UPSTREAM"
        value = google_cloud_run_v2_service.backend.uri
      }
    }
  }
}

resource "google_cloud_run_v2_service_iam_member" "backend_public" {
  name     = google_cloud_run_v2_service.backend.name
  location = google_cloud_run_v2_service.backend.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}

resource "google_cloud_run_v2_service_iam_member" "frontend_public" {
  name     = google_cloud_run_v2_service.frontend.name
  location = google_cloud_run_v2_service.frontend.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}
