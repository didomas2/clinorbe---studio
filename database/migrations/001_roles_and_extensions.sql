-- ============================================================================
-- Migration 001: Extensions, Roles, Audit/Idempotency Infrastructure & Helpers
-- HealthTech — Pacote 015 (V0.8.1)
-- Classificação de tabelas nesta migration:
--   - schema_migrations: GLOBAL (infraestrutura de banco, sem organization_id)
--   - legacy_id_mappings: TENANT-SCOPED (organization_id + RLS)
--   - idempotency_keys: TENANT-SCOPED (organization_id + RLS)
--   - audit_events: TENANT-SCOPED (organization_id + RLS, append-only)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Role de aplicação com privilégios mínimos (nunca SUPERUSER, nunca BYPASSRLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'healthtech_app') THEN
    CREATE ROLE healthtech_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

-- Tabela global de controle de migrations aplicadas
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE schema_migrations IS 'GLOBAL: registro versionado das migrations SQL aplicadas.';

-- Função de leitura do tenant atual na transação (definido via set_config com is_local=true)
CREATE OR REPLACE FUNCTION app_current_organization_id()
RETURNS UUID
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_organization_id', true), '')::uuid;
$$;

-- Função de trigger para proteger tabelas append-only (ledgers e auditoria)
CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Operação % não permitida em tabela append-only (%). Utilize registro compensatório/retificação.', TG_OP, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

-- Função de trigger para proteger registros clínicos/cirúrgicos após finalização
CREATE OR REPLACE FUNCTION prevent_finalized_clinical_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'finalizado' THEN
      RAISE EXCEPTION 'Exclusão proibida para registro clínico finalizado em %.', TG_TABLE_NAME
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'finalizado' THEN
    RAISE EXCEPTION 'Sobrescrita proibida para registro clínico finalizado em %. Registre uma retificação vinculada.', TG_TABLE_NAME
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

-- Função de trigger para impedir edição silenciosa de orçamentos aceitos/convertidos/cancelados
CREATE OR REPLACE FUNCTION prevent_locked_budget_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Exclusão física de orçamentos é proibida. Utilize cancelamento controlado.'
      USING ERRCODE = '42501';
  END IF;

  -- Permite apenas transição de status controlado (ex.: aceito -> convertido vinculando converted_receivable_id)
  IF OLD.status IN ('convertido', 'cancelado') THEN
    RAISE EXCEPTION 'Orçamento em situação % não pode ser alterado.', OLD.status
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'aceito' AND NOT (
    NEW.status = 'convertido'
    AND NEW.converted_receivable_id IS NOT NULL
    AND NEW.total_cents = OLD.total_cents
    AND NEW.patient_id = OLD.patient_id
  ) THEN
    RAISE EXCEPTION 'Orçamento aceito não pode ser editado; somente conversão controlada em contas a receber é permitida.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;
