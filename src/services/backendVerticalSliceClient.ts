import type {
  ApiPaginatedData,
  BackendHealthStatus,
  BackendReadinessStatus,
} from '@/shared/apiContracts';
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
  UpsertAvailabilityDto,
} from '@/server/src/repositories/contracts';
import { apiRequest, type ApiClientResult } from '@/src/lib/apiClient';

// ============================================================================
// HEALTHTECH — CLIENTE DO FLUXO VERTICAL BACKEND (INCREMENTO 015-G)
// Cobre exclusivamente as entidades migradas no fluxo vertical:
// Organização -> Clínica -> Profissional -> Paciente -> Disponibilidade -> Agenda.
// Nunca acessa LocalStorage e nunca simula sucesso em caso de falha de rede.
// ============================================================================

export interface VerticalSliceClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export function createBackendVerticalSliceClient(defaults: VerticalSliceClientOptions = {}) {
  return {
    getHealth(opts?: VerticalSliceClientOptions): Promise<ApiClientResult<BackendHealthStatus>> {
      return apiRequest<BackendHealthStatus>('/health', { ...defaults, ...opts, method: 'GET' });
    },

    getReadiness(opts?: VerticalSliceClientOptions): Promise<ApiClientResult<BackendReadinessStatus>> {
      return apiRequest<BackendReadinessStatus>('/ready', { ...defaults, ...opts, method: 'GET' });
    },

    getCurrentOrganization(
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<OrganizationEntity>> {
      return apiRequest<OrganizationEntity>('/organizations/current', {
        ...defaults,
        ...opts,
        method: 'GET',
      });
    },

    listClinics(opts?: VerticalSliceClientOptions): Promise<ApiClientResult<ClinicEntity[]>> {
      return apiRequest<ClinicEntity[]>('/clinics', { ...defaults, ...opts, method: 'GET' });
    },

    listProfessionals(
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<ProfessionalEntity[]>> {
      return apiRequest<ProfessionalEntity[]>('/professionals', {
        ...defaults,
        ...opts,
        method: 'GET',
      });
    },

    listPatients(
      params?: {
        page?: number;
        pageSize?: number;
        search?: string;
        status?: 'all' | 'active' | 'inactive';
        sortBy?: 'full_name' | 'created_at';
        sortOrder?: 'asc' | 'desc';
      },
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<ApiPaginatedData<PatientEntity>>> {
      return apiRequest<ApiPaginatedData<PatientEntity>>('/patients', {
        ...defaults,
        ...opts,
        method: 'GET',
        query: params,
      });
    },

    getPatientById(
      patientId: string,
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<PatientEntity>> {
      return apiRequest<PatientEntity>(`/patients/${encodeURIComponent(patientId)}`, {
        ...defaults,
        ...opts,
        method: 'GET',
      });
    },

    createPatient(
      dto: CreatePatientDto,
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<PatientEntity>> {
      return apiRequest<PatientEntity>('/patients', {
        ...defaults,
        ...opts,
        method: 'POST',
        body: dto,
      });
    },

    updatePatient(
      patientId: string,
      dto: UpdatePatientDto,
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<PatientEntity>> {
      return apiRequest<PatientEntity>(`/patients/${encodeURIComponent(patientId)}`, {
        ...defaults,
        ...opts,
        method: 'PATCH',
        body: dto,
        ifMatchVersion: dto.expectedRowVersion,
      });
    },

    listAvailabilities(
      professionalId?: string,
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<ProfessionalAvailabilityEntity[]>> {
      return apiRequest<ProfessionalAvailabilityEntity[]>('/availabilities', {
        ...defaults,
        ...opts,
        method: 'GET',
        query: { professionalId },
      });
    },

    upsertAvailability(
      dto: UpsertAvailabilityDto,
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<ProfessionalAvailabilityEntity>> {
      return apiRequest<ProfessionalAvailabilityEntity>('/availabilities', {
        ...defaults,
        ...opts,
        method: 'PUT',
        body: dto,
      });
    },

    listAppointments(
      params?: {
        page?: number;
        pageSize?: number;
        professionalId?: string;
        patientId?: string;
        dateFrom?: string;
        dateTo?: string;
        status?: string;
      },
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<ApiPaginatedData<AppointmentEntity>>> {
      return apiRequest<ApiPaginatedData<AppointmentEntity>>('/appointments', {
        ...defaults,
        ...opts,
        method: 'GET',
        query: params,
      });
    },

    createAppointment(
      dto: CreateAppointmentDto,
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<AppointmentEntity>> {
      return apiRequest<AppointmentEntity>('/appointments', {
        ...defaults,
        ...opts,
        method: 'POST',
        body: dto,
      });
    },

    updateAppointment(
      appointmentId: string,
      dto: UpdateAppointmentDto,
      opts?: VerticalSliceClientOptions
    ): Promise<ApiClientResult<AppointmentEntity>> {
      return apiRequest<AppointmentEntity>(`/appointments/${encodeURIComponent(appointmentId)}`, {
        ...defaults,
        ...opts,
        method: 'PATCH',
        body: dto,
        ifMatchVersion: dto.expectedRowVersion,
      });
    },
  };
}

export const backendVerticalSliceClient = createBackendVerticalSliceClient();
