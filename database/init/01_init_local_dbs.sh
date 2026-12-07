#!/bin/sh
set -eu

# ============================================================================
# HealthTech — Inicialização Reproduzível dos Bancos Locais (HT-TEC-005)
# Executado automaticamente pelo PostgreSQL Docker Compose na criação do volume.
# Cria:
#   1. Banco `healthtech_test` isolado do banco de desenvolvimento (`healthtech_dev`).
#   2. Role de aplicação `healthtech_app` SEM SUPERUSER e SEM BYPASSRLS
#      (garantindo aplicação efetiva de Row-Level Security nos dois bancos).
# ============================================================================

APP_ROLE_PASSWORD="${POSTGRES_APP_PASSWORD:-change_me_app_local_only}"
DEV_DB="${POSTGRES_DB:-healthtech_dev}"
TEST_DB="${POSTGRES_TEST_DB:-healthtech_test}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$DEV_DB" <<-EOSQL
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'healthtech_app') THEN
      EXECUTE format(
        'CREATE ROLE healthtech_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
        '${APP_ROLE_PASSWORD}'
      );
    ELSE
      EXECUTE format(
        'ALTER ROLE healthtech_app WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
        '${APP_ROLE_PASSWORD}'
      );
    END IF;
  END
  \$\$;

  GRANT CONNECT ON DATABASE "${DEV_DB}" TO healthtech_app;
EOSQL

# Cria o banco dedicado de testes caso ainda não exista
DB_EXISTS=$(psql -tAc "SELECT 1 FROM pg_database WHERE datname = '${TEST_DB}'" --username "$POSTGRES_USER" --dbname "$DEV_DB")
if [ "$DB_EXISTS" != "1" ]; then
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$DEV_DB" -c "CREATE DATABASE \"${TEST_DB}\" OWNER \"${POSTGRES_USER}\";"
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$TEST_DB" <<-EOSQL
  GRANT CONNECT ON DATABASE "${TEST_DB}" TO healthtech_app;
  GRANT USAGE ON SCHEMA public TO healthtech_app;
EOSQL
