-- ============================================================================
-- HEALTHTECH — MIGRATION 013: CENTRAL DE DOCUMENTOS, MODELOS, CONTRATOS E
-- CONSENTIMENTOS (PACOTE 019 — PARTE 1/2)
-- Versão-alvo: V0.12.4 · schemaVersion: 2.15.0
--
-- Diretrizes estruturais e de segurança:
-- - Exclusivamente demonstrativo (sem assinatura eletrônica real nem validade
--   jurídica/regulatória homologada).
-- - Multi-tenant por organization_id com ENABLE + FORCE ROW LEVEL SECURITY.
-- - Imutabilidade de documentos finalizados garantida por trigger SQL.
-- - Revogações de consentimentos/autorizações armazenadas de forma append-only
--   preservando integralmente o documento finalizado original.
-- - Privilégios mínimos para `healthtech_app` (REVOKE DELETE em tabelas históricas).
-- ============================================================================

-- 1. Modelos versionados de documentos por organização, profissional, especialidade e categoria
CREATE TABLE IF NOT EXISTS document_templates (
  id UUID PRIMARY KEY,
  template_family_id UUID NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  professional_id UUID NULL,
  specialty TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  category TEXT NOT NULL CHECK (
    category IN (
      'clinical_document',
      'service_agreement',
      'informed_consent',
      'administrative_authorization',
      'image_use_authorization',
      'communication_preference',
      'data_processing_authorization'
    )
  ),
  subtype TEXT NOT NULL CHECK (length(trim(subtype)) > 0),
  description TEXT NOT NULL DEFAULT '',
  is_illustrative BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  header_html TEXT NOT NULL DEFAULT '',
  body_html TEXT NOT NULL DEFAULT '',
  footer_html TEXT NOT NULL DEFAULT '',
  show_organization_logo BOOLEAN NOT NULL DEFAULT TRUE,
  logo_label TEXT NOT NULL DEFAULT '',
  required_fields_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  consent_sections_json JSONB NULL,
  created_by_name TEXT NOT NULL DEFAULT '',
  deactivated_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, template_family_id, version_number),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_document_templates_org_category
  ON document_templates (organization_id, category, active);

-- 2. Evolução não destrutiva da tabela clinical_documents para suportar snapshots
--    históricos, contratos, prescrições manuais, aditivos e consentimentos
ALTER TABLE clinical_documents
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'clinical_document',
  ADD COLUMN IF NOT EXISTS subtype TEXT NULL,
  ADD COLUMN IF NOT EXISTS template_id UUID NULL,
  ADD COLUMN IF NOT EXISTS template_family_id UUID NULL,
  ADD COLUMN IF NOT EXISTS template_version_snapshot INTEGER NULL,
  ADD COLUMN IF NOT EXISTS template_name_snapshot TEXT NULL,
  ADD COLUMN IF NOT EXISTS header_html TEXT NULL,
  ADD COLUMN IF NOT EXISTS body_html TEXT NULL,
  ADD COLUMN IF NOT EXISTS footer_html TEXT NULL,
  ADD COLUMN IF NOT EXISTS rendered_plain_text_snapshot TEXT NULL,
  ADD COLUMN IF NOT EXISTS rendered_html_snapshot TEXT NULL,
  ADD COLUMN IF NOT EXISTS resolved_fields_snapshot_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS treatment_plan_id UUID NULL,
  ADD COLUMN IF NOT EXISTS budget_id UUID NULL,
  ADD COLUMN IF NOT EXISTS surgical_case_id UUID NULL,
  ADD COLUMN IF NOT EXISTS prescription_items_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS service_agreement_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS consent_sections_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS is_amendment BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS amended_document_id UUID NULL,
  ADD COLUMN IF NOT EXISTS amendment_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS version_number INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS finalized_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS finalized_by_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS is_administrative_declaration BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_clinical_documents_org_category
  ON clinical_documents (organization_id, category, status);

CREATE INDEX IF NOT EXISTS idx_clinical_documents_org_budget
  ON clinical_documents (organization_id, budget_id)
  WHERE budget_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_clinical_documents_org_surgical_case
  ON clinical_documents (organization_id, surgical_case_id)
  WHERE surgical_case_id IS NOT NULL;

-- 3. Registros append-only de revogação de consentimentos e autorizações
CREATE TABLE IF NOT EXISTS document_authorization_revocations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  document_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  authorization_scope TEXT NOT NULL CHECK (
    authorization_scope IN (
      'clinical_informed_consent',
      'service_agreement',
      'administrative_authorization',
      'image_use_authorization',
      'communication_preference',
      'data_processing_authorization'
    )
  ),
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_by_name TEXT NOT NULL CHECK (length(trim(revoked_by_name)) > 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_doc_revocations_org_document
  ON document_authorization_revocations (organization_id, document_id);

CREATE INDEX IF NOT EXISTS idx_doc_revocations_org_patient
  ON document_authorization_revocations (organization_id, patient_id);

-- 4. Trigger de imutabilidade para documentos finalizados (permite apenas carimbo revoked_at)
CREATE OR REPLACE FUNCTION prevent_finalized_clinical_document_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'finalized' THEN
      RAISE EXCEPTION 'Documentos finalizados são imutáveis e não podem ser excluídos.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'finalized' THEN
    IF NEW.title IS DISTINCT FROM OLD.title
      OR NEW.content IS DISTINCT FROM OLD.content
      OR NEW.body_html IS DISTINCT FROM OLD.body_html
      OR NEW.rendered_html_snapshot IS DISTINCT FROM OLD.rendered_html_snapshot
      OR NEW.rendered_plain_text_snapshot IS DISTINCT FROM OLD.rendered_plain_text_snapshot
      OR NEW.service_agreement_json IS DISTINCT FROM OLD.service_agreement_json
      OR NEW.consent_sections_json IS DISTINCT FROM OLD.consent_sections_json
      OR NEW.status IS DISTINCT FROM OLD.status
    THEN
      RAISE EXCEPTION 'Documentos finalizados são imutáveis. Crie um aditivo ou nova versão vinculada.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_finalized_clinical_document_mutation ON clinical_documents;
CREATE TRIGGER trg_prevent_finalized_clinical_document_mutation
  BEFORE UPDATE OR DELETE ON clinical_documents
  FOR EACH ROW
  EXECUTE FUNCTION prevent_finalized_clinical_document_mutation();

-- 5. Isolamento Multi-Tenant com ENABLE + FORCE ROW LEVEL SECURITY
ALTER TABLE document_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_templates FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_document_templates_tenant ON document_templates;
CREATE POLICY p_document_templates_tenant ON document_templates
  USING (organization_id = app_current_organization_id())
  WITH CHECK (organization_id = app_current_organization_id());

ALTER TABLE document_authorization_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_authorization_revocations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_doc_revocations_tenant ON document_authorization_revocations;
CREATE POLICY p_doc_revocations_tenant ON document_authorization_revocations
  USING (organization_id = app_current_organization_id())
  WITH CHECK (organization_id = app_current_organization_id());

-- 6. Privilégios mínimos para healthtech_app (preserva histórico)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'healthtech_app') THEN
    GRANT SELECT, INSERT, UPDATE ON document_templates TO healthtech_app;
    REVOKE DELETE ON document_templates FROM healthtech_app;

    GRANT SELECT, INSERT ON document_authorization_revocations TO healthtech_app;
    REVOKE UPDATE, DELETE ON document_authorization_revocations FROM healthtech_app;
  END IF;
END $$;
