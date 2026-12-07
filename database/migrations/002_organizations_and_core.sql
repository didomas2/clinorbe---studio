-- ============================================================================
-- Migration 002: Organizações, Usuários, Vínculos, Clínicas, Profissionais e
-- Estruturas de Atendimento + Tabelas de Auditoria/Idempotência/Mapeamento
-- HealthTech — Pacote 015 (V0.8.1)
-- ============================================================================

-- Tabela raiz de tenants (organizações proprietárias dos dados)
CREATE TABLE IF NOT EXISTS organizations (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  slug TEXT NOT NULL UNIQUE CHECK (length(trim(slug)) > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'archived')),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE organizations IS 'TENANT ROOT: organização proprietária lógica dos dados.';

-- Usuários autenticáveis (GLOBAL: um usuário pode ter vínculos autorizados em múltiplas organizações)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  email TEXT NOT NULL UNIQUE CHECK (position('@' IN email) > 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE users IS 'GLOBAL: identidade de usuário desacoplada da organização proprietária.';

-- Vínculo explícito Usuário <-> Organização (base para RBAC do Pacote 016)
CREATE TABLE IF NOT EXISTS user_organization_memberships (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('org_owner', 'clinic_admin', 'practitioner', 'reception', 'finance', 'demo_practitioner', 'demo_admin')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id),
  UNIQUE (organization_id, id)
);

-- Estabelecimentos / Unidades físicas pertencentes a uma organização
CREATE TABLE IF NOT EXISTS clinics (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  trade_name TEXT NOT NULL CHECK (length(trim(trade_name)) > 0),
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  business_hours TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'America/Maceio',
  locale TEXT NOT NULL DEFAULT 'pt-BR',
  currency TEXT NOT NULL DEFAULT 'BRL',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

-- Profissionais de saúde (separados da identidade User)
CREATE TABLE IF NOT EXISTS professionals (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  category TEXT NOT NULL CHECK (length(trim(category)) > 0),
  specialty TEXT NOT NULL CHECK (length(trim(specialty)) > 0),
  council TEXT NOT NULL DEFAULT '',
  registration_number TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

-- Vínculos explícitos Profissional <-> Unidades / Estabelecimentos
CREATE TABLE IF NOT EXISTS professional_clinic_links (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL,
  clinic_id UUID NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, professional_id, clinic_id),
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

-- Estruturas de atendimento / perfis econômicos (clínica própria, consultório alugado, hospital, terceiros)
CREATE TABLE IF NOT EXISTS care_structure_profiles (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NULL,
  professional_id UUID NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  structure_type TEXT NOT NULL CHECK (
    structure_type IN (
      'clinica_propria',
      'consultorio_alugado',
      'clinica_terceiros',
      'hospital',
      'autonomo_multi_local'
    )
  ),
  billing_model TEXT NOT NULL DEFAULT 'direct',
  hourly_rent_cents BIGINT NULL CHECK (hourly_rent_cents IS NULL OR hourly_rent_cents >= 0),
  commission_percent_bp INTEGER NULL CHECK (commission_percent_bp IS NULL OR commission_percent_bp BETWEEN 0 AND 10000),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

-- Mapeamento determinístico de IDs legados (ex.: org-demo-01 -> UUID v5)
CREATE TABLE IF NOT EXISTS legacy_id_mappings (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  entity_type TEXT NOT NULL,
  legacy_id TEXT NOT NULL,
  mapped_uuid UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, entity_type, legacy_id),
  UNIQUE (organization_id, entity_type, mapped_uuid)
);

-- Chaves de idempotência para operações sensíveis (recebimento, pagamento, compra, consumo, conversão)
CREATE TABLE IF NOT EXISTS idempotency_keys (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  operation_kind TEXT NOT NULL,
  idempotency_key TEXT NOT NULL CHECK (length(trim(idempotency_key)) > 0),
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed', 'failed')),
  response_payload JSONB NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  PRIMARY KEY (organization_id, operation_kind, idempotency_key)
);

-- Trilha estrutural de eventos de auditoria (append-only; políticas completas no Pacote 016)
CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NULL,
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  action TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'api_v1',
  before_version BIGINT NULL,
  after_version BIGINT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_audit_events_append_only ON audit_events;
CREATE TRIGGER trg_audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();
