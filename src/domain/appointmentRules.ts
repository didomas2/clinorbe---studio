import {
  OutOfScheduleConfirmationInput,
  buildOutOfScheduleDetail,
  evaluateAppointmentAvailability,
  resolveOutOfScheduleAuthorization,
} from '@/src/domain/availabilityRules';
import {
  FlexibleBlockExceptionInput,
  RESTRICTIVE_BLOCK_MESSAGE,
  findScheduleBlockConflicts,
  resolveFlexibleBlockException,
} from '@/src/domain/scheduleBlockRules';
import {
  isValidIsoDate,
  isValidTime24h,
  timeToMinutes,
  toZonedInstantMs,
} from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import {
  HISTORICAL_OR_TERMINAL_APPOINTMENT_STATUSES,
  TeleconsultationInput,
  hasTeleconsultationMetadata,
  validateTeleconsultationInput,
} from '@/src/domain/teleconsultationRules';
import {
  Appointment,
  AppointmentConflictDetail,
  AppointmentModality,
  AppointmentStatus,
  AppointmentType,
  EntityId,
  FlexibleBlockExceptionAuthorization,
  OutOfScheduleAuthorization,
  OutOfScheduleDetail,
  OverbookingAuthorization,
  OverbookingReason,
  Patient,
  Professional,
  ProfessionalAvailability,
  ScheduleBlock,
  ScheduleBlockConflictDetail,
  TeleconsultationDetails,
} from '@/src/types/models';

export const APPOINTMENT_CONFLICT_MESSAGE =
  'Conflito de horário: este profissional já possui um atendimento agendado neste período.';

export const OVERBOOKING_CONFIRMATION_PROMPT =
  'Este profissional já possui um ou mais atendimentos agendados no período selecionado. Deseja realizar um encaixe mesmo assim?';

export interface OverbookingConfirmationInput {
  confirmed: boolean;
  reason: OverbookingReason;
  justification?: string;
  patientConflictJustification?: string;
  acknowledgedConflictIds: EntityId[];
  acknowledgedPatientConflictIds?: EntityId[];
  authorizedByUserId: EntityId;
  authorizedByProfessionalId?: EntityId;
  authorizedByName?: string;
}

export interface AppointmentInput {
  patientId: EntityId;
  professionalId: EntityId;
  date: string;
  startTime: string;
  endTime: string;
  type: AppointmentType;
  status: AppointmentStatus;
  notes: string;
  procedureId?: EntityId;
  waitlistEntryId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  serviceLocationId?: EntityId;
  roomId?: EntityId;
  reservedResourceIds?: EntityId[];
  teamId?: EntityId;
  billingType?: 'particular' | 'convenio' | 'misto';
  patientInsuranceId?: EntityId;
  authorizationRequestId?: EntityId;
  modality?: AppointmentModality;
  teleconsultation?: TeleconsultationInput;
  overbookingConfirmation?: OverbookingConfirmationInput;
  outOfScheduleConfirmation?: OutOfScheduleConfirmationInput;
  flexibleBlockExceptionConfirmation?: FlexibleBlockExceptionInput;
}

export interface AppointmentValidationOptions {
  organizationId?: EntityId;
  timezone?: string;
  patients?: Patient[];
  professionals?: Professional[];
  availabilities?: ProfessionalAvailability[];
  scheduleBlocks?: ScheduleBlock[];
}

export interface AppointmentValidationResult {
  errors: Record<string, string>;
  conflictingAppointment?: Appointment;
  conflictingAppointments: Appointment[];
  conflictDetail?: AppointmentConflictDetail;
  conflictDetails: AppointmentConflictDetail[];
  patientConflictDetails: AppointmentConflictDetail[];
  requiresOverbookingConfirmation: boolean;
  resolvedOverbooking?: OverbookingAuthorization;
  requiresOutOfScheduleConfirmation: boolean;
  outOfScheduleDetail?: OutOfScheduleDetail;
  resolvedOutOfSchedule?: OutOfScheduleAuthorization;
  scheduleBlockConflicts: ScheduleBlockConflictDetail[];
  hasRestrictiveBlockConflict: boolean;
  requiresFlexibleBlockConfirmation: boolean;
  resolvedFlexibleBlockException?: FlexibleBlockExceptionAuthorization;
  resolvedModality: AppointmentModality;
  resolvedTeleconsultation?: TeleconsultationDetails;
}

/**
 * Checks strict half-open interval overlap:
 * novoInicio < fimExistente AND novoFim > inicioExistente
 * Consecutive intervals (e.g. 08:00-09:00 and 09:00-10:30) do NOT overlap.
 */
export function doIntervalsOverlap(
  newStartMs: number,
  newEndMs: number,
  existingStartMs: number,
  existingEndMs: number
): boolean {
  return newStartMs < existingEndMs && newEndMs > existingStartMs;
}

export function hasTimeOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const a0 = timeToMinutes(startA);
  const a1 = timeToMinutes(endA);
  const b0 = timeToMinutes(startB);
  const b1 = timeToMinutes(endB);
  if (a0 < 0 || a1 < 0 || b0 < 0 || b1 < 0) return false;
  return doIntervalsOverlap(a0, a1, b0, b1);
}

export interface ConflictLookupParams {
  candidate: {
    id?: EntityId;
    organizationId?: EntityId;
    patientId?: EntityId;
    professionalId: EntityId;
    date: string;
    startTime: string;
    endTime: string;
    status: AppointmentStatus;
  };
  existingAppointments: Appointment[];
  timezone?: string;
  patients?: Patient[];
  professionals?: Professional[];
}

function toConflictDetail(
  appt: Appointment,
  patients?: Patient[],
  professionals?: Professional[]
): AppointmentConflictDetail {
  const patient = patients?.find((p) => p.id === appt.patientId);
  const professional = professionals?.find((p) => p.id === appt.professionalId);
  return {
    conflictingAppointmentId: appt.id,
    date: appt.date,
    startTime: appt.startTime,
    endTime: appt.endTime,
    type: appt.type,
    patientId: appt.patientId,
    professionalId: appt.professionalId,
    patientName: patient?.fullName,
    professionalName: professional?.name,
  };
}

export function findAppointmentConflicts({
  candidate,
  existingAppointments,
  timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone,
  patients,
  professionals,
}: ConflictLookupParams): {
  appointments: Appointment[];
  details: AppointmentConflictDetail[];
} {
  if (candidate.status === 'cancelado') {
    return { appointments: [], details: [] };
  }

  const newStartMs = toZonedInstantMs(candidate.date, candidate.startTime, timezone);
  const newEndMs = toZonedInstantMs(candidate.date, candidate.endTime, timezone);

  if (newStartMs === null || newEndMs === null || newEndMs <= newStartMs) {
    return { appointments: [], details: [] };
  }

  const matches = existingAppointments
    .filter((appt) => {
      if (candidate.id && appt.id === candidate.id) return false;
      if (candidate.organizationId && appt.organizationId !== candidate.organizationId) {
        return false;
      }
      if (appt.professionalId !== candidate.professionalId) return false;
      if (appt.status === 'cancelado') return false;

      const existingStartMs = toZonedInstantMs(appt.date, appt.startTime, timezone);
      const existingEndMs = toZonedInstantMs(appt.date, appt.endTime, timezone);
      if (existingStartMs === null || existingEndMs === null) return false;

      return doIntervalsOverlap(newStartMs, newEndMs, existingStartMs, existingEndMs);
    })
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  return {
    appointments: matches,
    details: matches.map((appt) => toConflictDetail(appt, patients, professionals)),
  };
}

export function findAppointmentConflict(
  params: ConflictLookupParams
): {
  appointment: Appointment;
  detail: AppointmentConflictDetail;
} | null {
  const result = findAppointmentConflicts(params);
  if (result.appointments.length === 0) return null;
  return {
    appointment: result.appointments[0],
    detail: result.details[0],
  };
}

export function findPatientSimultaneousConflicts({
  candidate,
  existingAppointments,
  timezone = DEFAULT_LOCALE_CONFIG.defaultTimezone,
  patients,
  professionals,
}: ConflictLookupParams): {
  appointments: Appointment[];
  details: AppointmentConflictDetail[];
} {
  if (candidate.status === 'cancelado' || !candidate.patientId) {
    return { appointments: [], details: [] };
  }

  const newStartMs = toZonedInstantMs(candidate.date, candidate.startTime, timezone);
  const newEndMs = toZonedInstantMs(candidate.date, candidate.endTime, timezone);

  if (newStartMs === null || newEndMs === null || newEndMs <= newStartMs) {
    return { appointments: [], details: [] };
  }

  const matches = existingAppointments
    .filter((appt) => {
      if (candidate.id && appt.id === candidate.id) return false;
      if (candidate.organizationId && appt.organizationId !== candidate.organizationId) {
        return false;
      }
      if (appt.patientId !== candidate.patientId) return false;
      if (appt.status === 'cancelado') return false;

      const existingStartMs = toZonedInstantMs(appt.date, appt.startTime, timezone);
      const existingEndMs = toZonedInstantMs(appt.date, appt.endTime, timezone);
      if (existingStartMs === null || existingEndMs === null) return false;

      return doIntervalsOverlap(newStartMs, newEndMs, existingStartMs, existingEndMs);
    })
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  return {
    appointments: matches,
    details: matches.map((appt) => toConflictDetail(appt, patients, professionals)),
  };
}

const VALID_OVERBOOKING_REASONS: ReadonlySet<OverbookingReason> = new Set([
  'urgencia_emergencia',
  'encaixe_autorizado',
  'atendimento_rapido',
  'outro',
]);

export function validateAppointmentInput(
  input: AppointmentInput,
  existingAppointments: Appointment[],
  editingAppointmentId?: EntityId,
  options?: AppointmentValidationOptions
): AppointmentValidationResult {
  const errors: Record<string, string> = {};

  if (!input.patientId) {
    errors.patientId = 'Selecione o paciente.';
  } else if (
    options?.patients &&
    !options.patients.some((p) => p.id === input.patientId)
  ) {
    errors.patientId = 'Paciente selecionado não encontrado.';
  }

  if (!input.professionalId) {
    errors.professionalId = 'Selecione o profissional.';
  } else if (
    options?.professionals &&
    !options.professionals.some((p) => p.id === input.professionalId)
  ) {
    errors.professionalId = 'Profissional selecionado não encontrado.';
  }

  if (!input.date || !isValidIsoDate(input.date)) {
    errors.date = 'Informe uma data válida.';
  }

  const validStart = isValidTime24h(input.startTime);
  const validEnd = isValidTime24h(input.endTime);

  if (!input.startTime || !validStart) {
    errors.startTime = 'Informe um horário inicial válido.';
  }
  if (!input.endTime || !validEnd) {
    errors.endTime = 'Informe um horário final válido.';
  }

  const startMinutes = timeToMinutes(input.startTime);
  const endMinutes = timeToMinutes(input.endTime);

  if (validStart && validEnd && endMinutes <= startMinutes) {
    errors.endTime = 'O horário final deve ser posterior ao horário inicial.';
  }

  let conflictingAppointments: Appointment[] = [];
  let conflictDetails: AppointmentConflictDetail[] = [];
  let patientConflictDetails: AppointmentConflictDetail[] = [];
  let requiresOverbookingConfirmation = false;
  let resolvedOverbooking: OverbookingAuthorization | undefined;
  let requiresOutOfScheduleConfirmation = false;
  let outOfScheduleDetail: OutOfScheduleDetail | undefined;
  let resolvedOutOfSchedule: OutOfScheduleAuthorization | undefined;
  let scheduleBlockConflicts: ScheduleBlockConflictDetail[] = [];
  let hasRestrictiveBlockConflict = false;
  let requiresFlexibleBlockConfirmation = false;
  let resolvedFlexibleBlockException: FlexibleBlockExceptionAuthorization | undefined;

  const targetPatient = options?.patients?.find((p) => p.id === input.patientId) ?? null;
  const editingExisting = editingAppointmentId
    ? existingAppointments.find((a) => a.id === editingAppointmentId)
    : undefined;
  const isHistoricalLegacy = Boolean(
    editingExisting &&
      HISTORICAL_OR_TERMINAL_APPOINTMENT_STATUSES.has(editingExisting.status) &&
      HISTORICAL_OR_TERMINAL_APPOINTMENT_STATUSES.has(input.status) &&
      !hasTeleconsultationMetadata(editingExisting.teleconsultation)
  );
  const teleEval = validateTeleconsultationInput({
    modality: input.modality,
    appointmentType: input.type,
    appointmentStatus: input.status,
    teleconsultation: input.teleconsultation,
    patient: targetPatient,
    isHistoricalLegacy,
  });
  Object.assign(errors, teleEval.errors);
  const resolvedModality = teleEval.normalizedModality;
  const resolvedTeleconsultation =
    resolvedModality === 'teleconsulta' ? teleEval.normalizedDetails : undefined;

  const hasStructuralErrors = Object.keys(errors).length > 0;

  if (!hasStructuralErrors && input.status !== 'cancelado') {
    // 0. Schedule blocks check (restrictive blocks NEVER allow overbooking or out-of-schedule override)
    if (options?.scheduleBlocks && options.scheduleBlocks.length > 0) {
      const blockCheck = findScheduleBlockConflicts({
        organizationId: options.organizationId,
        professionalId: input.professionalId,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        blocks: options.scheduleBlocks,
        professionals: options.professionals,
        timezone: options.timezone,
      });

      scheduleBlockConflicts = blockCheck.details;
      hasRestrictiveBlockConflict = blockCheck.hasRestrictiveBlock;

      if (blockCheck.hasRestrictiveBlock) {
        errors.scheduleBlock = RESTRICTIVE_BLOCK_MESSAGE;
      } else if (blockCheck.flexibleBlocks.length > 0) {
        const flexConf = input.flexibleBlockExceptionConfirmation;
        if (!flexConf?.confirmed) {
          requiresFlexibleBlockConfirmation = true;
          errors.flexibleBlock =
            'O período possui um bloqueio flexível. Confirme e justifique a exceção para prosseguir.';
        } else {
          const resolvedFlex = resolveFlexibleBlockException({
            confirmation: flexConf,
            flexibleBlocks: blockCheck.flexibleBlocks,
          });
          Object.assign(errors, resolvedFlex.errors);
          if (resolvedFlex.errors.flexibleBlock || resolvedFlex.errors.flexibleBlockJustification) {
            requiresFlexibleBlockConfirmation = true;
          }
          resolvedFlexibleBlockException = resolvedFlex.resolved;
        }
      }
    }
    const profResult = findAppointmentConflicts({
      candidate: {
        id: editingAppointmentId,
        organizationId: options?.organizationId,
        patientId: input.patientId,
        professionalId: input.professionalId,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        status: input.status,
      },
      existingAppointments,
      timezone: options?.timezone,
      patients: options?.patients,
      professionals: options?.professionals,
    });

    conflictingAppointments = profResult.appointments;
    conflictDetails = profResult.details;

    const patResult = findPatientSimultaneousConflicts({
      candidate: {
        id: editingAppointmentId,
        organizationId: options?.organizationId,
        patientId: input.patientId,
        professionalId: input.professionalId,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        status: input.status,
      },
      existingAppointments,
      timezone: options?.timezone,
      patients: options?.patients,
      professionals: options?.professionals,
    });

    patientConflictDetails = patResult.details;

    const hasProfConflict = conflictingAppointments.length > 0;
    const hasPatientConflict = patientConflictDetails.length > 0;

    if (hasProfConflict || hasPatientConflict) {
      const conf = input.overbookingConfirmation;

      const acknowledgedProfSet = new Set(conf?.acknowledgedConflictIds ?? []);
      const allProfConflictsAcknowledged = conflictingAppointments.every((appt) =>
        acknowledgedProfSet.has(appt.id)
      );

      const acknowledgedPatSet = new Set(conf?.acknowledgedPatientConflictIds ?? []);
      const allPatConflictsAcknowledged = patientConflictDetails.every((detail) =>
        acknowledgedPatSet.has(detail.conflictingAppointmentId)
      );

      if (!conf?.confirmed || !allProfConflictsAcknowledged || !allPatConflictsAcknowledged) {
        requiresOverbookingConfirmation = true;
        errors.conflict = hasProfConflict
          ? APPOINTMENT_CONFLICT_MESSAGE
          : 'O paciente selecionado já possui atendimento agendado neste mesmo horário. Confirme e justifique a sobreposição para prosseguir.';
      } else {
        if (hasProfConflict && !VALID_OVERBOOKING_REASONS.has(conf.reason)) {
          errors.overbookingReason = 'Selecione o motivo do encaixe.';
        }
        if (hasProfConflict && conf.reason === 'outro' && !conf.justification?.trim()) {
          errors.overbookingJustification =
            'Informe uma justificativa textual para o motivo selecionado.';
        }
        if (hasPatientConflict && !conf.patientConflictJustification?.trim()) {
          errors.patientConflictJustification =
            'Informe a justificativa adicional para o atendimento simultâneo do mesmo paciente.';
        }
        if (!conf.authorizedByUserId) {
          errors.overbookingAuth = 'Identificação do responsável demonstrativo ausente.';
        }

        if (
          !errors.overbookingReason &&
          !errors.overbookingJustification &&
          !errors.patientConflictJustification &&
          !errors.overbookingAuth
        ) {
          resolvedOverbooking = {
            isOverbooking: true,
            reason: hasProfConflict ? conf.reason : 'encaixe_autorizado',
            justification: conf.justification?.trim() || undefined,
            authorizedByUserId: conf.authorizedByUserId,
            authorizedByProfessionalId: conf.authorizedByProfessionalId,
            authorizedByName: conf.authorizedByName,
            authorizedAt: new Date().toISOString(),
            conflictingAppointmentIds: conflictingAppointments.map((a) => a.id),
            patientConflictJustification:
              hasPatientConflict ? conf.patientConflictJustification?.trim() : undefined,
            conflictingPatientAppointmentIds:
              hasPatientConflict
                ? patientConflictDetails.map((d) => d.conflictingAppointmentId)
                : undefined,
          };
        }
      }
    }

    // Independent availability check (configured schedule vs unconfigured)
    if (options?.availabilities) {
      const availEval = evaluateAppointmentAvailability({
        professionalId: input.professionalId,
        organizationId: options.organizationId,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        availabilities: options.availabilities,
        timezone: options.timezone,
      });

      if (availEval.configured && !availEval.withinSchedule) {
        const targetProf = options.professionals?.find((p) => p.id === input.professionalId);
        outOfScheduleDetail = buildOutOfScheduleDetail({
          evaluation: availEval,
          professional: targetProf,
          professionalId: input.professionalId,
          date: input.date,
          startTime: input.startTime,
          endTime: input.endTime,
        });

        const outConf = input.outOfScheduleConfirmation;
        if (!outConf?.confirmed) {
          requiresOutOfScheduleConfirmation = true;
          errors.outOfSchedule =
            'Horário fora da disponibilidade regular do profissional. Confirme o atendimento excepcional para prosseguir.';
        } else {
          const authRes = resolveOutOfScheduleAuthorization({
            confirmation: outConf,
            evaluation: availEval,
          });
          Object.assign(errors, authRes.errors);
          resolvedOutOfSchedule = authRes.resolved;
        }
      }
    }
  }

  return {
    errors,
    conflictingAppointment: conflictingAppointments[0],
    conflictingAppointments,
    conflictDetail: conflictDetails[0],
    conflictDetails,
    patientConflictDetails,
    requiresOverbookingConfirmation,
    resolvedOverbooking,
    requiresOutOfScheduleConfirmation,
    outOfScheduleDetail,
    resolvedOutOfSchedule,
    scheduleBlockConflicts,
    hasRestrictiveBlockConflict,
    requiresFlexibleBlockConfirmation,
    resolvedFlexibleBlockException,
    resolvedModality,
    resolvedTeleconsultation,
  };
}
