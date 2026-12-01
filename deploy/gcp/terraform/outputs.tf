output "frontend_url" {
  description = "Public URL of the dashboard"
  value       = google_cloud_run_v2_service.frontend.uri
}

output "backend_url" {
  description = "Public URL of the FastAPI service (API docs at /docs)"
  value       = google_cloud_run_v2_service.backend.uri
}

output "cloudsql_connection_name" {
  description = "Cloud SQL connection name"
  value       = google_sql_database_instance.postgres.connection_name
}

output "database_url_secret" {
  description = "Secret Manager secret holding DATABASE_URL"
  value       = google_secret_manager_secret.database_url.secret_id
}
