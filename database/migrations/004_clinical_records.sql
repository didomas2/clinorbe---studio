-- ============================================================================
-- Migration 004: Prontuário Clínico Demonstrativo, Modelos Versionados,
-- Evoluções Imutáveis com Retificações, Odontograma, Sinais Vitais e Anexos
-- HealthTech — Pacote 015 (V0.8.1)
-- ============================================================================

CREATE TABLE IF NOT EXISTS medical_histories (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  updated_by_professional_id UUID NULL,
  chief_complaint TEXT NOT NULL DEFAULT '',
  medical_history TEXT NOT NULL DEFAULT '',
  preexisting_conditions_state TEXT NOT NULL DEFAULT 'unknown',
  preexisting_conditions TEXT NOT NULL DEFAULT '',
  allergies_state TEXT NOT NULL DEFAULT 'unknown',
  allergies TEXT NOT NULL DEFAULT '',
  medications_state TEXT NOT NULL DEFAULT 'unknown',
  medications TEXT NOT NULL DEFAULT '',
  surgical_history_state TEXT NOT NULL DEFAULT 'unknown',
  surgical_history TEXT NOT NULL DEFAULT '',
  clinical_notes TEXT NOT NULL DEFAULT '',
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, patient_id),
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, updated_by_professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS clinical_templates (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  template_key TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  specialty TEXT NOT NULL DEFAULT '',
  schema_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, template_key, version),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS clinical_notes (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  appointment_id UUID NULL,
  note_type TEXT NOT NULL DEFAULT 'livre' CHECK (note_type IN ('livre', 'soap')),
  recorded_at TIMESTAMPTZ NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  conduct TEXT NOT NULL DEFAULT '',
  guidance TEXT NOT NULL DEFAULT '',
  additional_notes TEXT NOT NULL DEFAULT '',
  soap_json JSONB NULL,
  status TEXT NOT NULL CHECK (status IN ('rascunho', 'finalizado')),
  finalized_at TIMESTAMPTZ NULL,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, appointment_id) REFERENCES appointments(organization_id, id) ON DELETE RESTRICT
);

DROP TRIGGER IF EXISTS trg_clinical_notes_immutable ON clinical_notes;
CREATE TRIGGER trg_clinical_notes_immutable
  BEFORE UPDATE OR DELETE ON clinical_notes
  FOR EACH ROW EXECUTE FUNCTION prevent_finalized_clinical_mutation();

-- Retificações vinculadas a registros finalizados (estritamente append-only)
CREATE TABLE IF NOT EXISTS clinical_note_amendments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinical_note_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  content TEXT NOT NULL CHECK (length(trim(content)) > 0),
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, clinical_note_id) REFERENCES clinical_notes(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

DROP TRIGGER IF EXISTS trg_clinical_note_amendments_append_only ON clinical_note_amendments;
CREATE TRIGGER trg_clinical_note_amendments_append_only
  BEFORE UPDATE OR DELETE ON clinical_note_amendments
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TABLE IF NOT EXISTS clinical_form_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  template_id UUID NOT NULL,
  template_version INTEGER NOT NULL DEFAULT 1,
  answers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL CHECK (status IN ('rascunho', 'finalizado')),
  finalized_at TIMESTAMPTZ NULL,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, template_id) REFERENCES clinical_templates(organization_id, id) ON DELETE RESTRICT
);

DROP TRIGGER IF EXISTS trg_clinical_form_records_immutable ON clinical_form_records;
CREATE TRIGGER trg_clinical_form_records_immutable
  BEFORE UPDATE OR DELETE ON clinical_form_records
  FOR EACH ROW EXECUTE FUNCTION prevent_finalized_clinical_mutation();

CREATE TABLE IF NOT EXISTS patient_clinical_alerts (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  alerts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, patient_id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS odontogram_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL,
  teeth_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS vital_signs_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL,
  systolic_mmhg SMALLINT NULL CHECK (systolic_mmhg IS NULL OR systolic_mmhg BETWEEN 30 AND 300),
  diastolic_mmhg SMALLINT NULL CHECK (diastolic_mmhg IS NULL OR diastolic_mmhg BETWEEN 20 AND 200),
  heart_rate_bpm SMALLINT NULL CHECK (heart_rate_bpm IS NULL OR heart_rate_bpm BETWEEN 20 AND 260),
  temperature_c NUMERIC(4,1) NULL CHECK (temperature_c IS NULL OR temperature_c BETWEEN 30.0 AND 45.0),
  oxygen_saturation_pct SMALLINT NULL CHECK (oxygen_saturation_pct IS NULL OR oxygen_saturation_pct BETWEEN 50 AND 100),
  weight_kg NUMERIC(6,2) NULL CHECK (weight_kg IS NULL OR weight_kg > 0),
  height_cm NUMERIC(5,1) NULL CHECK (height_cm IS NULL OR height_cm > 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS clinical_documents (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  document_type TEXT NOT NULL,
  title TEXT NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

-- Metadados de anexos (binários pertencem exclusivamente ao Object Storage futuro)
CREATE TABLE IF NOT EXISTS clinical_attachments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  file_name TEXT NOT NULL CHECK (length(trim(file_name)) > 0),
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  sha256_hex TEXT NULL,
  storage_provider TEXT NOT NULL DEFAULT 'demo_metadata_only' CHECK (
    storage_provider IN ('demo_metadata_only', 'object_storage_s3_compatible')
  ),
  storage_object_key TEXT NULL,
  uploaded_by_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);
