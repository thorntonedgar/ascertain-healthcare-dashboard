export type PatientStatus = 'active' | 'follow_up' | 'critical' | 'inactive';

export type BloodType = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-' | 'Unknown';

export type NoteCategory = 'progress' | 'consultation' | 'lab' | 'medication' | 'discharge';

export interface Patient {
  id: string;
  mrn: string;
  first_name: string;
  last_name: string;
  full_name: string;
  date_of_birth: string;
  age: number;
  email: string;
  phone: string;
  address: string;
  blood_type: BloodType;
  status: PatientStatus;
  allergies: string[];
  conditions: string[];
  last_visit: string | null;
  version: number;
  note_count: number;
  created_at: string;
  updated_at: string;
}

export interface PatientListResponse {
  items: Patient[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface PatientFormPayload {
  mrn?: string;
  first_name: string;
  last_name: string;
  date_of_birth: string;
  email: string;
  phone: string;
  address: string;
  blood_type: BloodType;
  status: PatientStatus;
  allergies: string[];
  conditions: string[];
  last_visit?: string | null;
  version?: number;
}

export interface ClinicalNote {
  id: string;
  patient_id: string;
  author: string;
  category: NoteCategory;
  content: string;
  note_timestamp: string;
  created_at: string;
}

export interface NoteCreatePayload {
  content: string;
  timestamp?: string;
  author?: string;
  category: NoteCategory;
}

export interface PatientSummary {
  patient_id: string;
  mrn: string;
  patient_name: string;
  age: number;
  blood_type: string;
  status: PatientStatus;
  conditions: string[];
  allergies: string[];
  risk_flags: string[];
  narrative: string;
  note_count: number;
  last_visit: string | null;
  source: 'llm' | 'deterministic';
  model: string;
  generated_at: string;
}

export interface NoteAssistResponse {
  structured_note: string;
  source: 'llm' | 'deterministic';
  model: string;
}

export interface PatientStats {
  total_patients: number;
  active_count: number;
  critical_count: number;
  follow_up_count: number;
  inactive_count: number;
  total_notes: number;
  average_age: number;
  status_breakdown: { status: PatientStatus; count: number }[];
  blood_type_breakdown: { blood_type: string; count: number }[];
  attention_patients: Patient[];
}

export interface ApiErrorDetail {
  field: string;
  message: string;
  type?: string;
}

export interface ApiErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    details?: ApiErrorDetail[];
    request_id?: string | null;
  };
}
