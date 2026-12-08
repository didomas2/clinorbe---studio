import type { ApiPaginatedData } from '@/shared/apiContracts';
import type {
  AppointmentEntity,
  ClinicEntity,
  CreateAppointmentDto,
  CreatePatientDto,
  OrganizationEntity,
  PatientEntity,
  ProfessionalAvailabilityEntity,
  ProfessionalEntity,
  UpdateAppointmentDto,
  UpdatePatientDto,
} from '@/server/src/repositories/contracts';
import type { AppointmentInput } from '@/src/domain/appointmentRules';
import { createEmptyAvailabilityDays, WEEKDAY_ORDER } from '@/src/domain/availabilityRules';
import type { PatientInput } from '@/src/domain/patientValidation';
import { hasTeleconsultationMetadata } from '@/src/domain/teleconsultationRules';
import type { ApiClientResult } from '@/src/lib/apiClient';
import { getTodayIsoDate, getWeekDates } from '@/src/lib/date';
import { getPersistenceMode, isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import {
  backendVerticalSliceClient,
  type createBackendVerticalSliceClient,
} from '@/src/services/backendVerticalSliceClient';
import type {
  Appointment,
  Clinic,
  DayAvailabilityConfig,
  EntityId,
  Organization,
  Patient,
  Professional,
  ProfessionalAvailability,
  RepositoryResult,
  WeekdayKey,
} from '@/src/types/models';

// ============================================================================
// HEALTHTECH — ADAPTADOR DE APLICAÇÃO DO FLUXO VERTICAL (HT-TEC-004)
// Seleciona explicitamente a camada de persistência conforme `getPersistenceMode()`:
// - `demo_local`: nunca chama HTTP nem exige PostgreSQL.
// - `backend_dev` / `production`: consome exclusivamente `backendVerticalSliceClient`
//   para Organização, Clínicas, Profissionais, Pacientes, Disponibilidade e Agenda,
//   preservando `rowVersion`, paginação, filtros e falhando explicitamente sem
//   fallback silencioso para LocalStorage.
// ============================================================================

export type VerticalSliceHttpClient = ReturnType<typeof createBackendVerticalSliceClient>;

let clientOverrideForTests: VerticalSliceHttpClient | null = null;

export function setVerticalSliceClientOverrideForTests(
  client: VerticalSliceHttpClient | null
): void {
  clientOverrideForTests = client;
}

function getActiveClient(): VerticalSliceHttpClient {
  return clientOverrideForTests ?? backendVerticalSliceClient;
}

const WEEKDAY_KEY_TO_NUMBER: Record<WeekdayKey, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

const NUMBER_TO_WEEKDAY_KEY: Record<number, WeekdayKey> = {
  0: 'sun',
  1: 'mon',
  2: 'tue',
  3: 'wed',
  4: 'thu',
  5: 'fri',
  6: 'sat',
};

function formatApiError<T>(res: ApiClientResult<T>, fallback: string): string {
  if (!res.error) return fallback;
  if (res.error.code === 'DATA_API_DISABLED_WITHOUT_AUTH') {
    return `${res.error.message} (Código: ${res.error.code}).`;
  }
  if (res.error.code === 'VERSION_CONFLICT') {
    return 'Conflito de versão: este registro foi alterado por outra operação. Recarregue os dados antes de salvar novamente.';
  }
  if (res.error.code === 'NETWORK_ERROR' || res.error.code === 'TIMEOUT') {
    return res.error.message;
  }
  return res.error.message || fallback;
}

function mapOrganizationEntity(e: OrganizationEntity): Organization {
  return {
    id: e.id,
    name: e.name,
    slug: e.slug,
    rowVersion: e.rowVersion,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function mapClinicEntity(e: ClinicEntity): Clinic {
  return {
    id: e.id,
    organizationId: e.organizationId,
    name: e.name,
    tradeName: e.tradeName,
    phone: e.phone,
    email: e.email,
    address: e.address,
    businessHours: e.businessHours,
    timezone: e.timezone,
    locale: e.locale,
    currency: e.currency,
    rowVersion: e.rowVersion,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function mapProfessionalEntity(e: ProfessionalEntity): Professional {
  return {
    id: e.id,
    organizationId: e.organizationId,
    clinicId: e.clinicId,
    name: e.name,
    category: e.category,
    specialty: e.specialty,
    council: e.council,
    registrationNumber: e.registrationNumber,
    phone: e.phone,
    email: e.email,
    active: e.active,
    rowVersion: e.rowVersion,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function mapPatientEntity(e: PatientEntity): Patient {
  return {
    id: e.id,
    organizationId: e.organizationId,
    clinicId: e.clinicId,
    internalCode: e.internalCode,
    fullName: e.fullName,
    socialName: e.socialName,
    birthDate: e.birthDate ?? undefined,
    sex: e.sex,
    phone: e.phone,
    secondaryPhone: e.secondaryPhone,
    email: e.email,
    cpf: e.cpf ?? '',
    address: e.address ?? '',
    contactReason: e.contactReason,
    origin: e.origin,
    referral: e.referral,
    guardianName: e.guardianName ?? '',
    guardianContact: e.guardianContact ?? '',
    administrativeNotes: e.administrativeNotes ?? '',
    status: e.status,
    registrationCompleteness:
      e.registrationCompleteness ?? (e.birthDate ? 'complete' : 'incomplete'),
    rowVersion: e.rowVersion,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function mapAppointmentEntity(e: AppointmentEntity): Appointment {
  return {
    id: e.id,
    organizationId: e.organizationId,
    clinicId: e.clinicId,
    patientId: e.patientId,
    professionalId: e.professionalId,
    procedureId: e.procedureId,
    date: e.date,
    startTime: e.startTime,
    endTime: e.endTime,
    type: e.type,
    status: e.status,
    notes: e.notes ?? '',
    modality: e.modality ?? (e.type === 'teleconsulta' ? 'teleconsulta' : 'presencial'),
    teleconsultation: e.teleconsultation ? { ...e.teleconsultation } : undefined,
    overbooking: e.isOverbooking
      ? {
          isOverbooking: true,
          reason: 'encaixe_autorizado',
          justification: e.overbookingReason,
          authorizedByUserId: e.professionalId,
          authorizedAt: e.updatedAt,
          conflictingAppointmentIds: [],
        }
      : undefined,
    rowVersion: e.rowVersion,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function groupAvailabilityEntities(
  rows: ProfessionalAvailabilityEntity[]
): ProfessionalAvailability[] {
  const byProf = new Map<string, ProfessionalAvailability>();

  for (const row of rows) {
    const weekdayKey = NUMBER_TO_WEEKDAY_KEY[row.weekday];
    if (!weekdayKey) continue;

    let entry = byProf.get(row.professionalId);
    if (!entry) {
      entry = {
        id: row.id,
        organizationId: row.organizationId,
        clinicId: row.clinicId,
        professionalId: row.professionalId,
        days: createEmptyAvailabilityDays(),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
      byProf.set(row.professionalId, entry);
    }

    entry.days[weekdayKey] = {
      day: weekdayKey,
      enabled: row.enabled,
      periods: row.slots.map((slot, idx) => ({
        id: `${row.id}-${idx}`,
        startTime: slot.startTime,
        endTime: slot.endTime,
      })),
    };
    if (row.updatedAt > entry.updatedAt) {
      entry.updatedAt = row.updatedAt;
    }
  }

  return Array.from(byProf.values());
}

export interface PatientQueryParams {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: 'all' | 'active' | 'inactive';
  completeness?: 'all' | 'complete' | 'incomplete';
  sortBy?: 'full_name' | 'created_at';
  sortOrder?: 'asc' | 'desc';
}

export interface AppointmentQueryParams {
  page?: number;
  pageSize?: number;
  professionalId?: string;
  patientId?: string;
  dateFrom?: string;
  dateTo?: string;
  status?: string;
}

export interface VerticalSlicePaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  source: 'backend_api_v1' | 'demo_local';
}

export const verticalSliceAdapter = {
  isBackendActive(): boolean {
    return isBackendPersistenceMode(getPersistenceMode());
  },

  /**
   * Carrega o contexto estrutural da organização a partir da API REST v1:
   * - Organização, Clínicas, Profissionais e Disponibilidades.
   * - Contadores explícitos de pacientes (`totalItems`) + página inicial explícita (25 itens),
   *   sem assumir que toda a base caiba em um snapshot de 100 registros (HT-TEC-007).
   * - Agendamentos filtrados explicitamente pelo intervalo da semana atual (`dateFrom`/`dateTo`).
   * Nunca lê nem recorre ao LocalStorage.
   */
  async loadBackendSnapshot(): Promise<RepositoryResult<ClinicDataSnapshot>> {
    const client = getActiveClient();
    const todayIso = getTodayIsoDate('America/Maceio');
    const weekDates = getWeekDates(todayIso);
    const weekFrom = weekDates[0];
    const weekTo = weekDates[weekDates.length - 1];

    const [orgRes, clinicsRes, profsRes, patientsPageRes, activePatientsCountRes, availsRes, weekApptsRes] =
      await Promise.all([
        client.getCurrentOrganization(),
        client.listClinics(),
        client.listProfessionals(),
        client.listPatients({ page: 1, pageSize: 25, status: 'all', sortBy: 'full_name', sortOrder: 'asc' }),
        client.listPatients({ page: 1, pageSize: 1, status: 'active' }),
        client.listAvailabilities(),
        client.listAppointments({ page: 1, pageSize: 100, dateFrom: weekFrom, dateTo: weekTo }),
      ]);

    if (!orgRes.ok || !orgRes.data) {
      return {
        ok: false,
        error: formatApiError(orgRes, 'Não foi possível carregar a organização no backend.'),
      };
    }
    if (!clinicsRes.ok || !clinicsRes.data) {
      return {
        ok: false,
        error: formatApiError(clinicsRes, 'Não foi possível carregar as clínicas no backend.'),
      };
    }
    if (!profsRes.ok || !profsRes.data) {
      return {
        ok: false,
        error: formatApiError(profsRes, 'Não foi possível carregar os profissionais no backend.'),
      };
    }
    if (!patientsPageRes.ok || !patientsPageRes.data) {
      return {
        ok: false,
        error: formatApiError(patientsPageRes, 'Não foi possível carregar os pacientes no backend.'),
      };
    }
    if (!activePatientsCountRes.ok || !activePatientsCountRes.data) {
      return {
        ok: false,
        error: formatApiError(
          activePatientsCountRes,
          'Não foi possível consultar o total de pacientes ativos no backend.'
        ),
      };
    }
    if (!availsRes.ok || !availsRes.data) {
      return {
        ok: false,
        error: formatApiError(
          availsRes,
          'Não foi possível carregar as disponibilidades no backend.'
        ),
      };
    }
    if (!weekApptsRes.ok || !weekApptsRes.data) {
      return {
        ok: false,
        error: formatApiError(weekApptsRes, 'Não foi possível carregar a agenda no backend.'),
      };
    }

    const organization = mapOrganizationEntity(orgRes.data);
    const clinics = clinicsRes.data.map(mapClinicEntity);
    const primaryClinic: Clinic = clinics[0] ?? {
      id: organization.id,
      organizationId: organization.id,
      name: organization.name,
      tradeName: organization.name,
      phone: '',
      email: '',
      address: '',
      businessHours: '',
      timezone: 'America/Maceio',
      locale: 'pt-BR',
      currency: 'BRL',
      createdAt: organization.createdAt,
      updatedAt: organization.updatedAt,
    };

    const snapshot: ClinicDataSnapshot = {
      organization,
      clinic: primaryClinic,
      selectedOrganizationId: organization.id,
      selectedClinicId: primaryClinic.id,
      professionals: profsRes.data.map(mapProfessionalEntity),
      patients: patientsPageRes.data.items.map(mapPatientEntity),
      appointments: weekApptsRes.data.items.map(mapAppointmentEntity),
      backendMeta: {
        activePatientsTotal: activePatientsCountRes.data.totalItems,
        totalPatientsCount: patientsPageRes.data.totalItems,
        patientsTruncated: patientsPageRes.data.totalItems > patientsPageRes.data.items.length,
        weekAppointmentsRange: { from: weekFrom, to: weekTo },
        weekAppointmentsTotal: weekApptsRes.data.totalItems,
        appointmentsTruncated: weekApptsRes.data.totalItems > weekApptsRes.data.items.length,
      },
      professionalAvailabilities: groupAvailabilityEntities(availsRes.data),
      // Módulos ainda não migrados permanecem explicitamente vazios no modo backend
      // para nunca misturar registros de LocalStorage com a base remota.
      medicalHistories: [],
      clinicalNotes: [],
      scheduleBlocks: [],
      waitlistEntries: [],
      procedures: [],
      treatmentPlans: [],
      clinicalTemplates: [],
      clinicalFormRecords: [],
      patientClinicalAlerts: [],
      clinicalDocuments: [],
      documentTemplates: [],
      documentRevocations: [],
      signatureRequests: [],
      documentShareRecords: [],
      documentAuditEvents: [],
      clinicalAttachments: [],
      odontogramRecords: [],
      vitalSignsRecords: [],
      financialAccounts: [],
      financialCategories: [],
      costCenters: [],
      paymentMethods: [],
      receivableTitles: [],
      receivableInstallments: [],
      receiptRecords: [],
      cardSettlements: [],
      suppliers: [],
      payableTitles: [],
      paymentRecords: [],
      recurringExpenseTemplates: [],
      financialMovements: [],
      accountTransfers: [],
      financialReversals: [],
      budgets: [],
      commissionRules: [],
      commissionEntries: [],
      professionalPayouts: [],
      careStructureProfiles: [],
      pricingCostItems: [],
      productiveCapacityConfigs: [],
      pricingMaterials: [],
      procedureTechnicalSheets: [],
      pricingSnapshots: [],
      pricingSimulationScenarios: [],
      surgicalCases: [],
      surgicalOperativeRecords: [],
      surgicalMaterialItems: [],
      postOpFollowUpPlans: [],
      postOpEvolutions: [],
      postOpComplications: [],
      postOpContacts: [],
      surgicalProtocolTemplates: [],
      inventoryProducts: [],
      inventoryProductVariants: [],
      productSupplierLinks: [],
      inventoryLocations: [],
      inventoryLots: [],
      inventorySerialItems: [],
      inventoryMovements: [],
      inventoryReservations: [],
      inventoryConsumptionPendings: [],
      purchaseRequisitions: [],
      purchaseQuotes: [],
      purchaseOrders: [],
      purchaseReceipts: [],
      inventoryCounts: [],
      crmAcquisitionChannels: [],
      crmLeads: [],
      crmPipelineStages: [],
      crmOpportunities: [],
      crmContactLogs: [],
      crmTasks: [],
      crmMessageTemplates: [],
      crmCampaigns: [],
      crmCampaignInvestments: [],
      crmPatientContactPreferences: [],
      managerialGoals: [],
      alertStates: [],
      favoriteReportIds: [],
    };

    return { ok: true, data: snapshot };
  },

  async queryPatients(
    params: PatientQueryParams = {}
  ): Promise<RepositoryResult<VerticalSlicePaginatedResult<Patient>>> {
    if (params.completeness && params.completeness !== 'all') {
      return {
        ok: false,
        error:
          'Filtro de completude cadastral no servidor ainda não está disponível no modo backend atual (operação desabilitada sem fallback para armazenamento local).',
      };
    }

    const client = getActiveClient();
    const res: ApiClientResult<ApiPaginatedData<PatientEntity>> = await client.listPatients({
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 20,
      search: params.search?.trim() || undefined,
      status: params.status ?? 'all',
      sortBy: params.sortBy ?? 'full_name',
      sortOrder: params.sortOrder ?? 'asc',
    });

    if (!res.ok || !res.data) {
      return {
        ok: false,
        error: formatApiError(res, 'Erro ao consultar pacientes no servidor backend.'),
      };
    }

    return {
      ok: true,
      data: {
        items: res.data.items.map(mapPatientEntity),
        page: res.data.page,
        pageSize: res.data.pageSize,
        total: res.data.totalItems,
        totalPages: res.data.totalPages,
        source: 'backend_api_v1',
      },
    };
  },

  async getPatientById(patientId: EntityId): Promise<RepositoryResult<Patient>> {
    const client = getActiveClient();
    const res = await client.getPatientById(patientId);
    if (!res.ok || !res.data) {
      return {
        ok: false,
        error: formatApiError(res, 'Paciente não encontrado no servidor backend.'),
      };
    }
    return { ok: true, data: mapPatientEntity(res.data) };
  },

  async createPatient(input: PatientInput): Promise<RepositoryResult<Patient>> {
    if (input.acquisitionChannelId && input.acquisitionChannelId.trim().length > 0) {
      return {
        ok: false,
        error:
          'Vínculo de canal de aquisição CRM ainda não está disponível no modo backend atual (operação desabilitada sem fallback para armazenamento local).',
      };
    }

    const client = getActiveClient();
    const normalizedBirthDate = input.birthDate?.trim() || null;
    const dto: CreatePatientDto = {
      fullName: input.fullName.trim(),
      socialName: input.socialName?.trim() || undefined,
      birthDate: normalizedBirthDate,
      sex: input.sex,
      phone: input.phone.trim(),
      secondaryPhone: input.secondaryPhone?.trim() || undefined,
      email: input.email.trim() || undefined,
      cpf: input.cpf?.trim() || undefined,
      address: input.address?.trim() || undefined,
      contactReason: input.contactReason?.trim() || undefined,
      origin: input.origin?.trim() || undefined,
      referral: input.referral?.trim() || undefined,
      guardianName: input.guardianName?.trim() || undefined,
      guardianContact: input.guardianContact?.trim() || undefined,
      administrativeNotes: input.administrativeNotes?.trim() || undefined,
      status: input.status,
      registrationCompleteness: normalizedBirthDate ? 'complete' : 'incomplete',
    };

    const res = await client.createPatient(dto);
    if (!res.ok || !res.data) {
      return {
        ok: false,
        error: formatApiError(res, 'Não foi possível cadastrar o paciente no servidor backend.'),
      };
    }
    return { ok: true, data: mapPatientEntity(res.data) };
  },

  async updatePatient(
    patientId: EntityId,
    input: PatientInput,
    expectedRowVersion?: number
  ): Promise<RepositoryResult<Patient>> {
    if (input.acquisitionChannelId && input.acquisitionChannelId.trim().length > 0) {
      return {
        ok: false,
        error:
          'Vínculo de canal de aquisição CRM ainda não está disponível no modo backend atual (operação desabilitada sem fallback para armazenamento local).',
      };
    }

    const client = getActiveClient();
    let version = expectedRowVersion;
    if (version === undefined) {
      const currentRes = await client.getPatientById(patientId);
      if (!currentRes.ok || !currentRes.data) {
        return {
          ok: false,
          error: formatApiError(
            currentRes,
            'Não foi possível obter a versão atual do paciente no backend.'
          ),
        };
      }
      version = currentRes.data.rowVersion;
    }

    const normalizedBirthDate = input.birthDate?.trim() || null;
    const dto: UpdatePatientDto = {
      fullName: input.fullName.trim(),
      socialName: input.socialName?.trim() || undefined,
      birthDate: normalizedBirthDate,
      sex: input.sex,
      phone: input.phone.trim(),
      secondaryPhone: input.secondaryPhone?.trim() || undefined,
      email: input.email.trim() || undefined,
      cpf: input.cpf?.trim() || undefined,
      address: input.address?.trim() || undefined,
      contactReason: input.contactReason?.trim() || undefined,
      origin: input.origin?.trim() || undefined,
      referral: input.referral?.trim() || undefined,
      guardianName: input.guardianName?.trim() || undefined,
      guardianContact: input.guardianContact?.trim() || undefined,
      administrativeNotes: input.administrativeNotes?.trim() || undefined,
      status: input.status,
      registrationCompleteness: normalizedBirthDate ? 'complete' : 'incomplete',
      expectedRowVersion: version,
    };

    const res = await client.updatePatient(patientId, dto);
    if (!res.ok || !res.data) {
      return {
        ok: false,
        error: formatApiError(res, 'Não foi possível atualizar o paciente no servidor backend.'),
      };
    }
    return { ok: true, data: mapPatientEntity(res.data) };
  },

  async togglePatientStatus(
    patientId: EntityId,
    nextStatus: 'active' | 'inactive',
    expectedRowVersion?: number
  ): Promise<RepositoryResult<Patient>> {
    const client = getActiveClient();
    let version = expectedRowVersion;
    if (version === undefined) {
      const currentRes = await client.getPatientById(patientId);
      if (!currentRes.ok || !currentRes.data) {
        return {
          ok: false,
          error: formatApiError(
            currentRes,
            'Não foi possível obter a versão atual do paciente no backend.'
          ),
        };
      }
      version = currentRes.data.rowVersion;
    }

    const res = await client.updatePatient(patientId, {
      status: nextStatus,
      expectedRowVersion: version,
    });
    if (!res.ok || !res.data) {
      return {
        ok: false,
        error: formatApiError(
          res,
          'Não foi possível alterar a situação do paciente no servidor backend.'
        ),
      };
    }
    return { ok: true, data: mapPatientEntity(res.data) };
  },

  async queryAppointments(
    params: AppointmentQueryParams = {}
  ): Promise<RepositoryResult<VerticalSlicePaginatedResult<Appointment>>> {
    const client = getActiveClient();
    const res = await client.listAppointments({
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 100,
      professionalId:
        params.professionalId && params.professionalId !== 'all'
          ? params.professionalId
          : undefined,
      patientId: params.patientId || undefined,
      dateFrom: params.dateFrom || undefined,
      dateTo: params.dateTo || undefined,
      status: params.status && params.status !== 'all' ? params.status : undefined,
    });

    if (!res.ok || !res.data) {
      return {
        ok: false,
        error: formatApiError(res, 'Erro ao consultar agendamentos no servidor backend.'),
      };
    }

    return {
      ok: true,
      data: {
        items: res.data.items.map(mapAppointmentEntity),
        page: res.data.page,
        pageSize: res.data.pageSize,
        total: res.data.totalItems,
        totalPages: res.data.totalPages,
        source: 'backend_api_v1',
      },
    };
  },

  async createAppointment(input: AppointmentInput): Promise<RepositoryResult<Appointment>> {
    const client = getActiveClient();
    const dto: CreateAppointmentDto = {
      patientId: input.patientId,
      professionalId: input.professionalId,
      procedureId: input.procedureId || undefined,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      type: input.type,
      status: input.status,
      notes: (input.notes ?? '').trim(),
      modality: input.modality ?? (input.type === 'teleconsulta' ? 'teleconsulta' : 'presencial'),
      teleconsultation:
        input.teleconsultation &&
        (input.modality === 'teleconsulta' ||
          input.type === 'teleconsulta' ||
          hasTeleconsultationMetadata(input.teleconsultation))
          ? {
              meetingUrl: input.teleconsultation.meetingUrl?.trim() ?? '',
              platformLabel: input.teleconsultation.platformLabel?.trim() || undefined,
              patientConsentRecorded: Boolean(input.teleconsultation.patientConsentRecorded),
              patientConsentRecordedAt: input.teleconsultation.patientConsentRecordedAt,
              patientConsentNotes: input.teleconsultation.patientConsentNotes?.trim() || undefined,
              guardianParticipation: Boolean(input.teleconsultation.guardianParticipation),
              guardianName: input.teleconsultation.guardianName?.trim() || undefined,
              guardianRelationship:
                input.teleconsultation.guardianRelationship?.trim() || undefined,
              notes: input.teleconsultation.notes?.trim() || undefined,
            }
          : undefined,
      allowOverbooking: Boolean(input.overbookingConfirmation?.confirmed),
      overbookingReason: input.overbookingConfirmation?.justification,
    };

    const res = await client.createAppointment(dto);
    if (!res.ok || !res.data) {
      return {
        ok: false,
        error: formatApiError(res, 'Não foi possível criar o agendamento no servidor backend.'),
      };
    }
    return { ok: true, data: mapAppointmentEntity(res.data) };
  },

  async updateAppointment(
    appointmentId: EntityId,
    input: AppointmentInput,
    expectedRowVersion?: number
  ): Promise<RepositoryResult<Appointment>> {
    const client = getActiveClient();
    let version = expectedRowVersion;
    if (version === undefined) {
      const listRes = await client.listAppointments({ page: 1, pageSize: 100 });
      const found = listRes.ok
        ? listRes.data?.items.find((item) => item.id === appointmentId)
        : undefined;
      if (!found) {
        return {
          ok: false,
          error: formatApiError(
            listRes,
            'Não foi possível obter a versão atual do agendamento no backend.'
          ),
        };
      }
      version = found.rowVersion;
    }

    const dto: UpdateAppointmentDto = {
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      type: input.type,
      status: input.status,
      notes: (input.notes ?? '').trim(),
      modality: input.modality,
      teleconsultation:
        input.modality === 'presencial' && !hasTeleconsultationMetadata(input.teleconsultation)
          ? null
          : input.teleconsultation
            ? {
                meetingUrl: input.teleconsultation.meetingUrl?.trim() ?? '',
                platformLabel: input.teleconsultation.platformLabel?.trim() || undefined,
                patientConsentRecorded: Boolean(input.teleconsultation.patientConsentRecorded),
                patientConsentRecordedAt: input.teleconsultation.patientConsentRecordedAt,
                patientConsentNotes: input.teleconsultation.patientConsentNotes?.trim() || undefined,
                guardianParticipation: Boolean(input.teleconsultation.guardianParticipation),
                guardianName: input.teleconsultation.guardianName?.trim() || undefined,
                guardianRelationship:
                  input.teleconsultation.guardianRelationship?.trim() || undefined,
                notes: input.teleconsultation.notes?.trim() || undefined,
              }
            : undefined,
      allowOverbooking: Boolean(input.overbookingConfirmation?.confirmed),
      overbookingReason: input.overbookingConfirmation?.justification,
      expectedRowVersion: version,
    };

    const res = await client.updateAppointment(appointmentId, dto);
    if (!res.ok || !res.data) {
      return {
        ok: false,
        error: formatApiError(
          res,
          'Não foi possível atualizar o agendamento no servidor backend.'
        ),
      };
    }
    return { ok: true, data: mapAppointmentEntity(res.data) };
  },

  async saveProfessionalAvailability(
    professionalId: EntityId,
    days: Record<WeekdayKey, DayAvailabilityConfig>
  ): Promise<RepositoryResult<ProfessionalAvailability>> {
    const client = getActiveClient();
    const updatedRows: ProfessionalAvailabilityEntity[] = [];

    for (const dayKey of WEEKDAY_ORDER) {
      const cfg = days[dayKey];
      const res = await client.upsertAvailability({
        professionalId,
        weekday: WEEKDAY_KEY_TO_NUMBER[dayKey],
        enabled: Boolean(cfg?.enabled),
        slots: cfg?.enabled
          ? [...cfg.periods]
              .sort((a, b) => a.startTime.localeCompare(b.startTime))
              .map((p) => ({ startTime: p.startTime, endTime: p.endTime }))
          : [],
        defaultDurationMinutes: 30,
      });

      if (!res.ok || !res.data) {
        return {
          ok: false,
          error: formatApiError(
            res,
            `Falha ao salvar disponibilidade de ${dayKey} no servidor backend.`
          ),
        };
      }
      updatedRows.push(res.data);
    }

    const grouped = groupAvailabilityEntities(updatedRows)[0];
    if (!grouped) {
      return {
        ok: false,
        error: 'Resposta inesperada ao salvar disponibilidade no servidor backend.',
      };
    }
    return { ok: true, data: grouped };
  },

  async clearProfessionalAvailability(professionalId: EntityId): Promise<RepositoryResult<void>> {
    const emptyDays = createEmptyAvailabilityDays();
    const res = await this.saveProfessionalAvailability(professionalId, emptyDays);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    return { ok: true };
  },
};
