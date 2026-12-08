import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import type { ApiPaginatedData, ApiPaginationParams } from '../../../../shared/apiContracts';
import {
  HISTORICAL_OR_TERMINAL_APPOINTMENT_STATUSES,
  hasTeleconsultationMetadata,
  validateTeleconsultationInput,
} from '../../../../src/domain/teleconsultationRules';
import type { DatabaseHandle } from '../../database/pool';
import { AppError } from '../../middleware/errorHandler';
import type {
  AppointmentEntity,
  AppointmentListFilter,
  AuditEventEntity,
  BudgetEntity,
  ClinicEntity,
  ClinicalNoteAmendmentEntity,
  ClinicalNoteEntity,
  CreateAppointmentDto,
  CreatePatientDto,
  FinancialAccountEntity,
  FinancialMovementEntity,
  InventoryBalanceEntity,
  InventoryMovementEntity,
  OrganizationEntity,
  PatientEntity,
  PatientListFilter,
  PricingMaterialEntity,
  PricingSnapshotEntity,
  ProfessionalAvailabilityEntity,
  ProfessionalEntity,
  ReceivableTitleEntity,
  RelationalBackendAdapter,
  ScheduleBlockEntity,
  TenantScope,
  UpdateAppointmentDto,
  UpdatePatientDto,
  UpsertAvailabilityDto,
} from '../contracts';

// ============================================================================
// HEALTHTECH — REPOSITÓRIOS POSTGRESQL GRANULARES (SQL PARAMETRIZADO + RLS)
// Regras aplicadas:
// - 100% SQL parametrizado ($1, $2, ...) sem concatenação de entrada externa.
// - Toda operação roda em transação com `set_config('app.current_organization_id', $1, true)`.
// - Concorrência otimista por `row_version` em updates (`VERSION_CONFLICT` 409).
// - Locks transacionais `SELECT ... FOR UPDATE` em agenda, saldos e estoque.
// - Idempotência via `idempotency_keys` / índices únicos parciais.
// - Eventos de auditoria registrados em `audit_events` na mesma transação.
// ============================================================================

async function recordAuditEvent(
  client: PoolClient,
  scope: TenantScope,
  params: {
    clinicId?: string;
    entityType: string;
    entityId: string;
    action: string;
    beforeVersion?: number;
    afterVersion?: number;
  }
): Promise<void> {
  await client.query(
    `INSERT INTO audit_events
      (id, organization_id, clinic_id, actor_user_id, entity_type, entity_id, action, source, before_version, after_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'api_v1', $8, $9)`,
    [
      crypto.randomUUID(),
      scope.organizationId,
      params.clinicId ?? scope.clinicId ?? null,
      scope.actorUserId ?? null,
      params.entityType,
      params.entityId,
      params.action,
      params.beforeVersion ?? null,
      params.afterVersion ?? null,
    ]
  );
}

function mapPatientRow(r: Record<string, unknown>): PatientEntity {
  const birthDate =
    r.birth_date == null
      ? undefined
      : r.birth_date instanceof Date
        ? r.birth_date.toISOString().slice(0, 10)
        : String(r.birth_date).slice(0, 10);
  const registrationCompleteness: 'complete' | 'incomplete' =
    r.registration_completeness === 'incomplete' || !birthDate ? 'incomplete' : 'complete';
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    clinicId: String(r.clinic_id),
    internalCode: String(r.internal_code),
    fullName: String(r.full_name),
    socialName: r.social_name ? String(r.social_name) : undefined,
    birthDate,
    sex: r.sex as PatientEntity['sex'],
    phone: String(r.phone),
    secondaryPhone: r.secondary_phone ? String(r.secondary_phone) : undefined,
    email: String(r.email ?? ''),
    cpf: r.cpf ? String(r.cpf) : undefined,
    address: r.address ? String(r.address) : undefined,
    contactReason: r.contact_reason ? String(r.contact_reason) : undefined,
    origin: r.origin ? String(r.origin) : undefined,
    referral: r.referral ? String(r.referral) : undefined,
    guardianName: r.guardian_name ? String(r.guardian_name) : undefined,
    guardianContact: r.guardian_contact ? String(r.guardian_contact) : undefined,
    administrativeNotes: r.administrative_notes ? String(r.administrative_notes) : undefined,
    status: r.status as PatientEntity['status'],
    registrationCompleteness,
    rowVersion: Number(r.row_version),
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}

function mapAppointmentRow(r: Record<string, unknown>): AppointmentEntity {
  return {
    id: String(r.id),
    organizationId: String(r.organization_id),
    clinicId: String(r.clinic_id),
    patientId: String(r.patient_id),
    professionalId: String(r.professional_id),
    procedureId: r.procedure_id ? String(r.procedure_id) : undefined,
    date:
      r.appointment_date instanceof Date
        ? r.appointment_date.toISOString().slice(0, 10)
        : String(r.appointment_date).slice(0, 10),
    startTime: String(r.start_time).slice(0, 5),
    endTime: String(r.end_time).slice(0, 5),
    type: r.type as AppointmentEntity['type'],
    status: r.status as AppointmentEntity['status'],
    notes: String(r.notes ?? ''),
    modality:
      r.modality === 'teleconsulta' || r.modality === 'presencial'
        ? r.modality
        : r.type === 'teleconsulta'
          ? 'teleconsulta'
          : 'presencial',
    teleconsultation:
      r.teleconsultation_json && typeof r.teleconsultation_json === 'object'
        ? (r.teleconsultation_json as AppointmentEntity['teleconsultation'])
        : undefined,
    isOverbooking: Boolean(r.is_overbooking),
    rowVersion: Number(r.row_version),
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}

async function resolveDefaultClinicId(client: PoolClient, scope: TenantScope, requested?: string): Promise<string> {
  const target = requested ?? scope.clinicId;
  if (target) {
    const check = await client.query<{ id: string }>(
      `SELECT id FROM clinics WHERE organization_id = $1 AND id = $2 LIMIT 1`,
      [scope.organizationId, target]
    );
    if (check.rowCount === 0) {
      throw new AppError({
        statusCode: 422,
        code: 'INTEGRITY_ERROR',
        message: 'Unidade clínica não encontrada na organização autorizada.',
      });
    }
    return check.rows[0].id;
  }

  const fallback = await client.query<{ id: string }>(
    `SELECT id FROM clinics WHERE organization_id = $1 AND active = TRUE ORDER BY created_at ASC LIMIT 1`,
    [scope.organizationId]
  );
  if (fallback.rowCount === 0) {
    throw new AppError({
      statusCode: 422,
      code: 'INTEGRITY_ERROR',
      message: 'Nenhuma clínica ativa cadastrada para a organização.',
    });
  }
  return fallback.rows[0].id;
}

export function createPostgresRelationalBackend(db: DatabaseHandle): RelationalBackendAdapter {
  return {
    engine: 'postgresql',

    async getOrganization(scope) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const res = await client.query(
          `SELECT id, name, slug, status, row_version, created_at, updated_at
           FROM organizations WHERE id = $1 LIMIT 1`,
          [scope.organizationId]
        );
        if (res.rowCount === 0) return null;
        const r = res.rows[0];
        return {
          id: String(r.id),
          name: String(r.name),
          slug: String(r.slug),
          status: r.status as OrganizationEntity['status'],
          rowVersion: Number(r.row_version),
          createdAt: new Date(String(r.created_at)).toISOString(),
          updatedAt: new Date(String(r.updated_at)).toISOString(),
        };
      });
    },

    async listClinics(scope) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const res = await client.query(
          `SELECT id, organization_id, name, trade_name, phone, email, address,
                  business_hours, timezone, locale, currency, active, row_version, created_at, updated_at
           FROM clinics WHERE organization_id = $1 ORDER BY name ASC`,
          [scope.organizationId]
        );
        return res.rows.map((r) => ({
          id: String(r.id),
          organizationId: String(r.organization_id),
          name: String(r.name),
          tradeName: String(r.trade_name),
          phone: String(r.phone ?? ''),
          email: String(r.email ?? ''),
          address: String(r.address ?? ''),
          businessHours: String(r.business_hours ?? ''),
          timezone: String(r.timezone),
          locale: 'pt-BR' as const,
          currency: 'BRL' as const,
          active: Boolean(r.active),
          rowVersion: Number(r.row_version),
          createdAt: new Date(String(r.created_at)).toISOString(),
          updatedAt: new Date(String(r.updated_at)).toISOString(),
        }));
      });
    },

    async listProfessionals(scope) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const res = await client.query(
          `SELECT id, organization_id, clinic_id, name, category, specialty, council,
                  registration_number, phone, email, active, row_version, created_at, updated_at
           FROM professionals WHERE organization_id = $1 ORDER BY name ASC`,
          [scope.organizationId]
        );
        return res.rows.map((r) => ({
          id: String(r.id),
          organizationId: String(r.organization_id),
          clinicId: String(r.clinic_id),
          name: String(r.name),
          category: String(r.category),
          specialty: String(r.specialty),
          council: String(r.council ?? ''),
          registrationNumber: String(r.registration_number ?? ''),
          phone: String(r.phone ?? ''),
          email: String(r.email ?? ''),
          active: Boolean(r.active),
          rowVersion: Number(r.row_version),
          createdAt: new Date(String(r.created_at)).toISOString(),
          updatedAt: new Date(String(r.updated_at)).toISOString(),
        }));
      });
    },

    async listPatients(scope, filter, pagination): Promise<ApiPaginatedData<PatientEntity>> {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const conditions: string[] = ['organization_id = $1'];
        const params: unknown[] = [scope.organizationId];

        if (filter.status && filter.status !== 'all') {
          params.push(filter.status);
          conditions.push(`status = $${params.length}`);
        }

        if (filter.search && filter.search.trim().length > 0) {
          params.push(`%${filter.search.trim()}%`);
          const idx = params.length;
          conditions.push(
            `(full_name ILIKE $${idx} OR internal_code ILIKE $${idx} OR phone ILIKE $${idx} OR cpf ILIKE $${idx})`
          );
        }

        const whereClause = conditions.join(' AND ');
        const sortColumn = filter.sortBy === 'created_at' ? 'created_at' : 'full_name';
        const sortDirection = filter.sortOrder === 'desc' ? 'DESC' : 'ASC';

        const countRes = await client.query<{ total: string }>(
          `SELECT COUNT(*)::text AS total FROM patients WHERE ${whereClause}`,
          params
        );
        const totalItems = Number(countRes.rows[0]?.total ?? 0);

        const offset = (pagination.page - 1) * pagination.pageSize;
        const listParams = [...params, pagination.pageSize, offset];
        const rowsRes = await client.query(
          `SELECT * FROM patients
           WHERE ${whereClause}
           ORDER BY ${sortColumn} ${sortDirection}, id ASC
           LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
          listParams
        );

        return {
          items: rowsRes.rows.map(mapPatientRow),
          totalItems,
          page: pagination.page,
          pageSize: pagination.pageSize,
          totalPages: Math.max(1, Math.ceil(totalItems / pagination.pageSize)),
        };
      });
    },

    async getPatientById(scope, patientId) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const res = await client.query(
          `SELECT * FROM patients WHERE organization_id = $1 AND id = $2 LIMIT 1`,
          [scope.organizationId, patientId]
        );
        if (res.rowCount === 0) return null;
        return mapPatientRow(res.rows[0]);
      });
    },

    async createPatient(scope, dto) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const clinicId = await resolveDefaultClinicId(client, scope, dto.clinicId);
        // Bloqueia a organização durante geração do próximo código interno e verificação de CPF único
        await client.query(`SELECT id FROM organizations WHERE id = $1 FOR UPDATE`, [
          scope.organizationId,
        ]);

        const normalizedCpf = (dto.cpf ?? '').replace(/\D/g, '');
        if (normalizedCpf.length === 11 && !/^(\d)\1{10}$/.test(normalizedCpf)) {
          const dupRes = await client.query<{
            id: string;
            full_name: string;
            internal_code: string;
          }>(
            `SELECT id, full_name, internal_code
             FROM patients
             WHERE organization_id = $1
               AND regexp_replace(COALESCE(cpf, ''), '[^0-9]', '', 'g') = $2
             LIMIT 1`,
            [scope.organizationId, normalizedCpf]
          );
          if ((dupRes.rowCount ?? 0) > 0) {
            const dup = dupRes.rows[0];
            throw new AppError({
              statusCode: 409,
              code: 'DUPLICATE_CPF',
              message: `Já existe um paciente cadastrado com este CPF nesta organização (${dup.full_name} — ${dup.internal_code}).`,
            });
          }
        }

        const seqRes = await client.query<{ max_num: string }>(
          `SELECT COALESCE(MAX(NULLIF(regexp_replace(internal_code, '[^0-9]', '', 'g'), '')::bigint), 0)::text AS max_num
           FROM patients WHERE organization_id = $1`,
          [scope.organizationId]
        );
        const nextNum = Number(seqRes.rows[0]?.max_num ?? 0) + 1;
        const internalCode = `PAC-${String(nextNum).padStart(4, '0')}`;
        const id = crypto.randomUUID();

        const normalizedBirthDate =
          typeof dto.birthDate === 'string' && dto.birthDate.trim().length > 0
            ? dto.birthDate.trim()
            : null;
        const registrationCompleteness = normalizedBirthDate ? 'complete' : 'incomplete';

        const res = await client.query(
          `INSERT INTO patients (
             id, organization_id, clinic_id, internal_code, full_name, social_name,
             birth_date, sex, phone, secondary_phone, email, cpf, address,
             contact_reason, origin, referral,
             guardian_name, guardian_contact, administrative_notes, status,
             registration_completeness, created_by_user_id, updated_by_user_id
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7::date, $8, $9, $10, $11, $12, $13,
             $14, $15, $16,
             $17, $18, $19, $20,
             $21, $22, $22
           ) RETURNING *`,
          [
            id,
            scope.organizationId,
            clinicId,
            internalCode,
            dto.fullName,
            dto.socialName ?? null,
            normalizedBirthDate,
            dto.sex,
            dto.phone,
            dto.secondaryPhone ?? null,
            dto.email ?? '',
            dto.cpf ?? '',
            dto.address ?? '',
            dto.contactReason ?? null,
            dto.origin ?? null,
            dto.referral ?? null,
            dto.guardianName ?? '',
            dto.guardianContact ?? '',
            dto.administrativeNotes ?? '',
            dto.status ?? 'active',
            registrationCompleteness,
            scope.actorUserId ?? null,
          ]
        );

        const created = mapPatientRow(res.rows[0]);
        await recordAuditEvent(client, scope, {
          clinicId,
          entityType: 'patient',
          entityId: created.id,
          action: 'create',
          afterVersion: created.rowVersion,
        });
        return created;
      });
    },

    async updatePatient(scope, patientId, dto) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const existingRes = await client.query(
          `SELECT * FROM patients WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
          [scope.organizationId, patientId]
        );
        if (existingRes.rowCount === 0) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Paciente não encontrado.',
          });
        }
        const existing = mapPatientRow(existingRes.rows[0]);
        if (existing.rowVersion !== dto.expectedRowVersion) {
          throw new AppError({
            statusCode: 409,
            code: 'VERSION_CONFLICT',
            message:
              'Conflito de concorrência: o cadastro do paciente foi atualizado por outra operação. Recarregue antes de salvar.',
            retryable: true,
          });
        }

        const nextCpfDigits = (dto.cpf ?? existing.cpf ?? '').replace(/\D/g, '');
        const existingCpfDigits = (existing.cpf ?? '').replace(/\D/g, '');
        if (
          nextCpfDigits.length === 11 &&
          !/^(\d)\1{10}$/.test(nextCpfDigits) &&
          nextCpfDigits !== existingCpfDigits
        ) {
          const dupRes = await client.query<{
            id: string;
            full_name: string;
            internal_code: string;
          }>(
            `SELECT id, full_name, internal_code
             FROM patients
             WHERE organization_id = $1
               AND id <> $2
               AND regexp_replace(COALESCE(cpf, ''), '[^0-9]', '', 'g') = $3
             LIMIT 1`,
            [scope.organizationId, patientId, nextCpfDigits]
          );
          if ((dupRes.rowCount ?? 0) > 0) {
            const dup = dupRes.rows[0];
            throw new AppError({
              statusCode: 409,
              code: 'DUPLICATE_CPF',
              message: `Já existe outro paciente cadastrado com este CPF nesta organização (${dup.full_name} — ${dup.internal_code}).`,
            });
          }
        }

        const hasBirthDateUpdate = dto.birthDate !== undefined;
        const normalizedBirthDate =
          typeof dto.birthDate === 'string' && dto.birthDate.trim().length > 0
            ? dto.birthDate.trim()
            : null;
        const effectiveBirthDate = hasBirthDateUpdate
          ? normalizedBirthDate
          : existing.birthDate ?? null;
        const nextCompleteness = effectiveBirthDate ? 'complete' : 'incomplete';

        const updatedRes = await client.query(
          `UPDATE patients SET
             full_name = COALESCE($3, full_name),
             social_name = COALESCE($4, social_name),
             birth_date = CASE WHEN $18::boolean THEN $5::date ELSE birth_date END,
             sex = COALESCE($6, sex),
             phone = COALESCE($7, phone),
             secondary_phone = COALESCE($8, secondary_phone),
             email = COALESCE($9, email),
             cpf = COALESCE($10, cpf),
             address = COALESCE($11, address),
             guardian_name = COALESCE($12, guardian_name),
             guardian_contact = COALESCE($13, guardian_contact),
             administrative_notes = COALESCE($14, administrative_notes),
             status = COALESCE($15, status),
             contact_reason = COALESCE($19, contact_reason),
             origin = COALESCE($20, origin),
             referral = COALESCE($21, referral),
             registration_completeness = $22,
             row_version = row_version + 1,
             updated_by_user_id = $16,
             updated_at = NOW()
           WHERE organization_id = $1 AND id = $2 AND row_version = $17
           RETURNING *`,
          [
            scope.organizationId,
            patientId,
            dto.fullName ?? null,
            dto.socialName ?? null,
            normalizedBirthDate,
            dto.sex ?? null,
            dto.phone ?? null,
            dto.secondaryPhone ?? null,
            dto.email ?? null,
            dto.cpf ?? null,
            dto.address ?? null,
            dto.guardianName ?? null,
            dto.guardianContact ?? null,
            dto.administrativeNotes ?? null,
            dto.status ?? null,
            scope.actorUserId ?? null,
            dto.expectedRowVersion,
            hasBirthDateUpdate,
            dto.contactReason ?? null,
            dto.origin ?? null,
            dto.referral ?? null,
            nextCompleteness,
          ]
        );

        const updated = mapPatientRow(updatedRes.rows[0]);
        await recordAuditEvent(client, scope, {
          clinicId: updated.clinicId,
          entityType: 'patient',
          entityId: updated.id,
          action: 'update',
          beforeVersion: existing.rowVersion,
          afterVersion: updated.rowVersion,
        });
        return updated;
      });
    },

    async archivePatient(scope, patientId, status, expectedRowVersion) {
      return this.updatePatient(scope, patientId, { status, expectedRowVersion });
    },

    async listAvailabilities(scope, professionalId) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const params: unknown[] = [scope.organizationId];
        const filterSql = professionalId ? ' AND professional_id = $2' : '';
        if (professionalId) params.push(professionalId);
        const res = await client.query(
          `SELECT * FROM professional_availabilities
           WHERE organization_id = $1${filterSql}
           ORDER BY professional_id ASC, weekday ASC`,
          params
        );
        return res.rows.map((r) => ({
          id: String(r.id),
          organizationId: String(r.organization_id),
          clinicId: String(r.clinic_id),
          professionalId: String(r.professional_id),
          weekday: Number(r.weekday),
          enabled: Boolean(r.enabled),
          slots: Array.isArray(r.slots_json) ? r.slots_json : [],
          defaultDurationMinutes: Number(r.default_duration_minutes),
          rowVersion: Number(r.row_version),
          createdAt: new Date(String(r.created_at)).toISOString(),
          updatedAt: new Date(String(r.updated_at)).toISOString(),
        }));
      });
    },

    async upsertAvailability(scope, dto) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const clinicId = await resolveDefaultClinicId(client, scope, dto.clinicId);
        const id = crypto.randomUUID();
        const res = await client.query(
          `INSERT INTO professional_availabilities
             (id, organization_id, clinic_id, professional_id, weekday, enabled, slots_json, default_duration_minutes)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
           ON CONFLICT (organization_id, clinic_id, professional_id, weekday)
           DO UPDATE SET
             enabled = EXCLUDED.enabled,
             slots_json = EXCLUDED.slots_json,
             default_duration_minutes = EXCLUDED.default_duration_minutes,
             row_version = professional_availabilities.row_version + 1,
             updated_at = NOW()
           RETURNING *`,
          [
            id,
            scope.organizationId,
            clinicId,
            dto.professionalId,
            dto.weekday,
            dto.enabled,
            JSON.stringify(dto.slots),
            dto.defaultDurationMinutes,
          ]
        );
        const r = res.rows[0];
        return {
          id: String(r.id),
          organizationId: String(r.organization_id),
          clinicId: String(r.clinic_id),
          professionalId: String(r.professional_id),
          weekday: Number(r.weekday),
          enabled: Boolean(r.enabled),
          slots: Array.isArray(r.slots_json) ? r.slots_json : [],
          defaultDurationMinutes: Number(r.default_duration_minutes),
          rowVersion: Number(r.row_version),
          createdAt: new Date(String(r.created_at)).toISOString(),
          updatedAt: new Date(String(r.updated_at)).toISOString(),
        };
      });
    },

    async createScheduleBlock(scope, block) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const clinicId = await resolveDefaultClinicId(client, scope, block.clinicId);
        const id = crypto.randomUUID();
        const res = await client.query(
          `INSERT INTO schedule_blocks
             (id, organization_id, clinic_id, professional_id, title, block_type, start_date, end_date, start_time, end_time, active)
           VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9::time, $10::time, $11)
           RETURNING *`,
          [
            id,
            scope.organizationId,
            clinicId,
            block.professionalId ?? null,
            block.title,
            block.blockType,
            block.startDate,
            block.endDate,
            block.startTime,
            block.endTime,
            block.active,
          ]
        );
        const r = res.rows[0];
        return {
          id: String(r.id),
          organizationId: String(r.organization_id),
          clinicId: String(r.clinic_id),
          professionalId: r.professional_id ? String(r.professional_id) : undefined,
          title: String(r.title),
          blockType: r.block_type as ScheduleBlockEntity['blockType'],
          startDate: String(r.start_date).slice(0, 10),
          endDate: String(r.end_date).slice(0, 10),
          startTime: String(r.start_time).slice(0, 5),
          endTime: String(r.end_time).slice(0, 5),
          active: Boolean(r.active),
        };
      });
    },

    async listAppointments(scope, filter, pagination) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const conditions = ['organization_id = $1'];
        const params: unknown[] = [scope.organizationId];

        if (filter.professionalId) {
          params.push(filter.professionalId);
          conditions.push(`professional_id = $${params.length}`);
        }
        if (filter.patientId) {
          params.push(filter.patientId);
          conditions.push(`patient_id = $${params.length}`);
        }
        if (filter.dateFrom) {
          params.push(filter.dateFrom);
          conditions.push(`appointment_date >= $${params.length}::date`);
        }
        if (filter.dateTo) {
          params.push(filter.dateTo);
          conditions.push(`appointment_date <= $${params.length}::date`);
        }
        if (filter.status && filter.status !== 'all') {
          params.push(filter.status);
          conditions.push(`status = $${params.length}`);
        }

        const whereClause = conditions.join(' AND ');
        const countRes = await client.query<{ total: string }>(
          `SELECT COUNT(*)::text AS total FROM appointments WHERE ${whereClause}`,
          params
        );
        const totalItems = Number(countRes.rows[0]?.total ?? 0);
        const offset = (pagination.page - 1) * pagination.pageSize;
        const listParams = [...params, pagination.pageSize, offset];

        const rowsRes = await client.query(
          `SELECT * FROM appointments
           WHERE ${whereClause}
           ORDER BY appointment_date ASC, start_time ASC, id ASC
           LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
          listParams
        );

        return {
          items: rowsRes.rows.map(mapAppointmentRow),
          totalItems,
          page: pagination.page,
          pageSize: pagination.pageSize,
          totalPages: Math.max(1, Math.ceil(totalItems / pagination.pageSize)),
        };
      });
    },

    async getAppointmentById(scope, appointmentId) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const res = await client.query(
          `SELECT * FROM appointments WHERE organization_id = $1 AND id = $2 LIMIT 1`,
          [scope.organizationId, appointmentId]
        );
        if (res.rowCount === 0) return null;
        return mapAppointmentRow(res.rows[0]);
      });
    },

    async createAppointment(scope, dto) {
      return db.withTenantTransaction(
        scope.organizationId,
        async (client) => {
          const clinicId = await resolveDefaultClinicId(client, scope, dto.clinicId);
          // Bloqueia a linha do profissional durante verificação de conflitos (serializa agendamentos concorrentes)
          const profRes = await client.query(
            `SELECT id FROM professionals WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
            [scope.organizationId, dto.professionalId]
          );
          if (profRes.rowCount === 0) {
            throw new AppError({
              statusCode: 422,
              code: 'INTEGRITY_ERROR',
              message: 'Profissional não encontrado na organização autorizada.',
            });
          }

          const patRes = await client.query(
            `SELECT id FROM patients WHERE organization_id = $1 AND id = $2 LIMIT 1`,
            [scope.organizationId, dto.patientId]
          );
          if (patRes.rowCount === 0) {
            throw new AppError({
              statusCode: 422,
              code: 'INTEGRITY_ERROR',
              message: 'Paciente não encontrado na organização autorizada.',
            });
          }

          // Verifica bloqueios restritivos ativos no período
          const blockRes = await client.query(
            `SELECT id FROM schedule_blocks
             WHERE organization_id = $1
               AND active = TRUE
               AND block_type = 'restritivo'
               AND (professional_id IS NULL OR professional_id = $2)
               AND start_date <= $3::date AND end_date >= $3::date
               AND start_time < $5::time AND end_time > $4::time
             LIMIT 1`,
            [scope.organizationId, dto.professionalId, dto.date, dto.startTime, dto.endTime]
          );
          if ((blockRes.rowCount ?? 0) > 0) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Horário indisponível devido a bloqueio restritivo na agenda.',
            });
          }

          // Verifica conflitos de horário para o mesmo profissional (excluindo cancelados)
          const conflictRes = await client.query(
            `SELECT id FROM appointments
             WHERE organization_id = $1
               AND professional_id = $2
               AND appointment_date = $3::date
               AND status <> 'cancelado'
               AND start_time < $5::time
               AND end_time > $4::time
             LIMIT 1`,
            [scope.organizationId, dto.professionalId, dto.date, dto.startTime, dto.endTime]
          );
          const hasConflict = (conflictRes.rowCount ?? 0) > 0;
          if (hasConflict && !dto.allowOverbooking) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message:
                'Conflito de horário: este profissional já possui atendimento agendado neste período.',
            });
          }

          const id = crypto.randomUUID();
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

          const inserted = await client.query(
            `INSERT INTO appointments (
               id, organization_id, clinic_id, patient_id, professional_id, procedure_id,
               appointment_date, start_time, end_time, type, status, notes,
               modality, teleconsultation_json,
               is_overbooking, overbooking_auth_json, created_by_user_id, updated_by_user_id
             ) VALUES (
               $1, $2, $3, $4, $5, $6,
               $7::date, $8::time, $9::time, $10, $11, $12,
               $13, $14::jsonb,
               $15, $16::jsonb, $17, $17
             ) RETURNING *`,
            [
              id,
              scope.organizationId,
              clinicId,
              dto.patientId,
              dto.professionalId,
              dto.procedureId ?? null,
              dto.date,
              dto.startTime,
              dto.endTime,
              dto.type,
              targetStatus,
              dto.notes ?? '',
              teleEval.normalizedModality,
              teleEval.normalizedDetails ? JSON.stringify(teleEval.normalizedDetails) : null,
              Boolean(hasConflict && dto.allowOverbooking),
              hasConflict && dto.allowOverbooking
                ? JSON.stringify({ reason: dto.overbookingReason ?? 'encaixe_autorizado' })
                : null,
              scope.actorUserId ?? null,
            ]
          );

          const created = mapAppointmentRow(inserted.rows[0]);
          await recordAuditEvent(client, scope, {
            clinicId,
            entityType: 'appointment',
            entityId: created.id,
            action: 'create',
            afterVersion: created.rowVersion,
          });
          return created;
        },
        { isolationLevel: 'READ COMMITTED', actorUserId: scope.actorUserId }
      );
    },

    async updateAppointment(scope, appointmentId, dto) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const existingRes = await client.query(
          `SELECT * FROM appointments WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
          [scope.organizationId, appointmentId]
        );
        if (existingRes.rowCount === 0) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Agendamento não encontrado.',
          });
        }
        const existing = mapAppointmentRow(existingRes.rows[0]);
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
          const conflictRes = await client.query(
            `SELECT id FROM appointments
             WHERE organization_id = $1
               AND professional_id = $2
               AND id <> $3
               AND appointment_date = $4::date
               AND status <> 'cancelado'
               AND start_time < $6::time
               AND end_time > $5::time
             LIMIT 1`,
            [scope.organizationId, existing.professionalId, appointmentId, nextDate, nextStart, nextEnd]
          );
          if ((conflictRes.rowCount ?? 0) > 0 && !dto.allowOverbooking) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Conflito de horário detectado para o novo período solicitado.',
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
              ? dto.teleconsultation
              : nextModality === 'presencial'
                ? undefined
                : existing.teleconsultation;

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

        const nextTeleJson = teleEval.normalizedDetails
          ? JSON.stringify(teleEval.normalizedDetails)
          : null;

        const updatedRes = await client.query(
          `UPDATE appointments SET
             appointment_date = $3::date,
             start_time = $4::time,
             end_time = $5::time,
             type = $6,
             status = $7,
             notes = COALESCE($8, notes),
             modality = $9,
             teleconsultation_json = $10::jsonb,
             row_version = row_version + 1,
             updated_by_user_id = $11,
             updated_at = NOW()
           WHERE organization_id = $1 AND id = $2 AND row_version = $12
           RETURNING *`,
          [
            scope.organizationId,
            appointmentId,
            nextDate,
            nextStart,
            nextEnd,
            nextType,
            nextStatus,
            dto.notes ?? null,
            teleEval.normalizedModality,
            nextTeleJson,
            scope.actorUserId ?? null,
            dto.expectedRowVersion,
          ]
        );
        const updated = mapAppointmentRow(updatedRes.rows[0]);
        await recordAuditEvent(client, scope, {
          clinicId: updated.clinicId,
          entityType: 'appointment',
          entityId: updated.id,
          action: 'update',
          beforeVersion: existing.rowVersion,
          afterVersion: updated.rowVersion,
        });
        return updated;
      });
    },

    async createClinicalNote(scope, input) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const id = crypto.randomUUID();
        const res = await client.query(
          `INSERT INTO clinical_notes (
             id, organization_id, clinic_id, patient_id, professional_id, recorded_at,
             reason, description, conduct, guidance, status, finalized_at, created_by_user_id
           ) VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9, $10, $11, $12::timestamptz, $13)
           RETURNING *`,
          [
            id,
            scope.organizationId,
            input.clinicId,
            input.patientId,
            input.professionalId,
            input.recordedAt,
            input.reason,
            input.description,
            input.conduct,
            input.guidance,
            input.status,
            input.status === 'finalizado' ? input.finalizedAt ?? new Date().toISOString() : null,
            scope.actorUserId ?? null,
          ]
        );
        const r = res.rows[0];
        return {
          id: String(r.id),
          organizationId: String(r.organization_id),
          clinicId: String(r.clinic_id),
          patientId: String(r.patient_id),
          professionalId: String(r.professional_id),
          recordedAt: new Date(String(r.recorded_at)).toISOString(),
          reason: String(r.reason),
          description: String(r.description),
          conduct: String(r.conduct),
          guidance: String(r.guidance),
          status: r.status as ClinicalNoteEntity['status'],
          finalizedAt: r.finalized_at ? new Date(String(r.finalized_at)).toISOString() : undefined,
          amendments: [],
          rowVersion: Number(r.row_version),
          createdAt: new Date(String(r.created_at)).toISOString(),
          updatedAt: new Date(String(r.updated_at)).toISOString(),
        };
      });
    },

    async getClinicalNoteById(scope, noteId) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const res = await client.query(
          `SELECT * FROM clinical_notes WHERE organization_id = $1 AND id = $2 LIMIT 1`,
          [scope.organizationId, noteId]
        );
        if (res.rowCount === 0) return null;
        const r = res.rows[0];
        const amends = await client.query(
          `SELECT * FROM clinical_note_amendments
           WHERE organization_id = $1 AND clinical_note_id = $2
           ORDER BY created_at ASC`,
          [scope.organizationId, noteId]
        );
        return {
          id: String(r.id),
          organizationId: String(r.organization_id),
          clinicId: String(r.clinic_id),
          patientId: String(r.patient_id),
          professionalId: String(r.professional_id),
          recordedAt: new Date(String(r.recorded_at)).toISOString(),
          reason: String(r.reason),
          description: String(r.description),
          conduct: String(r.conduct),
          guidance: String(r.guidance),
          status: r.status as ClinicalNoteEntity['status'],
          finalizedAt: r.finalized_at ? new Date(String(r.finalized_at)).toISOString() : undefined,
          amendments: amends.rows.map((a) => ({
            id: String(a.id),
            organizationId: String(a.organization_id),
            clinicalNoteId: String(a.clinical_note_id),
            professionalId: String(a.professional_id),
            reason: String(a.reason),
            content: String(a.content),
            createdAt: new Date(String(a.created_at)).toISOString(),
          })),
          rowVersion: Number(r.row_version),
          createdAt: new Date(String(r.created_at)).toISOString(),
          updatedAt: new Date(String(r.updated_at)).toISOString(),
        };
      });
    },

    async updateClinicalNote(scope, noteId, patch) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const existingRes = await client.query(
          `SELECT * FROM clinical_notes WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
          [scope.organizationId, noteId]
        );
        if (existingRes.rowCount === 0) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Evolução clínica não encontrada.',
          });
        }
        const existing = existingRes.rows[0];
        if (existing.status === 'finalizado') {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message:
              'Registro clínico finalizado não pode ser sobrescrito. Acrescente uma retificação vinculada.',
          });
        }
        if (Number(existing.row_version) !== patch.expectedRowVersion) {
          throw new AppError({
            statusCode: 409,
            code: 'VERSION_CONFLICT',
            message: 'Conflito de versão ao atualizar evolução clínica.',
            retryable: true,
          });
        }

        const nextStatus = patch.status ?? existing.status;
        const updatedRes = await client.query(
          `UPDATE clinical_notes SET
             description = COALESCE($3, description),
             conduct = COALESCE($4, conduct),
             guidance = COALESCE($5, guidance),
             status = $6,
             finalized_at = CASE WHEN $6 = 'finalizado' THEN NOW() ELSE finalized_at END,
             row_version = row_version + 1,
             updated_at = NOW()
           WHERE organization_id = $1 AND id = $2 AND row_version = $7
           RETURNING *`,
          [
            scope.organizationId,
            noteId,
            patch.description ?? null,
            patch.conduct ?? null,
            patch.guidance ?? null,
            nextStatus,
            patch.expectedRowVersion,
          ]
        );
        const r = updatedRes.rows[0];
        return {
          id: String(r.id),
          organizationId: String(r.organization_id),
          clinicId: String(r.clinic_id),
          patientId: String(r.patient_id),
          professionalId: String(r.professional_id),
          recordedAt: new Date(String(r.recorded_at)).toISOString(),
          reason: String(r.reason),
          description: String(r.description),
          conduct: String(r.conduct),
          guidance: String(r.guidance),
          status: r.status as ClinicalNoteEntity['status'],
          finalizedAt: r.finalized_at ? new Date(String(r.finalized_at)).toISOString() : undefined,
          amendments: [],
          rowVersion: Number(r.row_version),
          createdAt: new Date(String(r.created_at)).toISOString(),
          updatedAt: new Date(String(r.updated_at)).toISOString(),
        };
      });
    },

    async addClinicalNoteAmendment(scope, noteId, input): Promise<ClinicalNoteAmendmentEntity> {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const noteRes = await client.query(
          `SELECT status FROM clinical_notes WHERE organization_id = $1 AND id = $2`,
          [scope.organizationId, noteId]
        );
        if (noteRes.rowCount === 0) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Evolução clínica não encontrada.',
          });
        }
        if (noteRes.rows[0].status !== 'finalizado') {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Retificações vinculadas aplicam-se apenas a registros finalizados.',
          });
        }
        const id = crypto.randomUUID();
        const res = await client.query(
          `INSERT INTO clinical_note_amendments
             (id, organization_id, clinical_note_id, professional_id, reason, content, created_by_user_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *`,
          [
            id,
            scope.organizationId,
            noteId,
            input.professionalId,
            input.reason,
            input.content,
            scope.actorUserId ?? null,
          ]
        );
        const a = res.rows[0];
        await recordAuditEvent(client, scope, {
          entityType: 'clinical_note_amendment',
          entityId: id,
          action: 'create',
        });
        return {
          id: String(a.id),
          organizationId: String(a.organization_id),
          clinicalNoteId: String(a.clinical_note_id),
          professionalId: String(a.professional_id),
          reason: String(a.reason),
          content: String(a.content),
          createdAt: new Date(String(a.created_at)).toISOString(),
        };
      });
    },

    async convertBudgetToReceivable(scope, budgetId, options) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const bRes = await client.query(
          `SELECT * FROM budgets WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
          [scope.organizationId, budgetId]
        );
        if (bRes.rowCount === 0) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Orçamento não encontrado.',
          });
        }
        const b = bRes.rows[0];
        if (b.status === 'convertido' || b.converted_receivable_id) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Orçamento já foi convertido em contas a receber.',
          });
        }
        if (b.status !== 'aceito') {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Somente orçamentos aceitos podem ser convertidos em contas a receber.',
          });
        }

        const receivableId = crypto.randomUUID();
        const competenceDate = options?.competenceDate ?? new Date().toISOString().slice(0, 10);
        const recRes = await client.query(
          `INSERT INTO receivable_titles (
             id, organization_id, clinic_id, patient_id, budget_id, description,
             origin, competence_date, total_amount_cents, paid_amount_cents, status
           ) VALUES ($1, $2, $3, $4, $5, $6, 'budget', $7::date, $8, 0, 'pendente')
           RETURNING *`,
          [
            receivableId,
            scope.organizationId,
            b.clinic_id,
            b.patient_id,
            budgetId,
            `Orçamento: ${String(b.title)}`,
            competenceDate,
            Number(b.total_cents),
          ]
        );

        const updatedBudgetRes = await client.query(
          `UPDATE budgets
           SET status = 'convertido', converted_receivable_id = $3, row_version = row_version + 1, updated_at = NOW()
           WHERE organization_id = $1 AND id = $2
           RETURNING *`,
          [scope.organizationId, budgetId, receivableId]
        );

        await recordAuditEvent(client, scope, {
          clinicId: String(b.clinic_id),
          entityType: 'budget',
          entityId: budgetId,
          action: 'convert_to_receivable',
          beforeVersion: Number(b.row_version),
          afterVersion: Number(updatedBudgetRes.rows[0].row_version),
        });

        const ub = updatedBudgetRes.rows[0];
        const rec = recRes.rows[0];
        return {
          replayed: false,
          budget: {
            id: String(ub.id),
            organizationId: String(ub.organization_id),
            clinicId: String(ub.clinic_id),
            patientId: String(ub.patient_id),
            title: String(ub.title),
            status: ub.status as BudgetEntity['status'],
            totalCents: Number(ub.total_cents),
            convertedReceivableId: String(ub.converted_receivable_id),
            rowVersion: Number(ub.row_version),
            createdAt: new Date(String(ub.created_at)).toISOString(),
            updatedAt: new Date(String(ub.updated_at)).toISOString(),
          },
          receivable: {
            id: String(rec.id),
            organizationId: String(rec.organization_id),
            clinicId: String(rec.clinic_id),
            patientId: rec.patient_id ? String(rec.patient_id) : undefined,
            budgetId: String(rec.budget_id),
            description: String(rec.description),
            competenceDate: String(rec.competence_date).slice(0, 10),
            totalAmountCents: Number(rec.total_amount_cents),
            paidAmountCents: Number(rec.paid_amount_cents),
            status: rec.status as ReceivableTitleEntity['status'],
            rowVersion: Number(rec.row_version),
            createdAt: new Date(String(rec.created_at)).toISOString(),
            updatedAt: new Date(String(rec.updated_at)).toISOString(),
          },
        };
      });
    },

    async registerReceiptIdempotent(scope, input) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        // Verifica chave de idempotência dentro da transação
        const existingKey = await client.query<{ response_payload: unknown }>(
          `SELECT response_payload FROM idempotency_keys
           WHERE organization_id = $1 AND operation_kind = 'receivable_receipt' AND idempotency_key = $2
           FOR UPDATE`,
          [scope.organizationId, input.idempotencyKey]
        );
        if ((existingKey.rowCount ?? 0) > 0 && existingKey.rows[0].response_payload) {
          const cached = existingKey.rows[0].response_payload as {
            receivable: ReceivableTitleEntity;
            movement: FinancialMovementEntity;
          };
          return { ...cached, replayed: true };
        }

        const recRes = await client.query(
          `SELECT * FROM receivable_titles WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
          [scope.organizationId, input.receivableId]
        );
        if (recRes.rowCount === 0) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Título a receber não encontrado.',
          });
        }
        const rec = recRes.rows[0];
        const remaining = Number(rec.total_amount_cents) - Number(rec.paid_amount_cents);
        if (input.amountCents > remaining) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Valor do recebimento excede o saldo pendente do título.',
          });
        }

        const accRes = await client.query(
          `SELECT * FROM financial_accounts WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
          [scope.organizationId, input.accountId]
        );
        if (accRes.rowCount === 0) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Conta financeira não encontrada.',
          });
        }

        const nextPaid = Number(rec.paid_amount_cents) + input.amountCents;
        const nextStatus = nextPaid === Number(rec.total_amount_cents) ? 'recebido' : 'parcial';

        const updatedRecRes = await client.query(
          `UPDATE receivable_titles
           SET paid_amount_cents = $3, status = $4, row_version = row_version + 1, updated_at = NOW()
           WHERE organization_id = $1 AND id = $2
           RETURNING *`,
          [scope.organizationId, input.receivableId, nextPaid, nextStatus]
        );

        await client.query(
          `UPDATE financial_accounts
           SET current_balance_cents = current_balance_cents + $3, row_version = row_version + 1, updated_at = NOW()
           WHERE organization_id = $1 AND id = $2`,
          [scope.organizationId, input.accountId, input.amountCents]
        );

        const movId = crypto.randomUUID();
        const movRes = await client.query(
          `INSERT INTO financial_movements (
             id, organization_id, clinic_id, account_id, direction, amount_cents,
             movement_date, description, is_transfer, is_reversal, affects_operational_result,
             reference_type, reference_id
           ) VALUES ($1, $2, $3, $4, 'in', $5, $6::date, $7, FALSE, FALSE, TRUE, 'receivable_title', $8)
           RETURNING *`,
          [
            movId,
            scope.organizationId,
            rec.clinic_id,
            input.accountId,
            input.amountCents,
            input.receiptDate,
            `Recebimento: ${String(rec.description)}`,
            input.receivableId,
          ]
        );

        const ur = updatedRecRes.rows[0];
        const mv = movRes.rows[0];
        const resultPayload = {
          receivable: {
            id: String(ur.id),
            organizationId: String(ur.organization_id),
            clinicId: String(ur.clinic_id),
            patientId: ur.patient_id ? String(ur.patient_id) : undefined,
            budgetId: ur.budget_id ? String(ur.budget_id) : undefined,
            description: String(ur.description),
            competenceDate: String(ur.competence_date).slice(0, 10),
            totalAmountCents: Number(ur.total_amount_cents),
            paidAmountCents: Number(ur.paid_amount_cents),
            status: ur.status as ReceivableTitleEntity['status'],
            rowVersion: Number(ur.row_version),
            createdAt: new Date(String(ur.created_at)).toISOString(),
            updatedAt: new Date(String(ur.updated_at)).toISOString(),
          },
          movement: {
            id: String(mv.id),
            organizationId: String(mv.organization_id),
            clinicId: String(mv.clinic_id),
            accountId: String(mv.account_id),
            direction: 'in' as const,
            amountCents: Number(mv.amount_cents),
            movementDate: String(mv.movement_date).slice(0, 10),
            description: String(mv.description),
            isTransfer: false,
            isReversal: false,
            affectsOperationalResult: true,
            referenceType: 'receivable_title',
            referenceId: input.receivableId,
            createdAt: new Date(String(mv.created_at)).toISOString(),
          },
        };

        await client.query(
          `INSERT INTO idempotency_keys (organization_id, operation_kind, idempotency_key, request_hash, status, response_payload)
           VALUES ($1, 'receivable_receipt', $2, $3, 'completed', $4::jsonb)`,
          [
            scope.organizationId,
            input.idempotencyKey,
            crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex'),
            JSON.stringify(resultPayload),
          ]
        );

        return { ...resultPayload, replayed: false };
      });
    },

    async executeAccountTransfer(scope, input) {
      if (input.fromAccountId === input.toAccountId) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Contas de origem e destino devem ser distintas.',
        });
      }

      return db.withTenantTransaction(scope.organizationId, async (client) => {
        // Ordenação determinística de locks para prevenir deadlock
        const orderedIds = [input.fromAccountId, input.toAccountId].sort();
        const accountsRes = await client.query(
          `SELECT * FROM financial_accounts
           WHERE organization_id = $1 AND id = ANY($2::uuid[])
           ORDER BY id ASC
           FOR UPDATE`,
          [scope.organizationId, orderedIds]
        );
        if (accountsRes.rowCount !== 2) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Conta de origem ou destino não encontrada.',
          });
        }
        const fromAcc = accountsRes.rows.find((r) => String(r.id) === input.fromAccountId);
        const toAcc = accountsRes.rows.find((r) => String(r.id) === input.toAccountId);
        if (!fromAcc || !toAcc) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Conta não encontrada.' });
        }

        // 1. Débito na conta de origem
        await client.query(
          `UPDATE financial_accounts
           SET current_balance_cents = current_balance_cents - $3, row_version = row_version + 1, updated_at = NOW()
           WHERE organization_id = $1 AND id = $2`,
          [scope.organizationId, input.fromAccountId, input.amountCents]
        );
        const outId = crypto.randomUUID();
        const outRes = await client.query(
          `INSERT INTO financial_movements (
             id, organization_id, clinic_id, account_id, direction, amount_cents,
             movement_date, description, is_transfer, is_reversal, affects_operational_result
           ) VALUES ($1, $2, $3, $4, 'out', $5, $6::date, $7, TRUE, FALSE, FALSE)
           RETURNING *`,
          [
            outId,
            scope.organizationId,
            fromAcc.clinic_id,
            input.fromAccountId,
            input.amountCents,
            input.transferDate,
            input.notes || 'Transferência entre contas (saída)',
          ]
        );

        // Ponto de simulação de falha intermediária para testar rollback integral (Cenário 4)
        if (input.simulateMidTransactionFailure) {
          throw new AppError({
            statusCode: 500,
            code: 'INTERNAL_ERROR',
            message: 'Falha simulada após débito e antes do crédito (rollback transacional esperado).',
          });
        }

        // 2. Crédito na conta de destino
        await client.query(
          `UPDATE financial_accounts
           SET current_balance_cents = current_balance_cents + $3, row_version = row_version + 1, updated_at = NOW()
           WHERE organization_id = $1 AND id = $2`,
          [scope.organizationId, input.toAccountId, input.amountCents]
        );
        const inId = crypto.randomUUID();
        const inRes = await client.query(
          `INSERT INTO financial_movements (
             id, organization_id, clinic_id, account_id, direction, amount_cents,
             movement_date, description, is_transfer, is_reversal, affects_operational_result
           ) VALUES ($1, $2, $3, $4, 'in', $5, $6::date, $7, TRUE, FALSE, FALSE)
           RETURNING *`,
          [
            inId,
            scope.organizationId,
            toAcc.clinic_id,
            input.toAccountId,
            input.amountCents,
            input.transferDate,
            input.notes || 'Transferência entre contas (entrada)',
          ]
        );

        await client.query(
          `INSERT INTO account_transfers
             (id, organization_id, clinic_id, from_account_id, to_account_id, amount_cents, transfer_date, out_movement_id, in_movement_id, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10)`,
          [
            crypto.randomUUID(),
            scope.organizationId,
            fromAcc.clinic_id,
            input.fromAccountId,
            input.toAccountId,
            input.amountCents,
            input.transferDate,
            outId,
            inId,
            input.notes ?? '',
          ]
        );

        const om = outRes.rows[0];
        const im = inRes.rows[0];
        return {
          outMovement: {
            id: String(om.id),
            organizationId: String(om.organization_id),
            clinicId: String(om.clinic_id),
            accountId: String(om.account_id),
            direction: 'out',
            amountCents: Number(om.amount_cents),
            movementDate: String(om.movement_date).slice(0, 10),
            description: String(om.description),
            isTransfer: true,
            isReversal: false,
            affectsOperationalResult: false,
            createdAt: new Date(String(om.created_at)).toISOString(),
          },
          inMovement: {
            id: String(im.id),
            organizationId: String(im.organization_id),
            clinicId: String(im.clinic_id),
            accountId: String(im.account_id),
            direction: 'in',
            amountCents: Number(im.amount_cents),
            movementDate: String(im.movement_date).slice(0, 10),
            description: String(im.description),
            isTransfer: true,
            isReversal: false,
            affectsOperationalResult: false,
            createdAt: new Date(String(im.created_at)).toISOString(),
          },
        };
      });
    },

    async listFinancialAccounts(scope) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const res = await client.query(
          `SELECT * FROM financial_accounts WHERE organization_id = $1 ORDER BY name ASC`,
          [scope.organizationId]
        );
        return res.rows.map((r) => ({
          id: String(r.id),
          organizationId: String(r.organization_id),
          clinicId: String(r.clinic_id),
          name: String(r.name),
          initialBalanceCents: Number(r.initial_balance_cents),
          initialBalanceDate: String(r.initial_balance_date).slice(0, 10),
          currentBalanceCents: Number(r.current_balance_cents),
          rowVersion: Number(r.row_version),
        }));
      });
    },

    async listFinancialMovements(scope, pagination) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const countRes = await client.query<{ total: string }>(
          `SELECT COUNT(*)::text AS total FROM financial_movements WHERE organization_id = $1`,
          [scope.organizationId]
        );
        const totalItems = Number(countRes.rows[0]?.total ?? 0);
        const offset = (pagination.page - 1) * pagination.pageSize;
        const rowsRes = await client.query(
          `SELECT * FROM financial_movements
           WHERE organization_id = $1
           ORDER BY movement_date DESC, created_at DESC
           LIMIT $2 OFFSET $3`,
          [scope.organizationId, pagination.pageSize, offset]
        );
        return {
          items: rowsRes.rows.map((mv) => ({
            id: String(mv.id),
            organizationId: String(mv.organization_id),
            clinicId: String(mv.clinic_id),
            accountId: String(mv.account_id),
            direction: mv.direction as 'in' | 'out',
            amountCents: Number(mv.amount_cents),
            movementDate: String(mv.movement_date).slice(0, 10),
            description: String(mv.description),
            isTransfer: Boolean(mv.is_transfer),
            isReversal: Boolean(mv.is_reversal),
            affectsOperationalResult: Boolean(mv.affects_operational_result),
            referenceType: mv.reference_type ? String(mv.reference_type) : undefined,
            referenceId: mv.reference_id ? String(mv.reference_id) : undefined,
            createdAt: new Date(String(mv.created_at)).toISOString(),
          })),
          totalItems,
          page: pagination.page,
          pageSize: pagination.pageSize,
          totalPages: Math.max(1, Math.ceil(totalItems / pagination.pageSize)),
        };
      });
    },

    async consumeStockAtomic(scope, input) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        // Lock pessimista na linha de saldo para impedir consumo simultâneo acima do saldo disponível
        const balRes = await client.query(
          `SELECT b.*, p.average_unit_cost_cents
           FROM inventory_stock_balances b
           JOIN inventory_products p ON p.organization_id = b.organization_id AND p.id = b.product_id
           WHERE b.organization_id = $1 AND b.product_id = $2 AND b.location_id = $3
           ORDER BY b.id ASC
           LIMIT 1
           FOR UPDATE OF b`,
          [scope.organizationId, input.productId, input.locationId]
        );
        if (balRes.rowCount === 0) {
          throw new AppError({
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Saldo de estoque não encontrado para o produto/local informado.',
          });
        }
        const bal = balRes.rows[0];
        const available = Number(bal.quantity_scaled) - Number(bal.reserved_scaled);
        if (available < input.quantityScaled) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Saldo insuficiente para consumo simultâneo solicitado.',
          });
        }

        const updatedBalRes = await client.query(
          `UPDATE inventory_stock_balances
           SET quantity_scaled = quantity_scaled - $3, row_version = row_version + 1, updated_at = NOW()
           WHERE organization_id = $1 AND id = $2
           RETURNING *`,
          [scope.organizationId, bal.id, input.quantityScaled]
        );

        const movId = crypto.randomUUID();
        const movRes = await client.query(
          `INSERT INTO inventory_movements (
             id, organization_id, product_id, location_id, lot_id, movement_type,
             ownership_type, quantity_scaled, unit_cost_cents, idempotency_key
           ) VALUES ($1, $2, $3, $4, $5, 'saida_consumo', $6, $7, $8, $9)
           RETURNING *`,
          [
            movId,
            scope.organizationId,
            input.productId,
            input.locationId,
            bal.lot_id ?? null,
            bal.ownership_type,
            input.quantityScaled,
            Number(bal.average_unit_cost_cents),
            input.idempotencyKey ?? null,
          ]
        );

        const ub = updatedBalRes.rows[0];
        const mv = movRes.rows[0];
        return {
          balance: {
            id: String(ub.id),
            organizationId: String(ub.organization_id),
            productId: String(ub.product_id),
            locationId: String(ub.location_id),
            ownershipType: ub.ownership_type as InventoryBalanceEntity['ownershipType'],
            quantityScaled: Number(ub.quantity_scaled),
            unitCostCents: Number(bal.average_unit_cost_cents),
            rowVersion: Number(ub.row_version),
          },
          movement: {
            id: String(mv.id),
            organizationId: String(mv.organization_id),
            productId: String(mv.product_id),
            locationId: String(mv.location_id),
            movementType: String(mv.movement_type),
            ownershipType: mv.ownership_type as InventoryMovementEntity['ownershipType'],
            quantityScaled: Number(mv.quantity_scaled),
            unitCostCents: Number(mv.unit_cost_cents),
            idempotencyKey: mv.idempotency_key ? String(mv.idempotency_key) : undefined,
            createdAt: new Date(String(mv.created_at)).toISOString(),
          },
        };
      });
    },

    async getStockBalance(scope, productId, locationId) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const res = await client.query(
          `SELECT b.*, p.average_unit_cost_cents
           FROM inventory_stock_balances b
           JOIN inventory_products p ON p.organization_id = b.organization_id AND p.id = b.product_id
           WHERE b.organization_id = $1 AND b.product_id = $2 AND b.location_id = $3
           LIMIT 1`,
          [scope.organizationId, productId, locationId]
        );
        if (res.rowCount === 0) return null;
        const r = res.rows[0];
        return {
          id: String(r.id),
          organizationId: String(r.organization_id),
          productId: String(r.product_id),
          locationId: String(r.location_id),
          ownershipType: r.ownership_type as InventoryBalanceEntity['ownershipType'],
          quantityScaled: Number(r.quantity_scaled),
          unitCostCents: Number(r.average_unit_cost_cents),
          rowVersion: Number(r.row_version),
        };
      });
    },

    async updatePricingMaterialCost(scope, materialId, nextUnitCostCents, expectedRowVersion) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const res = await client.query(
          `UPDATE pricing_materials
           SET unit_cost_cents = $3, row_version = row_version + 1, updated_at = NOW()
           WHERE organization_id = $1 AND id = $2 AND row_version = $4
           RETURNING *`,
          [scope.organizationId, materialId, nextUnitCostCents, expectedRowVersion]
        );
        if (res.rowCount === 0) {
          throw new AppError({
            statusCode: 409,
            code: 'VERSION_CONFLICT',
            message: 'Material não encontrado ou versão desatualizada.',
          });
        }
        const r = res.rows[0];
        return {
          id: String(r.id),
          organizationId: String(r.organization_id),
          name: String(r.name),
          unit: String(r.unit),
          unitCostCents: Number(r.unit_cost_cents),
          rowVersion: Number(r.row_version),
          updatedAt: new Date(String(r.updated_at)).toISOString(),
        };
      });
    },

    async listPricingSnapshots(scope) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const res = await client.query(
          `SELECT id, organization_id, procedure_id, total_direct_cost_cents, suggested_price_cents, created_at
           FROM pricing_calculation_snapshots
           WHERE organization_id = $1
           ORDER BY created_at DESC`,
          [scope.organizationId]
        );
        return res.rows.map((r) => ({
          id: String(r.id),
          organizationId: String(r.organization_id),
          materialId: String(r.procedure_id),
          capturedUnitCostCents: Number(r.total_direct_cost_cents),
          suggestedPriceCents: Number(r.suggested_price_cents),
          createdAt: new Date(String(r.created_at)).toISOString(),
        }));
      });
    },

    async listAuditEvents(scope, entityId) {
      return db.withTenantTransaction(scope.organizationId, async (client) => {
        const params: unknown[] = [scope.organizationId];
        const filterSql = entityId ? ' AND entity_id = $2' : '';
        if (entityId) params.push(entityId);
        const res = await client.query(
          `SELECT * FROM audit_events
           WHERE organization_id = $1${filterSql}
           ORDER BY occurred_at DESC
           LIMIT 200`,
          params
        );
        return res.rows.map((r) => ({
          id: String(r.id),
          organizationId: String(r.organization_id),
          clinicId: r.clinic_id ? String(r.clinic_id) : undefined,
          actorUserId: r.actor_user_id ? String(r.actor_user_id) : undefined,
          entityType: String(r.entity_type),
          entityId: String(r.entity_id),
          action: String(r.action),
          source: String(r.source),
          beforeVersion: r.before_version !== null ? Number(r.before_version) : undefined,
          afterVersion: r.after_version !== null ? Number(r.after_version) : undefined,
          occurredAt: new Date(String(r.occurred_at)).toISOString(),
        }));
      });
    },
  };
}
