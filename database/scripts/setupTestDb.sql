-- ============================================================================
-- HealthTech — Provisionamento Manual do Banco de Testes Local (HT-TEC-005)
-- Utilize este script em instalações locais do PostgreSQL sem Docker Compose.
-- Execute conectado como superusuário local (ex.: `psql -U postgres -f database/scripts/setupTestDb.sql`).
-- Substitua as senhas locais antes de executar. NUNCA use em produção.
-- ============================================================================

-- 1. Role proprietária para migrations/seeds locais
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'healthtech_owner') THEN
    CREATE ROLE healthtech_owner LOGIN PASSWORD 'DEFINA_SENHA_OWNER_LOCAL' CREATEDB NOSUPERUSER;
  END IF;
END
$$;

-- 2. Role de aplicação com privilégio mínimo (OBRIGATÓRIO: NOSUPERUSER e NOBYPASSRLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'healthtech_app') THEN
    CREATE ROLE healthtech_app LOGIN PASSWORD 'DEFINA_SENHA_APP_LOCAL'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  ELSE
    ALTER ROLE healthtech_app WITH LOGIN
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

-- 3. Bancos separados: desenvolvimento (`healthtech_dev`) e testes (`healthtech_test`)
-- Caso algum banco já exista, ignore o erro de criação ou execute os comandos individualmente.
CREATE DATABASE healthtech_dev OWNER healthtech_owner;
CREATE DATABASE healthtech_test OWNER healthtech_owner;

GRANT CONNECT ON DATABASE healthtech_dev TO healthtech_app;
GRANT CONNECT ON DATABASE healthtech_test TO healthtech_app;

-- 4. Verificação obrigatória de privilégios mínimos da role `healthtech_app`:
-- Ambos `rolsuper` e `rolbypassrls` DEVEM retornar `f` (false).
SELECT rolname, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
FROM pg_roles
WHERE rolname IN ('healthtech_owner', 'healthtech_app');
