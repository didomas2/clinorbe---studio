-- ============================================================================
-- Migration 003: Pacientes, Responsáveis, Agenda, Disponibilidade, Bloqueios,
-- Lista de Espera, Catálogo de Procedimentos e Planos de Tratamento
-- HealthTech — Pacote 015 (V0.8.1)
-- ============================================================================

CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  internal_code TEXT NOT NULL CHECK (length(trim(internal_code)) > 0),
  full_name TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  social_name TEXT NULL,
  birth_date DATE NOT NULL CHECK (birth_date <= CURRENT_DATE AND birth_date >= DATE '1900-01-01'),
  sex TEXT NOT NULL CHECK (sex IN ('feminino', 'masculino', 'outro', 'nao_informar')),
  phone TEXT NOT NULL CHECK (length(trim(phone)) > 0),
  secondary_phone TEXT NULL,
  email TEXT NOT NULL DEFAULT '',
  cpf TEXT NOT NULL DEFAULT '',
  additional_document TEXT NULL,
  address TEXT NOT NULL DEFAULT '',
  emergency_contact TEXT NULL,
  contact_preference TEXT NOT NULL DEFAULT 'nao_informado' CHECK (
    contact_preference IN ('whatsapp', 'ligacao', 'sms', 'email', 'nao_informado')
  ),
  origin TEXT NULL,
  referral TEXT NULL,
  reference_professional_id UUID NULL,
  insurance_name TEXT NULL,
  guardian_name TEXT NOT NULL DEFAULT '',
  guardian_contact TEXT NOT NULL DEFAULT '',
  administrative_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, internal_code),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, reference_professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS patient_guardians (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  relationship TEXT NOT NULL CHECK (length(trim(relationship)) > 0),
  phone TEXT NOT NULL CHECK (length(trim(phone)) > 0),
  email TEXT NULL,
  is_legal_guardian BOOLEAN NOT NULL DEFAULT FALSE,
  is_financial_responsible BOOLEAN NOT NULL DEFAULT FALSE,
  is_primary_contact BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS patient_guardian_history (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  changed_by_name TEXT NULL,
  snapshot_guardians_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  legacy_guardian_name TEXT NULL,
  legacy_guardian_contact TEXT NULL,
  note TEXT NULL,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS professional_availabilities (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  slots_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (default_duration_minutes BETWEEN 5 AND 720),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, clinic_id, professional_id, weekday),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS schedule_blocks (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  professional_id UUID NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  block_type TEXT NOT NULL CHECK (block_type IN ('restritivo', 'flexivel')),
  recurrence TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none', 'weekly')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date >= start_date),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL CHECK (end_time > start_time),
  weekdays_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS procedures (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  code TEXT NOT NULL CHECK (length(trim(code)) > 0),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  category TEXT NOT NULL DEFAULT '',
  specialty TEXT NOT NULL DEFAULT '',
  classification TEXT NOT NULL CHECK (classification IN ('consulta', 'procedimento', 'cirurgia', 'exame', 'outro')),
  default_duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (default_duration_minutes BETWEEN 5 AND 720),
  description TEXT NOT NULL DEFAULT '',
  observations TEXT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  financial_prep_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, code),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS treatment_plans (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  status TEXT NOT NULL CHECK (status IN ('rascunho', 'proposto', 'aprovado', 'em_andamento', 'concluido', 'cancelado')),
  notes TEXT NOT NULL DEFAULT '',
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NOT NULL,
  procedure_id UUID NULL,
  treatment_plan_id UUID NULL,
  appointment_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL CHECK (end_time > start_time),
  type TEXT NOT NULL CHECK (
    type IN ('consulta', 'avaliacao', 'retorno', 'procedimento', 'cirurgia', 'pos_operatorio')
  ),
  status TEXT NOT NULL CHECK (
    status IN ('agendado', 'confirmado', 'em_atendimento', 'concluido', 'cancelado', 'nao_compareceu')
  ),
  notes TEXT NOT NULL DEFAULT '',
  procedure_snapshot_json JSONB NULL,
  is_overbooking BOOLEAN NOT NULL DEFAULT FALSE,
  overbooking_auth_json JSONB NULL,
  out_of_schedule_auth_json JSONB NULL,
  flexible_block_auth_json JSONB NULL,
  reschedule_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by_user_id UUID NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  -- FKs compostas garantem que paciente, profissional e procedimento pertencem à MESMA organização
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, procedure_id) REFERENCES procedures(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, treatment_plan_id) REFERENCES treatment_plans(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS treatment_plan_stages (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  treatment_plan_id UUID NOT NULL,
  procedure_id UUID NULL,
  appointment_id UUID NULL,
  stage_order INTEGER NOT NULL CHECK (stage_order >= 1),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  status TEXT NOT NULL CHECK (status IN ('pendente', 'agendada', 'concluida', 'cancelada')),
  completed_at TIMESTAMPTZ NULL,
  notes TEXT NOT NULL DEFAULT '',
  FOREIGN KEY (organization_id, treatment_plan_id) REFERENCES treatment_plans(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, procedure_id) REFERENCES procedures(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, appointment_id) REFERENCES appointments(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS waitlist_entries (
  id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  clinic_id UUID NOT NULL,
  patient_id UUID NOT NULL,
  professional_id UUID NULL,
  procedure_id UUID NULL,
  preferred_dates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  preferred_period TEXT NOT NULL DEFAULT 'qualquer',
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('baixa', 'normal', 'alta', 'urgente')),
  status TEXT NOT NULL DEFAULT 'aguardando' CHECK (status IN ('aguardando', 'contatado', 'agendado', 'cancelado')),
  notes TEXT NOT NULL DEFAULT '',
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, clinic_id) REFERENCES clinics(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, procedure_id) REFERENCES procedures(organization_id, id) ON DELETE RESTRICT
);
