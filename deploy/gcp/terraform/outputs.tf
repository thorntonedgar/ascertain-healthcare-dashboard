output "frontend_url" {
  description = "Public URL of the Ascertain Health dashboard"
  value       = google_cloud_run_v2_service.frontend.uri
}

output "backend_url" {
  description = "Public URL of the Ascertain Health FastAPI service"
  value       = google_cloud_run_v2_service.backend.uri
}

output "cloudsql_connection_name" {
  description = "Cloud SQL PostgreSQL connection name"
  value       = google_sql_database_instance.postgres.connection_name
}
