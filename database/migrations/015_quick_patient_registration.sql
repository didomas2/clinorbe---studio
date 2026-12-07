-- ============================================================================
-- Migration 015: Cadastro Rápido de Pacientes e Completude Cadastral
-- Clinorbe — HT-DEV-CZ-I003 (V0.12.12)
-- Requisitos: CZ-010, CZ-011
-- NOTA: Esta migração é preparada para aplicação controlada posterior;
-- não executar automaticamente contra ambientes remotos.
-- ============================================================================

-- 1. Permite data de nascimento ausente (NULL) no cadastro rápido,
--    preservando integridade civil quando informada (sem datas futuras ou inválidas).
ALTER TABLE patients
  ALTER COLUMN birth_date DROP NOT NULL;

DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  FOR constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    INNER JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'patients'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%birth_date%'
  LOOP
    EXECUTE format('ALTER TABLE patients DROP CONSTRAINT IF EXISTS %I', constraint_name);
  END LOOP;
END
$$;

ALTER TABLE patients
  ADD CONSTRAINT patients_birth_date_check
  CHECK (
    birth_date IS NULL
    OR (birth_date <= CURRENT_DATE AND birth_date >= DATE '1900-01-01')
  );

-- 2. Campos opcionais do cadastro rápido e status de completude separado de status ativo/inativo.
ALTER TABLE patients
  ADD COLUMN IF NOT EXISTS contact_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS acquisition_channel_id UUID NULL,
  ADD COLUMN IF NOT EXISTS registration_completeness TEXT NOT NULL DEFAULT 'complete';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'patients_registration_completeness_check'
  ) THEN
    ALTER TABLE patients
      ADD CONSTRAINT patients_registration_completeness_check
      CHECK (registration_completeness IN ('complete', 'incomplete'));
  END IF;
END
$$;

-- 3. Vínculo tenant-safe com canais de aquisição do CRM (quando tabela existir).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'crm_acquisition_channels'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'patients_org_acquisition_channel_fk'
  ) THEN
    ALTER TABLE patients
      ADD CONSTRAINT patients_org_acquisition_channel_fk
      FOREIGN KEY (organization_id, acquisition_channel_id)
      REFERENCES crm_acquisition_channels (organization_id, id)
      ON DELETE SET NULL;
  END IF;
END
$$;

-- 4. Backfill conservador de completude cadastral sem alterar status active/inactive.
UPDATE patients
SET registration_completeness = CASE
  WHEN birth_date IS NULL THEN 'incomplete'
  ELSE 'complete'
END
WHERE registration_completeness IS DISTINCT FROM (
  CASE
    WHEN birth_date IS NULL THEN 'incomplete'
    ELSE 'complete'
  END
);

-- 5. Índice para filtragem de cadastros incompletos por organização.
CREATE INDEX IF NOT EXISTS idx_patients_org_completeness
  ON patients (organization_id, registration_completeness);
