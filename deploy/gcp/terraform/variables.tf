variable "project_id" {
  type        = string
  description = "A dedicated Google Cloud project for the demo, e.g. ascertain-demo-XXXX."

  validation {
    condition     = !strcontains(var.project_id, "prod")
    error_message = "Refusing a project ID containing 'prod'. Use a dedicated demo project."
  }
}

variable "region" {
  type        = string
  default     = "us-central1"
  description = "Region for Cloud Run, Cloud SQL, Artifact Registry and builds."
}

variable "image_tag" {
  type        = string
  description = "Image tag already pushed to Artifact Registry, normally the short git SHA."
}

variable "db_tier" {
  type        = string
  default     = "db-f1-micro"
  description = "Cloud SQL machine tier. db-f1-micro is the cheapest (Enterprise edition only)."
}

variable "db_running" {
  type        = bool
  default     = true
  description = "Set false to stop the database between demos (bills only the 10 GB disk)."
}

variable "llm_api_keys" {
  type        = map(string)
  sensitive   = true
  default     = {}
  description = "Optional LLM keys stored in Secret Manager, e.g. { GEMINI_API_KEY = \"...\" }. Leave empty for template summaries."

  validation {
    condition = alltrue([
      for k in keys(var.llm_api_keys) : contains(["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"], k)
    ])
    error_message = "Allowed keys: GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY."
  }
}
