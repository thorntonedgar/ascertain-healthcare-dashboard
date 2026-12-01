terraform {
  required_version = ">= 1.6.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

resource "google_artifact_registry_repository" "repo" {
  location      = var.region
  repository_id = "ascertain-health"
  format        = "DOCKER"
  description   = "Ascertain Health Docker images"
}

resource "google_sql_database_instance" "postgres" {
  name                = "ascertain-pg"
  database_version    = "POSTGRES_18"
  region              = var.region
  deletion_protection = false

  settings {
    tier = var.db_tier
    backup_configuration {
      enabled = true
    }
  }
}

resource "google_sql_database" "app_db" {
  name     = "ascertain_health"
  instance = google_sql_database_instance.postgres.name
}

resource "google_sql_user" "app_user" {
  name     = "ascertain"
  instance = google_sql_database_instance.postgres.name
  password = var.db_password
}

resource "google_cloud_run_v2_service" "backend" {
  name     = "ascertain-backend"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  template {
    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [google_sql_database_instance.postgres.connection_name]
      }
    }

    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.repository_id}/backend:${var.image_tag}"

      ports {
        container_port = 8000
      }

      env {
        name  = "DATABASE_URL"
        value = "postgresql+asyncpg://ascertain:${var.db_password}@/ascertain_health?host=/cloudsql/${google_sql_database_instance.postgres.connection_name}"
      }
      env {
        name  = "APP_ENV"
        value = "production"
      }
      env {
        name  = "SEED_PATIENT_COUNT"
        value = "120"
      }
      env {
        name  = "AUTO_MIGRATE"
        value = "false"
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }
    }
  }
}

resource "google_cloud_run_v2_service" "frontend" {
  name     = "ascertain-frontend"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  template {
    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.repository_id}/frontend:${var.image_tag}"

      ports {
        container_port = 8080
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
