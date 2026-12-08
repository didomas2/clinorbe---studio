-- ============================================================================
-- CLINORBE — MIGRAÇÃO 024: PROTEÇÃO ATÔMICA CONTRA REPLAY DO CLOUDFLARE TURNSTILE
-- Pacote: HT-DEV-SEG-001 (v0.13.0) — Requisito: HT-REQ-SEG-001
-- ============================================================================
-- Regras de governança:
-- - Nunca altera nem reescreve migrações históricas (001 a 023).
-- - Idempotente (CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS).
-- - Armazena EXCLUSIVAMENTE o digest SHA-256 hexadecimal do token Turnstile
--   (nunca o token bruto, senha, e-mail, IP ou dados clínicos).
-- - Proteção atômica entre múltiplas instâncias via chave primária
--   (`INSERT ... ON CONFLICT (token_digest) DO NOTHING RETURNING token_digest`).
-- - Retenção delimitada por `expires_at` para limpeza periódica segura.
-- - NÃO executada em infraestrutura remota neste ambiente.
--
-- RISCOS CONHECIDOS DA MIGRAÇÃO:
-- - Cria apenas uma nova tabela técnica de segurança pré-autenticação, sem
--   locks em tabelas clínicas, financeiras ou de pacientes.
-- - Recomenda-se job periódico ou limpeza oportunista da aplicação para remover
--   linhas com `expires_at < NOW()` mantendo o índice compacto.
--
-- PROCEDIMENTO DE ROLLBACK (caso necessário reverter apenas esta migração):
--   BEGIN;
--   DROP INDEX IF EXISTS idx_turnstile_consumed_tokens_expires_at;
--   DROP TABLE IF EXISTS turnstile_consumed_tokens;
--   COMMIT;
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS turnstile_consumed_tokens (
  token_digest TEXT PRIMARY KEY,
  action TEXT NOT NULL CHECK (
    action IN ('login', 'password_reset_request', 'password_reset_confirm')
  ),
  reserved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT chk_turnstile_token_digest_sha256 CHECK (
    token_digest ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT chk_turnstile_expires_after_reserved CHECK (
    expires_at > reserved_at
  )
);

CREATE INDEX IF NOT EXISTS idx_turnstile_consumed_tokens_expires_at
  ON turnstile_consumed_tokens (expires_at);

-- Privilégios mínimos para `healthtech_app`:
-- SELECT/INSERT para reserva atômica (`ON CONFLICT DO NOTHING`) e DELETE apenas
-- para expiração de registros vencidos (`WHERE expires_at < $1`).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'healthtech_app') THEN
    GRANT SELECT, INSERT, DELETE ON turnstile_consumed_tokens TO healthtech_app;
    REVOKE UPDATE ON turnstile_consumed_tokens FROM healthtech_app;
  END IF;
END
$$;

COMMIT;
