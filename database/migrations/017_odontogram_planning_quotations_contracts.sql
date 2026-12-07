-- ============================================================================
-- Clinorbe — Migration 017 (Local / Idempotente)
-- HT-DEV-CZ-I006 + HT-DEV-CZ-I007 (v0.12.16 – v0.12.17)
-- Extensão retrocompatível para:
--   - Odontograma (anatomical_region, is_historical)
--   - Planos de tratamento (alternativas terapêuticas, fases, dependências)
--   - Orçamentos (versionamento, negociação, aceite parcial, responsáveis distintos)
-- NOTA: Somente artefato SQL local para sincronização futura do backend.
-- ============================================================================

CREATE TABLE IF NOT EXISTS quotation_negotiation_events (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  clinic_id UUID NOT NULL,
  budget_id UUID NOT NULL,
  budget_family_id UUID NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1,
  actor_name TEXT NOT NULL,
  summary TEXT NOT NULL,
  discount_delta_cents BIGINT,
  installment_count INTEGER,
  notes TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quotation_negotiation_org_budget
  ON quotation_negotiation_events (organization_id, budget_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS treatment_plan_alternatives (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  clinic_id UUID NOT NULL,
  treatment_plan_id UUID NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'proposta',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tp_alternatives_org_plan
  ON treatment_plan_alternatives (organization_id, treatment_plan_id);
