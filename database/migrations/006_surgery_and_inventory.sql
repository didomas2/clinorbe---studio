-- ============================================================================
-- Migration 006: Gestão Cirúrgica, Pós-Operatório, Estoque, Lotes/FEFO,
-- Ledger de Estoque Append-Only, Saldos Não Negativos e Compras
-- HealthTech — Pacote 015 (V0.8.1)
-- ============================================================================

CREATE TABLE IF NOT EXISTS surgical_protocol_templates (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  protocol_key TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  name TEXT NOT NULL,
  topics_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, protocol_key, version)
);

CREATE TABLE IF NOT EXISTS surgical_cases (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  lead_professional_id UUID NOT NULL,
  appointment_id UUID NULL,
  case_code TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  planned_date DATE NULL,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, case_code),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, lead_professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, appointment_id) REFERENCES appointments(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS surgical_operative_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  surgical_case_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  lead_professional_id UUID NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ NOT NULL CHECK (ended_at > started_at),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('rascunho', 'finalizado')),
  finalized_at TIMESTAMPTZ NULL,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, surgical_case_id) REFERENCES surgical_cases(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, lead_professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

DROP TRIGGER IF EXISTS trg_surgical_operative_records_immutable ON surgical_operative_records;
CREATE TRIGGER trg_surgical_operative_records_immutable
  BEFORE UPDATE OR DELETE ON surgical_operative_records
  FOR EACH ROW EXECUTE FUNCTION prevent_finalized_clinical_mutation();

CREATE TABLE IF NOT EXISTS post_op_evolutions (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  surgical_case_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL,
  pain_score SMALLINT NULL CHECK (pain_score IS NULL OR pain_score BETWEEN 0 AND 10),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, surgical_case_id) REFERENCES surgical_cases(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS post_op_complications (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  surgical_case_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  severity TEXT NOT NULL,
  description TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, surgical_case_id) REFERENCES surgical_cases(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);

-- Estoque, Locais de Armazenamento (separados de Clinics), Lotes e Ledger
CREATE TABLE IF NOT EXISTS inventory_products (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  sku TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  category TEXT NOT NULL DEFAULT '',
  base_unit TEXT NOT NULL DEFAULT 'un',
  control_lot BOOLEAN NOT NULL DEFAULT FALSE,
  control_serial BOOLEAN NOT NULL DEFAULT FALSE,
  ownership_default TEXT NOT NULL DEFAULT 'clinica' CHECK (
    ownership_default IN ('clinica', 'proprio_profissional', 'consignado', 'hospital', 'terceiros')
  ),
  average_unit_cost_cents BIGINT NOT NULL DEFAULT 0 CHECK (average_unit_cost_cents >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, sku)
);

CREATE TABLE IF NOT EXISTS inventory_locations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  location_type TEXT NOT NULL DEFAULT 'almoxarifado',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS inventory_lots (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL,
  lot_code TEXT NOT NULL,
  expiration_date DATE NULL,
  quarantine_status TEXT NOT NULL DEFAULT 'liberado' CHECK (
    quarantine_status IN ('liberado', 'quarentena', 'interditado', 'vencido')
  ),
  unit_cost_cents BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, product_id, lot_code),
  FOREIGN KEY (organization_id, product_id) REFERENCES inventory_products(organization_id, id) ON DELETE RESTRICT
);

-- Saldo materializado transacional com restrição de saldo >= 0 (concorrência via SELECT ... FOR UPDATE)
CREATE TABLE IF NOT EXISTS inventory_stock_balances (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
  lot_id UUID NULL,
  ownership_type TEXT NOT NULL CHECK (
    ownership_type IN ('clinica', 'proprio_profissional', 'consignado', 'hospital', 'terceiros')
  ),
  quantity_scaled BIGINT NOT NULL DEFAULT 0 CHECK (quantity_scaled >= 0),
  reserved_scaled BIGINT NOT NULL DEFAULT 0 CHECK (reserved_scaled >= 0 AND reserved_scaled <= quantity_scaled),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, product_id, location_id, lot_id, ownership_type),
  FOREIGN KEY (organization_id, product_id) REFERENCES inventory_products(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, location_id) REFERENCES inventory_locations(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, lot_id) REFERENCES inventory_lots(organization_id, id) ON DELETE RESTRICT
);

-- Ledger imutável de movimentações de estoque (QTY_SCALE = 10_000 -> 4 casas decimais)
CREATE TABLE IF NOT EXISTS inventory_movements (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
  lot_id UUID NULL,
  surgical_case_id UUID NULL,
  movement_type TEXT NOT NULL CHECK (
    movement_type IN ('entrada_compra', 'saida_consumo', 'transferencia_saida', 'transferencia_entrada', 'ajuste_positivo', 'ajuste_negativo', 'estorno')
  ),
  ownership_type TEXT NOT NULL CHECK (
    ownership_type IN ('clinica', 'proprio_profissional', 'consignado', 'hospital', 'terceiros')
  ),
  quantity_scaled BIGINT NOT NULL CHECK (quantity_scaled > 0),
  unit_cost_cents BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  reversed_movement_id UUID NULL,
  idempotency_key TEXT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, product_id) REFERENCES inventory_products(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, location_id) REFERENCES inventory_locations(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, lot_id) REFERENCES inventory_lots(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, surgical_case_id) REFERENCES surgical_cases(organization_id, id) ON DELETE RESTRICT
);

DROP TRIGGER IF EXISTS trg_inventory_movements_append_only ON inventory_movements;
CREATE TRIGGER trg_inventory_movements_append_only
  BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TABLE IF NOT EXISTS inventory_reservations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL,
  location_id UUID NOT NULL,
  lot_id UUID NULL,
  surgical_case_id UUID NULL,
  quantity_scaled BIGINT NOT NULL CHECK (quantity_scaled > 0),
  status TEXT NOT NULL CHECK (status IN ('ativa', 'consumida', 'liberada', 'cancelada')),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, product_id) REFERENCES inventory_products(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, location_id) REFERENCES inventory_locations(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, lot_id) REFERENCES inventory_lots(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, surgical_case_id) REFERENCES surgical_cases(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  supplier_id UUID NOT NULL,
  order_number TEXT NOT NULL,
  status TEXT NOT NULL,
  total_cents BIGINT NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, order_number),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, supplier_id) REFERENCES suppliers(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS purchase_receipts (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  purchase_order_id UUID NOT NULL,
  receipt_idempotency_key TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  total_cents BIGINT NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  UNIQUE (organization_id, receipt_idempotency_key),
  FOREIGN KEY (organization_id, purchase_order_id) REFERENCES purchase_orders(organization_id, id) ON DELETE RESTRICT
);
