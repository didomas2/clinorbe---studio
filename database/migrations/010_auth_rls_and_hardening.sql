-- ============================================================================
-- Migration 010: Row-Level Security (ENABLE + FORCE) e Privilégios Mínimos
-- para Tabelas do Pacote 016
-- HealthTech — Pacote 016 (V0.9.5 – V0.9.6)
-- ============================================================================

-- 1. FORCE RLS nas novas tabelas tenant-scoped
DO $$
DECLARE
  tbl TEXT;
  new_tenant_tables TEXT[] := ARRAY[
    'employees',
    'service_locations',
    'custom_roles'
  ];
BEGIN
  FOREACH tbl IN ARRAY new_tenant_tables
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS rls_tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY rls_tenant_isolation ON %I USING (organization_id = app_current_organization_id()) WITH CHECK (organization_id = app_current_organization_id())',
      tbl
    );
  END LOOP;
END
$$;

-- 2. RLS em `security_audit_events`: eventos vinculados a uma organização só são visíveis
--    no contexto daquela organização; eventos globais pré-login (organization_id IS NULL)
--    podem ser inseridos pelo servidor, mas nunca lidos por consultas de tenant comum.
ALTER TABLE security_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE security_audit_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_security_audit_select ON security_audit_events;
CREATE POLICY rls_security_audit_select ON security_audit_events
  FOR SELECT
  USING (organization_id IS NOT NULL AND organization_id = app_current_organization_id());

DROP POLICY IF EXISTS rls_security_audit_insert ON security_audit_events;
CREATE POLICY rls_security_audit_insert ON security_audit_events
  FOR INSERT
  WITH CHECK (organization_id IS NULL OR organization_id = app_current_organization_id());

-- 3. Privilégios mínimos para `healthtech_app` (NUNCA SUPERUSER / NUNCA BYPASSRLS)
GRANT SELECT, INSERT, UPDATE ON employees, service_locations, custom_roles, auth_sessions, password_reset_tokens, mfa_enrollments, mfa_recovery_codes TO healthtech_app;
GRANT SELECT, INSERT ON security_audit_events TO healthtech_app;

-- Garante imutabilidade append-only da trilha de auditoria no nível de privilégio SQL
REVOKE UPDATE, DELETE ON security_audit_events FROM healthtech_app;

-- Bloqueia exclusão física de usuários, vínculos, sessões e tokens (revogação ocorre via timestamp)
REVOKE DELETE ON users, user_organization_memberships, auth_sessions, password_reset_tokens, employees, service_locations, custom_roles FROM healthtech_app;
