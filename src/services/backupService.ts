import { buildBrandExportFilename } from '@/shared/brand';
import type { PermissionCode } from '@/shared/authContracts';
import { APP_VERSION } from '@/shared/version';
import { createInitialClinicalTemplates } from '@/src/data/clinicalTemplatesSeed';
import { createFinancialFoundationSeed } from '@/src/data/financialSeedData';
import { createDefaultProcedures } from '@/src/data/seedData';
import { createDefaultDocumentControlSettings } from '@/src/domain/documentSignatureAndControlRules';
import { validateStoreReferentialIntegrity } from '@/src/domain/storeIntegrityRules';
import { computeBackupPayloadSha256 } from '@/src/lib/integrityHash';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { CURRENT_SCHEMA_VERSION } from '@/src/lib/storage';
import {
  exportBinariesAsBase64,
  hasBinaryInDemoStore,
  importBinariesFromBase64,
} from '@/src/repositories/attachmentBinaryStorage';
import { ClinicDataSnapshot, SafetyBackupSnapshotPayload } from '@/src/repositories/contracts';
import {
  ACCEPTED_SCHEMA_VERSIONS,
  clinicStoreRepository,
  safetyBackupRepository,
} from '@/src/repositories/persistenceAdapter';
import {
  ClinicalAttachmentRecord,
  DEFAULT_ATTACHMENT_STORAGE_LIMITS,
  RepositoryResult,
  StorageSchemaV1,
} from '@/src/types/models';

export interface DemoBackupBinaryMap {
  [storageKey: string]: {
    mimeType: string;
    base64: string;
    sha256: string;
    sizeBytes: number;
  };
}

export type BackupChecksumStatus = 'verified_sha256' | 'legacy_unhashed';

export interface DemoBackupSummary {
  schemaVersion: string;
  appVersion: string;
  exportedAt: string;
  organizationName: string;
  clinicName: string;
  organizationsCount: number;
  serviceLocationsCount: number;
  patientsCount: number;
  appointmentsCount: number;
  clinicalNotesCount: number;
  treatmentPlansCount: number;
  proceduresCount: number;
  documentsCount: number;
  budgetsCount: number;
  receivablesCount: number;
  surgicalCasesCount: number;
  inventoryProductsCount: number;
  procedureExecutionsCount: number;
  externalWithdrawalsCount: number;
  insuranceGuidesCount: number;
  crmLeadsCount: number;
  auditEventsCount: number;
  checksumStatus: BackupChecksumStatus;
  payloadSha256?: string;
  isLegacyFormat?: boolean;
  /** Pacote 019 — Parte 2/2: transparência explícita sobre binários de anexos no backup. */
  includesAttachmentBinaries?: boolean;
  includedBinariesCount?: number;
  metadataOnlyAttachmentsCount?: number;
  missingOrSkippedBinariesCount?: number;
  backupCompletenessLabel?: string;
}

export interface SafetyBackupSummary {
  backedUpAt: string;
  reason: string;
  previousSchemaVersion: string;
  previousAppVersion: string;
  patientsCount: number;
  appointmentsCount: number;
  clinicalNotesCount: number;
  documentsCount: number;
  procedureExecutionsCount: number;
  externalWithdrawalsCount: number;
}

export interface BackupAuthorizationContext {
  effectivePermissions?: PermissionCode[];
}

export interface ExportDemoBackupOptions extends BackupAuthorizationContext {
  includeAttachmentBinaries?: boolean;
}

export interface ImportDemoBackupOptions extends BackupAuthorizationContext {
  /** Fingerprint SHA-256 esperado do store atual antes da restauração (detecção de escrita concorrente/stale). */
  expectedStoreFingerprint?: string;
}

export interface RollbackSafetyBackupOptions extends BackupAuthorizationContext {}

const BACKUP_EXPORT_PERMISSIONS: readonly PermissionCode[] = [
  'data.export',
  'organization.manage',
  'permissions.manage',
];

const BACKUP_RESTORE_PERMISSIONS: readonly PermissionCode[] = [
  'organization.manage',
  'permissions.manage',
  'data.export',
];

function checkBackupPermission(
  effectivePermissions: PermissionCode[] | undefined,
  allowedAny: readonly PermissionCode[],
  actionLabel: string
): string | null {
  if (!effectivePermissions) {
    return null;
  }
  const allowed = allowedAny.some((perm) => effectivePermissions.includes(perm));
  if (!allowed) {
    return `Acesso negado para ${actionLabel}: o perfil atual não possui permissão (${allowedAny.join(' ou ')}).`;
  }
  return null;
}

function assertDemoLocalForBackupOperation(actionLabel: string): string | null {
  if (isBackendPersistenceMode()) {
    return `${actionLabel} indisponível no modo backend/produção: os dados do LocalStorage permanecem estritamente isolados do backend relacional.`;
  }
  return null;
}

function buildDetailedSummary(
  store: StorageSchemaV1,
  meta: {
    sourceSchemaVersion: string;
    exportedAt: string;
    checksumStatus: BackupChecksumStatus;
    payloadSha256?: string;
    isLegacyFormat?: boolean;
    includesAttachmentBinaries: boolean;
    includedBinariesCount: number;
    metadataOnlyAttachmentsCount: number;
    missingOrSkippedBinariesCount: number;
    backupCompletenessLabel: string;
  }
): DemoBackupSummary {
  const org =
    store.organizations.find((o) => o.id === store.selectedOrganizationId) ??
    store.organizations[0];
  const clinic =
    store.clinics.find((c) => c.id === store.selectedClinicId) ?? store.clinics[0];

  return {
    schemaVersion: meta.sourceSchemaVersion,
    appVersion: store.appVersion,
    exportedAt: meta.exportedAt,
    organizationName: org?.name ?? 'Organização Demo',
    clinicName: clinic?.tradeName || clinic?.name || 'Clínica Demo',
    organizationsCount: store.organizations.length,
    serviceLocationsCount: (store.serviceLocations ?? []).length,
    patientsCount: store.patients.length,
    appointmentsCount: store.appointments.length,
    clinicalNotesCount: store.clinicalNotes.length,
    treatmentPlansCount: (store.treatmentPlans ?? []).length,
    proceduresCount: (store.procedures ?? []).length,
    documentsCount: (store.clinicalDocuments ?? []).length,
    budgetsCount: (store.budgets ?? []).length,
    receivablesCount: (store.receivableTitles ?? []).length,
    surgicalCasesCount: (store.surgicalCases ?? []).length,
    inventoryProductsCount: (store.inventoryProducts ?? []).length,
    procedureExecutionsCount: (store.procedureExecutions ?? []).length,
    externalWithdrawalsCount: (store.externalMaterialWithdrawals ?? []).length,
    insuranceGuidesCount: (store.insuranceGuides ?? []).length,
    crmLeadsCount: (store.crmLeads ?? []).length,
    auditEventsCount: (store.documentAuditEvents ?? []).length,
    checksumStatus: meta.checksumStatus,
    payloadSha256: meta.payloadSha256,
    isLegacyFormat: meta.isLegacyFormat,
    includesAttachmentBinaries: meta.includesAttachmentBinaries,
    includedBinariesCount: meta.includedBinariesCount,
    metadataOnlyAttachmentsCount: meta.metadataOnlyAttachmentsCount,
    missingOrSkippedBinariesCount: meta.missingOrSkippedBinariesCount,
    backupCompletenessLabel: meta.backupCompletenessLabel,
  };
}

export function computeStoreFingerprint(store: StorageSchemaV1): string {
  return computeBackupPayloadSha256(store);
}

export const backupService = {
  async computeCurrentStoreFingerprint(): Promise<RepositoryResult<string>> {
    const modeErr = assertDemoLocalForBackupOperation('Cálculo de impressão digital local');
    if (modeErr) return { ok: false, error: modeErr };
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Erro ao ler dados locais.' };
    }
    return { ok: true, data: computeStoreFingerprint(storeRes.data) };
  },

  async exportDemoBackup(
    options?: ExportDemoBackupOptions
  ): Promise<
    RepositoryResult<{ jsonString: string; filename: string; summary: DemoBackupSummary }>
  > {
    const modeErr = assertDemoLocalForBackupOperation('Exportação de backup JSON local');
    if (modeErr) {
      return { ok: false, error: modeErr };
    }
    const permErr = checkBackupPermission(
      options?.effectivePermissions,
      BACKUP_EXPORT_PERMISSIONS,
      'exportar backup local'
    );
    if (permErr) {
      return { ok: false, error: permErr };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Erro ao ler dados locais para exportação.' };
    }
    const store = storeRes.data;
    const exportedAt = new Date().toISOString();

    const includeRequested = options?.includeAttachmentBinaries ?? true;
    const orgAttachments = (store.clinicalAttachments ?? []).filter(
      (a) => a.organizationId === store.selectedOrganizationId
    );
    const binaryStorageKeys = orgAttachments
      .filter((a) => a.storageKind === 'indexeddb_demo' && a.storageKey)
      .map((a) => a.storageKey!);
    const metadataOnlyAttachmentsCount = orgAttachments.filter(
      (a) => !a.storageKind || a.storageKind === 'metadata_only'
    ).length;

    let attachmentBinaries: DemoBackupBinaryMap | undefined;
    let includedBinariesCount = 0;
    let missingOrSkippedBinariesCount = 0;
    let includesAttachmentBinaries = false;

    if (includeRequested && binaryStorageKeys.length > 0) {
      const maxBackupBytes =
        store.documentControlSettings?.storageLimits.maxBackupBinariesTotalBytes ??
        DEFAULT_ATTACHMENT_STORAGE_LIMITS.maxBackupBinariesTotalBytes;
      const exportedBins = await exportBinariesAsBase64({
        organizationId: store.selectedOrganizationId,
        storageKeys: binaryStorageKeys,
        maxTotalBytes: maxBackupBytes,
      });
      if (exportedBins.includedCount > 0) {
        attachmentBinaries = exportedBins.binaries;
        includedBinariesCount = exportedBins.includedCount;
        includesAttachmentBinaries = true;
      }
      missingOrSkippedBinariesCount = exportedBins.skippedKeys.length;
    } else if (!includeRequested) {
      missingOrSkippedBinariesCount = binaryStorageKeys.length;
    }

    const backupCompletenessLabel =
      !includeRequested
        ? 'Exportação parcial (somente metadados — binários de anexos NÃO incluídos)'
        : binaryStorageKeys.length === 0
          ? 'Backup demonstrativo de metadados (nenhum binário local cadastrado)'
          : missingOrSkippedBinariesCount === 0 && includesAttachmentBinaries
            ? `Backup demonstrativo com ${includedBinariesCount} binário(s) sintético(s) incluído(s)`
            : `Backup parcial (${includedBinariesCount} binário(s) incluído(s), ${missingOrSkippedBinariesCount} indisponível(is) ou acima do limite)`;

    const payloadSha256 = computeBackupPayloadSha256(store, attachmentBinaries);

    const payload = {
      backupFormat: 'healthtech-demo-backup-v1',
      exportedAt,
      appVersion: store.appVersion,
      schemaVersion: store.schemaVersion,
      payloadSha256,
      includesAttachmentBinaries,
      backupCompletenessLabel,
      store,
      ...(attachmentBinaries ? { attachmentBinaries } : {}),
    };

    const dateTag = exportedAt.slice(0, 10);
    const filename = buildBrandExportFilename(`demo-backup-${dateTag}`, 'json');
    const summary = buildDetailedSummary(store, {
      sourceSchemaVersion: store.schemaVersion,
      exportedAt,
      checksumStatus: 'verified_sha256',
      payloadSha256,
      isLegacyFormat: false,
      includesAttachmentBinaries,
      includedBinariesCount,
      metadataOnlyAttachmentsCount,
      missingOrSkippedBinariesCount,
      backupCompletenessLabel,
    });

    return {
      ok: true,
      data: {
        jsonString: JSON.stringify(payload, null, 2),
        filename,
        summary,
      },
    };
  },

  validateDemoBackupPayload(
    rawText: string
  ): RepositoryResult<{
    store: StorageSchemaV1;
    summary: DemoBackupSummary;
    attachmentBinaries?: DemoBackupBinaryMap;
  }> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        error: 'Arquivo inválido: o conteúdo não é um JSON válido.',
      };
    }

    if (!parsed || typeof parsed !== 'object') {
      return {
        ok: false,
        error: 'Estrutura de backup inválida: objeto raiz ausente.',
      };
    }

    const wrapper = parsed as {
      backupFormat?: string;
      exportedAt?: string;
      payloadSha256?: unknown;
      includesAttachmentBinaries?: boolean;
      backupCompletenessLabel?: string;
      attachmentBinaries?: DemoBackupBinaryMap;
      store?: unknown;
      data?: unknown;
      schemaVersion?: unknown;
    };

    const rawCandidate =
      wrapper.store && typeof wrapper.store === 'object'
        ? wrapper.store
        : wrapper.data && typeof wrapper.data === 'object'
          ? wrapper.data
          : parsed;

    const attachmentBinaries =
      wrapper.attachmentBinaries && typeof wrapper.attachmentBinaries === 'object'
        ? wrapper.attachmentBinaries
        : undefined;

    let checksumStatus: BackupChecksumStatus = 'legacy_unhashed';
    let verifiedHash: string | undefined;
    const isLegacyFormat = !(
      wrapper.backupFormat === 'healthtech-demo-backup-v1' &&
      typeof wrapper.payloadSha256 === 'string' &&
      wrapper.payloadSha256.trim().length > 0
    );

    if ('payloadSha256' in wrapper && wrapper.payloadSha256 !== undefined) {
      const declaredHash =
        typeof wrapper.payloadSha256 === 'string' ? wrapper.payloadSha256.trim().toLowerCase() : '';
      const computedHash = computeBackupPayloadSha256(rawCandidate, attachmentBinaries);
      if (!declaredHash || declaredHash !== computedHash) {
        return {
          ok: false,
          error:
            'Backup corrompido ou adulterado: falha na verificação de integridade SHA-256 do conteúdo.',
        };
      }
      checksumStatus = 'verified_sha256';
      verifiedHash = computedHash;
    }

    const candidate = rawCandidate as Partial<StorageSchemaV1>;

    if (
      typeof candidate.schemaVersion !== 'string' ||
      !ACCEPTED_SCHEMA_VERSIONS.has(candidate.schemaVersion)
    ) {
      return {
        ok: false,
        error: `Versão de esquema incompatível (${String(candidate.schemaVersion ?? 'desconhecida')}).`,
      };
    }

    if (
      !Array.isArray(candidate.organizations) ||
      candidate.organizations.length === 0 ||
      !Array.isArray(candidate.clinics) ||
      candidate.clinics.length === 0 ||
      !Array.isArray(candidate.professionals) ||
      !Array.isArray(candidate.patients) ||
      !Array.isArray(candidate.appointments) ||
      !Array.isArray(candidate.medicalHistories) ||
      !Array.isArray(candidate.clinicalNotes)
    ) {
      return {
        ok: false,
        error:
          'Estrutura de backup incompleta: listas essenciais (organização, clínica, profissionais, pacientes, agenda ou prontuários) estão ausentes.',
      };
    }

    const selectedOrganizationId =
      candidate.selectedOrganizationId &&
      candidate.organizations.some((o) => o.id === candidate.selectedOrganizationId)
        ? candidate.selectedOrganizationId
        : candidate.organizations[0].id;

    const selectedClinicId =
      candidate.selectedClinicId &&
      candidate.clinics.some((c) => c.id === candidate.selectedClinicId)
        ? candidate.selectedClinicId
        : candidate.clinics[0].id;

    const nowIso = new Date().toISOString();
    const financialFoundation = createFinancialFoundationSeed(
      selectedOrganizationId,
      selectedClinicId,
      nowIso
    );
    const normalizedStore: StorageSchemaV1 = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      appVersion:
        typeof candidate.appVersion === 'string' && candidate.appVersion
          ? candidate.appVersion
          : APP_VERSION,
      selectedOrganizationId,
      selectedClinicId,
      organizations: candidate.organizations,
      clinics: candidate.clinics,
      users: Array.isArray(candidate.users) ? candidate.users : [],
      professionals: candidate.professionals,
      patients: candidate.patients,
      appointments: candidate.appointments,
      medicalHistories: candidate.medicalHistories,
      clinicalNotes: candidate.clinicalNotes,
      professionalAvailabilities: Array.isArray(candidate.professionalAvailabilities)
        ? candidate.professionalAvailabilities
        : [],
      scheduleBlocks: Array.isArray(candidate.scheduleBlocks) ? candidate.scheduleBlocks : [],
      waitlistEntries: Array.isArray(candidate.waitlistEntries) ? candidate.waitlistEntries : [],
      procedures: Array.isArray(candidate.procedures)
        ? candidate.procedures
        : createDefaultProcedures(selectedOrganizationId, selectedClinicId, nowIso),
      treatmentPlans: Array.isArray(candidate.treatmentPlans) ? candidate.treatmentPlans : [],
      clinicalTemplates: Array.isArray(candidate.clinicalTemplates)
        ? candidate.clinicalTemplates
        : createInitialClinicalTemplates(selectedOrganizationId, selectedClinicId, nowIso),
      clinicalFormRecords: Array.isArray(candidate.clinicalFormRecords)
        ? candidate.clinicalFormRecords
        : [],
      patientClinicalAlerts: Array.isArray(candidate.patientClinicalAlerts)
        ? candidate.patientClinicalAlerts
        : [],
      clinicalDocuments: Array.isArray(candidate.clinicalDocuments)
        ? candidate.clinicalDocuments
        : [],
      clinicalAttachments: Array.isArray(candidate.clinicalAttachments)
        ? candidate.clinicalAttachments
        : [],
      odontogramRecords: Array.isArray(candidate.odontogramRecords)
        ? candidate.odontogramRecords
        : [],
      vitalSignsRecords: Array.isArray(candidate.vitalSignsRecords)
        ? candidate.vitalSignsRecords
        : [],
      financialAccounts: Array.isArray(candidate.financialAccounts)
        ? candidate.financialAccounts
        : financialFoundation.financialAccounts,
      financialCategories: Array.isArray(candidate.financialCategories)
        ? candidate.financialCategories
        : financialFoundation.financialCategories,
      costCenters: Array.isArray(candidate.costCenters)
        ? candidate.costCenters
        : financialFoundation.costCenters,
      paymentMethods: Array.isArray(candidate.paymentMethods)
        ? candidate.paymentMethods
        : financialFoundation.paymentMethods,
      receivableTitles: Array.isArray(candidate.receivableTitles)
        ? candidate.receivableTitles
        : [],
      receivableInstallments: Array.isArray(candidate.receivableInstallments)
        ? candidate.receivableInstallments
        : [],
      receiptRecords: Array.isArray(candidate.receiptRecords) ? candidate.receiptRecords : [],
      cardSettlements: Array.isArray(candidate.cardSettlements)
        ? candidate.cardSettlements
        : [],
      suppliers: Array.isArray(candidate.suppliers) ? candidate.suppliers : [],
      payableTitles: Array.isArray(candidate.payableTitles) ? candidate.payableTitles : [],
      paymentRecords: Array.isArray(candidate.paymentRecords) ? candidate.paymentRecords : [],
      recurringExpenseTemplates: Array.isArray(candidate.recurringExpenseTemplates)
        ? candidate.recurringExpenseTemplates
        : [],
      financialMovements: Array.isArray(candidate.financialMovements)
        ? candidate.financialMovements
        : [],
      accountTransfers: Array.isArray(candidate.accountTransfers)
        ? candidate.accountTransfers
        : [],
      financialReversals: Array.isArray(candidate.financialReversals)
        ? candidate.financialReversals
        : [],
      budgets: Array.isArray(candidate.budgets) ? candidate.budgets : [],
      commissionRules: Array.isArray(candidate.commissionRules)
        ? candidate.commissionRules
        : [],
      commissionEntries: Array.isArray(candidate.commissionEntries)
        ? candidate.commissionEntries
        : [],
      professionalPayouts: Array.isArray(candidate.professionalPayouts)
        ? candidate.professionalPayouts
        : [],
      careStructureProfiles: Array.isArray(candidate.careStructureProfiles)
        ? candidate.careStructureProfiles
        : [],
      pricingCostItems: Array.isArray(candidate.pricingCostItems)
        ? candidate.pricingCostItems
        : [],
      productiveCapacityConfigs: Array.isArray(candidate.productiveCapacityConfigs)
        ? candidate.productiveCapacityConfigs
        : [],
      pricingMaterials: Array.isArray(candidate.pricingMaterials)
        ? candidate.pricingMaterials
        : [],
      procedureTechnicalSheets: Array.isArray(candidate.procedureTechnicalSheets)
        ? candidate.procedureTechnicalSheets
        : [],
      pricingSnapshots: Array.isArray(candidate.pricingSnapshots)
        ? candidate.pricingSnapshots
        : [],
      pricingSimulationScenarios: Array.isArray(candidate.pricingSimulationScenarios)
        ? candidate.pricingSimulationScenarios
        : [],
      pricingSettings: candidate.pricingSettings,
      surgicalCases: Array.isArray(candidate.surgicalCases) ? candidate.surgicalCases : [],
      surgicalOperativeRecords: Array.isArray(candidate.surgicalOperativeRecords)
        ? candidate.surgicalOperativeRecords
        : [],
      surgicalMaterialItems: Array.isArray(candidate.surgicalMaterialItems)
        ? candidate.surgicalMaterialItems
        : [],
      postOpFollowUpPlans: Array.isArray(candidate.postOpFollowUpPlans)
        ? candidate.postOpFollowUpPlans
        : [],
      postOpEvolutions: Array.isArray(candidate.postOpEvolutions)
        ? candidate.postOpEvolutions
        : [],
      postOpComplications: Array.isArray(candidate.postOpComplications)
        ? candidate.postOpComplications
        : [],
      postOpContacts: Array.isArray(candidate.postOpContacts) ? candidate.postOpContacts : [],
      surgicalProtocolTemplates: Array.isArray(candidate.surgicalProtocolTemplates)
        ? candidate.surgicalProtocolTemplates
        : [],
      inventoryProducts: Array.isArray(candidate.inventoryProducts)
        ? candidate.inventoryProducts
        : [],
      inventoryProductVariants: Array.isArray(candidate.inventoryProductVariants)
        ? candidate.inventoryProductVariants
        : [],
      productSupplierLinks: Array.isArray(candidate.productSupplierLinks)
        ? candidate.productSupplierLinks
        : [],
      inventoryLocations: Array.isArray(candidate.inventoryLocations)
        ? candidate.inventoryLocations
        : [],
      inventoryLots: Array.isArray(candidate.inventoryLots) ? candidate.inventoryLots : [],
      inventorySerialItems: Array.isArray(candidate.inventorySerialItems)
        ? candidate.inventorySerialItems
        : [],
      inventoryMovements: Array.isArray(candidate.inventoryMovements)
        ? candidate.inventoryMovements
        : [],
      inventoryReservations: Array.isArray(candidate.inventoryReservations)
        ? candidate.inventoryReservations
        : [],
      inventoryConsumptionPendings: Array.isArray(candidate.inventoryConsumptionPendings)
        ? candidate.inventoryConsumptionPendings
        : [],
      purchaseRequisitions: Array.isArray(candidate.purchaseRequisitions)
        ? candidate.purchaseRequisitions
        : [],
      purchaseQuotes: Array.isArray(candidate.purchaseQuotes) ? candidate.purchaseQuotes : [],
      purchaseOrders: Array.isArray(candidate.purchaseOrders) ? candidate.purchaseOrders : [],
      purchaseReceipts: Array.isArray(candidate.purchaseReceipts) ? candidate.purchaseReceipts : [],
      inventoryCounts: Array.isArray(candidate.inventoryCounts) ? candidate.inventoryCounts : [],
      inventorySettings: candidate.inventorySettings,
      externalMaterialWithdrawals: Array.isArray(candidate.externalMaterialWithdrawals)
        ? candidate.externalMaterialWithdrawals
        : [],
      procedureExecutions: Array.isArray(candidate.procedureExecutions)
        ? candidate.procedureExecutions
        : [],
      crmAcquisitionChannels: Array.isArray(candidate.crmAcquisitionChannels)
        ? candidate.crmAcquisitionChannels
        : [],
      crmLeads: Array.isArray(candidate.crmLeads) ? candidate.crmLeads : [],
      crmPipelineStages: Array.isArray(candidate.crmPipelineStages)
        ? candidate.crmPipelineStages
        : [],
      crmOpportunities: Array.isArray(candidate.crmOpportunities) ? candidate.crmOpportunities : [],
      crmContactLogs: Array.isArray(candidate.crmContactLogs) ? candidate.crmContactLogs : [],
      crmTasks: Array.isArray(candidate.crmTasks) ? candidate.crmTasks : [],
      crmMessageTemplates: Array.isArray(candidate.crmMessageTemplates)
        ? candidate.crmMessageTemplates
        : [],
      crmCampaigns: Array.isArray(candidate.crmCampaigns) ? candidate.crmCampaigns : [],
      crmCampaignInvestments: Array.isArray(candidate.crmCampaignInvestments)
        ? candidate.crmCampaignInvestments
        : [],
      crmPatientContactPreferences: Array.isArray(candidate.crmPatientContactPreferences)
        ? candidate.crmPatientContactPreferences
        : [],
      crmSettings: candidate.crmSettings,
      executiveDashboardPrefs: candidate.executiveDashboardPrefs,
      managerialGoals: Array.isArray(candidate.managerialGoals) ? candidate.managerialGoals : [],
      alertStates: Array.isArray(candidate.alertStates) ? candidate.alertStates : [],
      favoriteReportIds: Array.isArray(candidate.favoriteReportIds)
        ? candidate.favoriteReportIds
        : [],
      organizationProfiles: Array.isArray(candidate.organizationProfiles)
        ? candidate.organizationProfiles
        : [],
      departments: Array.isArray(candidate.departments) ? candidate.departments : [],
      serviceLocations: Array.isArray(candidate.serviceLocations) ? candidate.serviceLocations : [],
      careRooms: Array.isArray(candidate.careRooms) ? candidate.careRooms : [],
      sharedResources: Array.isArray(candidate.sharedResources) ? candidate.sharedResources : [],
      resourceReservations: Array.isArray(candidate.resourceReservations)
        ? candidate.resourceReservations
        : [],
      travelBufferRules: Array.isArray(candidate.travelBufferRules)
        ? candidate.travelBufferRules
        : [],
      professionalScheduleVersions: Array.isArray(candidate.professionalScheduleVersions)
        ? candidate.professionalScheduleVersions
        : [],
      absenceRecords: Array.isArray(candidate.absenceRecords) ? candidate.absenceRecords : [],
      professionalExtendedProfiles: Array.isArray(candidate.professionalExtendedProfiles)
        ? candidate.professionalExtendedProfiles
        : [],
      professionalOrgLinks: Array.isArray(candidate.professionalOrgLinks)
        ? candidate.professionalOrgLinks
        : [],
      employeeProfiles: Array.isArray(candidate.employeeProfiles) ? candidate.employeeProfiles : [],
      organizationTeams: Array.isArray(candidate.organizationTeams)
        ? candidate.organizationTeams
        : [],
      accessInvitations: Array.isArray(candidate.accessInvitations)
        ? candidate.accessInvitations
        : [],
      remunerationConditions: Array.isArray(candidate.remunerationConditions)
        ? candidate.remunerationConditions
        : [],
      locationRentalAgreements: Array.isArray(candidate.locationRentalAgreements)
        ? candidate.locationRentalAgreements
        : [],
      feeCalculationRecords: Array.isArray(candidate.feeCalculationRecords)
        ? candidate.feeCalculationRecords
        : [],
      internalTasks: Array.isArray(candidate.internalTasks) ? candidate.internalTasks : [],
      recurringTaskTemplates: Array.isArray(candidate.recurringTaskTemplates)
        ? candidate.recurringTaskTemplates
        : [],
      internalAnnouncements: Array.isArray(candidate.internalAnnouncements)
        ? candidate.internalAnnouncements
        : [],
      userWorkspacePreferences: Array.isArray(candidate.userWorkspacePreferences)
        ? candidate.userWorkspacePreferences
        : [],
      insuranceOperators: Array.isArray(candidate.insuranceOperators)
        ? candidate.insuranceOperators
        : [],
      insurancePlans: Array.isArray(candidate.insurancePlans) ? candidate.insurancePlans : [],
      insuranceProviderContracts: Array.isArray(candidate.insuranceProviderContracts)
        ? candidate.insuranceProviderContracts
        : [],
      terminologyEntries: Array.isArray(candidate.terminologyEntries)
        ? candidate.terminologyEntries
        : [],
      procedureTerminologyMappings: Array.isArray(candidate.procedureTerminologyMappings)
        ? candidate.procedureTerminologyMappings
        : [],
      contractualPriceEntries: Array.isArray(candidate.contractualPriceEntries)
        ? candidate.contractualPriceEntries
        : [],
      patientInsurances: Array.isArray(candidate.patientInsurances)
        ? candidate.patientInsurances
        : [],
      eligibilityVerifications: Array.isArray(candidate.eligibilityVerifications)
        ? candidate.eligibilityVerifications
        : [],
      authorizationRequests: Array.isArray(candidate.authorizationRequests)
        ? candidate.authorizationRequests
        : [],
      insuranceGuides: Array.isArray(candidate.insuranceGuides) ? candidate.insuranceGuides : [],
      billingBatches: Array.isArray(candidate.billingBatches) ? candidate.billingBatches : [],
      glosaRecords: Array.isArray(candidate.glosaRecords) ? candidate.glosaRecords : [],
      glosaAppeals: Array.isArray(candidate.glosaAppeals) ? candidate.glosaAppeals : [],
      insuranceReconciliations: Array.isArray(candidate.insuranceReconciliations)
        ? candidate.insuranceReconciliations
        : [],
      insuranceSettings: candidate.insuranceSettings,
      documentTemplates: Array.isArray(candidate.documentTemplates)
        ? candidate.documentTemplates
        : [],
      documentRevocations: Array.isArray(candidate.documentRevocations)
        ? candidate.documentRevocations
        : [],
      signatureRequests: Array.isArray(candidate.signatureRequests)
        ? candidate.signatureRequests
        : [],
      documentShareRecords: Array.isArray(candidate.documentShareRecords)
        ? candidate.documentShareRecords
        : [],
      documentAuditEvents: Array.isArray(candidate.documentAuditEvents)
        ? candidate.documentAuditEvents
        : [],
      documentControlSettings:
        candidate.documentControlSettings ?? createDefaultDocumentControlSettings(nowIso),
    };

    const integrity = validateStoreReferentialIntegrity(normalizedStore);
    if (!integrity.valid) {
      const sampleErrors = integrity.errors.slice(0, 3).join(' | ');
      const suffix =
        integrity.errors.length > 3
          ? ` (+${integrity.errors.length - 3} inconsistência(s))`
          : '';
      return {
        ok: false,
        error: `Backup rejeitado por falha de integridade estrutural/referencial: ${sampleErrors}${suffix}`,
      };
    }

    const includedBinariesCount = attachmentBinaries ? Object.keys(attachmentBinaries).length : 0;
    const includesAttachmentBinaries = includedBinariesCount > 0;
    const metadataOnlyAttachmentsCount = normalizedStore.clinicalAttachments.filter(
      (a) => !a.storageKind || a.storageKind === 'metadata_only'
    ).length;
    const binaryExpectedCount = normalizedStore.clinicalAttachments.filter(
      (a) => a.storageKind === 'indexeddb_demo'
    ).length;
    const missingOrSkippedBinariesCount = Math.max(0, binaryExpectedCount - includedBinariesCount);

    const backupCompletenessLabel = includesAttachmentBinaries
      ? missingOrSkippedBinariesCount === 0
        ? `Backup demonstrativo com ${includedBinariesCount} binário(s) sintético(s) incluído(s)`
        : `Backup parcial (${includedBinariesCount} binário(s) incluído(s), ${missingOrSkippedBinariesCount} ausente(s))`
      : binaryExpectedCount > 0
        ? `Exportação parcial (somente metadados — ${binaryExpectedCount} binário(s) NÃO incluído(s))`
        : 'Backup demonstrativo de metadados (sem anexos binários)';

    const summary = buildDetailedSummary(normalizedStore, {
      sourceSchemaVersion: String(candidate.schemaVersion),
      exportedAt: typeof wrapper.exportedAt === 'string' ? wrapper.exportedAt : nowIso,
      checksumStatus,
      payloadSha256: verifiedHash,
      isLegacyFormat,
      includesAttachmentBinaries,
      includedBinariesCount,
      metadataOnlyAttachmentsCount,
      missingOrSkippedBinariesCount,
      backupCompletenessLabel,
    });

    return { ok: true, data: { store: normalizedStore, summary, attachmentBinaries } };
  },

  async importDemoBackup(
    rawText: string,
    snapshotBuilder: (store: StorageSchemaV1) => ClinicDataSnapshot,
    options?: ImportDemoBackupOptions
  ): Promise<
    RepositoryResult<{
      snapshot: ClinicDataSnapshot;
      summary: DemoBackupSummary;
      safetyBackupRecorded: boolean;
    }>
  > {
    const modeErr = assertDemoLocalForBackupOperation('Importação de backup JSON local');
    if (modeErr) {
      return { ok: false, error: modeErr };
    }
    const permErr = checkBackupPermission(
      options?.effectivePermissions,
      BACKUP_RESTORE_PERMISSIONS,
      'restaurar backup local'
    );
    if (permErr) {
      return { ok: false, error: permErr };
    }

    const validation = this.validateDemoBackupPayload(rawText);
    if (!validation.ok || !validation.data) {
      return { ok: false, error: validation.error ?? 'Backup inválido.' };
    }

    const previousRes = await clinicStoreRepository.getStore();
    if (!previousRes.ok) {
      return {
        ok: false,
        error:
          previousRes.error ??
          'Não foi possível ler o estado atual antes da importação. Operação cancelada sem alterar dados.',
      };
    }
    const previousStore = previousRes.data;

    // Detecção de alteração concorrente (stale fingerprint) antes de sobrescrever
    if (options?.expectedStoreFingerprint && previousStore) {
      const currentFingerprint = computeStoreFingerprint(previousStore);
      if (currentFingerprint !== options.expectedStoreFingerprint) {
        return {
          ok: false,
          error:
            'Os dados locais foram alterados por outra ação ou aba desde a pré-visualização. Revalide o arquivo antes de confirmar a restauração.',
        };
      }
    }

    let safetyBackupRecorded = false;
    if (previousStore) {
      const backupRes = await safetyBackupRepository.writeSafetyBackup({
        backedUpAt: new Date().toISOString(),
        reason: 'pre_json_import_safety_backup',
        previousSchemaVersion: previousStore.schemaVersion,
        previousAppVersion: previousStore.appVersion,
        data: previousStore,
      });
      if (!backupRes.ok) {
        return {
          ok: false,
          error: `Importação abortada para proteger seus dados: não foi possível gravar a cópia de segurança prévia. (${backupRes.error})`,
        };
      }
      safetyBackupRecorded = true;
    }

    const targetStore = validation.data.store;
    const expectedHashesByKey: Record<string, string | undefined> = {};
    for (const att of targetStore.clinicalAttachments) {
      if (att.storageKey && att.integritySha256) {
        expectedHashesByKey[att.storageKey] = att.integritySha256;
      }
    }

    if (
      validation.data.attachmentBinaries &&
      Object.keys(validation.data.attachmentBinaries).length > 0
    ) {
      const binImportRes = await importBinariesFromBase64({
        organizationId: targetStore.selectedOrganizationId,
        binaries: validation.data.attachmentBinaries,
        expectedHashesByKey,
        maxTotalBytes:
          targetStore.documentControlSettings?.storageLimits.maxTotalStorageBytes ??
          DEFAULT_ATTACHMENT_STORAGE_LIMITS.maxTotalStorageBytes,
      });
      if (!binImportRes.ok) {
        return {
          ok: false,
          error:
            binImportRes.error ??
            'Importação abortada por falha na validação de integridade dos binários de anexos. Os dados anteriores permanecem intactos.',
        };
      }
    }

    // Reconcilia disponibilidade real de binários no IndexedDB após importação
    const reconciledAttachments: ClinicalAttachmentRecord[] = [];
    for (const att of targetStore.clinicalAttachments) {
      if (att.storageKind === 'indexeddb_demo' && att.storageKey) {
        const exists = await hasBinaryInDemoStore(
          att.storageKey,
          targetStore.selectedOrganizationId
        );
        reconciledAttachments.push(
          exists
            ? {
                ...att,
                binaryAvailable: true,
                status: att.status === 'arquivado' ? 'arquivado' : 'ativo',
              }
            : {
                ...att,
                binaryAvailable: false,
                status: 'binario_indisponivel',
                storageFailureReason:
                  'Binário não incluído no backup importado ou ausente no IndexedDB local.',
              }
        );
      } else {
        reconciledAttachments.push(att);
      }
    }

    const finalStore: StorageSchemaV1 = {
      ...targetStore,
      clinicalAttachments: reconciledAttachments,
    };

    // Revalidação final antes do commit no armazenamento local (impede restauração parcial inconsistente)
    const finalIntegrity = validateStoreReferentialIntegrity(finalStore);
    if (!finalIntegrity.valid) {
      return {
        ok: false,
        error: `Restauração abortada na validação final: ${finalIntegrity.errors[0] ?? 'inconsistência detectada'}.`,
      };
    }

    const saveRes = await clinicStoreRepository.saveStore(finalStore);
    if (!saveRes.ok) {
      if (previousStore) {
        await clinicStoreRepository.saveStore(previousStore);
      }
      return {
        ok: false,
        error:
          saveRes.error ??
          'Não foi possível gravar os dados importados (possível limite de armazenamento). Os dados anteriores foram preservados.',
      };
    }

    return {
      ok: true,
      data: {
        snapshot: snapshotBuilder(finalStore),
        summary: validation.data.summary,
        safetyBackupRecorded,
      },
    };
  },

  async getSafetyBackupSummary(): Promise<RepositoryResult<SafetyBackupSummary | null>> {
    const modeErr = assertDemoLocalForBackupOperation('Consulta de cópia de segurança local');
    if (modeErr) {
      return { ok: true, data: null };
    }
    if (!safetyBackupRepository.readSafetyBackup) {
      return { ok: true, data: null };
    }
    const res = await safetyBackupRepository.readSafetyBackup();
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    const record: SafetyBackupSnapshotPayload | null | undefined = res.data;
    if (!record || !record.data || typeof record.data !== 'object') {
      return { ok: true, data: null };
    }
    const rawStore = record.data as Partial<StorageSchemaV1>;
    return {
      ok: true,
      data: {
        backedUpAt: record.backedUpAt,
        reason: record.reason,
        previousSchemaVersion: record.previousSchemaVersion,
        previousAppVersion: record.previousAppVersion,
        patientsCount: Array.isArray(rawStore.patients) ? rawStore.patients.length : 0,
        appointmentsCount: Array.isArray(rawStore.appointments) ? rawStore.appointments.length : 0,
        clinicalNotesCount: Array.isArray(rawStore.clinicalNotes)
          ? rawStore.clinicalNotes.length
          : 0,
        documentsCount: Array.isArray(rawStore.clinicalDocuments)
          ? rawStore.clinicalDocuments.length
          : 0,
        procedureExecutionsCount: Array.isArray(rawStore.procedureExecutions)
          ? rawStore.procedureExecutions.length
          : 0,
        externalWithdrawalsCount: Array.isArray(rawStore.externalMaterialWithdrawals)
          ? rawStore.externalMaterialWithdrawals.length
          : 0,
      },
    };
  },

  async rollbackToSafetyBackup(
    snapshotBuilder: (store: StorageSchemaV1) => ClinicDataSnapshot,
    options?: RollbackSafetyBackupOptions
  ): Promise<
    RepositoryResult<{ snapshot: ClinicDataSnapshot; restoredFrom: SafetyBackupSummary }>
  > {
    const modeErr = assertDemoLocalForBackupOperation('Rollback de restauração local');
    if (modeErr) {
      return { ok: false, error: modeErr };
    }
    const permErr = checkBackupPermission(
      options?.effectivePermissions,
      BACKUP_RESTORE_PERMISSIONS,
      'reverter restauração (rollback)'
    );
    if (permErr) {
      return { ok: false, error: permErr };
    }
    if (!safetyBackupRepository.readSafetyBackup) {
      return { ok: false, error: 'Repositório de cópia de segurança não suporta leitura.' };
    }

    const safetyRes = await safetyBackupRepository.readSafetyBackup();
    if (!safetyRes.ok || !safetyRes.data || !safetyRes.data.data) {
      return {
        ok: false,
        error: 'Nenhuma cópia de segurança prévia disponível para reversão (rollback).',
      };
    }

    const record = safetyRes.data;
    const serialized = JSON.stringify({ store: record.data });
    const validation = this.validateDemoBackupPayload(serialized);
    if (!validation.ok || !validation.data) {
      return {
        ok: false,
        error: `Cópia de segurança inválida ou incompatível: ${validation.error ?? 'falha na validação'}.`,
      };
    }

    const saveRes = await clinicStoreRepository.saveStore(validation.data.store);
    if (!saveRes.ok) {
      return {
        ok: false,
        error:
          saveRes.error ??
          'Não foi possível gravar a cópia de segurança durante o rollback. O estado atual não foi confirmado como revertido.',
      };
    }

    if (safetyBackupRepository.clearSafetyBackup) {
      await safetyBackupRepository.clearSafetyBackup();
    }

    const restoredFrom: SafetyBackupSummary = {
      backedUpAt: record.backedUpAt,
      reason: record.reason,
      previousSchemaVersion: record.previousSchemaVersion,
      previousAppVersion: record.previousAppVersion,
      patientsCount: validation.data.store.patients.length,
      appointmentsCount: validation.data.store.appointments.length,
      clinicalNotesCount: validation.data.store.clinicalNotes.length,
      documentsCount: (validation.data.store.clinicalDocuments ?? []).length,
      procedureExecutionsCount: (validation.data.store.procedureExecutions ?? []).length,
      externalWithdrawalsCount: (validation.data.store.externalMaterialWithdrawals ?? []).length,
    };

    return {
      ok: true,
      data: {
        snapshot: snapshotBuilder(validation.data.store),
        restoredFrom,
      },
    };
  },
};
