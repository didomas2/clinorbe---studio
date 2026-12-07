-- ============================================================================
-- Clinorbe / HealthTech — Migration 021: Persistence, Backup Audit Governance
-- (I016) & Organization-Scoped Normalized CPF Uniqueness Preparation (I017)
-- Target versions: v0.12.26 (I016) & v0.12.27 (I017)
-- Local SQL migration artifact — idempotent, additive, non-destructive.
-- NEVER execute automatically against external databases without DBA review.
-- ============================================================================

-- 1. I016 — Append-only Backup / Restore / Import Audit Trail
CREATE TABLE IF NOT EXISTS backup_import_audit_logs (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  actor_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  operation_kind TEXT NOT NULL CHECK (
    operation_kind IN ('demo_backup_dry_run', 'demo_backup_import', 'backup_export', 'safety_rollback')
  ),
  schema_version TEXT NOT NULL,
  app_version TEXT NOT NULL DEFAULT '',
  payload_sha256 TEXT,
  dry_run BOOLEAN NOT NULL DEFAULT TRUE,
  committed BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL CHECK (status IN ('approved', 'rejected', 'rolled_back', 'failed')),
  summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  inconsistencies_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_backup_import_audit_org_created
  ON backup_import_audit_logs (organization_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_backup_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'BACKUP_AUDIT_IMMUTABLE: registros em backup_import_audit_logs são somente acréscimo (append-only).';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_backup_audit_mutation ON backup_import_audit_logs;
CREATE TRIGGER trg_prevent_backup_audit_mutation
  BEFORE UPDATE OR DELETE ON backup_import_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_backup_audit_mutation();

ALTER TABLE backup_import_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE backup_import_audit_logs FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'backup_import_audit_logs' AND policyname = 'rls_backup_import_audit_tenant'
  ) THEN
    CREATE POLICY rls_backup_import_audit_tenant ON backup_import_audit_logs
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::uuid)
      WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::uuid);
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'healthtech_app') THEN
    REVOKE UPDATE, DELETE ON TABLE backup_import_audit_logs FROM healthtech_app;
    GRANT SELECT, INSERT ON TABLE backup_import_audit_logs TO healthtech_app;
  END IF;
END $$;

-- 2. I017 (HT-UX-CZ-002) — Safe non-destructive normalized CPF uniqueness per organization.
--    Creates a helper index for fast duplicate lookup and conditionally creates the
--    partial unique index ONLY when no pre-existing legacy CPF conflicts exist,
--    preserving existing records without destructive deletes or silent merges.
CREATE INDEX IF NOT EXISTS idx_patients_org_cpf_digits
  ON patients (organization_id, regexp_replace(COALESCE(cpf, ''), '\D', '', 'g'))
  WHERE length(regexp_replace(COALESCE(cpf, ''), '\D', '', 'g')) = 11;

DO $$
DECLARE
  duplicate_cpf_groups INTEGER := 0;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'patients'
  ) THEN
    SELECT COUNT(*) INTO duplicate_cpf_groups
    FROM (
      SELECT organization_id, regexp_replace(COALESCE(cpf, ''), '\D', '', 'g') AS cpf_digits
      FROM patients
      WHERE length(regexp_replace(COALESCE(cpf, ''), '\D', '', 'g')) = 11
      GROUP BY organization_id, regexp_replace(COALESCE(cpf, ''), '\D', '', 'g')
      HAVING COUNT(*) > 1
    ) conflicts;

    IF duplicate_cpf_groups = 0 THEN
      CREATE UNIQUE INDEX IF NOT EXISTS idx_patients_org_cpf_digits_unique
        ON patients (organization_id, regexp_replace(COALESCE(cpf, ''), '\D', '', 'g'))
        WHERE length(regexp_replace(COALESCE(cpf, ''), '\D', '', 'g')) = 11;
    ELSE
      RAISE NOTICE 'HT-UX-CZ-002: % conflito(s) legado(s) de CPF detectado(s); índice único não aplicado automaticamente para preservar registros históricos.', duplicate_cpf_groups;
    END IF;
  END IF;
END $$;

-- 3. I016 — Covering indexes for persistence and audit query stability
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'procedure_executions') THEN
    CREATE INDEX IF NOT EXISTS idx_proc_exec_org_patient_status
      ON procedure_executions (organization_id, patient_id, status);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'external_material_withdrawals') THEN
    CREATE INDEX IF NOT EXISTS idx_ext_withdrawals_org_status
      ON external_material_withdrawals (organization_id, status, created_at DESC);
  END IF;
END $$;
