-- ============================================================================
-- Clinorbe / HealthTech — Migration 020: Clinical Documents Consolidation (I012)
-- & Teams, Permissions and Organizational Governance (I013)
-- Target versions: v0.12.22 (I012) & v0.12.23 (I013)
-- Local SQL migration artifact — idempotent, additive, non-destructive.
-- NEVER execute automatically against external databases without DBA review.
-- ============================================================================

-- 1. I012 — Clinical Documents: linked clinical note, service location, issuance
--    timestamp, professional identification snapshot, and explicit canceled status
--    preserving original immutable content.
ALTER TABLE IF EXISTS clinical_documents
  ADD COLUMN IF NOT EXISTS clinical_note_id UUID REFERENCES clinical_notes(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS service_location_id UUID,
  ADD COLUMN IF NOT EXISTS issued_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS author_professional_id UUID REFERENCES professionals(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS author_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS professional_identification_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS canceled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS canceled_by_name TEXT,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS previous_status_before_cancel TEXT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'clinical_documents'
  ) THEN
    -- Update status constraint idempotently to distinguish draft, finalized, and canceled
    ALTER TABLE clinical_documents DROP CONSTRAINT IF EXISTS clinical_documents_status_check;
    ALTER TABLE clinical_documents
      ADD CONSTRAINT clinical_documents_status_check
      CHECK (status IN ('draft', 'finalized', 'canceled'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_clinical_documents_org_status
  ON clinical_documents (organization_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_clinical_documents_clinical_note
  ON clinical_documents (organization_id, clinical_note_id)
  WHERE clinical_note_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_clinical_documents_service_location
  ON clinical_documents (organization_id, service_location_id)
  WHERE service_location_id IS NOT NULL;

-- 2. I013 — Configurable Role Profiles per Organization
--    Supports owner, administrator, healthcare_professional, receptionist,
--    assistant, financial_operator, and organization-scoped custom templates
--    mapped deterministically onto canonical RBAC permission codes.
CREATE TABLE IF NOT EXISTS organization_role_profiles (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  profile_code TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  base_role_code TEXT NOT NULL CHECK (
    base_role_code IN (
      'org_admin',
      'manager',
      'health_professional',
      'receptionist',
      'financial',
      'commercial',
      'inventory_manager',
      'auditor'
    )
  ),
  allows_clinical_care_link BOOLEAN NOT NULL DEFAULT FALSE,
  permissions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, profile_code)
);

CREATE INDEX IF NOT EXISTS idx_org_role_profiles_org_active
  ON organization_role_profiles (organization_id, active);

-- 3. I013 — Multi-Location Professional Authorization Mapping
--    Distinguishes owned clinics (unidade_propria) from external partner clinics
--    (local_externo) while enforcing strict tenant record isolation.
CREATE TABLE IF NOT EXISTS professional_service_locations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE RESTRICT,
  service_location_id UUID NOT NULL,
  location_ownership TEXT NOT NULL CHECK (location_ownership IN ('unidade_propria', 'local_externo')),
  isolate_records_from_external_owner BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  authorized_from DATE NOT NULL DEFAULT CURRENT_DATE,
  authorized_until DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, professional_id, service_location_id)
);

CREATE INDEX IF NOT EXISTS idx_prof_service_locations_org_prof
  ON professional_service_locations (organization_id, professional_id, active);

-- 4. I013 — Database-level safeguard: prevent removing or deactivating the last
--    active organization administrator on organization_memberships.
CREATE OR REPLACE FUNCTION prevent_removing_last_active_org_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  remaining_admins INTEGER;
BEGIN
  IF OLD.role_code = 'org_admin' AND OLD.membership_status = 'active' THEN
    IF TG_OP = 'DELETE'
       OR NEW.role_code <> 'org_admin'
       OR NEW.membership_status <> 'active' THEN
      SELECT COUNT(*) INTO remaining_admins
      FROM organization_memberships
      WHERE organization_id = OLD.organization_id
        AND role_code = 'org_admin'
        AND membership_status = 'active'
        AND id <> OLD.id;

      IF remaining_admins < 1 THEN
        RAISE EXCEPTION 'LAST_ORG_ADMIN_PROTECTED: cannot remove, demote, or deactivate the last active organization administrator.';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'organization_memberships'
  ) THEN
    DROP TRIGGER IF EXISTS trg_prevent_removing_last_active_org_admin ON organization_memberships;
    CREATE TRIGGER trg_prevent_removing_last_active_org_admin
      BEFORE UPDATE OR DELETE ON organization_memberships
      FOR EACH ROW
      EXECUTE FUNCTION prevent_removing_last_active_org_admin();
  END IF;
END $$;

-- 5. Enable Row-Level Security (RLS) on newly introduced tenant tables
ALTER TABLE organization_role_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE professional_service_locations ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'organization_role_profiles' AND policyname = 'rls_org_role_profiles_tenant'
  ) THEN
    CREATE POLICY rls_org_role_profiles_tenant ON organization_role_profiles
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::uuid)
      WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::uuid);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'professional_service_locations' AND policyname = 'rls_prof_service_locations_tenant'
  ) THEN
    CREATE POLICY rls_prof_service_locations_tenant ON professional_service_locations
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::uuid)
      WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', TRUE), '')::uuid);
  END IF;
END $$;
