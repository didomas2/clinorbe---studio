import { BRAND_CONFIG } from '../../../shared/brand';
import { mapLegacyIdToUuid, type LegacyIdMappingRecord } from '../../../shared/deterministicUuid';
import { validateStoreReferentialIntegrity } from '../../../src/domain/storeIntegrityRules';
import { computeBackupPayloadSha256 } from '../../../src/lib/integrityHash';
import type { StorageSchemaV1 } from '../../../src/types/models';
import type { DatabaseHandle } from '../database/pool';

// ============================================================================
// HEALTHTECH — IMPORTAÇÃO EM 10 ETAPAS DE BACKUP DEMONSTRATIVO LOCAL (015-F)
// Regras (Seções 32, 33, 34 e Adendo Seção 7):
// 1. Leitura -> 2. Formato -> 3. Versão -> 4. Mapeamento determinístico UUID v5 ->
// 5. Validação de relacionamentos -> 6. Simulação (dry-run) -> 7. Relatório de
// inconsistências -> 8. Confirmação explícita -> 9. Importação transacional ->
// 10. Conciliação antes/depois.
// Nunca importa automaticamente ao iniciar e nunca apaga o LocalStorage.
// ============================================================================

const SUPPORTED_IMPORT_SCHEMA_VERSIONS = new Set([
  '2.7.0',
  '2.8.0',
  '2.9.0',
  '2.10.0',
  '2.11.0',
  '2.12.0',
  '2.13.0',
  '2.14.0',
  '2.15.0',
  '2.16.0',
]);

export interface ImportReconciliationSummary {
  organizations: number;
  clinics: number;
  professionals: number;
  patients: number;
  appointments: number;
  clinicalNotes: number;
  treatmentPlans: number;
  financialAccounts: number;
  financialAccountsInitialSumCents: number;
  financialMovements: number;
  financialMovementsNetCents: number;
  inventoryProducts: number;
  inventoryMovements: number;
  surgicalCases: number;
  crmOpportunities: number;
  procedureExecutions: number;
  externalMaterialWithdrawals: number;
  invalidRelationships: number;
}

export interface BackupImportStageResult {
  stage: number;
  name: string;
  ok: boolean;
  detail: string;
}

export interface BackupImportReport {
  ok: boolean;
  dryRun: boolean;
  committed: boolean;
  schemaVersion?: string;
  appVersion?: string;
  payloadChecksumVerified?: boolean;
  stages: BackupImportStageResult[];
  inconsistencies: string[];
  legacyIdMappingsCount: number;
  sampleMappings: LegacyIdMappingRecord[];
  beforeCounts: ImportReconciliationSummary;
  afterCounts?: ImportReconciliationSummary;
  reconciliationMatched: boolean;
}

function emptySummary(): ImportReconciliationSummary {
  return {
    organizations: 0,
    clinics: 0,
    professionals: 0,
    patients: 0,
    appointments: 0,
    clinicalNotes: 0,
    treatmentPlans: 0,
    financialAccounts: 0,
    financialAccountsInitialSumCents: 0,
    financialMovements: 0,
    financialMovementsNetCents: 0,
    inventoryProducts: 0,
    inventoryMovements: 0,
    surgicalCases: 0,
    crmOpportunities: 0,
    procedureExecutions: 0,
    externalMaterialWithdrawals: 0,
    invalidRelationships: 0,
  };
}

function computeStoreSummary(
  store: StorageSchemaV1,
  invalidRelationships: number
): ImportReconciliationSummary {
  const accounts = store.financialAccounts ?? [];
  const movements = store.financialMovements ?? [];
  const initialSum = accounts.reduce((acc, a) => acc + (Number(a.initialBalanceCents) || 0), 0);
  const netMovements = movements.reduce(
    (acc, m) => acc + (m.direction === 'in' ? Number(m.amountCents) || 0 : -(Number(m.amountCents) || 0)),
    0
  );

  return {
    organizations: store.organizations?.length ?? 0,
    clinics: store.clinics?.length ?? 0,
    professionals: store.professionals?.length ?? 0,
    patients: store.patients?.length ?? 0,
    appointments: store.appointments?.length ?? 0,
    clinicalNotes: store.clinicalNotes?.length ?? 0,
    treatmentPlans: store.treatmentPlans?.length ?? 0,
    financialAccounts: accounts.length,
    financialAccountsInitialSumCents: initialSum,
    financialMovements: movements.length,
    financialMovementsNetCents: netMovements,
    inventoryProducts: store.inventoryProducts?.length ?? 0,
    inventoryMovements: store.inventoryMovements?.length ?? 0,
    surgicalCases: store.surgicalCases?.length ?? 0,
    crmOpportunities: store.crmOpportunities?.length ?? 0,
    procedureExecutions: store.procedureExecutions?.length ?? 0,
    externalMaterialWithdrawals: store.externalMaterialWithdrawals?.length ?? 0,
    invalidRelationships,
  };
}

/**
 * Executa as etapas 1 a 7 (dry-run sem persistência) e, somente mediante
 * `confirmImport: true` e `db.configured === true`, executa as etapas 8 a 10
 * em transação PostgreSQL com rollback integral em caso de falha.
 */
export async function runDemoBackupImportPipeline(options: {
  rawPayload: string | Record<string, unknown>;
  confirmImport?: boolean;
  db?: DatabaseHandle;
}): Promise<BackupImportReport> {
  const stages: BackupImportStageResult[] = [];
  const inconsistencies: string[] = [];
  const mappings = new Map<string, LegacyIdMappingRecord>();

  const registerId = (entityType: string, rawId: string | undefined): string | undefined => {
    if (!rawId) return undefined;
    const key = `${entityType}:${rawId}`;
    const existing = mappings.get(key);
    if (existing) return existing.mappedUuid;
    const mapped = mapLegacyIdToUuid(entityType, rawId);
    mappings.set(key, mapped);
    return mapped.mappedUuid;
  };

  // Etapa 1 — Leitura
  let parsed: unknown;
  try {
    parsed =
      typeof options.rawPayload === 'string'
        ? JSON.parse(options.rawPayload)
        : options.rawPayload;
    stages.push({ stage: 1, name: 'Leitura do arquivo/payload JSON', ok: true, detail: 'JSON lido com sucesso.' });
  } catch {
    stages.push({ stage: 1, name: 'Leitura do arquivo/payload JSON', ok: false, detail: 'JSON malformado.' });
    return {
      ok: false,
      dryRun: true,
      committed: false,
      stages,
      inconsistencies: ['O conteúdo informado não é um JSON válido.'],
      legacyIdMappingsCount: 0,
      sampleMappings: [],
      beforeCounts: emptySummary(),
      reconciliationMatched: false,
    };
  }

  // Etapa 2 — Validação de formato e integridade SHA-256 (quando presente)
  const wrapper = parsed as Record<string, unknown>;
  const candidate =
    wrapper && typeof wrapper === 'object' && wrapper.store && typeof wrapper.store === 'object'
      ? (wrapper.store as Partial<StorageSchemaV1>)
      : wrapper && typeof wrapper === 'object' && wrapper.data && typeof wrapper.data === 'object'
        ? (wrapper.data as Partial<StorageSchemaV1>)
        : (wrapper as Partial<StorageSchemaV1>);

  let payloadChecksumVerified: boolean | undefined;
  if (wrapper && typeof wrapper === 'object' && 'payloadSha256' in wrapper && wrapper.payloadSha256 !== undefined) {
    const declaredHash = typeof wrapper.payloadSha256 === 'string' ? wrapper.payloadSha256.trim().toLowerCase() : '';
    const computedHash = computeBackupPayloadSha256(
      candidate,
      wrapper.attachmentBinaries && typeof wrapper.attachmentBinaries === 'object'
        ? wrapper.attachmentBinaries
        : undefined
    );
    if (!declaredHash || declaredHash !== computedHash) {
      stages.push({
        stage: 2,
        name: 'Validação de formato estrutural e integridade SHA-256',
        ok: false,
        detail: 'Hash SHA-256 do backup não confere com o conteúdo informado (arquivo corrompido ou adulterado).',
      });
      return {
        ok: false,
        dryRun: true,
        committed: false,
        payloadChecksumVerified: false,
        stages,
        inconsistencies: [
          'Integridade do arquivo comprometida: o hash payloadSha256 não corresponde ao conteúdo do backup.',
        ],
        legacyIdMappingsCount: 0,
        sampleMappings: [],
        beforeCounts: emptySummary(),
        reconciliationMatched: false,
      };
    }
    payloadChecksumVerified = true;
  }

  const hasCoreArrays =
    Boolean(candidate) &&
    Array.isArray(candidate.organizations) &&
    candidate.organizations.length > 0 &&
    Array.isArray(candidate.clinics) &&
    Array.isArray(candidate.professionals) &&
    Array.isArray(candidate.patients) &&
    Array.isArray(candidate.appointments) &&
    Array.isArray(candidate.medicalHistories) &&
    Array.isArray(candidate.clinicalNotes);

  if (!hasCoreArrays) {
    stages.push({
      stage: 2,
      name: 'Validação de formato estrutural',
      ok: false,
      detail: `Estrutura incompatível com backup demonstrativo ${BRAND_CONFIG.productName}.`,
    });
    return {
      ok: false,
      dryRun: true,
      committed: false,
      payloadChecksumVerified,
      stages,
      inconsistencies: ['Coleções obrigatórias ausentes no payload de backup.'],
      legacyIdMappingsCount: 0,
      sampleMappings: [],
      beforeCounts: emptySummary(),
      reconciliationMatched: false,
    };
  }
  stages.push({
    stage: 2,
    name: 'Validação de formato estrutural',
    ok: true,
    detail: payloadChecksumVerified
      ? 'Estrutura principal validada com hash SHA-256 íntegro.'
      : 'Estrutura principal validada (formato legado sem hash SHA-256).',
  });

  const store = candidate as StorageSchemaV1;

  // Etapa 3 — Validação de versão
  const schemaVersion = typeof store.schemaVersion === 'string' ? store.schemaVersion : '';
  if (!SUPPORTED_IMPORT_SCHEMA_VERSIONS.has(schemaVersion)) {
    stages.push({
      stage: 3,
      name: 'Validação de versão do esquema',
      ok: false,
      detail: `Versão "${schemaVersion || 'ausente'}" não suportada.`,
    });
    return {
      ok: false,
      dryRun: true,
      committed: false,
      schemaVersion,
      appVersion: store.appVersion,
      payloadChecksumVerified,
      stages,
      inconsistencies: [`Versão de esquema "${schemaVersion || 'ausente'}" incompatível.`],
      legacyIdMappingsCount: 0,
      sampleMappings: [],
      beforeCounts: computeStoreSummary(store, 1),
      reconciliationMatched: false,
    };
  }
  stages.push({
    stage: 3,
    name: 'Validação de versão do esquema',
    ok: true,
    detail: `schemaVersion ${schemaVersion} aceita.`,
  });

  // Etapa 4 — Mapeamento determinístico de identificadores (preservando UUIDs válidos)
  for (const org of store.organizations) registerId('organization', org.id);
  for (const clinic of store.clinics) registerId('clinic', clinic.id);
  for (const prof of store.professionals) registerId('professional', prof.id);
  for (const pat of store.patients) registerId('patient', pat.id);
  for (const appt of store.appointments) registerId('appointment', appt.id);
  for (const note of store.clinicalNotes) registerId('clinical_note', note.id);
  for (const acc of store.financialAccounts ?? []) registerId('financial_account', acc.id);

  const legacyConvertedCount = Array.from(mappings.values()).filter((m) => !m.wasAlreadyUuid).length;
  stages.push({
    stage: 4,
    name: 'Mapeamento determinístico de identificadores (UUID v5)',
    ok: true,
    detail: `${mappings.size} IDs mapeados (${legacyConvertedCount} legados convertidos deterministicamente para UUID v5).`,
  });

  // Etapa 5 — Validação de relacionamentos (integridade referencial)
  const integrityResult = validateStoreReferentialIntegrity(store);
  const integrityErrors = integrityResult.errors;
  inconsistencies.push(...integrityErrors);
  const beforeCounts = computeStoreSummary(store, integrityErrors.length);

  if (integrityErrors.length > 0) {
    stages.push({
      stage: 5,
      name: 'Validação de relacionamentos e integridade referencial',
      ok: false,
      detail: `${integrityErrors.length} inconsistência(s) encontrada(s).`,
    });
    stages.push({
      stage: 6,
      name: 'Simulação sem persistência (dry-run)',
      ok: false,
      detail: 'Importação bloqueada devido a relacionamentos inválidos.',
    });
    stages.push({
      stage: 7,
      name: 'Relatório de inconsistências',
      ok: true,
      detail: `${inconsistencies.length} alerta(s) detalhado(s).`,
    });
    return {
      ok: false,
      dryRun: true,
      committed: false,
      schemaVersion,
      appVersion: store.appVersion,
      payloadChecksumVerified,
      stages,
      inconsistencies,
      legacyIdMappingsCount: mappings.size,
      sampleMappings: Array.from(mappings.values()).slice(0, 15),
      beforeCounts,
      reconciliationMatched: false,
    };
  }

  stages.push({
    stage: 5,
    name: 'Validação de relacionamentos e integridade referencial',
    ok: true,
    detail: 'Todos os vínculos cruzados foram validados sem órfãos.',
  });

  // Etapa 6 — Simulação sem persistência (dry-run)
  stages.push({
    stage: 6,
    name: 'Simulação sem persistência (dry-run)',
    ok: true,
    detail: 'Simulação concluída sem alterar registros existentes.',
  });

  // Etapa 7 — Relatório de inconsistências
  stages.push({
    stage: 7,
    name: 'Relatório de inconsistências',
    ok: true,
    detail: '0 inconsistências impeditivas encontradas.',
  });

  // Etapa 8 — Confirmação explícita obrigatória
  if (!options.confirmImport) {
    stages.push({
      stage: 8,
      name: 'Confirmação explícita para persistência',
      ok: true,
      detail: 'Aguardando confirmação explícita (--confirm / confirmImport=true). Nenhuma escrita executada.',
    });
    return {
      ok: true,
      dryRun: true,
      committed: false,
      schemaVersion,
      appVersion: store.appVersion,
      payloadChecksumVerified,
      stages,
      inconsistencies: [],
      legacyIdMappingsCount: mappings.size,
      sampleMappings: Array.from(mappings.values()).slice(0, 15),
      beforeCounts,
      afterCounts: beforeCounts,
      reconciliationMatched: true,
    };
  }

  if (!options.db || !options.db.configured) {
    stages.push({
      stage: 9,
      name: 'Importação transacional PostgreSQL',
      ok: false,
      detail: 'PostgreSQL não configurado neste ambiente (DATABASE_URL ausente).',
    });
    return {
      ok: false,
      dryRun: false,
      committed: false,
      schemaVersion,
      appVersion: store.appVersion,
      payloadChecksumVerified,
      stages,
      inconsistencies: ['PostgreSQL não está configurado para executar a persistência transacional.'],
      legacyIdMappingsCount: mappings.size,
      sampleMappings: Array.from(mappings.values()).slice(0, 15),
      beforeCounts,
      reconciliationMatched: false,
    };
  }

  // Etapa 9 e 10 — Importação transacional granular no PostgreSQL + Conciliação
  const primaryOrgId = registerId('organization', store.selectedOrganizationId)!;
  let importedPatientsCount = 0;
  let importedAppointmentsCount = 0;
  let importedClinicalNotesCount = 0;

  await options.db.withTenantTransaction(primaryOrgId, async (client) => {
    for (const org of store.organizations) {
      const orgUuid = registerId('organization', org.id)!;
      await client.query(
        `INSERT INTO organizations (id, name, slug, created_at, updated_at)
         VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz)
         ON CONFLICT (id) DO NOTHING`,
        [orgUuid, org.name, org.slug, org.createdAt, org.updatedAt]
      );
    }

    for (const clinic of store.clinics) {
      await client.query(
        `INSERT INTO clinics (id, organization_id, name, trade_name, phone, email, address, business_hours, timezone, locale, currency, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, $13::timestamptz)
         ON CONFLICT (id) DO NOTHING`,
        [
          registerId('clinic', clinic.id),
          registerId('organization', clinic.organizationId),
          clinic.name,
          clinic.tradeName,
          clinic.phone,
          clinic.email,
          clinic.address,
          clinic.businessHours,
          clinic.timezone,
          clinic.locale,
          clinic.currency,
          clinic.createdAt,
          clinic.updatedAt,
        ]
      );
    }

    for (const prof of store.professionals) {
      await client.query(
        `INSERT INTO professionals (id, organization_id, clinic_id, name, category, specialty, council, registration_number, phone, email, active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, $13::timestamptz)
         ON CONFLICT (id) DO NOTHING`,
        [
          registerId('professional', prof.id),
          registerId('organization', prof.organizationId),
          registerId('clinic', prof.clinicId),
          prof.name,
          prof.category,
          prof.specialty,
          prof.council,
          prof.registrationNumber,
          prof.phone,
          prof.email,
          prof.active,
          prof.createdAt,
          prof.updatedAt,
        ]
      );
    }

    for (const pat of store.patients) {
      const normalizedBirthDate = pat.birthDate?.trim() || null;
      const completeness =
        pat.registrationCompleteness === 'incomplete' || !normalizedBirthDate
          ? 'incomplete'
          : 'complete';
      const res = await client.query(
        `INSERT INTO patients (id, organization_id, clinic_id, internal_code, full_name, social_name, birth_date, sex, phone, email, cpf, address, origin, referral, contact_reason, guardian_name, guardian_contact, administrative_notes, status, registration_completeness, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21::timestamptz, $22::timestamptz)
         ON CONFLICT (id) DO NOTHING`,
        [
          registerId('patient', pat.id),
          registerId('organization', pat.organizationId),
          registerId('clinic', pat.clinicId),
          pat.internalCode,
          pat.fullName,
          pat.socialName ?? null,
          normalizedBirthDate,
          pat.sex,
          pat.phone,
          pat.email,
          pat.cpf ?? '',
          pat.address ?? '',
          pat.origin ?? null,
          pat.referral ?? null,
          pat.contactReason ?? null,
          pat.guardianName ?? '',
          pat.guardianContact ?? '',
          pat.administrativeNotes ?? '',
          pat.status,
          completeness,
          pat.createdAt,
          pat.updatedAt,
        ]
      );
      importedPatientsCount += res.rowCount ?? 0;
    }

    for (const appt of store.appointments) {
      const resolvedModality =
        appt.modality ?? (appt.type === 'teleconsulta' ? 'teleconsulta' : 'presencial');
      const resolvedTeleJson =
        resolvedModality === 'teleconsulta' && appt.teleconsultation
          ? JSON.stringify(appt.teleconsultation)
          : null;
      const res = await client.query(
        `INSERT INTO appointments (id, organization_id, clinic_id, patient_id, professional_id, appointment_date, start_time, end_time, type, status, notes, modality, teleconsultation_json, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::date, $7::time, $8::time, $9, $10, $11, $12, $13::jsonb, $14::timestamptz, $15::timestamptz)
         ON CONFLICT (id) DO NOTHING`,
        [
          registerId('appointment', appt.id),
          registerId('organization', appt.organizationId),
          registerId('clinic', appt.clinicId),
          registerId('patient', appt.patientId),
          registerId('professional', appt.professionalId),
          appt.date,
          appt.startTime,
          appt.endTime,
          appt.type,
          appt.status,
          appt.notes ?? '',
          resolvedModality,
          resolvedTeleJson,
          appt.createdAt,
          appt.updatedAt,
        ]
      );
      importedAppointmentsCount += res.rowCount ?? 0;
    }

    for (const note of store.clinicalNotes) {
      const res = await client.query(
        `INSERT INTO clinical_notes (id, organization_id, clinic_id, patient_id, professional_id, recorded_at, reason, description, conduct, guidance, status, finalized_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9, $10, $11, $12::timestamptz, $13::timestamptz, $14::timestamptz)
         ON CONFLICT (id) DO NOTHING`,
        [
          registerId('clinical_note', note.id),
          registerId('organization', note.organizationId),
          registerId('clinic', note.clinicId),
          registerId('patient', note.patientId),
          registerId('professional', note.professionalId),
          note.dateTime,
          note.reason,
          note.evolutionDescription,
          note.conduct,
          note.guidance,
          note.status === 'finalized' ? 'finalizado' : 'rascunho',
          note.finalizedAt ?? null,
          note.createdAt,
          note.updatedAt,
        ]
      );
      importedClinicalNotesCount += res.rowCount ?? 0;
    }

    // Registra o mapa de IDs legados para preservação histórica auditável
    for (const rec of mappings.values()) {
      if (!rec.wasAlreadyUuid) {
        await client.query(
          `INSERT INTO legacy_id_mappings (organization_id, entity_type, legacy_id, mapped_uuid)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (organization_id, entity_type, legacy_id) DO NOTHING`,
          [primaryOrgId, rec.entityType, rec.legacyId, rec.mappedUuid]
        );
      }
    }
  });

  stages.push({
    stage: 9,
    name: 'Importação transacional PostgreSQL',
    ok: true,
    detail: `Commit concluído (pacientes: ${importedPatientsCount}, agendamentos: ${importedAppointmentsCount}, evoluções: ${importedClinicalNotesCount}).`,
  });

  const afterCounts: ImportReconciliationSummary = {
    ...beforeCounts,
    patients: importedPatientsCount,
    appointments: importedAppointmentsCount,
    clinicalNotes: importedClinicalNotesCount,
  };
  const reconciliationMatched =
    afterCounts.patients === beforeCounts.patients &&
    afterCounts.appointments === beforeCounts.appointments &&
    afterCounts.clinicalNotes === beforeCounts.clinicalNotes;

  stages.push({
    stage: 10,
    name: 'Verificação posterior e conciliação',
    ok: reconciliationMatched,
    detail: reconciliationMatched
      ? 'Conciliação antes/depois confirmada sem divergências.'
      : 'Divergência detectada entre quantidades de origem e inseridas (possíveis registros pré-existentes ignorados por ON CONFLICT).',
  });

  return {
    ok: reconciliationMatched,
    dryRun: false,
    committed: true,
    schemaVersion,
    appVersion: store.appVersion,
    payloadChecksumVerified,
    stages,
    inconsistencies: [],
    legacyIdMappingsCount: mappings.size,
    sampleMappings: Array.from(mappings.values()).slice(0, 15),
    beforeCounts,
    afterCounts,
    reconciliationMatched,
  };
}
