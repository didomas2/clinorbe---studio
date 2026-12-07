-- ============================================================================
-- CLINORBE — MIGRAÇÃO 022: PREFERÊNCIAS DE PAINEL EXECUTIVO (I014) E
-- TELECONSULTA BÁSICA (I015) — v0.12.28–v0.12.29
-- ============================================================================
-- Idempotente, preservando isolamento multi-tenant, RLS e integridade referencial.
-- NÃO executada em infraestrutura remota neste ambiente.

BEGIN;

-- 1. I015 — Modalidade de atendimento e metadados de teleconsulta básica (link HTTPS manual)
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS modality TEXT NOT NULL DEFAULT 'presencial',
  ADD COLUMN IF NOT EXISTS teleconsultation_json JSONB NULL;

-- Atualiza constraint de tipo de agendamento para incluir 'teleconsulta'
DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'appointments'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%pos_operatorio%';
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE appointments DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS chk_appointments_type_valid,
  ADD CONSTRAINT chk_appointments_type_valid CHECK (
    type IN (
      'consulta',
      'avaliacao',
      'retorno',
      'procedimento',
      'cirurgia',
      'pos_operatorio',
      'teleconsulta'
    )
  );

ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS chk_appointments_modality_valid,
  ADD CONSTRAINT chk_appointments_modality_valid CHECK (
    modality IN ('presencial', 'teleconsulta')
  );

-- Garante que qualquer teleconsulta registrada em teleconsultation_json possua URL HTTPS válida
ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS chk_appointments_teleconsultation_https,
  ADD CONSTRAINT chk_appointments_teleconsultation_https CHECK (
    teleconsultation_json IS NULL
    OR (
      jsonb_typeof(teleconsultation_json) = 'object'
      AND (
        status = 'cancelado'
        OR (
          teleconsultation_json ? 'meetingUrl'
          AND length(trim(COALESCE(teleconsultation_json->>'meetingUrl', ''))) <= 500
          AND (teleconsultation_json->>'meetingUrl') ~* '^https://[^[:space:]@]+\.[^[:space:]@]+'
        )
      )
    )
  );

CREATE INDEX IF NOT EXISTS idx_appointments_org_modality_date
  ON appointments (organization_id, modality, appointment_date DESC)
  WHERE modality = 'teleconsulta';

-- 2. I014 — Preferências de painel executivo isoladas por usuário e organização
ALTER TABLE user_workspace_preferences
  ADD COLUMN IF NOT EXISTS agenda_preferences_json JSONB NULL,
  ADD COLUMN IF NOT EXISTS dashboard_preferences_json JSONB NULL;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'user_workspace_preferences'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%agenda_default_view%';
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE user_workspace_preferences DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE user_workspace_preferences
  DROP CONSTRAINT IF EXISTS chk_user_workspace_pref_agenda_view,
  ADD CONSTRAINT chk_user_workspace_pref_agenda_view CHECK (
    agenda_default_view IN ('day', 'week', 'month')
  );

ALTER TABLE user_workspace_preferences
  DROP CONSTRAINT IF EXISTS chk_user_workspace_pref_dashboard_json,
  ADD CONSTRAINT chk_user_workspace_pref_dashboard_json CHECK (
    dashboard_preferences_json IS NULL
    OR jsonb_typeof(dashboard_preferences_json) = 'object'
  );

COMMIT;
