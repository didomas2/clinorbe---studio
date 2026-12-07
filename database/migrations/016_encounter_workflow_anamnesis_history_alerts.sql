-- Clinorbe — Migration 016
-- Packages: HT-DEV-CZ-I004 (v0.12.14) & HT-DEV-CZ-I005 (v0.12.15)
-- Purpose: Encounter workflow metadata, neutral clinical note template reference,
--          append-only anamnesis version history, and explicit clinical alert
--          contradiction review resolutions.
-- Note: Prepared for future PostgreSQL deployment. Do NOT execute automatically in demo_local.

BEGIN;

-- 1. Encounter lifecycle metadata on appointments (HT-DEV-CZ-I004)
ALTER TABLE IF EXISTS appointments
  ADD COLUMN IF NOT EXISTS encounter_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS encounter_started_by_professional_id UUID REFERENCES professionals(id),
  ADD COLUMN IF NOT EXISTS encounter_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS encounter_completed_by_professional_id UUID REFERENCES professionals(id),
  ADD COLUMN IF NOT EXISTS encounter_history_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 2. Neutral template key reference on clinical_notes (HT-DEV-CZ-I004)
ALTER TABLE IF EXISTS clinical_notes
  ADD COLUMN IF NOT EXISTS template_key VARCHAR(64);

-- 3. Version counter on medical_histories + append-only version history table (HT-DEV-CZ-I005)
ALTER TABLE IF EXISTS medical_histories
  ADD COLUMN IF NOT EXISTS version_number INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS medical_history_versions (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id),
  clinic_id UUID NOT NULL REFERENCES clinics(id),
  medical_history_id UUID NOT NULL REFERENCES medical_histories(id),
  patient_id UUID NOT NULL REFERENCES patients(id),
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  author_professional_id UUID NOT NULL REFERENCES professionals(id),
  author_name TEXT NOT NULL,
  previous_snapshot_json JSONB NOT NULL,
  current_snapshot_json JSONB NOT NULL,
  changed_fields_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  correction_note TEXT,
  rectifies_version_number INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_medical_history_versions_org_patient
  ON medical_history_versions (organization_id, clinic_id, patient_id, version_number DESC);

-- 4. Linked rectification support on clinical_form_records (HT-DEV-CZ-I005)
ALTER TABLE IF EXISTS clinical_form_records
  ADD COLUMN IF NOT EXISTS parent_record_id UUID REFERENCES clinical_form_records(id),
  ADD COLUMN IF NOT EXISTS is_rectification BOOLEAN NOT NULL DEFAULT FALSE;

-- 5. Append-only explicit clinician contradiction resolutions for clinical alerts (HT-DEV-CZ-I005)
CREATE TABLE IF NOT EXISTS clinical_alert_contradiction_resolutions (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id),
  clinic_id UUID NOT NULL REFERENCES clinics(id),
  patient_id UUID NOT NULL REFERENCES patients(id),
  category VARCHAR(48) NOT NULL CHECK (
    category IN ('allergies', 'medications', 'systemic_conditions', 'anticoagulants', 'special_needs', 'other')
  ),
  chosen_status VARCHAR(24) NOT NULL CHECK (
    chosen_status IN ('present', 'denied', 'unknown', 'unfilled')
  ),
  chosen_details TEXT NOT NULL DEFAULT '',
  resolution_note TEXT NOT NULL,
  source_signature TEXT NOT NULL,
  resolved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_by_professional_id UUID NOT NULL REFERENCES professionals(id),
  resolved_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clinical_alert_resolutions_org_patient
  ON clinical_alert_contradiction_resolutions (organization_id, clinic_id, patient_id, category, resolved_at DESC);

-- 6. Row-Level Security (tenant + clinical isolation)
ALTER TABLE medical_history_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_alert_contradiction_resolutions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_medical_history_versions_tenant ON medical_history_versions;
CREATE POLICY rls_medical_history_versions_tenant
  ON medical_history_versions
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

DROP POLICY IF EXISTS rls_clinical_alert_resolutions_tenant ON clinical_alert_contradiction_resolutions;
CREATE POLICY rls_clinical_alert_resolutions_tenant
  ON clinical_alert_contradiction_resolutions
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

COMMIT;
