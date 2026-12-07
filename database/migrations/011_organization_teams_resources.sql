-- ============================================================================
-- Migration 011: Gestão Organizacional, Equipes, Unidades, Salas, Recursos,
-- Escalas Versionadas, Ausências, Remuneração, Locações, Tarefas, Comunicados
-- e Preferências Isoladas por Usuário
-- HealthTech — Pacote 017 (V0.10.0 – V0.10.9)
-- ============================================================================
-- Princípios obrigatórios:
-- - Migração incremental, idempotente e não destrutiva.
-- - Suporta profissionais autônomos sem clínica física própria (`clinic_id` opcional).
-- - Isolamento estrito de registros em locais externos (`isolate_records_from_external_owner`).
-- - Todos os valores monetários em centavos inteiros (BIGINT).
-- - Imutabilidade de snapshots históricos de repasse (`fee_calculation_records`) e
--   proteção contra dupla vinculação em repasses (`UNIQUE (organization_id, id)` + check).
-- - Row-Level Security (`ENABLE + FORCE`) em todas as tabelas tenant-scoped e
--   privilégios mínimos para `healthtech_app`.
-- ============================================================================

-- 1. Perfil estendido da organização (suporta autônomos, consultórios, clínicas e grupos)
CREATE TABLE IF NOT EXISTS organization_profiles (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE RESTRICT,
  structure_type TEXT NOT NULL CHECK (
    structure_type IN (
      'profissional_autonomo',
      'consultorio_individual',
      'clinica_unica',
      'clinica_multidisciplinar',
      'grupo_multiunidades',
      'equipe_cirurgica',
      'operacao_externa'
    )
  ),
  legal_name TEXT NOT NULL CHECK (length(trim(legal_name)) > 0),
  trade_name TEXT NOT NULL CHECK (length(trim(trade_name)) > 0),
  document_number TEXT NULL,
  primary_area TEXT NOT NULL DEFAULT 'Saúde Multidisciplinar',
  specialties_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'America/Maceio',
  locale TEXT NOT NULL DEFAULT 'pt-BR',
  currency TEXT NOT NULL DEFAULT 'BRL',
  has_own_physical_clinic BOOLEAN NOT NULL DEFAULT TRUE,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_preset TEXT NULL,
  onboarding_skipped_steps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

-- 2. Departamentos e setores (opcionais — dispensáveis para autônomos)
CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  category TEXT NOT NULL CHECK (
    category IN (
      'assistencial',
      'cirurgico',
      'recepcao',
      'financeiro',
      'comercial',
      'estoque',
      'administrativo',
      'outro'
    )
  ),
  responsible_name TEXT NULL,
  notes TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

-- 3. Evolução de `service_locations` (Pacote 016 -> Pacote 017)
--    Permite locais próprios e estabelecimentos externos (hospitais, salas alugadas,
--    parceiros, domiciliar, teleatendimento) sem exigir clínica física própria.
ALTER TABLE service_locations
  ALTER COLUMN clinic_id DROP NOT NULL;

ALTER TABLE service_locations
  DROP CONSTRAINT IF EXISTS service_locations_location_type_check;

ALTER TABLE service_locations
  ADD CONSTRAINT service_locations_location_type_check CHECK (
    location_type IN (
      'unidade_propria',
      'consultorio_proprio',
      'consultorio_alugado',
      'sala_alugada',
      'hospital',
      'hospital_parceiro',
      'centro_cirurgico_externo',
      'bloco_cirurgico',
      'clinica_parceira',
      'unidade_externa',
      'atendimento_domiciliar',
      'teleatendimento'
    )
  );

ALTER TABLE service_locations
  ADD COLUMN IF NOT EXISTS ownership_mode TEXT NOT NULL DEFAULT 'propria',
  ADD COLUMN IF NOT EXISTS external_entity_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS operating_hours TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS isolate_records_from_external_owner BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS inactivated_at TIMESTAMPTZ NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_service_locations_ownership_mode'
  ) THEN
    ALTER TABLE service_locations
      ADD CONSTRAINT chk_service_locations_ownership_mode
      CHECK (ownership_mode IN ('propria', 'externa'));
  END IF;
END
$$;

-- 4. Salas, consultórios, cadeiras e ambientes de atendimento
CREATE TABLE IF NOT EXISTS care_rooms (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  service_location_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  code TEXT NOT NULL CHECK (length(trim(code)) > 0),
  room_type TEXT NOT NULL CHECK (
    room_type IN (
      'consultorio_medico',
      'consultorio_odontologico',
      'sala_procedimentos',
      'sala_cirurgica',
      'sala_exames',
      'sala_avaliacao',
      'box_atendimento',
      'outro'
    )
  ),
  exclusive_usage BOOLEAN NOT NULL DEFAULT TRUE,
  capacity INTEGER NOT NULL DEFAULT 1 CHECK (capacity >= 1),
  equipment_summary TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  inactivated_at TIMESTAMPTZ NULL,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, service_location_id) REFERENCES service_locations(organization_id, id) ON DELETE RESTRICT
);

-- 5. Recursos compartilhados e equipamentos reserváveis (distintos de estoque consumível)
CREATE TABLE IF NOT EXISTS shared_resources (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  service_location_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  code TEXT NOT NULL CHECK (length(trim(code)) > 0),
  category TEXT NOT NULL CHECK (
    category IN (
      'equipamento_diagnostico',
      'equipamento_odontologico',
      'equipamento_cirurgico',
      'apoyo_operacional',
      'apoio_operacional',
      'outro'
    )
  ),
  usage_mode TEXT NOT NULL CHECK (usage_mode IN ('exclusivo', 'compartilhavel')),
  max_concurrent_reservations INTEGER NOT NULL DEFAULT 1 CHECK (max_concurrent_reservations >= 1),
  status TEXT NOT NULL DEFAULT 'disponivel' CHECK (status IN ('disponivel', 'manutencao', 'inativo')),
  notes TEXT NOT NULL DEFAULT '',
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, service_location_id) REFERENCES service_locations(organization_id, id) ON DELETE RESTRICT
);

-- 6. Reservas de salas e recursos compartilhados (controle de conflito e capacidade)
CREATE TABLE IF NOT EXISTS resource_reservations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  service_location_id UUID NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('room', 'resource')),
  target_id UUID NOT NULL,
  date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  professional_id UUID NULL,
  appointment_id UUID NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  status TEXT NOT NULL DEFAULT 'confirmada' CHECK (status IN ('reservada', 'confirmada', 'cancelada')),
  notes TEXT NOT NULL DEFAULT '',
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, service_location_id) REFERENCES service_locations(organization_id, id) ON DELETE RESTRICT
);

-- 7. Regras manuais de deslocamento entre locais (zero API de mapas externa)
CREATE TABLE IF NOT EXISTS travel_buffer_rules (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  from_location_id UUID NOT NULL,
  to_location_id UUID NOT NULL,
  buffer_minutes INTEGER NOT NULL CHECK (buffer_minutes >= 0 AND buffer_minutes <= 480),
  bidirectional BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (from_location_id <> to_location_id),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, from_location_id) REFERENCES service_locations(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, to_location_id) REFERENCES service_locations(organization_id, id) ON DELETE RESTRICT
);

-- 8. Escalas versionadas de profissionais (preserva histórico anterior)
CREATE TABLE IF NOT EXISTS professional_schedule_versions (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL,
  service_location_id UUID NOT NULL,
  default_room_id UUID NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  label TEXT NOT NULL CHECK (length(trim(label)) > 0),
  recurrence_type TEXT NOT NULL CHECK (
    recurrence_type IN ('semanal', 'quinzenal', 'periodo_especifico', 'temporaria')
  ),
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  weekdays_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  slot_duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (slot_duration_minutes >= 5 AND slot_duration_minutes <= 480),
  biweekly_anchor_date DATE NULL,
  exceptions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, service_location_id) REFERENCES service_locations(organization_id, id) ON DELETE RESTRICT
);

-- 9. Ausências administrativas (férias, licença, congresso — sem diagnóstico médico/CID)
CREATE TABLE IF NOT EXISTS absence_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('professional', 'employee')),
  subject_id UUID NOT NULL,
  subject_name TEXT NOT NULL CHECK (length(trim(subject_name)) > 0),
  category TEXT NOT NULL CHECK (
    category IN (
      'ferias',
      'folga',
      'licenca_administrativa',
      'congresso_evento',
      'bloqueio_operacional',
      'outro'
    )
  ),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  start_time TIME NULL,
  end_time TIME NULL,
  status TEXT NOT NULL DEFAULT 'registrada' CHECK (status IN ('registrada', 'cancelada')),
  impacted_appointment_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  administrative_notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date),
  UNIQUE (organization_id, id)
);

-- 10. Perfis estendidos e vínculos organizacionais de profissionais de saúde
CREATE TABLE IF NOT EXISTS professional_extended_profiles (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL,
  profession_category TEXT NOT NULL CHECK (length(trim(profession_category)) > 0),
  custom_profession_label TEXT NULL,
  specialties_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  council_acronym TEXT NOT NULL DEFAULT '',
  council_number TEXT NOT NULL DEFAULT '',
  council_state TEXT NOT NULL DEFAULT '',
  council_verification_status TEXT NOT NULL DEFAULT 'nao_verificado_automaticamente' CHECK (
    council_verification_status IN ('nao_verificado_automaticamente', 'conferencia_administrativa_manual')
  ),
  bio_summary TEXT NOT NULL DEFAULT '',
  allows_overbooking BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, professional_id),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS professional_org_links (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL,
  link_type TEXT NOT NULL CHECK (
    link_type IN (
      'socio_titular',
      'associado',
      'parceiro',
      'prestador_autonomo',
      'contratado',
      'convidado_cirurgico'
    )
  ),
  department_id UUID NULL,
  service_location_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  start_date DATE NOT NULL,
  end_date DATE NULL,
  status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'suspenso', 'encerrado')),
  termination_reason TEXT NULL,
  terminated_at TIMESTAMPTZ NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

-- 11. Evolução de `employees` (Pacote 016 -> Pacote 017: suporta explicitamente `has_app_access = FALSE`)
ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS department_id UUID NULL,
  ADD COLUMN IF NOT EXISTS service_location_id UUID NULL,
  ADD COLUMN IF NOT EXISTS employment_type TEXT NOT NULL DEFAULT 'clt',
  ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS has_app_access BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS admission_date DATE NULL,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ativo',
  ADD COLUMN IF NOT EXISTS terminated_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_employees_status'
  ) THEN
    ALTER TABLE employees
      ADD CONSTRAINT chk_employees_status
      CHECK (status IN ('ativo', 'afastado', 'desligado'));
  END IF;
END
$$;

-- 12. Equipes e grupos operacionais (pertencimento a equipe NUNCA amplia permissões clínicas/financeiras)
CREATE TABLE IF NOT EXISTS organization_teams (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  team_type TEXT NOT NULL CHECK (
    team_type IN ('clinica', 'cirurgica', 'administrativa', 'recepcao', 'comercial', 'multidisciplinar')
  ),
  department_id UUID NULL,
  service_location_id UUID NULL,
  leader_name TEXT NOT NULL DEFAULT '',
  member_professional_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  member_employee_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

-- 13. Convites demonstrativos de acesso (sem disparo real de e-mail; antiescalonamento RBAC)
CREATE TABLE IF NOT EXISTS access_invitations (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  invitee_name TEXT NOT NULL CHECK (length(trim(invitee_name)) > 0),
  invitee_email TEXT NOT NULL CHECK (length(trim(invitee_email)) > 0),
  target_kind TEXT NOT NULL CHECK (target_kind IN ('professional', 'employee', 'user')),
  target_record_id UUID NULL,
  role_code TEXT NOT NULL CHECK (
    role_code IN (
      'org_admin',
      'manager',
      'health_professional',
      'receptionist',
      'financial',
      'commercial',
      'inventory_manager',
      'auditor'
    )
  ),
  service_location_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (
    status IN ('pendente', 'aceito_demo', 'revogado', 'expirado')
  ),
  demo_token_preview TEXT NOT NULL,
  invited_by_user_id UUID NOT NULL,
  invited_by_name TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

-- 14. Condições versionadas de remuneração e repasse (9 modelos, centavos inteiros)
CREATE TABLE IF NOT EXISTS remuneration_conditions (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL,
  service_location_id UUID NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  model_type TEXT NOT NULL CHECK (
    model_type IN (
      'percentual_bruto',
      'percentual_liquido_despesas',
      'valor_fixo_procedimento',
      'valor_fixo_consulta',
      'diaria_turno',
      'valor_hora',
      'misto_fixo_percentual',
      'aluguel_sala_fixo',
      'sem_repasse_titular'
    )
  ),
  percentage_bps INTEGER NULL CHECK (percentage_bps IS NULL OR (percentage_bps >= 0 AND percentage_bps <= 10000)),
  fixed_amount_cents BIGINT NULL CHECK (fixed_amount_cents IS NULL OR fixed_amount_cents >= 0),
  hourly_rate_cents BIGINT NULL CHECK (hourly_rate_cents IS NULL OR hourly_rate_cents >= 0),
  shift_rate_cents BIGINT NULL CHECK (shift_rate_cents IS NULL OR shift_rate_cents >= 0),
  deduct_lab_and_materials BOOLEAN NOT NULL DEFAULT FALSE,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

-- 15. Acordos de locação / uso de sala externa (separados de repasse profissional)
CREATE TABLE IF NOT EXISTS location_rental_agreements (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  service_location_id UUID NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  billing_model TEXT NOT NULL CHECK (
    billing_model IN ('valor_hora', 'valor_turno', 'valor_diaria', 'mensal_fixo', 'percentual_producao')
  ),
  unit_rate_cents BIGINT NOT NULL DEFAULT 0 CHECK (unit_rate_cents >= 0),
  percentage_bps INTEGER NULL CHECK (percentage_bps IS NULL OR (percentage_bps >= 0 AND percentage_bps <= 10000)),
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, service_location_id) REFERENCES service_locations(organization_id, id) ON DELETE RESTRICT
);

-- 16. Snapshots imutáveis de cálculo de honorários/repasse (separa bruto da org vs repasse)
CREATE TABLE IF NOT EXISTS fee_calculation_records (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL,
  service_location_id UUID NULL,
  remuneration_condition_id UUID NOT NULL,
  condition_version_number INTEGER NOT NULL CHECK (condition_version_number >= 1),
  condition_model_type TEXT NOT NULL,
  reference_date DATE NOT NULL,
  reference_label TEXT NOT NULL CHECK (length(trim(reference_label)) > 0),
  organization_gross_cents BIGINT NOT NULL CHECK (organization_gross_cents >= 0),
  deductible_expenses_cents BIGINT NOT NULL DEFAULT 0 CHECK (deductible_expenses_cents >= 0),
  external_rental_cost_cents BIGINT NOT NULL DEFAULT 0 CHECK (external_rental_cost_cents >= 0),
  calculated_professional_fee_cents BIGINT NOT NULL CHECK (calculated_professional_fee_cents >= 0),
  organization_net_after_fee_cents BIGINT NOT NULL,
  payout_status TEXT NOT NULL DEFAULT 'pendente_repasse' CHECK (
    payout_status IN ('pendente_repasse', 'vinculado_repasse', 'pago', 'cancelado')
  ),
  payout_id UUID NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, remuneration_condition_id) REFERENCES remuneration_conditions(organization_id, id) ON DELETE RESTRICT
);

-- Trigger de imutabilidade do snapshot financeiro de repasse e antiduplicação de vínculo
CREATE OR REPLACE FUNCTION prevent_fee_snapshot_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'fee_calculation_records não permite exclusão física (snapshot histórico imutável).';
  END IF;

  IF NEW.organization_gross_cents <> OLD.organization_gross_cents
     OR NEW.deductible_expenses_cents <> OLD.deductible_expenses_cents
     OR NEW.external_rental_cost_cents <> OLD.external_rental_cost_cents
     OR NEW.calculated_professional_fee_cents <> OLD.calculated_professional_fee_cents
     OR NEW.remuneration_condition_id <> OLD.remuneration_condition_id
     OR NEW.condition_version_number <> OLD.condition_version_number THEN
    RAISE EXCEPTION 'Valores históricos de fee_calculation_records são imutáveis após geração do snapshot.';
  END IF;

  IF OLD.payout_id IS NOT NULL AND NEW.payout_id IS DISTINCT FROM OLD.payout_id THEN
    RAISE EXCEPTION 'fee_calculation_records já vinculado a repasse não pode ser revinculado (proteção antiduplicação).';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_fee_calculation_records_immutable ON fee_calculation_records;
CREATE TRIGGER trg_fee_calculation_records_immutable
  BEFORE UPDATE OR DELETE ON fee_calculation_records
  FOR EACH ROW EXECUTE FUNCTION prevent_fee_snapshot_mutation();

-- 17. Tarefas internas unificadas (filtradas por permissão RBAC) e modelos recorrentes idempotentes
CREATE TABLE IF NOT EXISTS recurring_task_templates (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (
    category IN ('operacional', 'recepcao', 'clinica_operacional', 'financeira', 'estoque', 'administrativa')
  ),
  priority TEXT NOT NULL DEFAULT 'media' CHECK (priority IN ('baixa', 'media', 'alta', 'urgente')),
  frequency TEXT NOT NULL CHECK (frequency IN ('diaria', 'semanal', 'mensal')),
  service_location_id UUID NULL,
  assignee_label TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

CREATE TABLE IF NOT EXISTS internal_tasks (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (
    category IN ('operacional', 'recepcao', 'clinica_operacional', 'financeira', 'estoque', 'administrativa')
  ),
  priority TEXT NOT NULL DEFAULT 'media' CHECK (priority IN ('baixa', 'media', 'alta', 'urgente')),
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'em_andamento', 'concluida', 'cancelada')),
  due_date DATE NULL,
  service_location_id UUID NULL,
  team_id UUID NULL,
  assignee_type TEXT NOT NULL DEFAULT 'unassigned' CHECK (assignee_type IN ('professional', 'employee', 'team', 'unassigned')),
  assignee_id UUID NULL,
  assignee_label TEXT NOT NULL DEFAULT '',
  recurring_template_id UUID NULL,
  occurrence_key TEXT NULL,
  completed_at TIMESTAMPTZ NULL,
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, recurring_template_id) REFERENCES recurring_task_templates(organization_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_internal_tasks_org_occurrence_key
  ON internal_tasks (organization_id, occurrence_key)
  WHERE occurrence_key IS NOT NULL;

-- 18. Comunicados administrativos internos (nunca para discussão de prontuário clínico)
CREATE TABLE IF NOT EXISTS internal_announcements (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  body TEXT NOT NULL CHECK (length(trim(body)) > 0),
  severity TEXT NOT NULL DEFAULT 'informativo' CHECK (severity IN ('informativo', 'atencao', 'importante')),
  audience_scope TEXT NOT NULL DEFAULT 'toda_organizacao' CHECK (
    audience_scope IN ('toda_organizacao', 'unidade_especifica', 'equipe_especifica')
  ),
  target_id UUID NULL,
  target_label TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT '',
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_by_user_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id)
);

-- 19. Preferências individuais de ambiente isoladas por usuário
CREATE TABLE IF NOT EXISTS user_workspace_preferences (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL,
  default_route TEXT NOT NULL DEFAULT '/',
  default_service_location_id UUID NULL,
  agenda_default_view TEXT NOT NULL DEFAULT 'week' CHECK (agenda_default_view IN ('day', 'week')),
  compact_density BOOLEAN NOT NULL DEFAULT FALSE,
  show_operational_hints BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id),
  UNIQUE (organization_id, id)
);

-- 20. Extensão não destrutiva de `appointments` para vínculo opcional a local/sala/equipe/recursos
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS service_location_id UUID NULL,
  ADD COLUMN IF NOT EXISTS room_id UUID NULL,
  ADD COLUMN IF NOT EXISTS team_id UUID NULL,
  ADD COLUMN IF NOT EXISTS reserved_resource_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 21. Row-Level Security (ENABLE + FORCE) em TODAS as novas tabelas tenant-scoped
DO $$
DECLARE
  tbl TEXT;
  pkg17_tenant_tables TEXT[] := ARRAY[
    'organization_profiles',
    'departments',
    'care_rooms',
    'shared_resources',
    'resource_reservations',
    'travel_buffer_rules',
    'professional_schedule_versions',
    'absence_records',
    'professional_extended_profiles',
    'professional_org_links',
    'organization_teams',
    'access_invitations',
    'remuneration_conditions',
    'location_rental_agreements',
    'fee_calculation_records',
    'recurring_task_templates',
    'internal_tasks',
    'internal_announcements',
    'user_workspace_preferences'
  ];
BEGIN
  FOREACH tbl IN ARRAY pkg17_tenant_tables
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

-- 22. Índices operacionais direcionados
CREATE INDEX IF NOT EXISTS idx_resource_reservations_org_target_date
  ON resource_reservations (organization_id, target_type, target_id, date, start_time)
  WHERE status <> 'cancelada';

CREATE INDEX IF NOT EXISTS idx_schedule_versions_org_prof_active
  ON professional_schedule_versions (organization_id, professional_id, active, effective_from DESC);

CREATE INDEX IF NOT EXISTS idx_absence_records_org_subject_dates
  ON absence_records (organization_id, subject_type, subject_id, start_date, end_date)
  WHERE status <> 'cancelada';

CREATE INDEX IF NOT EXISTS idx_fee_calc_org_prof_date
  ON fee_calculation_records (organization_id, professional_id, reference_date DESC);

CREATE INDEX IF NOT EXISTS idx_internal_tasks_org_status_due
  ON internal_tasks (organization_id, status, due_date);

-- 23. Privilégios mínimos para `healthtech_app` (NUNCA SUPERUSER / NUNCA BYPASSRLS)
GRANT SELECT, INSERT, UPDATE ON
  organization_profiles,
  departments,
  care_rooms,
  shared_resources,
  resource_reservations,
  travel_buffer_rules,
  professional_schedule_versions,
  absence_records,
  professional_extended_profiles,
  professional_org_links,
  organization_teams,
  access_invitations,
  remuneration_conditions,
  location_rental_agreements,
  fee_calculation_records,
  recurring_task_templates,
  internal_tasks,
  internal_announcements,
  user_workspace_preferences
TO healthtech_app;

-- Bloqueio de exclusão física em entidades históricas e de governança
REVOKE DELETE ON
  organization_profiles,
  departments,
  care_rooms,
  shared_resources,
  resource_reservations,
  professional_schedule_versions,
  absence_records,
  professional_extended_profiles,
  professional_org_links,
  organization_teams,
  access_invitations,
  remuneration_conditions,
  location_rental_agreements,
  fee_calculation_records,
  recurring_task_templates,
  internal_tasks,
  internal_announcements
FROM healthtech_app;
