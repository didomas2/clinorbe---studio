-- ============================================================================
-- Migration 007: CRM, Captação Comercial, Campanhas, Preferências de Contato,
-- Metas Gerenciais, Alertas Administrativos e Preferências do Dashboard
-- HealthTech — Pacote 015 (V0.8.1)
-- ============================================================================

CREATE TABLE IF NOT EXISTS crm_acquisition_channels (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  category TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS crm_pipeline_stages (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  semantic_category TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS crm_leads (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  first_origin_channel_id UUID NULL,
  last_origin_channel_id UUID NULL,
  linked_patient_id UUID NULL,
  status TEXT NOT NULL DEFAULT 'novo',
  attribution_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, first_origin_channel_id) REFERENCES crm_acquisition_channels(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, last_origin_channel_id) REFERENCES crm_acquisition_channels(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, linked_patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS crm_opportunities (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  lead_id UUID NOT NULL,
  patient_id UUID NULL,
  stage_id UUID NOT NULL,
  budget_id UUID NULL,
  estimated_value_cents BIGINT NOT NULL DEFAULT 0 CHECK (estimated_value_cents >= 0),
  status TEXT NOT NULL DEFAULT 'aberta',
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, lead_id) REFERENCES crm_leads(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, stage_id) REFERENCES crm_pipeline_stages(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, budget_id) REFERENCES budgets(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS crm_campaigns (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  channel_id UUID NULL,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NULL CHECK (end_date IS NULL OR end_date >= start_date),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, channel_id) REFERENCES crm_acquisition_channels(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS crm_campaign_investments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  campaign_id UUID NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL CHECK (period_end >= period_start),
  invested_cents BIGINT NOT NULL CHECK (invested_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, campaign_id) REFERENCES crm_campaigns(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS crm_patient_contact_preferences (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  allow_promotional_messages BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, patient_id),
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS managerial_goals (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  metric_key TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('increase', 'decrease')),
  target_value NUMERIC(14,4) NOT NULL,
  unit TEXT NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL CHECK (period_end >= period_start),
  professional_id UUID NULL,
  structure_id UUID NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, structure_id) REFERENCES care_structure_profiles(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS analytics_alert_states (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  alert_key TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ NULL,
  read_by_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, alert_key)
);

CREATE TABLE IF NOT EXISTS dashboard_preferences (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  active_profile TEXT NOT NULL DEFAULT 'gestor',
  preferences_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS favorite_reports (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  report_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id, report_id)
);
