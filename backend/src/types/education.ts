import { ObjectId } from "mongodb";

export type UniversityRecognitionStatus = "directory" | "recognition_verified" | "partnership_pending" | "smaj_verified_partner" | "partnership_suspended";

export type UniversityInstitutionType = "public" | "private" | "research" | "polytechnic" | "college" | "institute" | "academy" | "other";

export type UniversityDegreeLevel = "certificate" | "diploma" | "associate" | "bachelor" | "master" | "doctoral" | "postdoctoral" | "other";

export type UniversityStudyMode = "on_campus" | "online" | "hybrid" | "distance" | "other";

export type UniversityClaimStatus = "pending" | "additional_information_required" | "approved" | "rejected";

export type UniversityApplicationStatus = "draft" | "submitted" | "payment_pending" | "under_review" | "additional_documents_required" | "accepted" | "rejected" | "waitlisted" | "withdrawn";

export type UniversityPaymentStatus = "pending" | "processing" | "paid" | "cancelled" | "failed" | "refunded";

export type UniversityPaymentPurpose = "application_fee" | "registration_fee" | "admission_deposit" | "course_fee" | "tuition_deposit" | "tuition" | "other";

export interface UniversityDataProvenance {
  source_type: "official_website" | "whed_iau" | "national_ministry" | "government_database" | "openalex" | "other";
  source_name: string;
  source_url: string;
  external_id?: string;
  retrieved_at: string;
  last_verified_at: string;
  verification_status: "unverified" | "verified" | "stale";
  confidence: number;
  is_official_source: boolean;
}

export interface UniversityExternalId {
  provider: string;
  id: string;
}

export interface UniversityData {
  _id: ObjectId;
  slug: string;
  official_name: string;
  short_name?: string;
  local_name?: string;
  logo_url?: string;
  cover_image_url?: string;
  brand_primary_color?: string;
  description?: string;
  institution_type: UniversityInstitutionType;
  founded_year?: number;
  country: string;
  country_code: string;
  state_region?: string;
  city?: string;
  address?: string;
  postal_code?: string;
  latitude?: number;
  longitude?: number;
  official_website?: string;
  admissions_website?: string;
  contact_email?: string;
  contact_phone?: string;
  languages?: string[];
  recognition_status: UniversityRecognitionStatus;
  recognition_authority?: string;
  external_ids: UniversityExternalId[];
  whed_id?: string;
  partnership_status: UniversityRecognitionStatus;
  partner_since?: string;
  pi_payments_enabled: boolean;
  applications_enabled: boolean;
  profile_claimed: boolean;
  claimed_by_user_id?: string;
  data_last_verified_at?: string;
  created_at: string;
  updated_at: string;
  is_demo: boolean;
}

export interface UniversityProgramData {
  _id: ObjectId;
  university_id: string;
  university_slug: string;
  name: string;
  degree_level: UniversityDegreeLevel;
  field: string;
  faculty?: string;
  department?: string;
  description?: string;
  duration?: string;
  study_mode: UniversityStudyMode;
  campus?: string;
  teaching_language?: string;
  tuition?: number;
  tuition_currency?: string;
  application_fee?: number;
  application_fee_currency?: string;
  admission_requirements?: string;
  intake?: string[];
  application_opening_date?: string;
  application_deadline?: string;
  official_program_url?: string;
  provenance: UniversityDataProvenance;
  last_verified_at?: string;
  created_at: string;
  updated_at: string;
  is_demo: boolean;
}

export interface UniversityClaimData {
  _id: ObjectId;
  university_id: string;
  university_slug: string;
  university_name: string;
  representative_full_name: string;
  job_title: string;
  institutional_email: string;
  department?: string;
  phone?: string;
  university_website?: string;
  proof_of_authority: string;
  supporting_documents?: string[];
  message?: string;
  submitted_at: string;
  review_status: UniversityClaimStatus;
  reviewed_by?: string;
  reviewed_at?: string;
  review_notes?: string;
  created_at: string;
  updated_at: string;
}

export interface UniversityApplicationData {
  _id: ObjectId;
  application_id: string;
  applicant_id: string;
  university_id: string;
  university_slug: string;
  program_id?: string;
  program_name?: string;
  intake?: string;
  personal_information: Record<string, any>;
  education_history: Record<string, any>[];
  required_documents: Record<string, any>[];
  statement_essay?: string;
  status: UniversityApplicationStatus;
  payment_status: UniversityPaymentStatus;
  payment_id?: string;
  university_review_status?: string;
  submitted_at?: string;
  decision_at?: string;
  decision_notes?: string;
  created_at: string;
  updated_at: string;
}

export interface UniversityPaymentData {
  _id: ObjectId;
  payment_id: string;
  user_id: string;
  university_id: string;
  university_slug: string;
  application_id?: string;
  program_id?: string;
  program_name?: string;
  payment_purpose: UniversityPaymentPurpose;
  amount_display: number;
  currency_display: string;
  amount_pi: number;
  pi_payment_identifier?: string;
  transaction_identifier?: string;
  status: UniversityPaymentStatus;
  approved_at?: string;
  completed_at?: string;
  failed_at?: string;
  cancelled_at?: string;
  failure_reason?: string;
  audit_metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export type UniversityServiceAuthorization = {
  applications_enabled: boolean;
  pi_payments_enabled: boolean;
  payment_categories: UniversityPaymentPurpose[];
};

export type TeacherApplicationStatus = "draft" | "submitted" | "under_review" | "changes_required" | "approved" | "rejected";

export interface TeacherApplicationData {
  _id: ObjectId;
  user_id: string;
  applicant_role: "tutor" | "education_provider";
  full_name: string;
  email: string;
  phone?: string;
  country: string;
  avatar_url?: string;
  headline: string;
  biography: string;
  subjects: string[];
  experience_years: number;
  languages: string[];
  education: string;
  certifications: string;
  proposed_course_title: string;
  proposed_category: string;
  proposed_level: string;
  delivery_method: string;
  proposed_price_pi: number;
  discount_percent: number;
  evidence_documents: Array<{ name: string; url: string }>;
  sample_lesson_url?: string;
  pi_username: string;
  identity_confirmed: boolean;
  quality_agreed: boolean;
  terms_agreed: boolean;
  status: TeacherApplicationStatus;
  reviewer_notes?: string;
  submitted_at?: string;
  reviewed_at?: string;
  reviewed_by?: string;
  created_at: string;
  updated_at: string;
}