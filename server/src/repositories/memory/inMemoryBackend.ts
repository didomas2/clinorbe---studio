import crypto from 'node:crypto';
import type { ApiPaginatedData, ApiPaginationParams } from '../../../../shared/apiContracts';
import { hasTimeOverlap } from '../../../../src/domain/appointmentRules';
import {
  HISTORICAL_OR_TERMINAL_APPOINTMENT_STATUSES,
  hasTeleconsultationMetadata,
  validateTeleconsultationInput,
} from '../../../../src/domain/teleconsultationRules';
import { AppError } from '../../middleware/errorHandler';
import type {
  AppointmentEntity,
  AuditEventEntity,
  BudgetEntity,
  ClinicEntity,
  ClinicalNoteAmendmentEntity,
  ClinicalNoteEntity,
  FinancialAccountEntity,
  FinancialMovementEntity,
  InventoryBalanceEntity,
  InventoryMovementEntity,
  OrganizationEntity,
  PatientEntity,
  PricingMaterialEntity,
  PricingSnapshotEntity,
  ProfessionalAvailabilityEntity,
  ProfessionalEntity,
  ReceivableTitleEntity,
  RelationalBackendAdapter,
  ScheduleBlockEntity,
  TenantScope,
} from '../contracts';

// ============================================================================
// HEALTHTECH — ADAPTADOR RELACIONAL EM MEMÓRIA (APENAS PARA TESTES UNITÁRIOS/API)
// IMPORTANTE (HT-DEV-PRM-015-AD01 Seção 8):
// Este adaptador NÃO substitui PostgreSQL nem comprova execução de SQL/RLS real.
// Ele implementa estritamente o mesmo contrato granular por entidade para testar
// validações da API HTTP, isolamento lógico, rollback, idempotência e concorrência
// em ambientes onde o servidor PostgreSQL local não está instalado.
// ============================================================================

export interface InMemorySeedDataset {
  organizations: OrganizationEntity[];
  clinics: ClinicEntity[];
  professionals: ProfessionalEntity[];
  patients: PatientEntity[];
  availabilities: ProfessionalAvailabilityEntity[];
  scheduleBlocks: ScheduleBlockEntity[];
  appointments: AppointmentEntity[];
  clinicalNotes: ClinicalNoteEntity[];
  budgets: BudgetEntity[];
  receivables: ReceivableTitleEntity[];
  financialAccounts: FinancialAccountEntity[];
  financialMovements: FinancialMovementEntity[];
  inventoryBalances: InventoryBalanceEntity[];
  inventoryMovements: InventoryMovementEntity[];
  pricingMaterials: PricingMaterialEntity[];
  pricingSnapshots: PricingSnapshotEntity[];
  auditEvents: AuditEventEntity[];
  idempotencyResponses: Record<string, unknown>;
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class InMemoryRelationalBackend implements RelationalBackendAdapter {
  readonly engine = 'in_memory_test_only' as const;
  private state: InMemorySeedDataset;
  private lockChain: Promise<void> = Promise.resolve();

  constructor(initial?: Partial<InMemorySeedDataset>) {
    this.state = {
      organizations: deepClone(initial?.organizations ?? []),
      clinics: deepClone(initial?.clinics ?? []),
      professionals: deepClone(initial?.professionals ?? []),
      patients: deepClone(initial?.patients ?? []),
      availabilities: deepClone(initial?.availabilities ?? []),
      scheduleBlocks: deepClone(initial?.scheduleBlocks ?? []),
      appointments: deepClone(initial?.appointments ?? []),
      clinicalNotes: deepClone(initial?.clinicalNotes ?? []),
      budgets: deepClone(initial?.budgets ?? []),
      receivables: deepClone(initial?.receivables ?? []),
      financialAccounts: deepClone(initial?.financialAccounts ?? []),
      financialMovements: deepClone(initial?.financialMovements ?? []),
      inventoryBalances: deepClone(initial?.inventoryBalances ?? []),
      inventoryMovements: deepClone(initial?.inventoryMovements ?? []),
      pricingMaterials: deepClone(initial?.pricingMaterials ?? []),
      pricingSnapshots: deepClone(initial?.pricingSnapshots ?? []),
      auditEvents: deepClone(initial?.auditEvents ?? []),
      idempotencyResponses: deepClone(initial?.idempotencyResponses ?? {}),
    };
  }

  /** Serializa transações concorrentes e garante rollback integral em caso de exceção. */
  private async runAtomic<T>(fn: () => Promise<T> | T): Promise<T> {
    let release!: () => void;
    const nextLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.lockChain;
    this.lockChain = prev.then(() => nextLock);
    await prev;

    const rollbackSnapshot = deepClone(this.state);
    try {
      const result = await fn();
      return result;
    } catch (err) {
      this.state = rollbackSnapshot;
      throw err;
    } finally {
      release();
    }
  }

  private pushAudit(
    scope: TenantScope,
    params: {
      clinicId?: string;
      entityType: string;
      entityId: string;
      action: string;
      beforeVersion?: number;
      afterVersion?: number;
    }
  ): void {
    this.state.auditEvents.push({
      id: crypto.randomUUID(),
      organizationId: scope.organizationId,
      clinicId: params.clinicId ?? scope.clinicId,
      actorUserId: scope.actorUserId,
      entityType: params.entityType,
      entityId: params.entityId,
      action: params.action,
      source: 'api_v1',
      beforeVersion: params.beforeVersion,
      afterVersion: params.afterVersion,
      occurredAt: new Date().toISOString(),
    });
  }

  private resolveClinicId(scope: TenantScope, requested?: string): string {
    const target = requested ?? scope.clinicId;
    if (target) {
      const found = this.state.clinics.find(
        (c) => c.organizationId === scope.organizationId && c.id === target
      );
      if (!found) {
        throw new AppError({
          statusCode: 422,
          code: 'INTEGRITY_ERROR',
          message: 'Unidade clínica não pertence à organização autorizada.',
        });
      }
      return found.id;
    }
    const first = this.state.clinics.find(
      (c) => c.organizationId === scope.organizationId && c.active
    );
    if (!first) {
      throw new AppError({
        statusCode: 422,
        code: 'INTEGRITY_ERROR',
        message: 'Nenhuma clínica ativa cadastrada na organização.',
      });
    }
    return first.id;
  }

  async getOrganization(scope: TenantScope): Promise<OrganizationEntity | null> {
    const org = this.state.organizations.find((o) => o.id === scope.organizationId);
    return org ? deepClone(org) : null;
  }

  async listClinics(scope: TenantScope): Promise<ClinicEntity[]> {
    return deepClone(
      this.state.clinics.filter((c) => c.organizationId === scope.organizationId)
    );
  }

  async listProfessionals(scope: TenantScope): Promise<ProfessionalEntity[]> {
    return deepClone(
      this.state.professionals.filter((p) => p.organizationId === scope.organizationId)
    );
  }

  async listPatients(
    scope: TenantScope,
    filter: {
      search?: string;
      status?: 'active' | 'inactive' | 'all';
      sortBy?: 'full_name' | 'created_at';
      sortOrder?: 'asc' | 'desc';
    },
    pagination: ApiPaginationParams
  ): Promise<ApiPaginatedData<PatientEntity>> {
    let rows = this.state.patients.filter((p) => p.organizationId === scope.organizationId);
    if (filter.status && filter.status !== 'all') {
      rows = rows.filter((p) => p.status === filter.status);
    }
    if (filter.search && filter.search.trim()) {
      const q = filter.search.trim().toLowerCase();
      const digits = q.replace(/\D/g, '');
      rows = rows.filter(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          p.internalCode.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q) ||
          (p.cpf ?? '').toLowerCase().includes(q) ||
          (digits.length >= 3 &&
            (p.phone.replace(/\D/g, '').includes(digits) ||
              (p.cpf ?? '').replace(/\D/g, '').includes(digits)))
      );
    }
    const dir = filter.sortOrder === 'desc' ? -1 : 1;
    rows = [...rows].sort((a, b) => {
      const cmp =
        filter.sortBy === 'created_at'
          ? a.createdAt.localeCompare(b.createdAt)
          : a.fullName.localeCompare(b.fullName, 'pt-BR');
      return cmp !== 0 ? cmp * dir : a.id.localeCompare(b.id);
    });

    const totalItems = rows.length;
    const offset = (pagination.page - 1) * pagination.pageSize;
    return {
      items: deepClone(rows.slice(offset, offset + pagination.pageSize)),
      totalItems,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalPages: Math.max(1, Math.ceil(totalItems / pagination.pageSize)),
    };
  }

  async getPatientById(scope: TenantScope, patientId: string): Promise<PatientEntity | null> {
    const found = this.state.patients.find(
      (p) => p.organizationId === scope.organizationId && p.id === patientId
    );
    return found ? deepClone(found) : null;
  }

  async createPatient(
    scope: TenantScope,
    dto: Parameters<RelationalBackendAdapter['createPatient']>[1]
  ): Promise<PatientEntity> {
    return this.runAtomic(() => {
      const clinicId = this.resolveClinicId(scope, dto.clinicId);
      const orgPatients = this.state.patients.filter(
        (p) => p.organizationId === scope.organizationId
      );
      const normalizedCpf = (dto.cpf ?? '').replace(/\D/g, '');
      if (normalizedCpf.length === 11 && !/^(\d)\1{10}$/.test(normalizedCpf)) {
        const duplicateCpfPatient = orgPatients.find((p) => {
          const existingDigits = (p.cpf ?? '').replace(/\D/g, '');
          return existingDigits === normalizedCpf;
        });
        if (duplicateCpfPatient) {
          throw new AppError({
            statusCode: 409,
            code: 'DUPLICATE_CPF',
            message: `Já existe um paciente cadastrado com este CPF nesta organização (${duplicateCpfPatient.fullName} — ${duplicateCpfPatient.internalCode}).`,
          });
        }
      }
      const maxNum = orgPatients.reduce((acc, p) => {
        const digits = Number(p.internalCode.replace(/\D/g, '') || '0');
        return Number.isFinite(digits) ? Math.max(acc, digits) : acc;
      }, 0);
      const now = new Date().toISOString();
      const normalizedBirthDate =
        typeof dto.birthDate === 'string' && dto.birthDate.trim().length > 0
          ? dto.birthDate.trim()
          : undefined;
      const created: PatientEntity = {
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        clinicId,
        internalCode: `PAC-${String(maxNum + 1).padStart(4, '0')}`,
        fullName: dto.fullName,
        socialName: dto.socialName,
        birthDate: normalizedBirthDate,
        sex: dto.sex,
        phone: dto.phone,
        secondaryPhone: dto.secondaryPhone,
        email: dto.email ?? '',
        cpf: dto.cpf,
        address: dto.address,
        contactReason: dto.contactReason,
        origin: dto.origin,
        referral: dto.referral,
        guardianName: dto.guardianName,
        guardianContact: dto.guardianContact,
        administrativeNotes: dto.administrativeNotes,
        status: dto.status ?? 'active',
        registrationCompleteness: normalizedBirthDate ? 'complete' : 'incomplete',
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.patients.push(created);
      this.pushAudit(scope, {
        clinicId,
        entityType: 'patient',
        entityId: created.id,
        action: 'create',
        afterVersion: 1,
      });
      return deepClone(created);
    });
  }

  async updatePatient(
    scope: TenantScope,
    patientId: string,
    dto: Parameters<RelationalBackendAdapter['updatePatient']>[2]
  ): Promise<PatientEntity> {
    return this.runAtomic(() => {
      const idx = this.state.patients.findIndex(
        (p) => p.organizationId === scope.organizationId && p.id === patientId
      );
      if (idx === -1) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Paciente não encontrado.',
        });
      }
      const existing = this.state.patients[idx];
      if (existing.rowVersion !== dto.expectedRowVersion) {
        throw new AppError({
          statusCode: 409,
          code: 'VERSION_CONFLICT',
          message:
            'Conflito de concorrência: o registro foi alterado por outra operação. Recarregue antes de salvar.',
          retryable: true,
        });
      }
      const nextCpfRaw = dto.cpf ?? existing.cpf ?? '';
      const nextCpfDigits = nextCpfRaw.replace(/\D/g, '');
      const existingCpfDigits = (existing.cpf ?? '').replace(/\D/g, '');
      if (
        nextCpfDigits.length === 11 &&
        !/^(\d)\1{10}$/.test(nextCpfDigits) &&
        nextCpfDigits !== existingCpfDigits
      ) {
        const duplicateCpfPatient = this.state.patients.find(
          (p) =>
            p.organizationId === scope.organizationId &&
            p.id !== existing.id &&
            (p.cpf ?? '').replace(/\D/g, '') === nextCpfDigits
        );
        if (duplicateCpfPatient) {
          throw new AppError({
            statusCode: 409,
            code: 'DUPLICATE_CPF',
            message: `Já existe outro paciente cadastrado com este CPF nesta organização (${duplicateCpfPatient.fullName} — ${duplicateCpfPatient.internalCode}).`,
          });
        }
      }
      const nextBirthDate =
        dto.birthDate === undefined
          ? existing.birthDate
          : dto.birthDate === null || dto.birthDate.trim() === ''
            ? undefined
            : dto.birthDate.trim();
      const updated: PatientEntity = {
        ...existing,
        fullName: dto.fullName ?? existing.fullName,
        socialName: dto.socialName ?? existing.socialName,
        birthDate: nextBirthDate,
        sex: dto.sex ?? existing.sex,
        phone: dto.phone ?? existing.phone,
        secondaryPhone: dto.secondaryPhone ?? existing.secondaryPhone,
        email: dto.email ?? existing.email,
        cpf: dto.cpf ?? existing.cpf,
        address: dto.address ?? existing.address,
        contactReason: dto.contactReason ?? existing.contactReason,
        origin: dto.origin ?? existing.origin,
        referral: dto.referral ?? existing.referral,
        guardianName: dto.guardianName ?? existing.guardianName,
        guardianContact: dto.guardianContact ?? existing.guardianContact,
        administrativeNotes: dto.administrativeNotes ?? existing.administrativeNotes,
        status: dto.status ?? existing.status,
        registrationCompleteness: nextBirthDate ? 'complete' : 'incomplete',
        rowVersion: existing.rowVersion + 1,
        updatedAt: new Date().toISOString(),
      };
      this.state.patients[idx] = updated;
      this.pushAudit(scope, {
        clinicId: updated.clinicId,
        entityType: 'patient',
        entityId: updated.id,
        action: 'update',
        beforeVersion: existing.rowVersion,
        afterVersion: updated.rowVersion,
      });
      return deepClone(updated);
    });
  }

  async archivePatient(
    scope: TenantScope,
    patientId: string,
    status: 'active' | 'inactive',
    expectedRowVersion: number
  ): Promise<PatientEntity> {
    return this.updatePatient(scope, patientId, { status, expectedRowVersion });
  }

  async listAvailabilities(
    scope: TenantScope,
    professionalId?: string
  ): Promise<ProfessionalAvailabilityEntity[]> {
    return deepClone(
      this.state.availabilities.filter(
        (a) =>
          a.organizationId === scope.organizationId &&
          (!professionalId || a.professionalId === professionalId)
      )
    );
  }

  async upsertAvailability(
    scope: TenantScope,
    dto: Parameters<RelationalBackendAdapter['upsertAvailability']>[1]
  ): Promise<ProfessionalAvailabilityEntity> {
    return this.runAtomic(() => {
      const clinicId = this.resolveClinicId(scope, dto.clinicId);
      const prof = this.state.professionals.find(
        (p) => p.organizationId === scope.organizationId && p.id === dto.professionalId
      );
      if (!prof) {
        throw new AppError({
          statusCode: 422,
          code: 'INTEGRITY_ERROR',
          message: 'Profissional não pertence à organização autorizada.',
        });
      }
      const idx = this.state.availabilities.findIndex(
        (a) =>
          a.organizationId === scope.organizationId &&
          a.clinicId === clinicId &&
          a.professionalId === dto.professionalId &&
          a.weekday === dto.weekday
      );
      const now = new Date().toISOString();
      if (idx >= 0) {
        const prev = this.state.availabilities[idx];
        const next: ProfessionalAvailabilityEntity = {
          ...prev,
          enabled: dto.enabled,
          slots: dto.slots,
          defaultDurationMinutes: dto.defaultDurationMinutes,
          rowVersion: prev.rowVersion + 1,
          updatedAt: now,
        };
        this.state.availabilities[idx] = next;
        return deepClone(next);
      }
      const created: ProfessionalAvailabilityEntity = {
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        clinicId,
        professionalId: dto.professionalId,
        weekday: dto.weekday,
        enabled: dto.enabled,
        slots: dto.slots,
        defaultDurationMinutes: dto.defaultDurationMinutes,
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.availabilities.push(created);
      return deepClone(created);
    });
  }

  async createScheduleBlock(
    scope: TenantScope,
    block: Omit<ScheduleBlockEntity, 'id' | 'organizationId'>
  ): Promise<ScheduleBlockEntity> {
    return this.runAtomic(() => {
      const clinicId = this.resolveClinicId(scope, block.clinicId);
      const created: ScheduleBlockEntity = {
        ...block,
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        clinicId,
      };
      this.state.scheduleBlocks.push(created);
      return deepClone(created);
    });
  }

  async listAppointments(
    scope: TenantScope,
    filter: {
      professionalId?: string;
      patientId?: string;
      dateFrom?: string;
      dateTo?: string;
      status?: string;
    },
    pagination: ApiPaginationParams
  ): Promise<ApiPaginatedData<AppointmentEntity>> {
    let rows = this.state.appointments.filter((a) => a.organizationId === scope.organizationId);
    if (filter.professionalId) rows = rows.filter((a) => a.professionalId === filter.professionalId);
    if (filter.patientId) rows = rows.filter((a) => a.patientId === filter.patientId);
    if (filter.dateFrom) rows = rows.filter((a) => a.date >= filter.dateFrom!);
    if (filter.dateTo) rows = rows.filter((a) => a.date <= filter.dateTo!);
    if (filter.status && filter.status !== 'all') rows = rows.filter((a) => a.status === filter.status);

    rows = [...rows].sort((a, b) =>
      `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`) || a.id.localeCompare(b.id)
    );
    const totalItems = rows.length;
    const offset = (pagination.page - 1) * pagination.pageSize;
    return {
      items: deepClone(rows.slice(offset, offset + pagination.pageSize)),
      totalItems,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalPages: Math.max(1, Math.ceil(totalItems / pagination.pageSize)),
    };
  }

  async getAppointmentById(
    scope: TenantScope,
    appointmentId: string
  ): Promise<AppointmentEntity | null> {
    const found = this.state.appointments.find(
      (a) => a.organizationId === scope.organizationId && a.id === appointmentId
    );
    return found ? deepClone(found) : null;
  }

  async createAppointment(
    scope: TenantScope,
    dto: Parameters<RelationalBackendAdapter['createAppointment']>[1]
  ): Promise<AppointmentEntity> {
    return this.runAtomic(() => {
      const clinicId = this.resolveClinicId(scope, dto.clinicId);
      const patient = this.state.patients.find(
        (p) => p.organizationId === scope.organizationId && p.id === dto.patientId
      );
      if (!patient) {
        throw new AppError({
          statusCode: 422,
          code: 'INTEGRITY_ERROR',
          message: 'Paciente não encontrado na organização autorizada.',
        });
      }
      const professional = this.state.professionals.find(
        (p) => p.organizationId === scope.organizationId && p.id === dto.professionalId
      );
      if (!professional) {
        throw new AppError({
          statusCode: 422,
          code: 'INTEGRITY_ERROR',
          message: 'Profissional não encontrado na organização autorizada.',
        });
      }

      // Bloqueios restritivos
      const restrictiveConflict = this.state.scheduleBlocks.find(
        (b) =>
          b.organizationId === scope.organizationId &&
          b.active &&
          b.blockType === 'restritivo' &&
          (!b.professionalId || b.professionalId === dto.professionalId) &&
          b.startDate <= dto.date &&
          b.endDate >= dto.date &&
          hasTimeOverlap(dto.startTime, dto.endTime, b.startTime, b.endTime)
      );
      if (restrictiveConflict) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Horário indisponível devido a bloqueio restritivo na agenda.',
        });
      }

      const conflicting = this.state.appointments.find(
        (a) =>
          a.organizationId === scope.organizationId &&
          a.professionalId === dto.professionalId &&
          a.date === dto.date &&
          a.status !== 'cancelado' &&
          hasTimeOverlap(dto.startTime, dto.endTime, a.startTime, a.endTime)
      );
      if (conflicting && !dto.allowOverbooking) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message:
            'Conflito de horário: este profissional já possui atendimento agendado neste período.',
        });
      }

      const targetStatus = dto.status ?? 'agendado';
      const targetModality =
        dto.modality ?? (dto.type === 'teleconsulta' ? 'teleconsulta' : 'presencial');
      const teleEval = validateTeleconsultationInput({
        modality: targetModality,
        appointmentType: dto.type,
        appointmentStatus: targetStatus,
        teleconsultation: dto.teleconsultation,
        isHistoricalLegacy: false,
      });
      if (Object.keys(teleEval.errors).length > 0) {
        const firstMessage = Object.values(teleEval.errors)[0];
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: firstMessage,
          fieldErrors: teleEval.errors,
        });
      }

      const now = new Date().toISOString();
      const created: AppointmentEntity = {
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        clinicId,
        patientId: dto.patientId,
        professionalId: dto.professionalId,
        procedureId: dto.procedureId,
        date: dto.date,
        startTime: dto.startTime,
        endTime: dto.endTime,
        type: dto.type,
        status: targetStatus,
        notes: dto.notes ?? '',
        modality: teleEval.normalizedModality,
        teleconsultation: teleEval.normalizedDetails
          ? deepClone(teleEval.normalizedDetails)
          : undefined,
        isOverbooking: Boolean(conflicting && dto.allowOverbooking),
        overbookingReason: conflicting && dto.allowOverbooking ? dto.overbookingReason : undefined,
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.appointments.push(created);
      this.pushAudit(scope, {
        clinicId,
        entityType: 'appointment',
        entityId: created.id,
        action: 'create',
        afterVersion: 1,
      });
      return deepClone(created);
    });
  }

  async updateAppointment(
    scope: TenantScope,
    appointmentId: string,
    dto: Parameters<RelationalBackendAdapter['updateAppointment']>[2]
  ): Promise<AppointmentEntity> {
    return this.runAtomic(() => {
      const idx = this.state.appointments.findIndex(
        (a) => a.organizationId === scope.organizationId && a.id === appointmentId
      );
      if (idx === -1) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Agendamento não encontrado.',
        });
      }
      const existing = this.state.appointments[idx];
      if (existing.rowVersion !== dto.expectedRowVersion) {
        throw new AppError({
          statusCode: 409,
          code: 'VERSION_CONFLICT',
          message: 'Agendamento modificado por outra operação. Recarregue antes de salvar.',
          retryable: true,
        });
      }
      const nextDate = dto.date ?? existing.date;
      const nextStart = dto.startTime ?? existing.startTime;
      const nextEnd = dto.endTime ?? existing.endTime;
      const nextStatus = dto.status ?? existing.status;

      if (nextStatus !== 'cancelado') {
        const conflicting = this.state.appointments.find(
          (a) =>
            a.organizationId === scope.organizationId &&
            a.id !== appointmentId &&
            a.professionalId === existing.professionalId &&
            a.date === nextDate &&
            a.status !== 'cancelado' &&
            hasTimeOverlap(nextStart, nextEnd, a.startTime, a.endTime)
        );
        if (conflicting && !dto.allowOverbooking) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Conflito de horário para o novo período solicitado.',
          });
        }
      }

      const nextType = dto.type ?? existing.type;
      const existingModality =
        existing.modality ?? (existing.type === 'teleconsulta' ? 'teleconsulta' : 'presencial');
      const nextModality =
        dto.modality ?? (dto.type === 'teleconsulta' ? 'teleconsulta' : existingModality);
      const candidateTeleconsultation =
        dto.teleconsultation === null
          ? undefined
          : dto.teleconsultation !== undefined
            ? deepClone(dto.teleconsultation)
            : nextModality === 'presencial'
              ? undefined
              : existing.teleconsultation
                ? deepClone(existing.teleconsultation)
                : undefined;

      const isHistoricalLegacy =
        HISTORICAL_OR_TERMINAL_APPOINTMENT_STATUSES.has(existing.status) &&
        !hasTeleconsultationMetadata(existing.teleconsultation);

      const teleEval = validateTeleconsultationInput({
        modality: nextModality,
        appointmentType: nextType,
        appointmentStatus: nextStatus,
        teleconsultation: candidateTeleconsultation,
        isHistoricalLegacy,
      });
      if (Object.keys(teleEval.errors).length > 0) {
        const firstMessage = Object.values(teleEval.errors)[0];
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: firstMessage,
          fieldErrors: teleEval.errors,
        });
      }

      const updated: AppointmentEntity = {
        ...existing,
        date: nextDate,
        startTime: nextStart,
        endTime: nextEnd,
        type: nextType,
        status: nextStatus,
        notes: dto.notes ?? existing.notes,
        modality: teleEval.normalizedModality,
        teleconsultation: teleEval.normalizedDetails
          ? deepClone(teleEval.normalizedDetails)
          : undefined,
        rowVersion: existing.rowVersion + 1,
        updatedAt: new Date().toISOString(),
      };
      this.state.appointments[idx] = updated;
      this.pushAudit(scope, {
        clinicId: updated.clinicId,
        entityType: 'appointment',
        entityId: updated.id,
        action: 'update',
        beforeVersion: existing.rowVersion,
        afterVersion: updated.rowVersion,
      });
      return deepClone(updated);
    });
  }

  async createClinicalNote(
    scope: TenantScope,
    input: Parameters<RelationalBackendAdapter['createClinicalNote']>[1]
  ): Promise<ClinicalNoteEntity> {
    return this.runAtomic(() => {
      const now = new Date().toISOString();
      const note: ClinicalNoteEntity = {
        ...input,
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        finalizedAt: input.status === 'finalizado' ? input.finalizedAt ?? now : undefined,
        amendments: [],
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.clinicalNotes.push(note);
      return deepClone(note);
    });
  }

  async getClinicalNoteById(
    scope: TenantScope,
    noteId: string
  ): Promise<ClinicalNoteEntity | null> {
    const found = this.state.clinicalNotes.find(
      (n) => n.organizationId === scope.organizationId && n.id === noteId
    );
    return found ? deepClone(found) : null;
  }

  async updateClinicalNote(
    scope: TenantScope,
    noteId: string,
    patch: Parameters<RelationalBackendAdapter['updateClinicalNote']>[2]
  ): Promise<ClinicalNoteEntity> {
    return this.runAtomic(() => {
      const idx = this.state.clinicalNotes.findIndex(
        (n) => n.organizationId === scope.organizationId && n.id === noteId
      );
      if (idx === -1) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Evolução clínica não encontrada.',
        });
      }
      const existing = this.state.clinicalNotes[idx];
      if (existing.status === 'finalizado') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message:
            'Registro clínico finalizado não pode ser sobrescrito. Acrescente uma retificação vinculada.',
        });
      }
      if (existing.rowVersion !== patch.expectedRowVersion) {
        throw new AppError({
          statusCode: 409,
          code: 'VERSION_CONFLICT',
          message: 'Conflito de versão ao atualizar evolução clínica.',
          retryable: true,
        });
      }
      const now = new Date().toISOString();
      const nextStatus = patch.status ?? existing.status;
      const updated: ClinicalNoteEntity = {
        ...existing,
        description: patch.description ?? existing.description,
        conduct: patch.conduct ?? existing.conduct,
        guidance: patch.guidance ?? existing.guidance,
        status: nextStatus,
        finalizedAt: nextStatus === 'finalizado' ? now : existing.finalizedAt,
        rowVersion: existing.rowVersion + 1,
        updatedAt: now,
      };
      this.state.clinicalNotes[idx] = updated;
      return deepClone(updated);
    });
  }

  async addClinicalNoteAmendment(
    scope: TenantScope,
    noteId: string,
    input: { professionalId: string; reason: string; content: string }
  ): Promise<ClinicalNoteAmendmentEntity> {
    return this.runAtomic(() => {
      const note = this.state.clinicalNotes.find(
        (n) => n.organizationId === scope.organizationId && n.id === noteId
      );
      if (!note) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Evolução clínica não encontrada.',
        });
      }
      if (note.status !== 'finalizado') {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Retificações aplicam-se somente a registros finalizados.',
        });
      }
      const amendment: ClinicalNoteAmendmentEntity = {
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        clinicalNoteId: noteId,
        professionalId: input.professionalId,
        reason: input.reason,
        content: input.content,
        createdAt: new Date().toISOString(),
      };
      note.amendments.push(amendment);
      this.pushAudit(scope, {
        clinicId: note.clinicId,
        entityType: 'clinical_note_amendment',
        entityId: amendment.id,
        action: 'create',
      });
      return deepClone(amendment);
    });
  }

  async convertBudgetToReceivable(
    scope: TenantScope,
    budgetId: string,
    options?: { idempotencyKey?: string; competenceDate?: string }
  ) {
    return this.runAtomic(() => {
      const idx = this.state.budgets.findIndex(
        (b) => b.organizationId === scope.organizationId && b.id === budgetId
      );
      if (idx === -1) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Orçamento não encontrado.',
        });
      }
      const budget = this.state.budgets[idx];
      if (budget.status === 'convertido' || budget.convertedReceivableId) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Orçamento já foi convertido em contas a receber.',
        });
      }
      if (budget.status !== 'aceito') {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Somente orçamentos aceitos podem ser convertidos.',
        });
      }

      const now = new Date().toISOString();
      const receivable: ReceivableTitleEntity = {
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        clinicId: budget.clinicId,
        patientId: budget.patientId,
        budgetId: budget.id,
        description: `Orçamento: ${budget.title}`,
        competenceDate: options?.competenceDate ?? now.slice(0, 10),
        totalAmountCents: budget.totalCents,
        paidAmountCents: 0,
        status: 'pendente',
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.receivables.push(receivable);
      const updatedBudget: BudgetEntity = {
        ...budget,
        status: 'convertido',
        convertedReceivableId: receivable.id,
        rowVersion: budget.rowVersion + 1,
        updatedAt: now,
      };
      this.state.budgets[idx] = updatedBudget;
      return {
        budget: deepClone(updatedBudget),
        receivable: deepClone(receivable),
        replayed: false,
      };
    });
  }

  async registerReceiptIdempotent(
    scope: TenantScope,
    input: {
      receivableId: string;
      accountId: string;
      amountCents: number;
      receiptDate: string;
      idempotencyKey: string;
    }
  ) {
    return this.runAtomic(() => {
      const compositeKey = `${scope.organizationId}:receivable_receipt:${input.idempotencyKey}`;
      const cached = this.state.idempotencyResponses[compositeKey] as
        | { receivable: ReceivableTitleEntity; movement: FinancialMovementEntity }
        | undefined;
      if (cached) {
        return { ...deepClone(cached), replayed: true };
      }

      const recIdx = this.state.receivables.findIndex(
        (r) => r.organizationId === scope.organizationId && r.id === input.receivableId
      );
      if (recIdx === -1) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Título a receber não encontrado.',
        });
      }
      const rec = this.state.receivables[recIdx];
      if (input.amountCents > rec.totalAmountCents - rec.paidAmountCents) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Valor excede o saldo pendente do título.',
        });
      }
      const accIdx = this.state.financialAccounts.findIndex(
        (a) => a.organizationId === scope.organizationId && a.id === input.accountId
      );
      if (accIdx === -1) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Conta financeira não encontrada.',
        });
      }

      const nextPaid = rec.paidAmountCents + input.amountCents;
      const now = new Date().toISOString();
      const updatedRec: ReceivableTitleEntity = {
        ...rec,
        paidAmountCents: nextPaid,
        status: nextPaid === rec.totalAmountCents ? 'recebido' : 'parcial',
        rowVersion: rec.rowVersion + 1,
        updatedAt: now,
      };
      this.state.receivables[recIdx] = updatedRec;
      this.state.financialAccounts[accIdx] = {
        ...this.state.financialAccounts[accIdx],
        currentBalanceCents: this.state.financialAccounts[accIdx].currentBalanceCents + input.amountCents,
        rowVersion: this.state.financialAccounts[accIdx].rowVersion + 1,
      };

      const movement: FinancialMovementEntity = {
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        clinicId: rec.clinicId,
        accountId: input.accountId,
        direction: 'in',
        amountCents: input.amountCents,
        movementDate: input.receiptDate,
        description: `Recebimento: ${rec.description}`,
        isTransfer: false,
        isReversal: false,
        affectsOperationalResult: true,
        referenceType: 'receivable_title',
        referenceId: rec.id,
        createdAt: now,
      };
      this.state.financialMovements.push(movement);

      const payload = {
        receivable: deepClone(updatedRec),
        movement: deepClone(movement),
      };
      this.state.idempotencyResponses[compositeKey] = payload;
      return { ...deepClone(payload), replayed: false };
    });
  }

  async executeAccountTransfer(
    scope: TenantScope,
    input: {
      fromAccountId: string;
      toAccountId: string;
      amountCents: number;
      transferDate: string;
      notes?: string;
      simulateMidTransactionFailure?: boolean;
    }
  ) {
    if (input.fromAccountId === input.toAccountId) {
      throw new AppError({
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: 'Contas de origem e destino devem ser distintas.',
      });
    }

    return this.runAtomic(() => {
      const fromIdx = this.state.financialAccounts.findIndex(
        (a) => a.organizationId === scope.organizationId && a.id === input.fromAccountId
      );
      const toIdx = this.state.financialAccounts.findIndex(
        (a) => a.organizationId === scope.organizationId && a.id === input.toAccountId
      );
      if (fromIdx === -1 || toIdx === -1) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Conta de origem ou destino não encontrada.',
        });
      }

      const now = new Date().toISOString();
      this.state.financialAccounts[fromIdx] = {
        ...this.state.financialAccounts[fromIdx],
        currentBalanceCents:
          this.state.financialAccounts[fromIdx].currentBalanceCents - input.amountCents,
        rowVersion: this.state.financialAccounts[fromIdx].rowVersion + 1,
      };
      const outMovement: FinancialMovementEntity = {
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        clinicId: this.state.financialAccounts[fromIdx].clinicId,
        accountId: input.fromAccountId,
        direction: 'out',
        amountCents: input.amountCents,
        movementDate: input.transferDate,
        description: input.notes || 'Transferência entre contas (saída)',
        isTransfer: true,
        isReversal: false,
        affectsOperationalResult: false,
        createdAt: now,
      };
      this.state.financialMovements.push(outMovement);

      if (input.simulateMidTransactionFailure) {
        throw new AppError({
          statusCode: 500,
          code: 'INTERNAL_ERROR',
          message: 'Falha simulada após débito e antes do crédito (rollback transacional).',
        });
      }

      this.state.financialAccounts[toIdx] = {
        ...this.state.financialAccounts[toIdx],
        currentBalanceCents:
          this.state.financialAccounts[toIdx].currentBalanceCents + input.amountCents,
        rowVersion: this.state.financialAccounts[toIdx].rowVersion + 1,
      };
      const inMovement: FinancialMovementEntity = {
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        clinicId: this.state.financialAccounts[toIdx].clinicId,
        accountId: input.toAccountId,
        direction: 'in',
        amountCents: input.amountCents,
        movementDate: input.transferDate,
        description: input.notes || 'Transferência entre contas (entrada)',
        isTransfer: true,
        isReversal: false,
        affectsOperationalResult: false,
        createdAt: now,
      };
      this.state.financialMovements.push(inMovement);

      return {
        outMovement: deepClone(outMovement),
        inMovement: deepClone(inMovement),
      };
    });
  }

  async listFinancialAccounts(scope: TenantScope): Promise<FinancialAccountEntity[]> {
    return deepClone(
      this.state.financialAccounts.filter((a) => a.organizationId === scope.organizationId)
    );
  }

  async listFinancialMovements(
    scope: TenantScope,
    pagination: ApiPaginationParams
  ): Promise<ApiPaginatedData<FinancialMovementEntity>> {
    const rows = this.state.financialMovements.filter(
      (m) => m.organizationId === scope.organizationId
    );
    const offset = (pagination.page - 1) * pagination.pageSize;
    return {
      items: deepClone(rows.slice(offset, offset + pagination.pageSize)),
      totalItems: rows.length,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalPages: Math.max(1, Math.ceil(rows.length / pagination.pageSize)),
    };
  }

  async consumeStockAtomic(
    scope: TenantScope,
    input: {
      productId: string;
      locationId: string;
      quantityScaled: number;
      idempotencyKey?: string;
    }
  ) {
    return this.runAtomic(() => {
      const idx = this.state.inventoryBalances.findIndex(
        (b) =>
          b.organizationId === scope.organizationId &&
          b.productId === input.productId &&
          b.locationId === input.locationId
      );
      if (idx === -1) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Saldo de estoque não encontrado.',
        });
      }
      const current = this.state.inventoryBalances[idx];
      if (current.quantityScaled < input.quantityScaled) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Saldo insuficiente para o consumo solicitado.',
        });
      }
      const updated: InventoryBalanceEntity = {
        ...current,
        quantityScaled: current.quantityScaled - input.quantityScaled,
        rowVersion: current.rowVersion + 1,
      };
      this.state.inventoryBalances[idx] = updated;
      const movement: InventoryMovementEntity = {
        id: crypto.randomUUID(),
        organizationId: scope.organizationId,
        productId: input.productId,
        locationId: input.locationId,
        movementType: 'saida_consumo',
        ownershipType: current.ownershipType,
        quantityScaled: input.quantityScaled,
        unitCostCents: current.unitCostCents,
        idempotencyKey: input.idempotencyKey,
        createdAt: new Date().toISOString(),
      };
      this.state.inventoryMovements.push(movement);
      return {
        balance: deepClone(updated),
        movement: deepClone(movement),
      };
    });
  }

  async getStockBalance(
    scope: TenantScope,
    productId: string,
    locationId: string
  ): Promise<InventoryBalanceEntity | null> {
    const found = this.state.inventoryBalances.find(
      (b) =>
        b.organizationId === scope.organizationId &&
        b.productId === productId &&
        b.locationId === locationId
    );
    return found ? deepClone(found) : null;
  }

  async updatePricingMaterialCost(
    scope: TenantScope,
    materialId: string,
    nextUnitCostCents: number,
    expectedRowVersion: number
  ): Promise<PricingMaterialEntity> {
    return this.runAtomic(() => {
      const idx = this.state.pricingMaterials.findIndex(
        (m) => m.organizationId === scope.organizationId && m.id === materialId
      );
      if (idx === -1) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Material de precificação não encontrado.',
        });
      }
      const existing = this.state.pricingMaterials[idx];
      if (existing.rowVersion !== expectedRowVersion) {
        throw new AppError({
          statusCode: 409,
          code: 'VERSION_CONFLICT',
          message: 'Conflito de versão ao atualizar custo do material.',
          retryable: true,
        });
      }
      const updated: PricingMaterialEntity = {
        ...existing,
        unitCostCents: nextUnitCostCents,
        rowVersion: existing.rowVersion + 1,
        updatedAt: new Date().toISOString(),
      };
      this.state.pricingMaterials[idx] = updated;
      return deepClone(updated);
    });
  }

  async listPricingSnapshots(scope: TenantScope): Promise<PricingSnapshotEntity[]> {
    return deepClone(
      this.state.pricingSnapshots.filter((s) => s.organizationId === scope.organizationId)
    );
  }

  async listAuditEvents(scope: TenantScope, entityId?: string): Promise<AuditEventEntity[]> {
    return deepClone(
      this.state.auditEvents.filter(
        (e) => e.organizationId === scope.organizationId && (!entityId || e.entityId === entityId)
      )
    );
  }
}
