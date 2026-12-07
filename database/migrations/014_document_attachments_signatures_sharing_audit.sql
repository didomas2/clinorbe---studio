-- ============================================================================
-- HEALTHTECH — MIGRATION 014: ARQUIVOS CLÍNICOS, GALERIA, ASSINATURAS
-- PREPARATÓRIAS, COMPARTILHAMENTO CONTROLADO, AUDITORIA E RETENÇÃO
-- (PACOTE 019 — PARTE 2/2)
-- Versão-alvo: V0.12.9 · schemaVersion: 2.16.0
--
-- Diretrizes estruturais e de segurança:
-- - Multi-tenant por organization_id com ENABLE + FORCE ROW LEVEL SECURITY.
-- - Metadados de anexos em PostgreSQL; binários em futuro Object Storage privado
--   (nunca armazenar blobs clínicos grandes em colunas BYTEA de tabela OLTP).
-- - Solicitações de assinatura vinculadas à versão exata do documento finalizado
--   com separação explícita entre nível demonstrativo e verificação futura.
-- - Auditoria técnica append-only (sem corpo clínico completo) e REVOKE DELETE.
-- ============================================================================

-- 1. Evolução não destrutiva de clinical_attachments (ou criação se ausente)
CREATE TABLE IF NOT EXISTS clinical_attachments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  appointment_id UUID NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  category TEXT NOT NULL DEFAULT 'outro',
  file_name_demo TEXT NOT NULL DEFAULT '',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);

ALTER TABLE clinical_attachments
  ADD COLUMN IF NOT EXISTS file_category TEXT NULL,
  ADD COLUMN IF NOT EXISTS original_file_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS storage_key TEXT NULL,
  ADD COLUMN IF NOT EXISTS storage_kind TEXT NOT NULL DEFAULT 'metadata_only',
  ADD COLUMN IF NOT EXISTS mime_type TEXT NULL,
  ADD COLUMN IF NOT EXISTS size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS uploaded_by_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS exam_date DATE NULL,
  ADD COLUMN IF NOT EXISTS description TEXT NULL,
  ADD COLUMN IF NOT EXISTS clinical_note_id UUID NULL,
  ADD COLUMN IF NOT EXISTS treatment_plan_id UUID NULL,
  ADD COLUMN IF NOT EXISTS treatment_stage_id UUID NULL,
  ADD COLUMN IF NOT EXISTS surgical_case_id UUID NULL,
  ADD COLUMN IF NOT EXISTS document_id UUID NULL,
  ADD COLUMN IF NOT EXISTS procedure_id UUID NULL,
  ADD COLUMN IF NOT EXISTS anatomical_region TEXT NULL,
  ADD COLUMN IF NOT EXISTS comparison_phase TEXT NULL,
  ADD COLUMN IF NOT EXISTS is_derived_variant BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS source_attachment_id UUID NULL,
  ADD COLUMN IF NOT EXISTS derived_adjustments_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS dicom_metadata_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS version_number INTEGER NOT NULL DEFAULT 1 CHECK (version_number >= 1),
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ativo',
  ADD COLUMN IF NOT EXISTS integrity_sha256 TEXT NULL,
  ADD COLUMN IF NOT EXISTS binary_available BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS storage_failure_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS malware_scan_status TEXT NOT NULL DEFAULT 'nao_executado_demo';

CREATE INDEX IF NOT EXISTS idx_clinical_attachments_org_patient
  ON clinical_attachments (organization_id, patient_id, status);

CREATE INDEX IF NOT EXISTS idx_clinical_attachments_org_surgical_case
  ON clinical_attachments (organization_id, surgical_case_id)
  WHERE surgical_case_id IS NOT NULL;

-- 2. Solicitações de assinatura eletrônica (arquitetura preparatória / demonstrativa)
CREATE TABLE IF NOT EXISTS document_signature_requests (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  document_id UUID NOT NULL,
  document_title_snapshot TEXT NOT NULL,
  document_category_snapshot TEXT NOT NULL,
  document_version_number INTEGER NOT NULL CHECK (document_version_number >= 1),
  patient_id UUID NOT NULL,
  content_hash_sha256 TEXT NOT NULL,
  mechanism_category TEXT NOT NULL CHECK (
    mechanism_category IN (
      'eletronica_simples_demo',
      'eletronica_avancada_preparatoria',
      'certificado_digital_icp_preparatoria'
    )
  ),
  verification_level TEXT NOT NULL CHECK (
    verification_level IN (
      'demonstrativa_simulada',
      'criptograficamente_verificada_futura'
    )
  ),
  signing_order_mode TEXT NOT NULL CHECK (signing_order_mode IN ('paralela', 'sequencial')),
  signatories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN (
      'pendente',
      'concluida',
      'recusada',
      'expirada',
      'revogada',
      'invalidada_por_alteracao'
    )
  ),
  requested_by_name TEXT NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  revoked_by_name TEXT NULL,
  revocation_reason TEXT NULL,
  invalidated_at TIMESTAMPTZ NULL,
  invalidated_by_document_id UUID NULL,
  invalidation_reason TEXT NULL,
  external_provider_code TEXT NULL,
  external_request_reference TEXT NULL,
  evidence_reference_id TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_document_signature_requests_org_doc
  ON document_signature_requests (organization_id, document_id, document_version_number);

-- 3. Registros de compartilhamento controlado (sem URL pública permanente)
CREATE TABLE IF NOT EXISTS document_share_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  document_id UUID NULL,
  document_version_number INTEGER NULL,
  attachment_id UUID NULL,
  resource_title_snapshot TEXT NOT NULL,
  recipient_kind TEXT NOT NULL CHECK (
    recipient_kind IN (
      'paciente',
      'responsavel_legal_autorizado',
      'profissional_saude_autorizado',
      'operadora_convenio',
      'portal_paciente_futuro'
    )
  ),
  recipient_name TEXT NOT NULL CHECK (length(trim(recipient_name)) > 0),
  recipient_reference_demo TEXT NULL,
  purpose TEXT NOT NULL CHECK (length(trim(purpose)) > 0),
  authorized_scope TEXT NOT NULL CHECK (
    authorized_scope IN (
      'visualizacao_documento_especifico',
      'impressao_exportacao_documento_especifico',
      'anexo_especifico_autorizado',
      'preparacao_portal_paciente_pacote_020'
    )
  ),
  has_public_permanent_url BOOLEAN NOT NULL DEFAULT FALSE CHECK (has_public_permanent_url = FALSE),
  available_for_future_patient_portal BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ativo', 'revogado', 'expirado')),
  created_by_name TEXT NOT NULL,
  revocation_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_document_share_records_org_patient
  ON document_share_records (organization_id, patient_id, status);

-- 4. Trilha técnica append-only de eventos documentais (sem corpo clínico completo)
CREATE TABLE IF NOT EXISTS document_audit_events (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_name TEXT NOT NULL,
  actor_role TEXT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  patient_id UUID NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('allowed', 'denied', 'error')),
  technical_summary TEXT NOT NULL CHECK (length(technical_summary) <= 500),
  UNIQUE (organization_id, id)
);

CREATE INDEX IF NOT EXISTS idx_document_audit_events_org_time
  ON document_audit_events (organization_id, occurred_at DESC);

-- 5. Políticas configuráveis de retenção documental por organização
CREATE TABLE IF NOT EXISTS document_retention_policies (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  category_key TEXT NOT NULL,
  configured_years INTEGER NULL CHECK (configured_years IS NULL OR configured_years >= 1),
  prevent_generic_hard_delete BOOLEAN NOT NULL DEFAULT TRUE CHECK (prevent_generic_hard_delete = TRUE),
  governance_note TEXT NOT NULL DEFAULT '',
  updated_by_name TEXT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, category_key)
);

-- 6. Trigger append-only para auditoria documental (impede UPDATE/DELETE)
CREATE OR REPLACE FUNCTION prevent_document_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Registros em document_audit_events são append-only e não podem ser alterados ou excluídos.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_document_audit_mutation ON document_audit_events;
CREATE TRIGGER trg_prevent_document_audit_mutation
  BEFORE UPDATE OR DELETE ON document_audit_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_document_audit_mutation();

-- 7. Isolamento multi-tenant com ENABLE + FORCE ROW LEVEL SECURITY
ALTER TABLE clinical_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_attachments FORCE ROW LEVEL SECURITY;

ALTER TABLE document_signature_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_signature_requests FORCE ROW LEVEL SECURITY;

ALTER TABLE document_share_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_share_records FORCE ROW LEVEL SECURITY;

ALTER TABLE document_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_audit_events FORCE ROW LEVEL SECURITY;

ALTER TABLE document_retention_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_retention_policies FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'clinical_attachments',
    'document_signature_requests',
    'document_share_records',
    'document_audit_events',
    'document_retention_policies'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', tbl || '_tenant_isolation', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (organization_id = app_current_organization_id()) WITH CHECK (organization_id = app_current_organization_id())',
      tbl || '_tenant_isolation',
      tbl
    );
  END LOOP;
END $$;

-- 8. Privilégios mínimos para healthtech_app (REVOKE DELETE em todas as tabelas históricas)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'healthtech_app') THEN
    GRANT SELECT, INSERT, UPDATE ON clinical_attachments TO healthtech_app;
    GRANT SELECT, INSERT, UPDATE ON document_signature_requests TO healthtech_app;
    GRANT SELECT, INSERT, UPDATE ON document_share_records TO healthtech_app;
    GRANT SELECT, INSERT ON document_audit_events TO healthtech_app;
    GRANT SELECT, INSERT, UPDATE ON document_retention_policies TO healthtech_app;

    REVOKE DELETE ON clinical_attachments FROM healthtech_app;
    REVOKE DELETE ON document_signature_requests FROM healthtech_app;
    REVOKE DELETE ON document_share_records FROM healthtech_app;
    REVOKE UPDATE, DELETE ON document_audit_events FROM healthtech_app;
    REVOKE DELETE ON document_retention_policies FROM healthtech_app;
  END IF;
END $$;
