-- ============================================================================
-- Migration 009: Identidade, Usuários, Funcionários, Locais de Atendimento,
-- Sessões Opacas, Recuperação de Senha, MFA (contrato), RBAC e Auditoria
-- HealthTech — Pacote 016 (V0.9.1 – V0.9.6)
-- ============================================================================

-- 1. Evolução da tabela GLOBAL `users` (sem senhas em texto puro; sem exposição em API)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_normalized TEXT,
  ADD COLUMN IF NOT EXISTS auth_identifier TEXT,
  ADD COLUMN IF NOT EXISTS password_hash TEXT,
  ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS password_updated_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS mfa_method TEXT NULL;

UPDATE users
SET
  email_normalized = lower(trim(email)),
  auth_identifier = lower(trim(email))
WHERE email_normalized IS NULL OR auth_identifier IS NULL;

ALTER TABLE users
  ALTER COLUMN email_normalized SET NOT NULL,
  ALTER COLUMN auth_identifier SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_account_status'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT chk_users_account_status
      CHECK (account_status IN ('pending_invite', 'active', 'suspended', 'inactive', 'pending_verification'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_mfa_method'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT chk_users_mfa_method
      CHECK (mfa_method IS NULL OR mfa_method IN ('totp'));
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_normalized ON users (email_normalized);
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_auth_identifier ON users (auth_identifier);

-- 2. Funcionários (separados de User e de Professional de saúde)
CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NULL,
  user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  job_title TEXT NOT NULL CHECK (length(trim(job_title)) > 0),
  department TEXT NOT NULL DEFAULT 'administrativo',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

-- 3. Locais de atendimento (consultório próprio, sala alugada, hospital parceiro, etc.)
CREATE TABLE IF NOT EXISTS service_locations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  location_type TEXT NOT NULL CHECK (
    location_type IN (
      'consultorio_proprio',
      'sala_alugada',
      'bloco_cirurgico',
      'hospital_parceiro',
      'unidade_externa'
    )
  ),
  address TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

-- 4. Papéis customizados por organização (baseados no catálogo canônico, sem escalonamento)
CREATE TABLE IF NOT EXISTS custom_roles (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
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
      'auditor',
      'platform_tech_admin'
    )
  ),
  permissions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, name),
  UNIQUE (organization_id, id)
);

-- 5. Evolução de `user_organization_memberships` para os 9 perfis canônicos + status de vínculo separado
ALTER TABLE user_organization_memberships
  ADD COLUMN IF NOT EXISTS membership_status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS custom_role_id UUID NULL,
  ADD COLUMN IF NOT EXISTS professional_id UUID NULL,
  ADD COLUMN IF NOT EXISTS employee_id UUID NULL,
  ADD COLUMN IF NOT EXISTS has_clinical_care_link BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS clinic_scope_ids JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE user_organization_memberships
  DROP CONSTRAINT IF EXISTS user_organization_memberships_role_check;

ALTER TABLE user_organization_memberships
  ADD CONSTRAINT user_organization_memberships_role_check CHECK (
    role IN (
      'org_admin',
      'manager',
      'health_professional',
      'receptionist',
      'financial',
      'commercial',
      'inventory_manager',
      'auditor',
      'platform_tech_admin',
      -- Compatibilidade legada Pacote 015
      'org_owner',
      'clinic_admin',
      'practitioner',
      'reception',
      'finance',
      'demo_practitioner',
      'demo_admin'
    )
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_memberships_status'
  ) THEN
    ALTER TABLE user_organization_memberships
      ADD CONSTRAINT chk_memberships_status
      CHECK (membership_status IN ('pending_invite', 'active', 'suspended', 'inactive'));
  END IF;
END
$$;

-- 6. Sessões opacas revogáveis controladas pelo servidor (armazena apenas HASH SHA-256 do token)
CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  active_organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  session_token_hash TEXT NOT NULL UNIQUE CHECK (length(session_token_hash) = 64),
  csrf_token_hash TEXT NOT NULL CHECK (length(csrf_token_hash) = 64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  idle_expires_at TIMESTAMPTZ NOT NULL,
  absolute_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  revoked_reason TEXT NULL,
  rotated_from_session_id UUID NULL REFERENCES auth_sessions(id) ON DELETE RESTRICT,
  user_agent TEXT NULL,
  ip_address TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_active
  ON auth_sessions (user_id, revoked_at, absolute_expires_at DESC);

-- 7. Tokens aleatórios de uso único para recuperação de senha (armazena apenas HASH SHA-256)
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  requested_ip TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_active
  ON password_reset_tokens (user_id, used_at, expires_at DESC);

-- 8. Contrato estrutural para MFA TOTP e códigos de recuperação de uso único (preparação futura)
CREATE TABLE IF NOT EXISTS mfa_enrollments (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  method TEXT NOT NULL CHECK (method IN ('totp')),
  encrypted_secret_ref TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_verification' CHECK (status IN ('pending_verification', 'active', 'disabled')),
  verified_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  code_hash TEXT NOT NULL CHECK (length(code_hash) = 64),
  used_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, code_hash)
);

-- 9. Trilha de Auditoria de Segurança (append-only; sem senhas, tokens ou conteúdo clínico integral)
CREATE TABLE IF NOT EXISTS security_audit_events (
  id UUID PRIMARY KEY,
  organization_id UUID NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  category TEXT NOT NULL CHECK (
    category IN (
      'authentication',
      'session',
      'authorization',
      'tenancy',
      'identity',
      'clinical',
      'financial',
      'inventory',
      'export',
      'administration'
    )
  ),
  operation TEXT NOT NULL CHECK (length(trim(operation)) > 0),
  resource_type TEXT NOT NULL CHECK (length(trim(resource_type)) > 0),
  resource_id TEXT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('allowed', 'denied', 'error')),
  correlation_id TEXT NOT NULL,
  reason_code TEXT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_security_audit_events_append_only ON security_audit_events;
CREATE TRIGGER trg_security_audit_events_append_only
  BEFORE UPDATE OR DELETE ON security_audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE INDEX IF NOT EXISTS idx_security_audit_events_org_time
  ON security_audit_events (organization_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_events_user_time
  ON security_audit_events (user_id, occurred_at DESC);
