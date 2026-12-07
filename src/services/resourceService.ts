import {
  analyzeLocationOrRoomInactivation,
  checkProfessionalMultiUnitAndTravelConflicts,
  checkRoomReservationConflicts,
  checkSharedResourceConflicts,
  findAppointmentsImpactedByAbsence,
  parseHhMmToMinutes,
} from '@/src/domain/organization/resourceAndScheduleRules';
import {
  calculateExternalRentalCostCents,
  calculateRemunerationFee,
  validateFeePayoutLink,
} from '@/src/domain/organization/remunerationAndTasksRules';
import { getTodayIsoDate } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type {
  AbsenceRecord,
  AbsenceStatus,
  AbsenceType,
  BasisPoints,
  CareRoom,
  CareRoomType,
  EntityId,
  FeeCalculationRecord,
  FeeRecordStatus,
  LocationRentalAgreement,
  MoneyCents,
  ProfessionalScheduleVersion,
  RemunerationCalculationBase,
  RemunerationCondition,
  RemunerationModel,
  RentalAgreementModel,
  RepositoryResult,
  ResourceReservation,
  ResourceReservationStatus,
  ScheduleDateException,
  ScheduleRecurrenceKind,
  ScheduleVersionSlot,
  SharedResource,
  SharedResourceCategory,
  StorageSchemaV1,
  TravelBufferRule,
} from '@/src/types/models';

export interface CreateCareRoomInput {
  serviceLocationId: EntityId;
  name: string;
  roomType: CareRoomType;
  capacity?: number;
  exclusive: boolean;
  availabilityNotes?: string;
  equipmentSummary?: string;
  notes?: string;
}

export interface CreateSharedResourceInput {
  serviceLocationId: EntityId;
  roomId?: EntityId;
  name: string;
  category: SharedResourceCategory;
  assetCode?: string;
  exclusive: boolean;
  maxConcurrentReservations: number;
  notes?: string;
}

export interface CreateResourceReservationInput {
  serviceLocationId: EntityId;
  roomId?: EntityId;
  resourceId?: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  teamId?: EntityId;
  date: string;
  startTime: string;
  endTime: string;
  notes?: string;
}

export interface CreateTravelBufferRuleInput {
  fromLocationId: EntityId;
  toLocationId: EntityId;
  bufferMinutes: number;
  bidirectional?: boolean;
  notes?: string;
}

export interface CreateScheduleVersionInput {
  professionalId: EntityId;
  title: string;
  recurrence: ScheduleRecurrenceKind;
  effectiveFrom: string;
  effectiveTo?: string;
  biweeklyAnchorDate?: string;
  slots: Omit<ScheduleVersionSlot, 'id'>[];
  notes?: string;
}

export interface CreateAbsenceInput {
  personKind: 'professional' | 'employee';
  personId: EntityId;
  personNameSnapshot: string;
  type: AbsenceType;
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime?: string;
  endTime?: string;
  administrativeNotes?: string;
}

export interface CreateRemunerationConditionInput {
  professionalId: EntityId;
  serviceLocationId?: EntityId;
  procedureIds?: EntityId[];
  model: RemunerationModel;
  calculationBase: RemunerationCalculationBase;
  percentageBp?: BasisPoints;
  fixedAmountCents?: MoneyCents;
  hourlyRateCents?: MoneyCents;
  shiftRateCents?: MoneyCents;
  effectiveFrom: string;
  effectiveTo?: string;
  contractType?: string;
  contractDocumentReference?: string;
  notes?: string;
}

export interface CreateRentalAgreementInput {
  serviceLocationId: EntityId;
  professionalId?: EntityId;
  careStructureProfileId?: EntityId;
  model: RentalAgreementModel;
  hourlyRateCents?: MoneyCents;
  shiftRateCents?: MoneyCents;
  monthlyFeeCents?: MoneyCents;
  percentageBp?: BasisPoints;
  perProcedureFeeCents?: MoneyCents;
  equipmentFeeCents?: MoneyCents;
  effectiveFrom: string;
  effectiveTo?: string;
  contractReference?: string;
  notes?: string;
}

export interface CalculateAndRecordFeeInput {
  conditionId: EntityId;
  referenceDate: string;
  procedureId?: EntityId;
  procedureNameSnapshot: string;
  appointmentId?: EntityId;
  organizationGrossCents: MoneyCents;
  eligibleBaseCents: MoneyCents;
  quantity?: number;
  status?: FeeRecordStatus;
  notes?: string;
}

async function readStoreGuarded(): Promise<RepositoryResult<StorageSchemaV1>> {
  const modeErr = getIncompatibleCrossModuleWriteError('Salas, Recursos, Escalas e Contratos');
  if (modeErr) return { ok: false, error: modeErr };
  const res = await clinicStoreRepository.getStore();
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error ?? 'Erro ao carregar dados de recursos e escalas.' };
  }
  return { ok: true, data: res.data };
}

export const resourceService = {
  async createCareRoom(input: CreateCareRoomInput): Promise<RepositoryResult<CareRoom>> {
    if (!input.name.trim()) return { ok: false, error: 'Informe o nome da sala.' };
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const loc = (store.serviceLocations ?? []).find(
      (l) => l.id === input.serviceLocationId && l.organizationId === store.selectedOrganizationId
    );
    if (!loc) return { ok: false, error: 'Unidade ou local de atendimento não encontrado.' };

    const nowIso = new Date().toISOString();
    const room: CareRoom = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      serviceLocationId: loc.id,
      clinicId: loc.clinicId,
      name: input.name.trim(),
      roomType: input.roomType,
      capacity: input.exclusive ? 1 : Math.max(1, Math.floor(input.capacity ?? 1)),
      exclusive: input.exclusive,
      availabilityNotes: input.availabilityNotes?.trim() || undefined,
      equipmentSummary: input.equipmentSummary?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      careRooms: [...(store.careRooms ?? []), room],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: room };
  },

  async inactivateCareRoom(roomId: EntityId): Promise<
    RepositoryResult<{
      room: CareRoom;
      historicalRecordsCount: number;
      futureReservationsCount: number;
      notice: string;
    }>
  > {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.careRooms ?? []).find(
      (r) => r.id === roomId && r.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Sala não encontrada.' };

    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const impact = analyzeLocationOrRoomInactivation({
      entityKind: 'room',
      entityId: roomId,
      todayIso,
      appointments: store.appointments,
      reservations: store.resourceReservations ?? [],
    });

    const updated: CareRoom = {
      ...existing,
      active: false,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      careRooms: (store.careRooms ?? []).map((r) => (r.id === updated.id ? updated : r)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return {
      ok: true,
      data: {
        room: updated,
        historicalRecordsCount: impact.historicalRecordsCount,
        futureReservationsCount: impact.futureReservationsCount,
        notice: impact.preservesHistoryNotice,
      },
    };
  },

  async createSharedResource(
    input: CreateSharedResourceInput
  ): Promise<RepositoryResult<SharedResource>> {
    if (!input.name.trim()) return { ok: false, error: 'Informe o nome do recurso reservável.' };
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const loc = (store.serviceLocations ?? []).find(
      (l) => l.id === input.serviceLocationId && l.organizationId === store.selectedOrganizationId
    );
    if (!loc) return { ok: false, error: 'Local de atendimento não encontrado.' };

    const nowIso = new Date().toISOString();
    const resource: SharedResource = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      serviceLocationId: loc.id,
      roomId: input.roomId || undefined,
      name: input.name.trim(),
      category: input.category,
      assetCode: input.assetCode?.trim().toUpperCase() || undefined,
      exclusive: input.exclusive,
      maxConcurrentReservations: input.exclusive
        ? 1
        : Math.max(2, Math.floor(input.maxConcurrentReservations || 2)),
      notes: input.notes?.trim() || undefined,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      sharedResources: [...(store.sharedResources ?? []), resource],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: resource };
  },

  /**
   * Cria reserva de sala e/ou recurso validando rigorosamente:
   * - Sala exclusiva bloqueia sobreposição mesmo entre profissionais distintos e mesmo com encaixe profissional
   * - Recurso exclusivo bloqueia 2ª reserva simultânea
   * - Recurso compartilhável permite até `maxConcurrentReservations` e bloqueia a seguinte
   * - Regra manual de deslocamento entre locais diferentes para o mesmo profissional
   */
  async createResourceReservation(
    input: CreateResourceReservationInput
  ): Promise<RepositoryResult<ResourceReservation>> {
    if (!input.roomId && !input.resourceId) {
      return { ok: false, error: 'Selecione ao menos uma sala ou recurso reservável.' };
    }
    const startMin = parseHhMmToMinutes(input.startTime);
    const endMin = parseHhMmToMinutes(input.endTime);
    if (Number.isNaN(startMin) || Number.isNaN(endMin) || endMin <= startMin) {
      return { ok: false, error: 'Horário final deve ser posterior ao horário inicial.' };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const existingReservations = (store.resourceReservations ?? []).filter(
      (r) => r.organizationId === orgId
    );

    // 1. Conflito independente de sala
    if (input.roomId) {
      const room = (store.careRooms ?? []).find(
        (r) => r.id === input.roomId && r.organizationId === orgId
      );
      if (!room) return { ok: false, error: 'Sala não encontrada.' };

      const roomCheck = checkRoomReservationConflicts({
        room,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        existingReservations,
        ignoreAppointmentId: input.appointmentId,
      });
      if (roomCheck.hasConflict) {
        return { ok: false, error: roomCheck.message };
      }
    }

    // 2. Conflito independente de recurso exclusivo ou capacidade de recurso compartilhável
    if (input.resourceId) {
      const resource = (store.sharedResources ?? []).find(
        (r) => r.id === input.resourceId && r.organizationId === orgId
      );
      if (!resource) return { ok: false, error: 'Recurso reservável não encontrado.' };

      const resCheck = checkSharedResourceConflicts({
        resource,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        existingReservations,
        ignoreAppointmentId: input.appointmentId,
      });
      if (resCheck.hasConflict) {
        return { ok: false, error: resCheck.message };
      }
    }

    // 3. Verifica deslocamento manual entre locais diferentes (quando vinculado a profissional)
    const travelCheck = checkProfessionalMultiUnitAndTravelConflicts({
      professionalId: input.professionalId,
      serviceLocationId: input.serviceLocationId,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      appointments: store.appointments,
      locations: store.serviceLocations ?? [],
      travelRules: store.travelBufferRules ?? [],
      ignoreAppointmentId: input.appointmentId,
    });
    if (travelCheck.travelConflicts.length > 0) {
      return { ok: false, error: travelCheck.travelConflicts[0].message };
    }

    const nowIso = new Date().toISOString();
    const reservation: ResourceReservation = {
      id: generateUuid(),
      organizationId: orgId,
      appointmentId: input.appointmentId,
      serviceLocationId: input.serviceLocationId,
      roomId: input.roomId,
      resourceId: input.resourceId,
      professionalId: input.professionalId,
      teamId: input.teamId,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      status: 'reservado',
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      resourceReservations: [...(store.resourceReservations ?? []), reservation],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: reservation };
  },

  async updateResourceReservationStatus(
    reservationId: EntityId,
    status: ResourceReservationStatus
  ): Promise<RepositoryResult<ResourceReservation>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const existing = (store.resourceReservations ?? []).find(
      (r) => r.id === reservationId && r.organizationId === orgId
    );
    if (!existing) return { ok: false, error: 'Reserva não encontrada.' };

    // HT-BUG-010: Antes de reativar uma reserva cancelada/encerrada para 'reservado',
    // revalidar disponibilidade da sala, capacidade simultânea real do recurso e deslocamento.
    if (status === 'reservado' && existing.status !== 'reservado') {
      const orgReservations = (store.resourceReservations ?? []).filter(
        (r) => r.organizationId === orgId
      );

      if (existing.roomId) {
        const room = (store.careRooms ?? []).find(
          (r) => r.id === existing.roomId && r.organizationId === orgId
        );
        if (!room) return { ok: false, error: 'Sala vinculada não encontrada para reativação.' };
        const roomCheck = checkRoomReservationConflicts({
          room,
          date: existing.date,
          startTime: existing.startTime,
          endTime: existing.endTime,
          existingReservations: orgReservations,
          ignoreReservationId: existing.id,
          ignoreAppointmentId: existing.appointmentId,
        });
        if (roomCheck.hasConflict) {
          return {
            ok: false,
            error: `Reativação bloqueada: ${roomCheck.message}`,
          };
        }
      }

      if (existing.resourceId) {
        const resource = (store.sharedResources ?? []).find(
          (r) => r.id === existing.resourceId && r.organizationId === orgId
        );
        if (!resource) {
          return { ok: false, error: 'Recurso vinculado não encontrado para reativação.' };
        }
        const resCheck = checkSharedResourceConflicts({
          resource,
          date: existing.date,
          startTime: existing.startTime,
          endTime: existing.endTime,
          existingReservations: orgReservations,
          ignoreReservationId: existing.id,
          ignoreAppointmentId: existing.appointmentId,
        });
        if (resCheck.hasConflict) {
          return {
            ok: false,
            error: `Reativação bloqueada: ${resCheck.message}`,
          };
        }
      }

      if (existing.professionalId && existing.serviceLocationId) {
        const travelCheck = checkProfessionalMultiUnitAndTravelConflicts({
          professionalId: existing.professionalId,
          serviceLocationId: existing.serviceLocationId,
          date: existing.date,
          startTime: existing.startTime,
          endTime: existing.endTime,
          appointments: store.appointments,
          locations: store.serviceLocations ?? [],
          travelRules: store.travelBufferRules ?? [],
          ignoreAppointmentId: existing.appointmentId,
        });
        if (travelCheck.travelConflicts.length > 0) {
          return {
            ok: false,
            error: `Reativação bloqueada: ${travelCheck.travelConflicts[0].message}`,
          };
        }
      }
    }

    const updated: ResourceReservation = {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      resourceReservations: (store.resourceReservations ?? []).map((r) =>
        r.id === updated.id ? updated : r
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createTravelBufferRule(
    input: CreateTravelBufferRuleInput
  ): Promise<RepositoryResult<TravelBufferRule>> {
    if (input.fromLocationId === input.toLocationId) {
      return { ok: false, error: 'Selecione dois locais de atendimento distintos.' };
    }
    if (!Number.isFinite(input.bufferMinutes) || input.bufferMinutes < 5) {
      return { ok: false, error: 'Informe um tempo mínimo de deslocamento de ao menos 5 minutos.' };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const rule: TravelBufferRule = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      fromLocationId: input.fromLocationId,
      toLocationId: input.toLocationId,
      bufferMinutes: Math.round(input.bufferMinutes),
      bidirectional: input.bidirectional ?? true,
      notes: input.notes?.trim() || undefined,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      travelBufferRules: [...(store.travelBufferRules ?? []), rule],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: rule };
  },

  /**
   * Cria nova versão de escala preservando integralmente versões anteriores
   * e sem alterar atendimentos passados.
   */
  async createScheduleVersion(
    input: CreateScheduleVersionInput
  ): Promise<RepositoryResult<ProfessionalScheduleVersion>> {
    if (!input.title.trim()) return { ok: false, error: 'Informe o título da escala.' };
    if (!input.effectiveFrom) return { ok: false, error: 'Informe a data inicial de vigência.' };
    if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
      return { ok: false, error: 'Data final de vigência não pode ser anterior à inicial.' };
    }
    if (input.slots.length === 0) {
      return { ok: false, error: 'Inclua ao menos um turno na escala.' };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const profVersions = (store.professionalScheduleVersions ?? []).filter(
      (v) => v.organizationId === orgId && v.professionalId === input.professionalId
    );
    const nextVersionNumber =
      profVersions.reduce((max, v) => Math.max(max, v.versionNumber), 0) + 1;

    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);

    // Encerra vigência da versão ativa anterior imediatamente antes da nova vigência, sem apagá-la
    const nextExisting = (store.professionalScheduleVersions ?? []).map((v) => {
      if (
        v.organizationId === orgId &&
        v.professionalId === input.professionalId &&
        v.status === 'ativa' &&
        !v.effectiveTo &&
        input.effectiveFrom > v.effectiveFrom
      ) {
        return {
          ...v,
          status: input.effectiveFrom <= todayIso ? ('historica' as const) : v.status,
          updatedAt: nowIso,
        };
      }
      return v;
    });

    const newVersion: ProfessionalScheduleVersion = {
      id: generateUuid(),
      organizationId: orgId,
      professionalId: input.professionalId,
      versionNumber: nextVersionNumber,
      title: input.title.trim(),
      recurrence: input.recurrence,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || undefined,
      biweeklyAnchorDate: input.biweeklyAnchorDate || input.effectiveFrom,
      slots: input.slots.map((s) => ({ ...s, id: generateUuid() })),
      exceptions: [],
      status: input.effectiveFrom > todayIso ? 'planejada' : 'ativa',
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      professionalScheduleVersions: [...nextExisting, newVersion],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: newVersion };
  },

  async addScheduleException(
    scheduleVersionId: EntityId,
    exception: Omit<ScheduleDateException, 'id'>
  ): Promise<RepositoryResult<ProfessionalScheduleVersion>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.professionalScheduleVersions ?? []).find(
      (v) => v.id === scheduleVersionId && v.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Versão de escala não encontrada.' };

    const updated: ProfessionalScheduleVersion = {
      ...existing,
      exceptions: [
        ...existing.exceptions.filter((e) => e.date !== exception.date),
        { ...exception, id: generateUuid() },
      ],
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      professionalScheduleVersions: (store.professionalScheduleVersions ?? []).map((v) =>
        v.id === updated.id ? updated : v
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  /**
   * Registra ausência administrativa sem solicitar diagnóstico médico.
   * Detecta consultas existentes no período e as lista em `impactedAppointmentIds` sem cancelá-las.
   */
  async createAbsenceRecord(input: CreateAbsenceInput): Promise<RepositoryResult<AbsenceRecord>> {
    if (!input.startDate || !input.endDate || input.endDate < input.startDate) {
      return { ok: false, error: 'Informe um período válido para a ausência administrativa.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const impacted = findAppointmentsImpactedByAbsence({
      absence: input,
      appointments: store.appointments,
    });

    const nowIso = new Date().toISOString();
    const record: AbsenceRecord = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      personKind: input.personKind,
      personId: input.personId,
      personNameSnapshot: input.personNameSnapshot,
      type: input.type,
      startDate: input.startDate,
      endDate: input.endDate,
      allDay: input.allDay,
      startTime: input.allDay ? undefined : input.startTime,
      endTime: input.allDay ? undefined : input.endTime,
      status: 'programada',
      administrativeNotes: input.administrativeNotes?.trim() || undefined,
      impactedAppointmentIds: impacted.map((a) => a.id),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      absenceRecords: [...(store.absenceRecords ?? []), record],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  async updateAbsenceStatus(
    absenceId: EntityId,
    status: AbsenceStatus
  ): Promise<RepositoryResult<AbsenceRecord>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.absenceRecords ?? []).find(
      (a) => a.id === absenceId && a.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Ausência não encontrada.' };

    const updated: AbsenceRecord = {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      absenceRecords: (store.absenceRecords ?? []).map((a) => (a.id === updated.id ? updated : a)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  /**
   * Cria nova condição versionada de remuneração.
   * Alterar condições cria uma nova versão (v+1), preservando integralmente snapshots históricos.
   */
  async createRemunerationCondition(
    input: CreateRemunerationConditionInput
  ): Promise<RepositoryResult<RemunerationCondition>> {
    if (!input.effectiveFrom) {
      return { ok: false, error: 'Informe a data de início de vigência da condição.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const sameProf = (store.remunerationConditions ?? []).filter(
      (c) =>
        c.organizationId === orgId &&
        c.professionalId === input.professionalId &&
        c.serviceLocationId === input.serviceLocationId
    );
    const nextVersion = sameProf.reduce((max, c) => Math.max(max, c.versionNumber), 0) + 1;
    const nowIso = new Date().toISOString();

    const updatedExisting = (store.remunerationConditions ?? []).map((c) => {
      if (
        c.organizationId === orgId &&
        c.professionalId === input.professionalId &&
        c.serviceLocationId === input.serviceLocationId &&
        c.status === 'ativa'
      ) {
        return { ...c, status: 'historica' as const, updatedAt: nowIso };
      }
      return c;
    });

    const condition: RemunerationCondition = {
      id: generateUuid(),
      organizationId: orgId,
      professionalId: input.professionalId,
      serviceLocationId: input.serviceLocationId || undefined,
      clinicId: store.selectedClinicId,
      versionNumber: nextVersion,
      procedureIds: input.procedureIds ?? [],
      model: input.model,
      calculationBase: input.calculationBase,
      percentageBp: input.percentageBp,
      fixedAmountCents: input.fixedAmountCents,
      hourlyRateCents: input.hourlyRateCents,
      shiftRateCents: input.shiftRateCents,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || undefined,
      contractType: input.contractType?.trim() || undefined,
      contractDocumentReference: input.contractDocumentReference?.trim() || undefined,
      status: 'ativa',
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      remunerationConditions: [...updatedExisting, condition],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: condition };
  },

  async createLocationRentalAgreement(
    input: CreateRentalAgreementInput
  ): Promise<RepositoryResult<LocationRentalAgreement>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const loc = (store.serviceLocations ?? []).find(
      (l) => l.id === input.serviceLocationId && l.organizationId === store.selectedOrganizationId
    );
    if (!loc) return { ok: false, error: 'Local de atendimento não encontrado.' };

    const nowIso = new Date().toISOString();
    const agreement: LocationRentalAgreement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      serviceLocationId: loc.id,
      professionalId: input.professionalId || undefined,
      careStructureProfileId: input.careStructureProfileId || loc.careStructureProfileId,
      model: input.model,
      hourlyRateCents: input.hourlyRateCents,
      shiftRateCents: input.shiftRateCents,
      monthlyFeeCents: input.monthlyFeeCents,
      percentageBp: input.percentageBp,
      perProcedureFeeCents: input.perProcedureFeeCents,
      equipmentFeeCents: input.equipmentFeeCents,
      effectiveFrom: input.effectiveFrom || getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone),
      effectiveTo: input.effectiveTo || undefined,
      contractReference: input.contractReference?.trim() || undefined,
      active: true,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      locationRentalAgreements: [...(store.locationRentalAgreements ?? []), agreement],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: agreement };
  },

  /**
   * Calcula e congela um snapshot histórico imutável de honorário/repasse.
   */
  async calculateAndRecordFee(
    input: CalculateAndRecordFeeInput
  ): Promise<RepositoryResult<FeeCalculationRecord>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const condition = (store.remunerationConditions ?? []).find(
      (c) => c.id === input.conditionId && c.organizationId === orgId
    );
    if (!condition) return { ok: false, error: 'Condição de remuneração não encontrada.' };

    const calc = calculateRemunerationFee({
      condition,
      organizationGrossCents: input.organizationGrossCents,
      eligibleBaseCents: input.eligibleBaseCents,
      quantity: input.quantity,
    });

    const nowIso = new Date().toISOString();
    const record: FeeCalculationRecord = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId: condition.clinicId ?? store.selectedClinicId,
      serviceLocationId: condition.serviceLocationId,
      professionalId: condition.professionalId,
      remunerationConditionId: condition.id,
      conditionVersionSnapshot: condition.versionNumber,
      conditionSummarySnapshot: calc.summarySnapshot,
      calculationBase: condition.calculationBase,
      referenceDate: input.referenceDate,
      procedureId: input.procedureId,
      procedureNameSnapshot: input.procedureNameSnapshot.trim() || 'Atendimento',
      appointmentId: input.appointmentId,
      organizationGrossCents: calc.organizationGrossCents,
      eligibleBaseCents: calc.eligibleBaseCents,
      calculatedFeeCents: calc.calculatedFeeCents,
      status: input.status ?? 'apurado',
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      feeCalculationRecords: [...(store.feeCalculationRecords ?? []), record],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  /**
   * Vincula um honorário apurado a um repasse financeiro com proteção anti-duplicação.
   */
  async linkFeeRecordToPayout(
    feeRecordId: EntityId,
    payoutId: EntityId
  ): Promise<RepositoryResult<FeeCalculationRecord>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.feeCalculationRecords ?? []).find(
      (f) => f.id === feeRecordId && f.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Registro de honorário não encontrado.' };

    const check = validateFeePayoutLink(existing);
    if (!check.allowed) {
      return { ok: false, error: check.error };
    }

    const updated: FeeCalculationRecord = {
      ...existing,
      status: 'pago',
      linkedPayoutId: payoutId,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      feeCalculationRecords: (store.feeCalculationRecords ?? []).map((f) =>
        f.id === updated.id ? updated : f
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  estimateExternalRentalCost: calculateExternalRentalCostCents,
};
