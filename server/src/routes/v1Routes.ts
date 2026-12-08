import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  normalizePagination,
  type ApiSuccessResponse,
  type PersistenceMode,
} from '../../../shared/apiContracts';
import { requirePermission } from '../middleware/authorize';
import { AppError } from '../middleware/errorHandler';
import {
  assertAllowedKeys,
  assertCivilDateField,
  assertNonEmptyString,
  assertOptionalCivilDateField,
  assertOptionalPositiveInt,
  assertOptionalString,
  assertPlainObject,
  assertPositiveMoneyCents,
  assertTimeInterval,
  assertUuidParam,
  assertValidPhoneField,
} from '../middleware/validate';
import { calculateAgeFromBirthDate } from '../../../src/lib/date';
import {
  INCOMPATIBLE_TELECONSULTATION_APPOINTMENT_TYPES,
  hasTeleconsultationMetadata,
  validateTeleconsultationUrl,
  type TeleconsultationInput,
} from '../../../src/domain/teleconsultationRules';
import type {
  AppointmentModalityEntity,
  RelationalBackendAdapter,
  TeleconsultationDetailsEntity,
  TenantScope,
} from '../repositories/contracts';
import { runDemoBackupImportPipeline } from '../services/backupImportService';

const PATIENT_CREATE_KEYS = new Set([
  'clinicId',
  'fullName',
  'socialName',
  'birthDate',
  'sex',
  'phone',
  'secondaryPhone',
  'email',
  'cpf',
  'address',
  'contactReason',
  'origin',
  'referral',
  'guardianName',
  'guardianContact',
  'administrativeNotes',
  'status',
  'registrationCompleteness',
]);

const PATIENT_UPDATE_KEYS = new Set([...PATIENT_CREATE_KEYS, 'expectedRowVersion']);

const APPOINTMENT_CREATE_KEYS = new Set([
  'clinicId',
  'patientId',
  'professionalId',
  'procedureId',
  'date',
  'startTime',
  'endTime',
  'type',
  'status',
  'notes',
  'modality',
  'teleconsultation',
  'allowOverbooking',
  'overbookingReason',
]);

const APPOINTMENT_UPDATE_KEYS = new Set([
  'date',
  'startTime',
  'endTime',
  'type',
  'status',
  'notes',
  'modality',
  'teleconsultation',
  'allowOverbooking',
  'overbookingReason',
  'expectedRowVersion',
]);

const TELECONSULTATION_KEYS = new Set([
  'meetingUrl',
  'platformLabel',
  'patientConsentRecorded',
  'patientConsentRecordedAt',
  'patientConsentNotes',
  'guardianParticipation',
  'guardianName',
  'guardianRelationship',
  'notes',
]);

const VALID_SEX = new Set(['feminino', 'masculino', 'outro', 'nao_informar']);
const VALID_PATIENT_STATUS = new Set(['active', 'inactive']);
const VALID_APPT_TYPES = new Set([
  'consulta',
  'avaliacao',
  'retorno',
  'procedimento',
  'cirurgia',
  'pos_operatorio',
  'teleconsulta',
]);
const VALID_APPT_MODALITIES = new Set(['presencial', 'teleconsulta']);
const VALID_APPT_STATUS = new Set([
  'agendado',
  'confirmado',
  'em_atendimento',
  'concluido',
  'cancelado',
  'nao_compareceu',
]);

function parseTeleconsultationInput(params: {
  rawModality: unknown;
  rawTeleconsultation: unknown;
  appointmentType?: string;
  appointmentStatus?: string;
  isPatch?: boolean;
}): {
  modality?: AppointmentModalityEntity;
  teleconsultation?: TeleconsultationDetailsEntity | null;
} {
  const { rawModality, rawTeleconsultation, appointmentType, appointmentStatus, isPatch } = params;

  if (rawModality !== undefined) {
    if (typeof rawModality !== 'string' || !VALID_APPT_MODALITIES.has(rawModality)) {
      throw new AppError({
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: 'Modalidade de atendimento inválida (use "presencial" ou "teleconsulta").',
        fieldErrors: {
          modality: 'Modalidade de atendimento inválida.',
        },
      });
    }
  }

  if (appointmentType === 'teleconsulta' && rawModality === 'presencial') {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message:
        'Inconsistência: agendamentos do tipo "Teleconsulta" exigem a modalidade "Teleconsulta" e não podem ser salvos como presenciais.',
      fieldErrors: {
        modality: 'Agendamentos do tipo Teleconsulta não podem usar modalidade presencial.',
      },
    });
  }

  if (
    appointmentType &&
    INCOMPATIBLE_TELECONSULTATION_APPOINTMENT_TYPES.has(appointmentType) &&
    (rawModality === 'teleconsulta' ||
      (rawTeleconsultation !== undefined && rawTeleconsultation !== null))
  ) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message:
        'Inconsistência: atendimentos do tipo "Cirurgia" são presenciais e não podem ser registrados como teleconsulta.',
      fieldErrors: {
        modality: 'Atendimentos cirúrgicos exigem modalidade presencial.',
      },
    });
  }

  const effectiveModality: AppointmentModalityEntity | undefined =
    rawModality === 'teleconsulta' || rawModality === 'presencial'
      ? rawModality
      : appointmentType === 'teleconsulta'
        ? 'teleconsulta'
        : isPatch
          ? undefined
          : 'presencial';

  if (effectiveModality === 'presencial') {
    if (rawTeleconsultation !== undefined && rawTeleconsultation !== null) {
      const teleObj = assertPlainObject(rawTeleconsultation, 'teleconsultation');
      assertAllowedKeys(teleObj, TELECONSULTATION_KEYS);
      if (hasTeleconsultationMetadata(teleObj as unknown as TeleconsultationInput)) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message:
            'Inconsistência: atendimentos presenciais não podem conter link ou metadados de teleconsulta.',
          fieldErrors: {
            modality: 'Atendimentos presenciais não podem conter metadados de teleconsulta.',
          },
        });
      }
    }
    return { modality: 'presencial', teleconsultation: isPatch ? null : undefined };
  }

  if (effectiveModality !== 'teleconsulta' && rawTeleconsultation === undefined) {
    return { modality: undefined, teleconsultation: undefined };
  }

  if (rawTeleconsultation === null) {
    if (!isPatch && effectiveModality === 'teleconsulta' && appointmentStatus !== 'cancelado') {
      throw new AppError({
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: 'Informe os dados de teleconsulta com link HTTPS válido.',
        fieldErrors: {
          teleconsultationUrl: 'Informe o link HTTPS da reunião para a teleconsulta.',
        },
      });
    }
    return { modality: effectiveModality, teleconsultation: null };
  }

  if (rawTeleconsultation === undefined) {
    if (!isPatch && effectiveModality === 'teleconsulta' && appointmentStatus !== 'cancelado') {
      throw new AppError({
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: 'Informe o link HTTPS da reunião para a teleconsulta.',
        fieldErrors: {
          teleconsultationUrl: 'Informe o link HTTPS da reunião para a teleconsulta.',
        },
      });
    }
    return { modality: effectiveModality, teleconsultation: undefined };
  }

  const teleObj = assertPlainObject(rawTeleconsultation, 'teleconsultation');
  assertAllowedKeys(teleObj, TELECONSULTATION_KEYS);

  const rawMeetingUrl = typeof teleObj.meetingUrl === 'string' ? teleObj.meetingUrl.trim() : '';
  const shouldValidateUrl =
    rawMeetingUrl.length > 0 || (!isPatch && appointmentStatus !== 'cancelado');
  const urlCheck = shouldValidateUrl
    ? validateTeleconsultationUrl(teleObj.meetingUrl)
    : { valid: true, normalizedUrl: undefined };

  if (!urlCheck.valid) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: urlCheck.error ?? 'Link HTTPS da teleconsulta inválido.',
      fieldErrors: {
        teleconsultationUrl: urlCheck.error ?? 'Link HTTPS inválido.',
      },
    });
  }

  const guardianParticipation = Boolean(teleObj.guardianParticipation);
  const guardianName = assertOptionalString(teleObj.guardianName, 'guardianName', 180);
  if (guardianParticipation && !guardianName && appointmentStatus !== 'cancelado') {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: 'Informe o nome do responsável participante na teleconsulta.',
      fieldErrors: {
        teleconsultationGuardianName: 'Obrigatório quando houver participação de responsável.',
      },
    });
  }

  const patientConsentRecorded = Boolean(teleObj.patientConsentRecorded);
  const normalizedDetails: TeleconsultationDetailsEntity = {
    meetingUrl: urlCheck.normalizedUrl ?? rawMeetingUrl,
    platformLabel: assertOptionalString(teleObj.platformLabel, 'platformLabel', 100),
    patientConsentRecorded,
    patientConsentRecordedAt: patientConsentRecorded
      ? assertOptionalString(teleObj.patientConsentRecordedAt, 'patientConsentRecordedAt', 60) ??
        new Date().toISOString()
      : undefined,
    patientConsentNotes: assertOptionalString(
      teleObj.patientConsentNotes,
      'patientConsentNotes',
      500
    ),
    guardianParticipation,
    guardianName: guardianParticipation ? guardianName : undefined,
    guardianRelationship: guardianParticipation
      ? assertOptionalString(teleObj.guardianRelationship, 'guardianRelationship', 80)
      : undefined,
    notes: assertOptionalString(teleObj.notes, 'teleconsultation.notes', 1000),
  };

  return {
    modality: effectiveModality,
    teleconsultation: normalizedDetails,
  };
}

function sendOk<T>(
  req: Request,
  res: Response,
  persistenceMode: PersistenceMode,
  data: T,
  statusCode = 200
): void {
  const payload: ApiSuccessResponse<T> = {
    ok: true,
    data,
    meta: {
      requestId: req.requestId,
      timestamp: new Date().toISOString(),
      apiVersion: 'v1',
      persistenceMode,
    },
  };
  res.status(statusCode).json(payload);
}

function getScope(req: Request): TenantScope {
  if (!req.tenantContext) {
    throw new AppError({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Contexto de organização ausente.',
    });
  }
  return {
    organizationId: req.tenantContext.organizationId,
    clinicId: req.tenantContext.clinicId,
    actorUserId: req.tenantContext.actorUserId,
  };
}

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void handler(req, res, next).catch(next);
  };
}

export function createV1DataRouter(
  backend: RelationalBackendAdapter,
  persistenceMode: PersistenceMode
): Router {
  const router = Router();

  // --- Organização, Clínicas e Profissionais ---
  router.get(
    '/organizations/current',
    asyncRoute(async (req, res) => {
      const org = await backend.getOrganization(getScope(req));
      if (!org) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Organização não encontrada.',
        });
      }
      sendOk(req, res, persistenceMode, org);
    })
  );

  router.get(
    '/clinics',
    asyncRoute(async (req, res) => {
      const clinics = await backend.listClinics(getScope(req));
      sendOk(req, res, persistenceMode, clinics);
    })
  );

  router.get(
    '/professionals',
    asyncRoute(async (req, res) => {
      const professionals = await backend.listProfessionals(getScope(req));
      sendOk(req, res, persistenceMode, professionals);
    })
  );

  // --- Pacientes (Fluxo Vertical Principal) ---
  router.get(
    '/patients',
    requirePermission('patients.view'),
    asyncRoute(async (req, res) => {
      const pagination = normalizePagination(req.query.page, req.query.pageSize);
      const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'all';
      const status =
        statusRaw === 'active' || statusRaw === 'inactive' ? statusRaw : 'all';
      const sortBy = req.query.sortBy === 'created_at' ? 'created_at' : 'full_name';
      const sortOrder = req.query.sortOrder === 'desc' ? 'desc' : 'asc';
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;

      const page = await backend.listPatients(
        getScope(req),
        { search, status, sortBy, sortOrder },
        pagination
      );
      sendOk(req, res, persistenceMode, page);
    })
  );

  router.get(
    '/patients/:id',
    requirePermission('patients.view'),
    asyncRoute(async (req, res) => {
      const id = assertUuidParam(req.params.id, 'id');
      const patient = await backend.getPatientById(getScope(req), id);
      if (!patient) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Paciente não encontrado.',
        });
      }
      sendOk(req, res, persistenceMode, patient);
    })
  );

  router.post(
    '/patients',
    requirePermission('patients.create'),
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, PATIENT_CREATE_KEYS);

      const fullName = assertNonEmptyString(body.fullName, 'fullName', 180);
      if (fullName.length < 3) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Informe o nome completo com pelo menos 3 caracteres.',
          fieldErrors: { fullName: 'Mínimo de 3 caracteres.' },
        });
      }

      const sexRaw = body.sex ?? 'nao_informar';
      const sex =
        typeof sexRaw === 'string' && VALID_SEX.has(sexRaw)
          ? (sexRaw as 'feminino' | 'masculino' | 'outro' | 'nao_informar')
          : null;
      if (!sex) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Sexo inválido.',
          fieldErrors: { sex: 'Selecione uma opção válida.' },
        });
      }

      const statusRaw = body.status ?? 'active';
      if (typeof statusRaw !== 'string' || !VALID_PATIENT_STATUS.has(statusRaw)) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Situação cadastral inválida.',
        });
      }

      const birthDate = assertOptionalCivilDateField(body.birthDate, 'birthDate', {
        allowFuture: false,
      });
      const phone = assertValidPhoneField(body.phone, 'phone');
      const guardianName = assertOptionalString(body.guardianName, 'guardianName', 180);

      if (birthDate) {
        const age = calculateAgeFromBirthDate(birthDate);
        if (age && age.years < 18 && !guardianName) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Informe o nome do responsável legal para pacientes menores de 18 anos.',
            fieldErrors: {
              guardianName: 'Obrigatório para pacientes menores de 18 anos.',
            },
          });
        }
      }

      const created = await backend.createPatient(getScope(req), {
        clinicId: body.clinicId ? assertUuidParam(body.clinicId, 'clinicId') : undefined,
        fullName,
        socialName: assertOptionalString(body.socialName, 'socialName', 180),
        birthDate: birthDate ?? null,
        sex,
        phone,
        secondaryPhone: assertOptionalString(body.secondaryPhone, 'secondaryPhone', 40),
        email: assertOptionalString(body.email, 'email', 160),
        cpf: assertOptionalString(body.cpf, 'cpf', 20),
        address: assertOptionalString(body.address, 'address', 300),
        contactReason: assertOptionalString(body.contactReason, 'contactReason', 240),
        origin: assertOptionalString(body.origin, 'origin', 160),
        referral: assertOptionalString(body.referral, 'referral', 160),
        guardianName,
        guardianContact: assertOptionalString(body.guardianContact, 'guardianContact', 60),
        administrativeNotes: assertOptionalString(
          body.administrativeNotes,
          'administrativeNotes',
          2000
        ),
        status: statusRaw as 'active' | 'inactive',
        registrationCompleteness: birthDate ? 'complete' : 'incomplete',
      });

      res.setHeader('ETag', `W/"${created.rowVersion}"`);
      sendOk(req, res, persistenceMode, created, 201);
    })
  );

  router.patch(
    '/patients/:id',
    requirePermission('patients.edit'),
    asyncRoute(async (req, res) => {
      const id = assertUuidParam(req.params.id, 'id');
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, PATIENT_UPDATE_KEYS);

      const expectedRowVersion = assertOptionalPositiveInt(
        body.expectedRowVersion,
        'expectedRowVersion'
      );
      if (!expectedRowVersion) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'O campo "expectedRowVersion" é obrigatório para controle otimista de concorrência.',
          fieldErrors: { expectedRowVersion: 'Obrigatório.' },
        });
      }

      const fullName =
        body.fullName !== undefined
          ? assertNonEmptyString(body.fullName, 'fullName', 180)
          : undefined;
      if (fullName !== undefined && fullName.length < 3) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Informe o nome completo com pelo menos 3 caracteres.',
          fieldErrors: { fullName: 'Mínimo de 3 caracteres.' },
        });
      }

      const sex =
        body.sex !== undefined
          ? typeof body.sex === 'string' && VALID_SEX.has(body.sex)
            ? (body.sex as 'feminino' | 'masculino' | 'outro' | 'nao_informar')
            : (() => {
                throw new AppError({
                  statusCode: 422,
                  code: 'VALIDATION_ERROR',
                  message: 'Sexo inválido.',
                });
              })()
          : undefined;

      const parsedBirthDate =
        body.birthDate !== undefined
          ? assertOptionalCivilDateField(body.birthDate, 'birthDate', { allowFuture: false })
          : undefined;
      const parsedPhone =
        body.phone !== undefined ? assertValidPhoneField(body.phone, 'phone') : undefined;
      const parsedGuardianName =
        body.guardianName !== undefined
          ? assertOptionalString(body.guardianName, 'guardianName', 180)
          : undefined;

      const scope = getScope(req);
      if (parsedBirthDate !== undefined || body.guardianName !== undefined) {
        const existing = await backend.getPatientById(scope, id);
        if (!existing) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Paciente não encontrado.',
          });
        }
        const effectiveBirthDate =
          parsedBirthDate !== undefined ? parsedBirthDate : existing.birthDate ?? null;
        const effectiveGuardian =
          body.guardianName !== undefined ? parsedGuardianName : existing.guardianName;
        if (effectiveBirthDate) {
          const age = calculateAgeFromBirthDate(effectiveBirthDate);
          if (age && age.years < 18 && !effectiveGuardian) {
            throw new AppError({
              statusCode: 422,
              code: 'VALIDATION_ERROR',
              message: 'Informe o nome do responsável legal para pacientes menores de 18 anos.',
              fieldErrors: {
                guardianName: 'Obrigatório para pacientes menores de 18 anos.',
              },
            });
          }
        }
      }

      const updated = await backend.updatePatient(scope, id, {
        fullName,
        socialName: assertOptionalString(body.socialName, 'socialName', 180),
        birthDate: parsedBirthDate,
        sex,
        phone: parsedPhone,
        secondaryPhone: assertOptionalString(body.secondaryPhone, 'secondaryPhone', 40),
        email: assertOptionalString(body.email, 'email', 160),
        cpf: assertOptionalString(body.cpf, 'cpf', 20),
        address: assertOptionalString(body.address, 'address', 300),
        contactReason: assertOptionalString(body.contactReason, 'contactReason', 240),
        origin: assertOptionalString(body.origin, 'origin', 160),
        referral: assertOptionalString(body.referral, 'referral', 160),
        guardianName: parsedGuardianName,
        guardianContact: assertOptionalString(body.guardianContact, 'guardianContact', 60),
        administrativeNotes: assertOptionalString(
          body.administrativeNotes,
          'administrativeNotes',
          2000
        ),
        status:
          body.status === 'active' || body.status === 'inactive' ? body.status : undefined,
        expectedRowVersion,
      });

      res.setHeader('ETag', `W/"${updated.rowVersion}"`);
      sendOk(req, res, persistenceMode, updated);
    })
  );

  // --- Disponibilidade Profissional ---
  router.get(
    '/availabilities',
    requirePermission('agenda.view'),
    asyncRoute(async (req, res) => {
      const professionalId =
        typeof req.query.professionalId === 'string' && req.query.professionalId.trim()
          ? assertUuidParam(req.query.professionalId, 'professionalId')
          : undefined;
      const items = await backend.listAvailabilities(getScope(req), professionalId);
      sendOk(req, res, persistenceMode, items);
    })
  );

  router.put(
    '/availabilities',
    requirePermission('agenda.reschedule'),
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(
        body,
        new Set(['clinicId', 'professionalId', 'weekday', 'enabled', 'slots', 'defaultDurationMinutes'])
      );
      const weekday = Number(body.weekday);
      if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Dia da semana deve estar entre 0 e 6.',
        });
      }
      const rawSlots = Array.isArray(body.slots) ? body.slots : [];
      const slots = rawSlots.map((slot) => {
        const s = assertPlainObject(slot, 'intervalo de disponibilidade');
        return assertTimeInterval(s.startTime, s.endTime);
      });
      const saved = await backend.upsertAvailability(getScope(req), {
        clinicId: body.clinicId ? assertUuidParam(body.clinicId, 'clinicId') : undefined,
        professionalId: assertUuidParam(body.professionalId, 'professionalId'),
        weekday,
        enabled: Boolean(body.enabled),
        slots,
        defaultDurationMinutes:
          assertOptionalPositiveInt(body.defaultDurationMinutes, 'defaultDurationMinutes') ?? 30,
      });
      sendOk(req, res, persistenceMode, saved);
    })
  );

  // --- Agendamentos ---
  router.get(
    '/appointments',
    requirePermission('agenda.view'),
    asyncRoute(async (req, res) => {
      const pagination = normalizePagination(req.query.page, req.query.pageSize);
      const professionalId =
        typeof req.query.professionalId === 'string' && req.query.professionalId.trim()
          ? assertUuidParam(req.query.professionalId, 'professionalId')
          : undefined;
      const patientId =
        typeof req.query.patientId === 'string' && req.query.patientId.trim()
          ? assertUuidParam(req.query.patientId, 'patientId')
          : undefined;
      const dateFrom =
        typeof req.query.dateFrom === 'string' && req.query.dateFrom.trim()
          ? assertCivilDateField(req.query.dateFrom, 'dateFrom')
          : undefined;
      const dateTo =
        typeof req.query.dateTo === 'string' && req.query.dateTo.trim()
          ? assertCivilDateField(req.query.dateTo, 'dateTo')
          : undefined;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;

      const page = await backend.listAppointments(
        getScope(req),
        { professionalId, patientId, dateFrom, dateTo, status },
        pagination
      );
      sendOk(req, res, persistenceMode, page);
    })
  );

  router.post(
    '/appointments',
    requirePermission('agenda.create'),
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, APPOINTMENT_CREATE_KEYS);

      const { startTime, endTime } = assertTimeInterval(body.startTime, body.endTime);
      const type = typeof body.type === 'string' && VALID_APPT_TYPES.has(body.type)
        ? body.type
        : null;
      if (!type) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Tipo de atendimento inválido.',
        });
      }
      const statusRaw = body.status ?? 'agendado';
      if (typeof statusRaw !== 'string' || !VALID_APPT_STATUS.has(statusRaw)) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Situação de agendamento inválida.',
        });
      }

      const parsedTele = parseTeleconsultationInput({
        rawModality: body.modality,
        rawTeleconsultation: body.teleconsultation,
        appointmentType: type,
        appointmentStatus: statusRaw,
        isPatch: false,
      });

      const created = await backend.createAppointment(getScope(req), {
        clinicId: body.clinicId ? assertUuidParam(body.clinicId, 'clinicId') : undefined,
        patientId: assertUuidParam(body.patientId, 'patientId'),
        professionalId: assertUuidParam(body.professionalId, 'professionalId'),
        procedureId: body.procedureId ? assertUuidParam(body.procedureId, 'procedureId') : undefined,
        date: assertCivilDateField(body.date, 'date'),
        startTime,
        endTime,
        type: type as Parameters<RelationalBackendAdapter['createAppointment']>[1]['type'],
        status: statusRaw as Parameters<RelationalBackendAdapter['createAppointment']>[1]['status'],
        notes: assertOptionalString(body.notes, 'notes', 2000),
        modality: parsedTele.modality,
        teleconsultation: parsedTele.teleconsultation ?? undefined,
        allowOverbooking: Boolean(body.allowOverbooking),
        overbookingReason: assertOptionalString(body.overbookingReason, 'overbookingReason', 100),
      });
      sendOk(req, res, persistenceMode, created, 201);
    })
  );

  router.patch(
    '/appointments/:id',
    requirePermission('agenda.reschedule'),
    asyncRoute(async (req, res) => {
      const id = assertUuidParam(req.params.id, 'id');
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, APPOINTMENT_UPDATE_KEYS);

      const expectedRowVersion = assertOptionalPositiveInt(
        body.expectedRowVersion,
        'expectedRowVersion'
      );
      if (!expectedRowVersion) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'O campo "expectedRowVersion" é obrigatório.',
        });
      }

      let startTime: string | undefined;
      let endTime: string | undefined;
      if (body.startTime !== undefined || body.endTime !== undefined) {
        const range = assertTimeInterval(body.startTime, body.endTime);
        startTime = range.startTime;
        endTime = range.endTime;
      }

      if (body.type !== undefined && (typeof body.type !== 'string' || !VALID_APPT_TYPES.has(body.type))) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Tipo de atendimento inválido.',
        });
      }
      if (
        body.status !== undefined &&
        (typeof body.status !== 'string' || !VALID_APPT_STATUS.has(body.status))
      ) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Situação de agendamento inválida.',
        });
      }

      const nextType =
        typeof body.type === 'string'
          ? (body.type as Parameters<RelationalBackendAdapter['createAppointment']>[1]['type'])
          : undefined;
      const nextStatus =
        typeof body.status === 'string'
          ? (body.status as Parameters<RelationalBackendAdapter['createAppointment']>[1]['status'])
          : undefined;
      const parsedTele = parseTeleconsultationInput({
        rawModality: body.modality,
        rawTeleconsultation: body.teleconsultation,
        appointmentType: nextType,
        appointmentStatus: nextStatus,
        isPatch: true,
      });

      const updated = await backend.updateAppointment(getScope(req), id, {
        date: body.date !== undefined ? assertCivilDateField(body.date, 'date') : undefined,
        startTime,
        endTime,
        type: nextType,
        status: nextStatus,
        notes: assertOptionalString(body.notes, 'notes', 2000),
        modality: parsedTele.modality,
        teleconsultation: parsedTele.teleconsultation,
        allowOverbooking: body.allowOverbooking !== undefined ? Boolean(body.allowOverbooking) : undefined,
        overbookingReason: assertOptionalString(body.overbookingReason, 'overbookingReason', 100),
        expectedRowVersion,
      });
      sendOk(req, res, persistenceMode, updated);
    })
  );

  // --- Prontuário Clínico (Imutabilidade, Retificação e Auditoria de Leitura) ---
  router.get(
    '/clinical-records/notes/:id',
    requirePermission('clinical_records.view'),
    asyncRoute(async (req, res) => {
      const id = assertUuidParam(req.params.id, 'id');
      const scope = getScope(req);
      const note = await backend.getClinicalNoteById(scope, id);
      if (!note) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Evolução clínica não encontrada.',
        });
      }
      if (req.authService) {
        await req.authService.recordAudit({
          organizationId: scope.organizationId,
          userId: scope.actorUserId,
          category: 'clinical',
          operation: 'clinical_note.view',
          resourceType: 'clinical_note',
          resourceId: id,
          outcome: 'allowed',
          correlationId: req.requestId,
        });
      }
      sendOk(req, res, persistenceMode, note);
    })
  );

  router.patch(
    '/clinical-records/notes/:id',
    requirePermission('clinical_records.create'),
    asyncRoute(async (req, res) => {
      const id = assertUuidParam(req.params.id, 'id');
      const body = assertPlainObject(req.body);
      assertAllowedKeys(
        body,
        new Set(['description', 'conduct', 'guidance', 'status', 'expectedRowVersion'])
      );
      if (
        body.status === 'finalizado' &&
        req.tenantContext?.effectivePermissions &&
        !req.tenantContext.effectivePermissions.includes('clinical_records.finalize')
      ) {
        throw new AppError({
          statusCode: 403,
          code: 'FORBIDDEN',
          message: 'Acesso negado: permissão "clinical_records.finalize" necessária para finalizar evolução.',
        });
      }
      const expectedRowVersion = assertOptionalPositiveInt(
        body.expectedRowVersion,
        'expectedRowVersion'
      );
      if (!expectedRowVersion) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'O campo "expectedRowVersion" é obrigatório.',
        });
      }
      const updated = await backend.updateClinicalNote(getScope(req), id, {
        description: assertOptionalString(body.description, 'description', 10000),
        conduct: assertOptionalString(body.conduct, 'conduct', 5000),
        guidance: assertOptionalString(body.guidance, 'guidance', 5000),
        status:
          body.status === 'rascunho' || body.status === 'finalizado' ? body.status : undefined,
        expectedRowVersion,
      });
      sendOk(req, res, persistenceMode, updated);
    })
  );

  router.post(
    '/clinical-records/notes/:id/amendments',
    requirePermission('clinical_records.amend'),
    asyncRoute(async (req, res) => {
      const id = assertUuidParam(req.params.id, 'id');
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, new Set(['professionalId', 'reason', 'content']));
      const amendment = await backend.addClinicalNoteAmendment(getScope(req), id, {
        professionalId: assertUuidParam(body.professionalId, 'professionalId'),
        reason: assertNonEmptyString(body.reason, 'reason', 500),
        content: assertNonEmptyString(body.content, 'content', 10000),
      });
      sendOk(req, res, persistenceMode, amendment, 201);
    })
  );

  // --- Operações Financeiras Transacionais e Idempotentes ---
  router.post(
    '/finance/budgets/:id/convert',
    requirePermission('finance.manage_budgets'),
    asyncRoute(async (req, res) => {
      const id = assertUuidParam(req.params.id, 'id');
      const body = req.body ? assertPlainObject(req.body) : {};
      assertAllowedKeys(body, new Set(['competenceDate']));
      const idempotencyKey =
        typeof req.header('Idempotency-Key') === 'string'
          ? req.header('Idempotency-Key')!.trim()
          : undefined;
      const result = await backend.convertBudgetToReceivable(getScope(req), id, {
        idempotencyKey,
        competenceDate: body.competenceDate
          ? assertCivilDateField(body.competenceDate, 'competenceDate')
          : undefined,
      });
      sendOk(req, res, persistenceMode, result, result.replayed ? 200 : 201);
    })
  );

  router.post(
    '/finance/receipts',
    requirePermission('finance.register_receipt'),
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(
        body,
        new Set(['receivableId', 'accountId', 'amountCents', 'receiptDate', 'idempotencyKey'])
      );
      const idempotencyKey =
        (typeof req.header('Idempotency-Key') === 'string' && req.header('Idempotency-Key')!.trim()) ||
        assertNonEmptyString(body.idempotencyKey, 'idempotencyKey', 120);

      const result = await backend.registerReceiptIdempotent(getScope(req), {
        receivableId: assertUuidParam(body.receivableId, 'receivableId'),
        accountId: assertUuidParam(body.accountId, 'accountId'),
        amountCents: assertPositiveMoneyCents(body.amountCents, 'amountCents'),
        receiptDate: assertCivilDateField(body.receiptDate, 'receiptDate'),
        idempotencyKey,
      });
      sendOk(req, res, persistenceMode, result, result.replayed ? 200 : 201);
    })
  );

  router.post(
    '/finance/transfers',
    requirePermission('finance.register_receipt'),
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(
        body,
        new Set(['fromAccountId', 'toAccountId', 'amountCents', 'transferDate', 'notes'])
      );
      const result = await backend.executeAccountTransfer(getScope(req), {
        fromAccountId: assertUuidParam(body.fromAccountId, 'fromAccountId'),
        toAccountId: assertUuidParam(body.toAccountId, 'toAccountId'),
        amountCents: assertPositiveMoneyCents(body.amountCents, 'amountCents'),
        transferDate: assertCivilDateField(body.transferDate, 'transferDate'),
        notes: assertOptionalString(body.notes, 'notes', 300),
      });
      sendOk(req, res, persistenceMode, result, 201);
    })
  );

  router.get(
    '/finance/accounts',
    requirePermission('finance.view'),
    asyncRoute(async (req, res) => {
      const accounts = await backend.listFinancialAccounts(getScope(req));
      sendOk(req, res, persistenceMode, accounts);
    })
  );

  router.get(
    '/finance/movements',
    requirePermission('finance.view'),
    asyncRoute(async (req, res) => {
      const pagination = normalizePagination(req.query.page, req.query.pageSize);
      const page = await backend.listFinancialMovements(getScope(req), pagination);
      sendOk(req, res, persistenceMode, page);
    })
  );

  // --- Estoque Concorrente ---
  router.post(
    '/inventory/consume',
    requirePermission('inventory.manage'),
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, new Set(['productId', 'locationId', 'quantityScaled', 'idempotencyKey']));
      const qty = assertOptionalPositiveInt(body.quantityScaled, 'quantityScaled');
      if (!qty) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'quantityScaled deve ser um inteiro positivo (QTY_SCALE = 10_000).',
        });
      }
      const result = await backend.consumeStockAtomic(getScope(req), {
        productId: assertUuidParam(body.productId, 'productId'),
        locationId: assertUuidParam(body.locationId, 'locationId'),
        quantityScaled: qty,
        idempotencyKey: assertOptionalString(body.idempotencyKey, 'idempotencyKey', 120),
      });
      sendOk(req, res, persistenceMode, result, 201);
    })
  );

  // --- Precificação (Preservação Histórica de Snapshots) ---
  router.patch(
    '/pricing/materials/:id/cost',
    requirePermission('pricing.view'),
    asyncRoute(async (req, res) => {
      const id = assertUuidParam(req.params.id, 'id');
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, new Set(['unitCostCents', 'expectedRowVersion']));
      const expectedRowVersion = assertOptionalPositiveInt(
        body.expectedRowVersion,
        'expectedRowVersion'
      );
      if (!expectedRowVersion) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'expectedRowVersion é obrigatório.',
        });
      }
      const updated = await backend.updatePricingMaterialCost(
        getScope(req),
        id,
        assertPositiveMoneyCents(body.unitCostCents, 'unitCostCents'),
        expectedRowVersion
      );
      sendOk(req, res, persistenceMode, updated);
    })
  );

  router.get(
    '/pricing/snapshots',
    requirePermission('pricing.view'),
    asyncRoute(async (req, res) => {
      const snapshots = await backend.listPricingSnapshots(getScope(req));
      sendOk(req, res, persistenceMode, snapshots);
    })
  );

  // --- Importação de Backup Local (Dry-Run Auditável) ---
  router.post(
    '/imports/demo-backup/dry-run',
    requirePermission('data.export'),
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      const report = await runDemoBackupImportPipeline({
        rawPayload: body,
        confirmImport: false,
      });
      sendOk(req, res, persistenceMode, report, report.ok ? 200 : 422);
    })
  );

  // --- Eventos de Auditoria ---
  router.get(
    '/audit-events',
    requirePermission('audit.view'),
    asyncRoute(async (req, res) => {
      const entityId =
        typeof req.query.entityId === 'string' && req.query.entityId.trim()
          ? assertUuidParam(req.query.entityId, 'entityId')
          : undefined;
      const events = await backend.listAuditEvents(getScope(req), entityId);
      sendOk(req, res, persistenceMode, events);
    })
  );

  return router;
}
