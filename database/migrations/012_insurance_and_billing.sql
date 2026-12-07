-- ============================================================================
-- HEALTHTECH — MIGRATION 012: CONVÊNIOS E FATURAMENTO (PACOTE 018)
-- Versão-alvo: V0.11.9 · schemaVersion: 2.14.0
--
-- Diretrizes regulatórias e estruturais:
-- - Exclusivamente demonstrativo (dados fictícios; sem integração real ANS/TISS).
-- - Multi-tenant por organization_id com ENABLE + FORCE ROW LEVEL SECURITY.
-- - Constraints anti-duplicidade em consumo de autorização, itens faturáveis de
--   guias ativas, associação guia-lote e geração de títulos financeiros.
-- - Privilégios mínimos para `healthtech_app` (REVOKE DELETE em tabelas históricas).
-- ============================================================================

-- 1. Operadoras de planos de saúde / odontológicos (dados fictícios)
CREATE TABLE IF NOT EXISTS insurance_operators (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  trade_name TEXT NOT NULL CHECK (length(trim(trade_name)) > 0),
  legal_name TEXT NOT NULL CHECK (length(trim(legal_name)) > 0),
  category TEXT NOT NULL CHECK (category IN ('medico', 'odontologico', 'misto')),
  ans_registration_code TEXT NOT NULL DEFAULT '',
  ans_registration_status TEXT NOT NULL DEFAULT 'nao_verificado_oficialmente' CHECK (
    ans_registration_status IN ('nao_verificado_oficialmente', 'ficticio_demonstrativo')
  ),
  cnpj_fictitious TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  billing_portal_url TEXT NOT NULL DEFAULT '',
  submission_deadline_days INTEGER NOT NULL DEFAULT 30 CHECK (submission_deadline_days >= 0),
  appeal_deadline_days INTEGER NOT NULL DEFAULT 30 CHECK (appeal_deadline_days >= 0),
  expected_payment_days INTEGER NOT NULL DEFAULT 30 CHECK (expected_payment_days >= 0),
  requires_prior_authorization BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

-- 2. Planos por operadora (múltiplos planos por operadora)
CREATE TABLE IF NOT EXISTS insurance_plans (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  operator_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  plan_code TEXT NOT NULL DEFAULT '',
  coverage_type TEXT NOT NULL CHECK (
    coverage_type IN ('ambulatorial', 'hospitalar', 'odontologico', 'referencia', 'misto')
  ),
  copayment_mode TEXT NOT NULL DEFAULT 'nenhuma' CHECK (
    copayment_mode IN ('nenhuma', 'percentual', 'valor_fixo')
  ),
  copayment_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (copayment_percent >= 0 AND copayment_percent <= 100),
  copayment_fixed_cents INTEGER NOT NULL DEFAULT 0 CHECK (copayment_fixed_cents >= 0),
  copayment_contractual_basis TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, operator_id) REFERENCES insurance_operators(organization_id, id) ON DELETE RESTRICT
);

-- 3. Contratos de credenciamento (autônomo / clínica / organização / unidade) com histórico
CREATE TABLE IF NOT EXISTS insurance_provider_contracts (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  operator_id UUID NOT NULL,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('autonomo', 'clinica', 'organizacao', 'unidade')),
  clinic_id UUID NULL,
  service_location_id UUID NULL,
  professional_id UUID NULL,
  provider_code TEXT NOT NULL CHECK (length(trim(provider_code)) > 0),
  contract_number TEXT NOT NULL DEFAULT '',
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'suspenso', 'encerrado')),
  version_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, operator_id) REFERENCES insurance_operators(organization_id, id) ON DELETE RESTRICT
);

-- 4. Terminologias versionadas (TUSS / TISS — distingue sintético vs oficial verificado)
CREATE TABLE IF NOT EXISTS terminology_entries (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  table_code TEXT NOT NULL CHECK (length(trim(table_code)) > 0),
  code TEXT NOT NULL CHECK (length(trim(code)) > 0),
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  terminology_version TEXT NOT NULL CHECK (length(trim(terminology_version)) > 0),
  origin_kind TEXT NOT NULL DEFAULT 'sintetica_demonstrativa' CHECK (
    origin_kind IN ('sintetica_demonstrativa', 'oficial_verificada_manualmente')
  ),
  source_reference TEXT NOT NULL DEFAULT '',
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, table_code, code, terminology_version)
);

-- 5. Mapeamento histórico entre catálogo interno de procedimentos e terminologias
CREATE TABLE IF NOT EXISTS procedure_terminology_mappings (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  procedure_id UUID NOT NULL,
  terminology_entry_id UUID NOT NULL,
  table_code TEXT NOT NULL,
  terminology_code TEXT NOT NULL,
  terminology_description_snapshot TEXT NOT NULL,
  terminology_version_snapshot TEXT NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, terminology_entry_id) REFERENCES terminology_entries(organization_id, id) ON DELETE RESTRICT
);

-- 6. Tabelas contratuais de valores (separadas da tabela TUSS; versionadas por vigência)
CREATE TABLE IF NOT EXISTS contractual_price_entries (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  operator_id UUID NOT NULL,
  plan_id UUID NULL,
  procedure_id UUID NOT NULL,
  terminology_code TEXT NOT NULL DEFAULT '',
  table_name TEXT NOT NULL CHECK (length(trim(table_name)) > 0),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  film_or_overhead_cents INTEGER NOT NULL DEFAULT 0 CHECK (film_or_overhead_cents >= 0),
  copayment_percent NUMERIC(5, 2) NULL CHECK (copayment_percent IS NULL OR (copayment_percent >= 0 AND copayment_percent <= 100)),
  copayment_fixed_cents INTEGER NULL CHECK (copayment_fixed_cents IS NULL OR copayment_fixed_cents >= 0),
  requires_authorization BOOLEAN NOT NULL DEFAULT FALSE,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, operator_id) REFERENCES insurance_operators(organization_id, id) ON DELETE RESTRICT
);

-- 7. Múltiplos convênios por paciente (sem duplicar paciente; suporta pediatria/titular)
CREATE TABLE IF NOT EXISTS patient_insurances (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  operator_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  card_number TEXT NOT NULL CHECK (length(trim(card_number)) > 0),
  holder_name TEXT NOT NULL DEFAULT '',
  holder_relationship TEXT NOT NULL DEFAULT 'titular' CHECK (
    holder_relationship IN ('titular', 'dependente_filho', 'dependente_conjuge', 'dependente_outro')
  ),
  valid_from DATE NULL,
  valid_until DATE NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'suspenso', 'encerrado')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, operator_id) REFERENCES insurance_operators(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, plan_id) REFERENCES insurance_plans(organization_id, id) ON DELETE RESTRICT
);

-- 8. Verificações manuais de elegibilidade (NUNCA simula consulta em tempo real)
CREATE TABLE IF NOT EXISTS eligibility_verifications (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  patient_insurance_id UUID NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN (
      'nao_verificado',
      'elegivel_manual',
      'elegivel_com_restricoes',
      'pendente_documentacao',
      'inelegivel',
      'expirado'
    )
  ),
  verification_channel TEXT NOT NULL DEFAULT 'portal_operadora_manual' CHECK (
    verification_channel IN ('portal_operadora_manual', 'telefone_central', 'documento_apresentado', 'outro_manual')
  ),
  protocol TEXT NOT NULL DEFAULT '',
  verified_at TIMESTAMPTZ NOT NULL,
  valid_until DATE NULL,
  verified_by_name TEXT NOT NULL CHECK (length(trim(verified_by_name)) > 0),
  restrictions_notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_insurance_id) REFERENCES patient_insurances(organization_id, id) ON DELETE RESTRICT
);

-- 9. Solicitações de autorização (suporta resposta total ou parcial)
CREATE TABLE IF NOT EXISTS authorization_requests (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  patient_insurance_id UUID NOT NULL,
  operator_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  requesting_professional_id UUID NOT NULL,
  appointment_id UUID NULL,
  request_code TEXT NOT NULL CHECK (length(trim(request_code)) > 0),
  status TEXT NOT NULL CHECK (
    status IN (
      'rascunho',
      'solicitada',
      'em_analise',
      'autorizada',
      'parcialmente_autorizada',
      'negada',
      'cancelada',
      'expirada'
    )
  ),
  authorization_password TEXT NOT NULL DEFAULT '',
  operator_protocol TEXT NOT NULL DEFAULT '',
  requested_at TIMESTAMPTZ NOT NULL,
  responded_at TIMESTAMPTZ NULL,
  valid_until DATE NULL,
  clinical_justification TEXT NOT NULL DEFAULT '',
  operator_response_notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_insurance_id) REFERENCES patient_insurances(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS authorization_items (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  authorization_request_id UUID NOT NULL,
  procedure_id UUID NOT NULL,
  procedure_name_snapshot TEXT NOT NULL,
  terminology_code TEXT NOT NULL DEFAULT '',
  tooth_or_region TEXT NOT NULL DEFAULT '',
  requested_quantity INTEGER NOT NULL CHECK (requested_quantity > 0),
  authorized_quantity INTEGER NOT NULL DEFAULT 0 CHECK (authorized_quantity >= 0),
  used_quantity INTEGER NOT NULL DEFAULT 0 CHECK (used_quantity >= 0),
  item_status TEXT NOT NULL DEFAULT 'pendente' CHECK (
    item_status IN ('pendente', 'autorizado', 'parcial', 'negado')
  ),
  denial_reason TEXT NOT NULL DEFAULT '',
  CHECK (used_quantity <= authorized_quantity),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, authorization_request_id) REFERENCES authorization_requests(organization_id, id) ON DELETE RESTRICT
);

-- Registro de consumo de autorização com bloqueio estrutural anti-duplicidade
CREATE TABLE IF NOT EXISTS authorization_usage_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  authorization_request_id UUID NOT NULL,
  authorization_item_id UUID NOT NULL,
  usage_key TEXT NOT NULL CHECK (length(trim(usage_key)) > 0),
  guide_id UUID NULL,
  appointment_id UUID NULL,
  quantity_used INTEGER NOT NULL CHECK (quantity_used > 0),
  used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  recorded_by_name TEXT NOT NULL,
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, usage_key),
  FOREIGN KEY (organization_id, authorization_request_id) REFERENCES authorization_requests(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, authorization_item_id) REFERENCES authorization_items(organization_id, id) ON DELETE RESTRICT
);

-- 10. Guias internas médicas e odontológicas (valores congelados em snapshot)
CREATE TABLE IF NOT EXISTS insurance_guides (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  guide_number TEXT NOT NULL CHECK (length(trim(guide_number)) > 0),
  flow_type TEXT NOT NULL CHECK (
    flow_type IN (
      'consulta_medica',
      'sp_sadt',
      'honorarios',
      'tratamento_odontologico',
      'internacao_cirurgia',
      'outras_despesas',
      'recurso_glosa'
    )
  ),
  patient_id UUID NOT NULL,
  patient_insurance_id UUID NOT NULL,
  operator_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  appointment_id UUID NULL,
  authorization_request_id UUID NULL,
  authorization_password_snapshot TEXT NOT NULL DEFAULT '',
  service_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN (
      'rascunho',
      'em_preenchimento',
      'pendente_validacao',
      'pronta_para_lote',
      'em_lote',
      'enviada_manual',
      'em_analise',
      'paga_integralmente',
      'paga_parcialmente',
      'glosada_parcialmente',
      'glosada_totalmente',
      'em_recurso',
      'encerrada',
      'cancelada'
    )
  ),
  billing_batch_id UUID NULL,
  gross_total_cents INTEGER NOT NULL DEFAULT 0 CHECK (gross_total_cents >= 0),
  operator_share_cents INTEGER NOT NULL DEFAULT 0 CHECK (operator_share_cents >= 0),
  patient_copayment_cents INTEGER NOT NULL DEFAULT 0 CHECK (patient_copayment_cents >= 0),
  glosed_cents INTEGER NOT NULL DEFAULT 0 CHECK (glosed_cents >= 0),
  paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  administrative_pending_flag BOOLEAN NOT NULL DEFAULT FALSE,
  administrative_pending_reason TEXT NOT NULL DEFAULT '',
  status_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (operator_share_cents + patient_copayment_cents = gross_total_cents),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, guide_number),
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, operator_id) REFERENCES insurance_operators(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS insurance_guide_items (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  guide_id UUID NOT NULL,
  billable_item_key TEXT NULL,
  procedure_id UUID NOT NULL,
  procedure_name_snapshot TEXT NOT NULL,
  terminology_table_code TEXT NOT NULL DEFAULT '',
  terminology_code TEXT NOT NULL DEFAULT '',
  terminology_version_snapshot TEXT NOT NULL DEFAULT '',
  tooth_fdi TEXT NOT NULL DEFAULT '',
  region_or_arch TEXT NOT NULL DEFAULT '',
  tooth_faces_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_snapshot_cents INTEGER NOT NULL CHECK (unit_price_snapshot_cents >= 0),
  total_price_snapshot_cents INTEGER NOT NULL CHECK (total_price_snapshot_cents >= 0),
  operator_share_cents INTEGER NOT NULL CHECK (operator_share_cents >= 0),
  patient_copayment_cents INTEGER NOT NULL CHECK (patient_copayment_cents >= 0),
  performed BOOLEAN NOT NULL DEFAULT TRUE,
  is_active_guide_item BOOLEAN NOT NULL DEFAULT TRUE,
  CHECK (operator_share_cents + patient_copayment_cents = total_price_snapshot_cents),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, guide_id) REFERENCES insurance_guides(organization_id, id) ON DELETE RESTRICT
);

-- Bloqueio estrutural contra faturamento duplicado do mesmo item clínico em guias ativas
CREATE UNIQUE INDEX IF NOT EXISTS uq_insurance_guide_items_active_billable_key
  ON insurance_guide_items (organization_id, billable_item_key)
  WHERE billable_item_key IS NOT NULL AND is_active_guide_item = TRUE;

-- 11. Lotes de faturamento (anti-duplicidade guia-lote)
CREATE TABLE IF NOT EXISTS billing_batches (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  operator_id UUID NOT NULL,
  batch_number TEXT NOT NULL CHECK (length(trim(batch_number)) > 0),
  competence_month TEXT NOT NULL CHECK (competence_month ~ '^\d{4}-\d{2}$'),
  status TEXT NOT NULL CHECK (
    status IN ('aberto', 'pronto_para_envio', 'enviado_manual', 'retorno_registrado', 'conciliado', 'cancelado')
  ),
  total_gross_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_gross_cents >= 0),
  total_operator_share_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_operator_share_cents >= 0),
  total_copayment_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_copayment_cents >= 0),
  total_paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_paid_cents >= 0),
  total_glosed_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_glosed_cents >= 0),
  manual_submission_protocol TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ NULL,
  return_registered_at TIMESTAMPTZ NULL,
  return_notes TEXT NOT NULL DEFAULT '',
  tiss_version_snapshot TEXT NOT NULL DEFAULT '',
  xml_prepared_at TIMESTAMPTZ NULL,
  xml_transmission_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (xml_transmission_enabled = FALSE),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, batch_number),
  FOREIGN KEY (organization_id, operator_id) REFERENCES insurance_operators(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS billing_batch_guides (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  billing_batch_id UUID NOT NULL,
  guide_id UUID NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, billing_batch_id) REFERENCES billing_batches(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, guide_id) REFERENCES insurance_guides(organization_id, id) ON DELETE RESTRICT
);

-- Uma mesma guia não pode pertencer simultaneamente a dois lotes ativos
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_batch_guides_active_guide
  ON billing_batch_guides (organization_id, guide_id)
  WHERE active = TRUE;

-- 12. Glosas e recursos de glosa (glosa NUNCA transfere automaticamente para paciente)
CREATE TABLE IF NOT EXISTS glosa_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  operator_id UUID NOT NULL,
  guide_id UUID NOT NULL,
  guide_item_id UUID NULL,
  billing_batch_id UUID NULL,
  glosa_scope TEXT NOT NULL CHECK (glosa_scope IN ('parcial', 'total')),
  category TEXT NOT NULL CHECK (
    category IN ('administrativa', 'tecnica', 'cobranca_divergente', 'autorizacao', 'documentacao', 'outro')
  ),
  operator_code TEXT NOT NULL DEFAULT '',
  code_origin TEXT NOT NULL DEFAULT 'informado_manualmente_pela_operadora' CHECK (
    code_origin IN ('informado_manualmente_pela_operadora', 'interno_clinica')
  ),
  reason_description TEXT NOT NULL CHECK (length(trim(reason_description)) > 0),
  original_billed_cents INTEGER NOT NULL CHECK (original_billed_cents >= 0),
  glosed_cents INTEGER NOT NULL CHECK (glosed_cents > 0),
  recovered_cents INTEGER NOT NULL DEFAULT 0 CHECK (recovered_cents >= 0),
  accepted_loss_cents INTEGER NOT NULL DEFAULT 0 CHECK (accepted_loss_cents >= 0),
  status TEXT NOT NULL CHECK (
    status IN (
      'aberta',
      'em_analise',
      'recurso_em_elaboracao',
      'recurso_enviado',
      'recuperada_integral',
      'recuperada_parcial',
      'mantida_perda',
      'encerrada'
    )
  ),
  appeal_deadline_date DATE NULL,
  auto_transferred_to_patient BOOLEAN NOT NULL DEFAULT FALSE CHECK (auto_transferred_to_patient = FALSE),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (recovered_cents + accepted_loss_cents <= glosed_cents),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, operator_id) REFERENCES insurance_operators(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, guide_id) REFERENCES insurance_guides(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS glosa_appeals (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  glosa_id UUID NOT NULL,
  appeal_protocol TEXT NOT NULL DEFAULT '',
  justification TEXT NOT NULL CHECK (length(trim(justification)) > 0),
  supporting_document_refs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  appealed_cents INTEGER NOT NULL CHECK (appealed_cents > 0),
  approved_cents INTEGER NOT NULL DEFAULT 0 CHECK (approved_cents >= 0),
  rejected_cents INTEGER NOT NULL DEFAULT 0 CHECK (rejected_cents >= 0),
  status TEXT NOT NULL CHECK (
    status IN ('rascunho', 'enviado_manual', 'deferido_integral', 'deferido_parcial', 'indeferido', 'cancelado')
  ),
  submitted_at TIMESTAMPTZ NULL,
  decided_at TIMESTAMPTZ NULL,
  decision_notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, glosa_id) REFERENCES glosa_records(organization_id, id) ON DELETE RESTRICT
);

-- 13. Conciliação de convênios (separa depósito, retenção documentada, desconto, glosa, excedente e estorno)
CREATE TABLE IF NOT EXISTS insurance_reconciliations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  operator_id UUID NOT NULL,
  billing_batch_id UUID NULL,
  guide_id UUID NULL,
  receivable_title_id UUID NULL,
  reference_date DATE NOT NULL,
  expected_cents INTEGER NOT NULL CHECK (expected_cents >= 0),
  deposited_cents INTEGER NOT NULL CHECK (deposited_cents >= 0),
  documented_retention_cents INTEGER NOT NULL DEFAULT 0 CHECK (documented_retention_cents >= 0),
  contractual_discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (contractual_discount_cents >= 0),
  glosed_cents INTEGER NOT NULL DEFAULT 0 CHECK (glosed_cents >= 0),
  surplus_cents INTEGER NOT NULL DEFAULT 0 CHECK (surplus_cents >= 0),
  unidentified_cents INTEGER NOT NULL DEFAULT 0 CHECK (unidentified_cents >= 0),
  reversal_cents INTEGER NOT NULL DEFAULT 0 CHECK (reversal_cents >= 0),
  divergence_type TEXT NOT NULL CHECK (
    divergence_type IN (
      'conciliado_sem_divergencia',
      'retencao_tributaria_documentada',
      'desconto_contratual',
      'glosa_operadora',
      'valor_excedente',
      'valor_nao_identificado',
      'estorno_posterior'
    )
  ),
  status TEXT NOT NULL CHECK (status IN ('pendente', 'conciliado_com_ressalva', 'conciliado')),
  notes TEXT NOT NULL DEFAULT '',
  recorded_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, operator_id) REFERENCES insurance_operators(organization_id, id) ON DELETE RESTRICT
);

-- 14. Configurações TISS/TUSS do módulo (5 componentes independentes; transmissão real bloqueada)
CREATE TABLE IF NOT EXISTS insurance_module_settings (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  official_ans_reference_url TEXT NOT NULL,
  tiss_organizational_version TEXT NOT NULL,
  tiss_content_structure_version TEXT NOT NULL,
  tiss_data_representation_version TEXT NOT NULL,
  tiss_communication_version TEXT NOT NULL,
  tiss_security_privacy_version TEXT NOT NULL,
  official_xsd_loaded BOOLEAN NOT NULL DEFAULT FALSE CHECK (official_xsd_loaded = FALSE),
  official_transmission_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (official_transmission_enabled = FALSE),
  compliance_claim_prohibited_notice TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id)
);

-- 15. Evolução não-destrutiva de `appointments` e `receivable_titles`
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS billing_type TEXT NOT NULL DEFAULT 'particular',
  ADD COLUMN IF NOT EXISTS patient_insurance_id UUID NULL,
  ADD COLUMN IF NOT EXISTS authorization_request_id UUID NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_appointments_billing_type'
  ) THEN
    ALTER TABLE appointments
      ADD CONSTRAINT chk_appointments_billing_type
      CHECK (billing_type IN ('particular', 'convenio', 'misto'));
  END IF;
END
$$;

ALTER TABLE receivable_titles
  ADD COLUMN IF NOT EXISTS insurance_operator_id UUID NULL,
  ADD COLUMN IF NOT EXISTS insurance_guide_id UUID NULL,
  ADD COLUMN IF NOT EXISTS billing_batch_id UUID NULL;

-- Impede geração duplicada de título ativo para a mesma guia ou mesmo lote
CREATE UNIQUE INDEX IF NOT EXISTS uq_receivable_titles_active_insurance_guide
  ON receivable_titles (organization_id, insurance_guide_id)
  WHERE insurance_guide_id IS NOT NULL AND status <> 'cancelado';

CREATE UNIQUE INDEX IF NOT EXISTS uq_receivable_titles_active_billing_batch
  ON receivable_titles (organization_id, billing_batch_id)
  WHERE billing_batch_id IS NOT NULL AND status <> 'cancelado';

-- 16. Row-Level Security (ENABLE + FORCE) em TODAS as tabelas do Pacote 018
DO $$
DECLARE
  tbl TEXT;
  pkg18_tenant_tables TEXT[] := ARRAY[
    'insurance_operators',
    'insurance_plans',
    'insurance_provider_contracts',
    'terminology_entries',
    'procedure_terminology_mappings',
    'contractual_price_entries',
    'patient_insurances',
    'eligibility_verifications',
    'authorization_requests',
    'authorization_items',
    'authorization_usage_records',
    'insurance_guides',
    'insurance_guide_items',
    'billing_batches',
    'billing_batch_guides',
    'glosa_records',
    'glosa_appeals',
    'insurance_reconciliations',
    'insurance_module_settings'
  ];
BEGIN
  FOREACH tbl IN ARRAY pkg18_tenant_tables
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

-- 17. Índices operacionais direcionados
CREATE INDEX IF NOT EXISTS idx_patient_insurances_org_patient
  ON patient_insurances (organization_id, patient_id, status);

CREATE INDEX IF NOT EXISTS idx_eligibility_verifications_org_insurance_date
  ON eligibility_verifications (organization_id, patient_insurance_id, verified_at DESC);

CREATE INDEX IF NOT EXISTS idx_authorization_requests_org_patient_status
  ON authorization_requests (organization_id, patient_id, status);

CREATE INDEX IF NOT EXISTS idx_insurance_guides_org_operator_status
  ON insurance_guides (organization_id, operator_id, status, service_date DESC);

CREATE INDEX IF NOT EXISTS idx_billing_batches_org_operator_competence
  ON billing_batches (organization_id, operator_id, competence_month DESC);

CREATE INDEX IF NOT EXISTS idx_glosa_records_org_operator_status
  ON glosa_records (organization_id, operator_id, status);

-- 18. Privilégios mínimos para `healthtech_app` (NUNCA SUPERUSER / NUNCA BYPASSRLS)
GRANT SELECT, INSERT, UPDATE ON
  insurance_operators,
  insurance_plans,
  insurance_provider_contracts,
  terminology_entries,
  procedure_terminology_mappings,
  contractual_price_entries,
  patient_insurances,
  eligibility_verifications,
  authorization_requests,
  authorization_items,
  authorization_usage_records,
  insurance_guides,
  insurance_guide_items,
  billing_batches,
  billing_batch_guides,
  glosa_records,
  glosa_appeals,
  insurance_reconciliations,
  insurance_module_settings
TO healthtech_app;

-- Bloqueio de exclusão física em entidades históricas e de faturamento
REVOKE DELETE ON
  insurance_operators,
  insurance_plans,
  insurance_provider_contracts,
  terminology_entries,
  procedure_terminology_mappings,
  contractual_price_entries,
  patient_insurances,
  eligibility_verifications,
  authorization_requests,
  authorization_items,
  authorization_usage_records,
  insurance_guides,
  insurance_guide_items,
  billing_batches,
  billing_batch_guides,
  glosa_records,
  glosa_appeals,
  insurance_reconciliations,
  insurance_module_settings
FROM healthtech_app;
