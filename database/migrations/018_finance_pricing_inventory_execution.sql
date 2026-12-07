-- Clinorbe — Migration 018 (HT-DEV-CZ-I008 + I009: v0.12.18 -> v0.12.19)
-- Artefato SQL local idempotente para precificação (risco de inadimplência e preço de trabalho),
-- execução de procedimentos com rastreabilidade de lote/parceiro e retiradas externas (maleta).
-- NÃO executar contra bancos externos no ambiente demonstrativo.

CREATE TABLE IF NOT EXISTS procedure_executions (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  clinic_id UUID NOT NULL,
  execution_key TEXT NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  procedure_id UUID NOT NULL,
  procedure_name_snapshot TEXT NOT NULL,
  technical_sheet_id UUID NULL,
  appointment_id UUID NULL,
  treatment_plan_id UUID NULL,
  treatment_plan_stage_id UUID NULL,
  service_location_id UUID NULL,
  executed_at DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('em_andamento', 'concluido', 'cancelado')),
  production_reference_cents BIGINT NULL,
  estimated_materials_cost_cents BIGINT NULL,
  confirmed_own_materials_cost_cents BIGINT NULL,
  consumption_confirmed_at TIMESTAMPTZ NULL,
  consumption_movement_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  partner_provided_materials_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  unused_estimated_items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_procedure_executions_org_key UNIQUE (organization_id, execution_key)
);

CREATE INDEX IF NOT EXISTS idx_procedure_executions_org_patient
  ON procedure_executions (organization_id, patient_id, executed_at DESC);

CREATE INDEX IF NOT EXISTS idx_procedure_executions_org_procedure
  ON procedure_executions (organization_id, procedure_id, executed_at DESC);

CREATE TABLE IF NOT EXISTS external_material_withdrawals (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  organization_id UUID NOT NULL,
  clinic_id UUID NULL,
  source_location_id UUID NOT NULL,
  external_location_id UUID NOT NULL,
  service_location_name_snapshot TEXT NULL,
  professional_id UUID NOT NULL,
  professional_name_snapshot TEXT NOT NULL,
  patient_id UUID NULL,
  appointment_id UUID NULL,
  procedure_id UUID NULL,
  surgical_case_id UUID NULL,
  withdrawal_date DATE NOT NULL,
  expected_return_date DATE NULL,
  status TEXT NOT NULL CHECK (status IN ('retirado', 'parcialmente_conciliado', 'conciliado', 'cancelado')),
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  reconciled_at TIMESTAMPTZ NULL,
  justification TEXT NOT NULL,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_external_withdrawal_distinct_locations CHECK (source_location_id <> external_location_id),
  CONSTRAINT uq_external_withdrawals_org_code UNIQUE (organization_id, code)
);

CREATE INDEX IF NOT EXISTS idx_external_withdrawals_org_status
  ON external_material_withdrawals (organization_id, status, withdrawal_date DESC);

CREATE INDEX IF NOT EXISTS idx_external_withdrawals_org_professional
  ON external_material_withdrawals (organization_id, professional_id);
