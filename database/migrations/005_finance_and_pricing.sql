-- ============================================================================
-- Migration 005: Gestão Financeira Integrada (Centavos Inteiros BIGINT),
-- Orçamentos, Contas a Receber/Pagar, Ledger Append-Only, Comissões e Precificação
-- HealthTech — Pacote 015 (V0.8.1)
-- ============================================================================

CREATE TABLE IF NOT EXISTS financial_accounts (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  account_type TEXT NOT NULL CHECK (account_type IN ('cash', 'bank', 'card_acquirer', 'digital_wallet')),
  initial_balance_cents BIGINT NOT NULL DEFAULT 0,
  initial_balance_date DATE NOT NULL,
  initial_balance_date_source TEXT NOT NULL DEFAULT 'user_confirmed' CHECK (
    initial_balance_date_source IN ('user_confirmed', 'migrated_unreviewed')
  ),
  current_balance_cents BIGINT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS financial_categories (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  kind TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
  expense_behavior TEXT NOT NULL DEFAULT 'unclassified' CHECK (
    expense_behavior IN ('fixed', 'variable', 'unclassified')
  ),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS cost_centers (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS payment_methods (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  method_type TEXT NOT NULL,
  fee_percent_bp INTEGER NOT NULL DEFAULT 0 CHECK (fee_percent_bp BETWEEN 0 AND 10000),
  settlement_days INTEGER NOT NULL DEFAULT 0 CHECK (settlement_days >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  document TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS budgets (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NULL,
  treatment_plan_id UUID NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  status TEXT NOT NULL CHECK (status IN ('rascunho', 'enviado', 'aceito', 'recusado', 'convertido', 'cancelado')),
  subtotal_cents BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  discount_cents BIGINT NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  total_cents BIGINT NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  valid_until DATE NULL,
  converted_receivable_id UUID NULL,
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, treatment_plan_id) REFERENCES treatment_plans(organization_id, id) ON DELETE RESTRICT
);

DROP TRIGGER IF EXISTS trg_budgets_locked_mutation ON budgets;
CREATE TRIGGER trg_budgets_locked_mutation
  BEFORE UPDATE OR DELETE ON budgets
  FOR EACH ROW EXECUTE FUNCTION prevent_locked_budget_mutation();

CREATE TABLE IF NOT EXISTS receivable_titles (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NULL,
  professional_id UUID NULL,
  budget_id UUID NULL,
  category_id UUID NULL,
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  origin TEXT NOT NULL DEFAULT 'manual',
  competence_date DATE NOT NULL,
  total_amount_cents BIGINT NOT NULL CHECK (total_amount_cents > 0),
  paid_amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount_cents >= 0 AND paid_amount_cents <= total_amount_cents),
  status TEXT NOT NULL CHECK (status IN ('pendente', 'parcial', 'recebido', 'vencido', 'cancelado', 'estornado')),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, budget_id) REFERENCES budgets(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, category_id) REFERENCES financial_categories(organization_id, id) ON DELETE RESTRICT
);

-- Impede conversão duplicada de um mesmo orçamento em contas a receber no nível do banco
CREATE UNIQUE INDEX IF NOT EXISTS uq_receivable_titles_org_budget
  ON receivable_titles (organization_id, budget_id)
  WHERE budget_id IS NOT NULL AND status <> 'cancelado';

CREATE TABLE IF NOT EXISTS receivable_installments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  receivable_title_id UUID NOT NULL,
  installment_number INTEGER NOT NULL CHECK (installment_number >= 1),
  due_date DATE NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  paid_amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount_cents >= 0 AND paid_amount_cents <= amount_cents),
  status TEXT NOT NULL CHECK (status IN ('pendente', 'parcial', 'recebida', 'vencida', 'cancelada', 'estornada')),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, receivable_title_id, installment_number),
  FOREIGN KEY (organization_id, receivable_title_id) REFERENCES receivable_titles(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS receipt_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  receivable_title_id UUID NOT NULL,
  installment_id UUID NOT NULL,
  account_id UUID NOT NULL,
  payment_method_id UUID NULL,
  receipt_date DATE NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  idempotency_key TEXT NULL,
  reversed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, receivable_title_id) REFERENCES receivable_titles(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, installment_id) REFERENCES receivable_installments(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, account_id) REFERENCES financial_accounts(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, payment_method_id) REFERENCES payment_methods(organization_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_receipt_records_idempotency
  ON receipt_records (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS payable_titles (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  supplier_id UUID NULL,
  category_id UUID NULL,
  cost_center_id UUID NULL,
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  competence_date DATE NOT NULL,
  due_date DATE NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  paid_amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount_cents >= 0 AND paid_amount_cents <= amount_cents),
  is_inventory_acquisition BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL CHECK (status IN ('pendente', 'parcial', 'pago', 'vencido', 'cancelado', 'estornado')),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, supplier_id) REFERENCES suppliers(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, category_id) REFERENCES financial_categories(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, cost_center_id) REFERENCES cost_centers(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS payment_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  payable_title_id UUID NOT NULL,
  account_id UUID NOT NULL,
  payment_date DATE NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  idempotency_key TEXT NULL,
  reversed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, payable_title_id) REFERENCES payable_titles(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, account_id) REFERENCES financial_accounts(organization_id, id) ON DELETE RESTRICT
);

-- Ledger de caixa estritamente append-only
CREATE TABLE IF NOT EXISTS financial_movements (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  account_id UUID NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  movement_date DATE NOT NULL,
  description TEXT NOT NULL,
  is_transfer BOOLEAN NOT NULL DEFAULT FALSE,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  affects_operational_result BOOLEAN NOT NULL DEFAULT TRUE,
  reference_type TEXT NULL,
  reference_id UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, account_id) REFERENCES financial_accounts(organization_id, id) ON DELETE RESTRICT
);

DROP TRIGGER IF EXISTS trg_financial_movements_append_only ON financial_movements;
CREATE TRIGGER trg_financial_movements_append_only
  BEFORE UPDATE OR DELETE ON financial_movements
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TABLE IF NOT EXISTS account_transfers (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  from_account_id UUID NOT NULL,
  to_account_id UUID NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  transfer_date DATE NOT NULL,
  out_movement_id UUID NOT NULL,
  in_movement_id UUID NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (from_account_id <> to_account_id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, from_account_id) REFERENCES financial_accounts(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, to_account_id) REFERENCES financial_accounts(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, out_movement_id) REFERENCES financial_movements(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, in_movement_id) REFERENCES financial_movements(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS financial_reversals (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  original_movement_id UUID NOT NULL,
  compensating_movement_id UUID NOT NULL,
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, original_movement_id) REFERENCES financial_movements(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, compensating_movement_id) REFERENCES financial_movements(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS card_settlements (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  receipt_record_id UUID NOT NULL,
  gross_amount_cents BIGINT NOT NULL CHECK (gross_amount_cents > 0),
  fee_amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (fee_amount_cents >= 0),
  net_amount_cents BIGINT NOT NULL CHECK (net_amount_cents >= 0),
  expected_date DATE NOT NULL,
  settled_date DATE NULL,
  status TEXT NOT NULL CHECK (status IN ('pendente', 'liquidado', 'estornado')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, receipt_record_id) REFERENCES receipt_records(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS commission_rules (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL,
  basis TEXT NOT NULL,
  percent_bp INTEGER NOT NULL CHECK (percent_bp BETWEEN 0 AND 10000),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS commission_entries (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL,
  receivable_title_id UUID NULL,
  base_amount_cents BIGINT NOT NULL CHECK (base_amount_cents >= 0),
  commission_amount_cents BIGINT NOT NULL CHECK (commission_amount_cents >= 0),
  status TEXT NOT NULL CHECK (status IN ('pendente', 'aprovada', 'paga', 'estornada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, receivable_title_id) REFERENCES receivable_titles(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS professional_payouts (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL,
  account_id UUID NOT NULL,
  total_amount_cents BIGINT NOT NULL CHECK (total_amount_cents > 0),
  payout_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pago', 'estornado')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, account_id) REFERENCES financial_accounts(organization_id, id) ON DELETE RESTRICT
);

-- Precificação, Custos e Snapshots Imutáveis
CREATE TABLE IF NOT EXISTS pricing_cost_items (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  structure_id UUID NOT NULL,
  name TEXT NOT NULL,
  monthly_amount_cents BIGINT NOT NULL CHECK (monthly_amount_cents >= 0),
  allocation_percent_bp INTEGER NOT NULL DEFAULT 10000 CHECK (allocation_percent_bp BETWEEN 0 AND 10000),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, structure_id) REFERENCES care_structure_profiles(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS pricing_materials (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  unit_cost_cents BIGINT NOT NULL CHECK (unit_cost_cents >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS procedure_technical_sheets (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  procedure_id UUID NOT NULL,
  structure_id UUID NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  materials_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, procedure_id, structure_id, version),
  FOREIGN KEY (organization_id, procedure_id) REFERENCES procedures(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, structure_id) REFERENCES care_structure_profiles(organization_id, id) ON DELETE RESTRICT
);

-- Snapshots aprovados de precificação são imutáveis (alteração futura de custo não altera histórico)
CREATE TABLE IF NOT EXISTS pricing_calculation_snapshots (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  technical_sheet_id UUID NOT NULL,
  procedure_id UUID NOT NULL,
  total_direct_cost_cents BIGINT NOT NULL CHECK (total_direct_cost_cents >= 0),
  suggested_price_cents BIGINT NOT NULL CHECK (suggested_price_cents >= 0),
  snapshot_payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, technical_sheet_id) REFERENCES procedure_technical_sheets(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, procedure_id) REFERENCES procedures(organization_id, id) ON DELETE RESTRICT
);

DROP TRIGGER IF EXISTS trg_pricing_snapshots_append_only ON pricing_calculation_snapshots;
CREATE TRIGGER trg_pricing_snapshots_append_only
  BEFORE UPDATE OR DELETE ON pricing_calculation_snapshots
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();
