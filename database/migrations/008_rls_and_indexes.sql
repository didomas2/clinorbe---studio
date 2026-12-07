-- ============================================================================
-- Migration 008: Row-Level Security (ENABLE + FORCE RLS), Índices Operacionais
-- e Privilégios Mínimos para healthtech_app
-- HealthTech — Pacote 015 (V0.8.1)
-- ============================================================================

-- 1. Row-Level Security em `organizations` (somente a organização ativa na sessão)
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_organizations_isolation ON organizations;
CREATE POLICY rls_organizations_isolation ON organizations
  USING (id = app_current_organization_id())
  WITH CHECK (id = app_current_organization_id());

-- 2. Row-Level Security obrigatório (ENABLE + FORCE) em TODAS as tabelas tenant-scoped
DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'user_organization_memberships',
    'clinics',
    'professionals',
    'professional_clinic_links',
    'care_structure_profiles',
    'legacy_id_mappings',
    'idempotency_keys',
    'audit_events',
    'patients',
    'patient_guardians',
    'patient_guardian_history',
    'professional_availabilities',
    'schedule_blocks',
    'procedures',
    'treatment_plans',
    'treatment_plan_stages',
    'appointments',
    'waitlist_entries',
    'medical_histories',
    'clinical_templates',
    'clinical_notes',
    'clinical_note_amendments',
    'clinical_form_records',
    'patient_clinical_alerts',
    'odontogram_records',
    'vital_signs_records',
    'clinical_documents',
    'clinical_attachments',
    'financial_accounts',
    'financial_categories',
    'cost_centers',
    'payment_methods',
    'suppliers',
    'budgets',
    'receivable_titles',
    'receivable_installments',
    'receipt_records',
    'payable_titles',
    'payment_records',
    'financial_movements',
    'account_transfers',
    'financial_reversals',
    'card_settlements',
    'commission_rules',
    'commission_entries',
    'professional_payouts',
    'pricing_cost_items',
    'pricing_materials',
    'procedure_technical_sheets',
    'pricing_calculation_snapshots',
    'surgical_protocol_templates',
    'surgical_cases',
    'surgical_operative_records',
    'post_op_evolutions',
    'post_op_complications',
    'inventory_products',
    'inventory_locations',
    'inventory_lots',
    'inventory_stock_balances',
    'inventory_movements',
    'inventory_reservations',
    'purchase_orders',
    'purchase_receipts',
    'crm_acquisition_channels',
    'crm_pipeline_stages',
    'crm_leads',
    'crm_opportunities',
    'crm_campaigns',
    'crm_campaign_investments',
    'crm_patient_contact_preferences',
    'managerial_goals',
    'analytics_alert_states',
    'dashboard_preferences',
    'favorite_reports'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables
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

-- 3. Índices operacionais direcionados a consultas reais (Seção 20)
-- Pacientes: listagem paginada por status/nome e busca por código/telefone
CREATE INDEX IF NOT EXISTS idx_patients_org_status_name
  ON patients (organization_id, status, full_name);
CREATE INDEX IF NOT EXISTS idx_patients_org_created
  ON patients (organization_id, created_at DESC, id);

-- Agenda: consulta por profissional/data (detecção de conflitos e visualização diária/semanal)
CREATE INDEX IF NOT EXISTS idx_appointments_org_prof_date
  ON appointments (organization_id, professional_id, appointment_date, start_time)
  WHERE status <> 'cancelado';
CREATE INDEX IF NOT EXISTS idx_appointments_org_patient_date
  ON appointments (organization_id, patient_id, appointment_date DESC);

-- Prontuário: histórico cronológico por paciente
CREATE INDEX IF NOT EXISTS idx_clinical_notes_org_patient_recorded
  ON clinical_notes (organization_id, patient_id, recorded_at DESC);

-- Financeiro: vencimentos, extrato por conta/data e status
CREATE INDEX IF NOT EXISTS idx_receivable_installments_org_due_status
  ON receivable_installments (organization_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_payable_titles_org_due_status
  ON payable_titles (organization_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_financial_movements_org_account_date
  ON financial_movements (organization_id, account_id, movement_date DESC);

-- Estoque: FEFO (validade), saldos por produto/local e ledger
CREATE INDEX IF NOT EXISTS idx_inventory_lots_org_product_exp
  ON inventory_lots (organization_id, product_id, expiration_date ASC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_org_product_created
  ON inventory_movements (organization_id, product_id, created_at DESC);

-- CRM: leads por origem e oportunidades por estágio
CREATE INDEX IF NOT EXISTS idx_crm_leads_org_origin_created
  ON crm_leads (organization_id, first_origin_channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_org_stage_status
  ON crm_opportunities (organization_id, stage_id, status);

-- Auditoria: consulta cronológica por organização e entidade
CREATE INDEX IF NOT EXISTS idx_audit_events_org_entity
  ON audit_events (organization_id, entity_type, entity_id, occurred_at DESC);

-- 4. Privilégios mínimos para a role de aplicação `healthtech_app`
GRANT USAGE ON SCHEMA public TO healthtech_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO healthtech_app;
-- Revoga UPDATE/DELETE em tabelas estritamente append-only mesmo no nível de permissão SQL
REVOKE UPDATE, DELETE ON audit_events, clinical_note_amendments, financial_movements, inventory_movements, pricing_calculation_snapshots FROM healthtech_app;
-- Revoga exclusão física nas tabelas clínicas e financeiras principais
REVOKE DELETE ON patients, appointments, clinical_notes, budgets, receivable_titles, payable_titles, surgical_cases, surgical_operative_records FROM healthtech_app;
