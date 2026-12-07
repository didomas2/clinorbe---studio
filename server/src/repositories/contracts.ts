import type { ApiPaginatedData, ApiPaginationParams } from '../../../shared/apiContracts';

// ============================================================================
// HEALTHTECH — CONTRATOS GRANULARES DE REPOSITÓRIOS DO BACKEND (HT-TEC-003)
// PROIBIDO replicar getStore()/saveStore() ou JSONB único no backend relacional.
// Cada operação consulta ou modifica exclusivamente as entidades necessárias
// sob contexto de organização validado pelo servidor.
// ============================================================================

export interface TenantScope {
  organizationId: string;
  clinicId?: string;
  actorUserId?: string;
}

export interface OrganizationEntity {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended' | 'archived';
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClinicEntity {
  id: string;
  organizationId: string;
  name: string;
  tradeName: string;
  phone: string;
  email: string;
  address: string;
  businessHours: string;
  timezone: string;
  locale: 'pt-BR';
  currency: 'BRL';
  active: boolean;
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProfessionalEntity {
  id: string;
  organizationId: string;
  clinicId: string;
  name: string;
  category: string;
  specialty: string;
  council: string;
  registrationNumber: string;
  phone: string;
  email: string;
  active: boolean;
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface PatientEntity {
  id: string;
  organizationId: string;
  clinicId: string;
  internalCode: string;
  fullName: string;
  socialName?: string;
  birthDate?: string;
  sex: 'feminino' | 'masculino' | 'outro' | 'nao_informar';
  phone: string;
  secondaryPhone?: string;
  email: string;
  cpf?: string;
  address?: string;
  contactReason?: string;
  origin?: string;
  referral?: string;
  guardianName?: string;
  guardianContact?: string;
  administrativeNotes?: string;
  status: 'active' | 'inactive';
  registrationCompleteness?: 'complete' | 'incomplete';
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePatientDto {
  clinicId?: string;
  fullName: string;
  socialName?: string;
  birthDate?: string | null;
  sex: 'feminino' | 'masculino' | 'outro' | 'nao_informar';
  phone: string;
  secondaryPhone?: string;
  email?: string;
  cpf?: string;
  address?: string;
  contactReason?: string;
  origin?: string;
  referral?: string;
  guardianName?: string;
  guardianContact?: string;
  administrativeNotes?: string;
  status?: 'active' | 'inactive';
  registrationCompleteness?: 'complete' | 'incomplete';
}

export interface UpdatePatientDto extends Partial<CreatePatientDto> {
  expectedRowVersion: number;
}

export interface PatientListFilter {
  search?: string;
  status?: 'active' | 'inactive' | 'all';
  sortBy?: 'full_name' | 'created_at';
  sortOrder?: 'asc' | 'desc';
}

export interface AvailabilitySlot {
  startTime: string;
  endTime: string;
}

export interface ProfessionalAvailabilityEntity {
  id: string;
  organizationId: string;
  clinicId: string;
  professionalId: string;
  weekday: number; // 0..6
  enabled: boolean;
  slots: AvailabilitySlot[];
  defaultDurationMinutes: number;
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertAvailabilityDto {
  clinicId?: string;
  professionalId: string;
  weekday: number;
  enabled: boolean;
  slots: AvailabilitySlot[];
  defaultDurationMinutes: number;
}

export interface ScheduleBlockEntity {
  id: string;
  organizationId: string;
  clinicId: string;
  professionalId?: string;
  title: string;
  blockType: 'restritivo' | 'flexivel';
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  active: boolean;
}

export type AppointmentModalityEntity = 'presencial' | 'teleconsulta';

export interface TeleconsultationDetailsEntity {
  meetingUrl: string;
  platformLabel?: string;
  patientConsentRecorded: boolean;
  patientConsentRecordedAt?: string;
  patientConsentNotes?: string;
  guardianParticipation: boolean;
  guardianName?: string;
  guardianRelationship?: string;
  notes?: string;
}

export interface AppointmentEntity {
  id: string;
  organizationId: string;
  clinicId: string;
  patientId: string;
  professionalId: string;
  procedureId?: string;
  date: string;
  startTime: string;
  endTime: string;
  type:
    | 'consulta'
    | 'avaliacao'
    | 'retorno'
    | 'procedimento'
    | 'cirurgia'
    | 'pos_operatorio'
    | 'teleconsulta';
  status: 'agendado' | 'confirmado' | 'em_atendimento' | 'concluido' | 'cancelado' | 'nao_compareceu';
  notes: string;
  modality?: AppointmentModalityEntity;
  teleconsultation?: TeleconsultationDetailsEntity;
  isOverbooking: boolean;
  overbookingReason?: string;
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAppointmentDto {
  clinicId?: string;
  patientId: string;
  professionalId: string;
  procedureId?: string;
  date: string;
  startTime: string;
  endTime: string;
  type: AppointmentEntity['type'];
  status?: AppointmentEntity['status'];
  notes?: string;
  modality?: AppointmentModalityEntity;
  teleconsultation?: TeleconsultationDetailsEntity;
  allowOverbooking?: boolean;
  overbookingReason?: string;
}

export interface UpdateAppointmentDto {
  date?: string;
  startTime?: string;
  endTime?: string;
  type?: AppointmentEntity['type'];
  status?: AppointmentEntity['status'];
  notes?: string;
  modality?: AppointmentModalityEntity;
  teleconsultation?: TeleconsultationDetailsEntity | null;
  allowOverbooking?: boolean;
  overbookingReason?: string;
  expectedRowVersion: number;
}

export interface AppointmentListFilter {
  professionalId?: string;
  patientId?: string;
  dateFrom?: string;
  dateTo?: string;
  status?: string;
}

export interface ClinicalNoteAmendmentEntity {
  id: string;
  organizationId: string;
  clinicalNoteId: string;
  professionalId: string;
  reason: string;
  content: string;
  createdAt: string;
}

export interface ClinicalNoteEntity {
  id: string;
  organizationId: string;
  clinicId: string;
  patientId: string;
  professionalId: string;
  recordedAt: string;
  reason: string;
  description: string;
  conduct: string;
  guidance: string;
  status: 'rascunho' | 'finalizado';
  finalizedAt?: string;
  amendments: ClinicalNoteAmendmentEntity[];
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetEntity {
  id: string;
  organizationId: string;
  clinicId: string;
  patientId: string;
  title: string;
  status: 'rascunho' | 'enviado' | 'aceito' | 'recusado' | 'convertido' | 'cancelado';
  totalCents: number;
  convertedReceivableId?: string;
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReceivableTitleEntity {
  id: string;
  organizationId: string;
  clinicId: string;
  patientId?: string;
  budgetId?: string;
  description: string;
  competenceDate: string;
  totalAmountCents: number;
  paidAmountCents: number;
  status: 'pendente' | 'parcial' | 'recebido' | 'vencido' | 'cancelado' | 'estornado';
  rowVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialAccountEntity {
  id: string;
  organizationId: string;
  clinicId: string;
  name: string;
  initialBalanceCents: number;
  initialBalanceDate: string;
  currentBalanceCents: number;
  rowVersion: number;
}

export interface FinancialMovementEntity {
  id: string;
  organizationId: string;
  clinicId: string;
  accountId: string;
  direction: 'in' | 'out';
  amountCents: number;
  movementDate: string;
  description: string;
  isTransfer: boolean;
  isReversal: boolean;
  affectsOperationalResult: boolean;
  referenceType?: string;
  referenceId?: string;
  createdAt: string;
}

export interface InventoryBalanceEntity {
  id: string;
  organizationId: string;
  productId: string;
  locationId: string;
  ownershipType: 'clinica' | 'proprio_profissional' | 'consignado' | 'hospital' | 'terceiros';
  quantityScaled: number;
  unitCostCents: number;
  rowVersion: number;
}

export interface InventoryMovementEntity {
  id: string;
  organizationId: string;
  productId: string;
  locationId: string;
  movementType: string;
  ownershipType: InventoryBalanceEntity['ownershipType'];
  quantityScaled: number;
  unitCostCents: number;
  idempotencyKey?: string;
  createdAt: string;
}

export interface PricingMaterialEntity {
  id: string;
  organizationId: string;
  name: string;
  unit: string;
  unitCostCents: number;
  rowVersion: number;
  updatedAt: string;
}

export interface PricingSnapshotEntity {
  id: string;
  organizationId: string;
  materialId: string;
  capturedUnitCostCents: number;
  suggestedPriceCents: number;
  createdAt: string;
}

export interface AuditEventEntity {
  id: string;
  organizationId: string;
  clinicId?: string;
  actorUserId?: string;
  entityType: string;
  entityId: string;
  action: string;
  source: string;
  beforeVersion?: number;
  afterVersion?: number;
  occurredAt: string;
}

export interface RelationalBackendAdapter {
  readonly engine: 'postgresql' | 'in_memory_test_only';

  // Organização, Clínica e Profissionais
  getOrganization(scope: TenantScope): Promise<OrganizationEntity | null>;
  listClinics(scope: TenantScope): Promise<ClinicEntity[]>;
  listProfessionals(scope: TenantScope): Promise<ProfessionalEntity[]>;

  // Pacientes (granular + paginado + versão otimista)
  listPatients(
    scope: TenantScope,
    filter: PatientListFilter,
    pagination: ApiPaginationParams
  ): Promise<ApiPaginatedData<PatientEntity>>;
  getPatientById(scope: TenantScope, patientId: string): Promise<PatientEntity | null>;
  createPatient(scope: TenantScope, dto: CreatePatientDto): Promise<PatientEntity>;
  updatePatient(
    scope: TenantScope,
    patientId: string,
    dto: UpdatePatientDto
  ): Promise<PatientEntity>;
  archivePatient(
    scope: TenantScope,
    patientId: string,
    status: 'active' | 'inactive',
    expectedRowVersion: number
  ): Promise<PatientEntity>;

  // Disponibilidade & Bloqueios
  listAvailabilities(
    scope: TenantScope,
    professionalId?: string
  ): Promise<ProfessionalAvailabilityEntity[]>;
  upsertAvailability(
    scope: TenantScope,
    dto: UpsertAvailabilityDto
  ): Promise<ProfessionalAvailabilityEntity>;
  createScheduleBlock(
    scope: TenantScope,
    block: Omit<ScheduleBlockEntity, 'id' | 'organizationId'>
  ): Promise<ScheduleBlockEntity>;

  // Agendamentos (concorrência + conflitos + bloqueios + encaixe autorizado)
  listAppointments(
    scope: TenantScope,
    filter: AppointmentListFilter,
    pagination: ApiPaginationParams
  ): Promise<ApiPaginatedData<AppointmentEntity>>;
  getAppointmentById(scope: TenantScope, appointmentId: string): Promise<AppointmentEntity | null>;
  createAppointment(scope: TenantScope, dto: CreateAppointmentDto): Promise<AppointmentEntity>;
  updateAppointment(
    scope: TenantScope,
    appointmentId: string,
    dto: UpdateAppointmentDto
  ): Promise<AppointmentEntity>;

  // Prontuário Clínico (imutabilidade de finalizados + retificação)
  createClinicalNote(
    scope: TenantScope,
    input: Omit<
      ClinicalNoteEntity,
      'id' | 'organizationId' | 'amendments' | 'rowVersion' | 'createdAt' | 'updatedAt'
    >
  ): Promise<ClinicalNoteEntity>;
  getClinicalNoteById(scope: TenantScope, noteId: string): Promise<ClinicalNoteEntity | null>;
  updateClinicalNote(
    scope: TenantScope,
    noteId: string,
    patch: { description?: string; conduct?: string; guidance?: string; status?: 'rascunho' | 'finalizado'; expectedRowVersion: number }
  ): Promise<ClinicalNoteEntity>;
  addClinicalNoteAmendment(
    scope: TenantScope,
    noteId: string,
    input: { professionalId: string; reason: string; content: string }
  ): Promise<ClinicalNoteAmendmentEntity>;

  // Operações Financeiras Transacionais e Idempotentes
  convertBudgetToReceivable(
    scope: TenantScope,
    budgetId: string,
    options?: { idempotencyKey?: string; competenceDate?: string }
  ): Promise<{ budget: BudgetEntity; receivable: ReceivableTitleEntity; replayed: boolean }>;
  registerReceiptIdempotent(
    scope: TenantScope,
    input: {
      receivableId: string;
      accountId: string;
      amountCents: number;
      receiptDate: string;
      idempotencyKey: string;
    }
  ): Promise<{
    receivable: ReceivableTitleEntity;
    movement: FinancialMovementEntity;
    replayed: boolean;
  }>;
  executeAccountTransfer(
    scope: TenantScope,
    input: {
      fromAccountId: string;
      toAccountId: string;
      amountCents: number;
      transferDate: string;
      notes?: string;
      simulateMidTransactionFailure?: boolean;
    }
  ): Promise<{ outMovement: FinancialMovementEntity; inMovement: FinancialMovementEntity }>;
  listFinancialAccounts(scope: TenantScope): Promise<FinancialAccountEntity[]>;
  listFinancialMovements(
    scope: TenantScope,
    pagination: ApiPaginationParams
  ): Promise<ApiPaginatedData<FinancialMovementEntity>>;

  // Estoque Concorrente e Preservação Histórica de Custos
  consumeStockAtomic(
    scope: TenantScope,
    input: {
      productId: string;
      locationId: string;
      quantityScaled: number;
      idempotencyKey?: string;
    }
  ): Promise<{ balance: InventoryBalanceEntity; movement: InventoryMovementEntity }>;
  getStockBalance(
    scope: TenantScope,
    productId: string,
    locationId: string
  ): Promise<InventoryBalanceEntity | null>;

  // Precificação — atualização de custo atual sem alterar snapshots históricos
  updatePricingMaterialCost(
    scope: TenantScope,
    materialId: string,
    nextUnitCostCents: number,
    expectedRowVersion: number
  ): Promise<PricingMaterialEntity>;
  listPricingSnapshots(scope: TenantScope): Promise<PricingSnapshotEntity[]>;

  // Auditoria
  listAuditEvents(scope: TenantScope, entityId?: string): Promise<AuditEventEntity[]>;
}

/**
 * Contrato transacional preparado para futura persistência PostgreSQL de conciliação de convênios (HT-BUG-012).
 * Garante atomicidade entre conciliação, liquidação multi-parcelas, recebimento em caixa (somente valor depositado),
 * retenções/descontos documentais, estornos compensatórios e idempotência por organização.
 */
export interface InsuranceReconciliationTransactionalInput {
  operatorId: string;
  targetKind: 'lote' | 'guia' | 'item' | 'titulo';
  batchId?: string;
  guideId?: string;
  guideItemId?: string;
  receivableTitleId?: string;
  financialAccountId?: string;
  paymentMethodId?: string;
  idempotencyKey: string;
  reversedReconciliationId?: string;
  expectedValueCents: number;
  approvedValueCents: number;
  depositedValueCents: number;
  retentionCents: number;
  contractualDiscountCents: number;
  glosaCents: number;
  unidentifiedValueCents: number;
  reversalCents: number;
  divergenceType: string;
  retentionJustification?: string;
  reconciliationDate: string;
  responsibleName: string;
  notes?: string;
}

export interface InsuranceReconciliationTransactionalResult {
  reconciliationId: string;
  replayed: boolean;
  outstandingBalanceCents: number;
  cashMovementIds: string[];
  receiptRecordIds: string[];
  reversalRecordId?: string;
  updatedReceivableStatus?: string;
  updatedGuideStatus?: string;
}

export interface InsuranceBillingTransactionalContract {
  recordInsuranceReconciliationAtomic(
    scope: TenantScope,
    input: InsuranceReconciliationTransactionalInput
  ): Promise<InsuranceReconciliationTransactionalResult>;
}

