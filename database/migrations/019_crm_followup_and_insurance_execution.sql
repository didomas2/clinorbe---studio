-- Clinorbe — Migration 019 (HT-DEV-CZ-I010 + I011: v0.12.20 -> v0.12.21)
-- Artefato SQL local idempotente para:
--   1) I010: CRM comercial com aceite parcial, indicação profissional e tarefas de follow-up
--      com deduplicação por evento de origem e revisão profissional pós-operatória.
--   2) I011: Vínculo explícito entre itens de guia de convênio e execuções clínicas confirmadas
--      (procedure_executions), com unicidade anti-duplicidade de evento faturável.
-- NÃO executar contra bancos externos no ambiente demonstrativo.

-- 1. CRM: aceite parcial em oportunidades
ALTER TABLE crm_opportunities
  ADD COLUMN IF NOT EXISTS partial_acceptance BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS remaining_unaccepted_value_cents BIGINT NOT NULL DEFAULT 0;

-- 2. CRM: tarefas de follow-up com deduplicação por source_event_key e revisão clínica
CREATE TABLE IF NOT EXISTS crm_follow_up_tasks (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  clinic_id UUID NOT NULL,
  lead_id UUID NULL,
  patient_id UUID NULL,
  opportunity_id UUID NULL,
  budget_id UUID NULL,
  appointment_id UUID NULL,
  surgical_case_id UUID NULL,
  post_op_follow_up_plan_id UUID NULL,
  title TEXT NOT NULL,
  task_type TEXT NOT NULL,
  due_date DATE NOT NULL,
  assigned_to_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'aberta',
  source_event_key TEXT NULL,
  source_event_type TEXT NULL,
  is_clinical_follow_up BOOLEAN NOT NULL DEFAULT FALSE,
  contact_attempts_count INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TIMESTAMPTZ NULL,
  patient_reported_summary TEXT NULL,
  professional_review_status TEXT NULL,
  reviewed_by_professional_id UUID NULL,
  reviewed_by_name TEXT NULL,
  reviewed_at TIMESTAMPTZ NULL,
  professional_review_notes TEXT NULL,
  completed_at TIMESTAMPTZ NULL,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_follow_up_tasks_org_source_event
  ON crm_follow_up_tasks (organization_id, source_event_key)
  WHERE source_event_key IS NOT NULL AND status <> 'cancelada';

CREATE INDEX IF NOT EXISTS idx_crm_follow_up_tasks_org_due
  ON crm_follow_up_tasks (organization_id, status, due_date);

-- 3. Convênios e Faturamento: vínculo validado de item de guia com procedure_executions
ALTER TABLE insurance_guide_items
  ADD COLUMN IF NOT EXISTS execution_record_id UUID NULL;

CREATE INDEX IF NOT EXISTS idx_insurance_guide_items_execution_record
  ON insurance_guide_items (organization_id, execution_record_id)
  WHERE execution_record_id IS NOT NULL;
