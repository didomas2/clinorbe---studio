import { APP_VERSION } from '@/shared/version';
import { createInitialClinicalTemplates } from '@/src/data/clinicalTemplatesSeed';
import {
  createBudgetsSeed,
  createCashFlowSeed,
  createCommissionsSeed,
  createFinancialFoundationSeed,
  createPayablesSeed,
  createReceivablesSeed,
} from '@/src/data/financialSeedData';
import { createDefaultPricingSettings, createPricingSeedData } from '@/src/data/pricingSeedData';
import { createSurgerySeedData } from '@/src/data/surgerySeedData';
import {
  createDefaultInventorySettings,
  createInventorySeedData,
} from '@/src/data/inventorySeedData';
import { createCrmSeedData } from '@/src/data/crmSeedData';
import {
  createAnalyticsSeedData,
  createDefaultExecutiveDashboardPreferences,
  createDefaultFavoriteReportIds,
} from '@/src/data/analyticsSeedData';
import { createOrganizationSeedData } from '@/src/data/organizationSeedData';
import {
  createDefaultInsuranceSettings,
  createInsuranceSeedData,
} from '@/src/data/insuranceSeedData';
import { createDefaultCrmSettings } from '@/src/domain/crm/crmLabelsAndDefaults';
import { createDefaultDocumentControlSettings } from '@/src/domain/documentSignatureAndControlRules';
import { createDocumentTemplatesSeed } from '@/src/data/documentTemplatesSeedData';
import { createDefaultProcedures, createDemoSeedData } from '@/src/data/seedData';
import { getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import {
  APP_STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  MIGRATION_BACKUP_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  safeReadLocalStorage,
  safeRemoveLocalStorage,
  safeWriteLocalStorage,
} from '@/src/lib/storage';
import {
  DemoSession,
  FinancialAccount,
  FinancialMovement,
  RepositoryResult,
  StorageSchemaV1,
} from '@/src/types/models';
import { ClinicStoreRepository, SessionRepository } from './contracts';

export const ACCEPTED_SCHEMA_VERSIONS = new Set([
  '1.0.0',
  '1.1.0',
  '1.2.0',
  '1.3.0',
  '1.4.0',
  '1.5.0',
  '1.6.0',
  '1.7.0',
  '1.8.0',
  '1.9.0',
  '2.0.0',
  '2.1.0',
  '2.2.0',
  '2.3.0',
  '2.4.0',
  '2.5.0',
  '2.6.0',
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

function isCompatibleStoreStructure(candidate: unknown): candidate is Partial<StorageSchemaV1> & {
  schemaVersion: string;
} {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Partial<StorageSchemaV1>;
  return (
    typeof obj.schemaVersion === 'string' &&
    ACCEPTED_SCHEMA_VERSIONS.has(obj.schemaVersion) &&
    Array.isArray(obj.organizations) &&
    Array.isArray(obj.clinics) &&
    Array.isArray(obj.professionals) &&
    Array.isArray(obj.patients) &&
    Array.isArray(obj.appointments) &&
    Array.isArray(obj.medicalHistories) &&
    Array.isArray(obj.clinicalNotes)
  );
}

/**
 * Ensures legacy accounts without `initialBalanceDate` receive a non-destructive
 * reference date equal to or earlier than their oldest recorded movement so
 * existing account balances remain 100% preserved, flagging them for administrative review.
 */
function migrateAccountOpeningDates(
  accounts: FinancialAccount[],
  movements: FinancialMovement[],
  fallbackDateIso: string
): FinancialAccount[] {
  const earliestByAccount = new Map<string, string>();
  for (const m of movements) {
    if (!isValidCivilDate(m.occurredAt)) continue;
    const prev = earliestByAccount.get(m.accountId);
    if (!prev || m.occurredAt < prev) {
      earliestByAccount.set(m.accountId, m.occurredAt);
    }
  }

  return accounts.map((acc) => {
    if (acc.initialBalanceDate && isValidCivilDate(acc.initialBalanceDate)) {
      return acc;
    }
    const earliestMovement = earliestByAccount.get(acc.id);
    const createdDay =
      typeof acc.createdAt === 'string' && isValidCivilDate(acc.createdAt.slice(0, 10))
        ? acc.createdAt.slice(0, 10)
        : fallbackDateIso;
    let derivedDate = createdDay;
    if (earliestMovement && earliestMovement < derivedDate) {
      derivedDate = earliestMovement;
    }
    return {
      ...acc,
      initialBalanceDate: derivedDate,
      initialBalanceDateSource: 'migrated_unreviewed',
    };
  });
}

function migrateStoreIfNeeded(
  raw: Partial<StorageSchemaV1> & { schemaVersion: string }
): RepositoryResult<{
  store: StorageSchemaV1;
  migrated: boolean;
}> {
  const hasAccountsMissingOpeningDate =
    Array.isArray(raw.financialAccounts) &&
    raw.financialAccounts.some(
      (a) => !a.initialBalanceDate || !isValidCivilDate(a.initialBalanceDate)
    );

  const hasMissingDtmSystemTemplate =
    Array.isArray(raw.clinicalTemplates) &&
    raw.clinicalTemplates.some((t) => t.isSystemDefault) &&
    !raw.clinicalTemplates.some((t) => t.code.trim().toUpperCase() === 'ANAM-DTM');

  const needsMigration =
    raw.schemaVersion !== CURRENT_SCHEMA_VERSION ||
    hasAccountsMissingOpeningDate ||
    hasMissingDtmSystemTemplate ||
    !Array.isArray(raw.professionalAvailabilities) ||
    !Array.isArray(raw.scheduleBlocks) ||
    !Array.isArray(raw.waitlistEntries) ||
    !Array.isArray(raw.procedures) ||
    !Array.isArray(raw.treatmentPlans) ||
    !Array.isArray(raw.clinicalTemplates) ||
    !Array.isArray(raw.clinicalFormRecords) ||
    !Array.isArray(raw.patientClinicalAlerts) ||
    !Array.isArray(raw.clinicalDocuments) ||
    !Array.isArray(raw.clinicalAttachments) ||
    !Array.isArray(raw.odontogramRecords) ||
    !Array.isArray(raw.vitalSignsRecords) ||
    !Array.isArray(raw.financialAccounts) ||
    !Array.isArray(raw.financialCategories) ||
    !Array.isArray(raw.costCenters) ||
    !Array.isArray(raw.paymentMethods) ||
    !Array.isArray(raw.suppliers) ||
    !Array.isArray(raw.payableTitles) ||
    !Array.isArray(raw.accountTransfers) ||
    !Array.isArray(raw.financialReversals) ||
    !Array.isArray(raw.financialMovements) ||
    !Array.isArray(raw.budgets) ||
    !Array.isArray(raw.commissionRules) ||
    !Array.isArray(raw.commissionEntries) ||
    !Array.isArray(raw.professionalPayouts) ||
    !Array.isArray(raw.surgicalCases) ||
    !Array.isArray(raw.surgicalOperativeRecords) ||
    !Array.isArray(raw.surgicalMaterialItems) ||
    !Array.isArray(raw.postOpFollowUpPlans) ||
    !Array.isArray(raw.postOpEvolutions) ||
    !Array.isArray(raw.postOpComplications) ||
    !Array.isArray(raw.postOpContacts) ||
    !Array.isArray(raw.surgicalProtocolTemplates) ||
    !Array.isArray(raw.inventoryProducts) ||
    !Array.isArray(raw.inventoryLocations) ||
    !Array.isArray(raw.inventoryLots) ||
    !Array.isArray(raw.inventoryMovements) ||
    !Array.isArray(raw.purchaseOrders) ||
    !Array.isArray(raw.inventoryCounts) ||
    !Array.isArray(raw.crmAcquisitionChannels) ||
    !Array.isArray(raw.crmLeads) ||
    !Array.isArray(raw.crmPipelineStages) ||
    !Array.isArray(raw.crmOpportunities) ||
    !Array.isArray(raw.managerialGoals) ||
    !Array.isArray(raw.alertStates) ||
    !raw.executiveDashboardPrefs ||
    !Array.isArray(raw.organizationProfiles) ||
    !Array.isArray(raw.serviceLocations) ||
    !Array.isArray(raw.careRooms) ||
    !Array.isArray(raw.sharedResources) ||
    !Array.isArray(raw.employeeProfiles) ||
    !Array.isArray(raw.organizationTeams) ||
    !Array.isArray(raw.internalTasks) ||
    !Array.isArray(raw.signatureRequests) ||
    !Array.isArray(raw.documentShareRecords) ||
    !Array.isArray(raw.documentAuditEvents) ||
    !raw.documentControlSettings;

  if (!needsMigration) {
    return { ok: true, data: { store: raw as StorageSchemaV1, migrated: false } };
  }

  // HT-BUG-005: Verify backup write succeeds BEFORE modifying or overwriting stored data.
  const backupRes = safeWriteLocalStorage(MIGRATION_BACKUP_STORAGE_KEY, {
    backedUpAt: new Date().toISOString(),
    previousSchemaVersion: raw.schemaVersion,
    previousAppVersion: raw.appVersion ?? 'unknown',
    data: raw,
  });
  if (!backupRes.ok) {
    return {
      ok: false,
      error: `Migração abortada para proteger seus dados: não foi possível gravar a cópia de segurança prévia no armazenamento local. (${backupRes.error})`,
    };
  }

  const orgId = raw.selectedOrganizationId ?? raw.organizations?.[0]?.id ?? '';
  const clinicId = raw.selectedClinicId ?? raw.clinics?.[0]?.id ?? '';
  const nowIso = new Date().toISOString();

  const freshSystemTemplates = createInitialClinicalTemplates(orgId, clinicId, nowIso);
  let nextTemplates = Array.isArray(raw.clinicalTemplates)
    ? raw.clinicalTemplates
    : freshSystemTemplates;

  // When upgrading from < 1.9.0, enrich untouched default dental/medical/pediatric templates (v1)
  // while preserving their IDs and leaving any user-edited (version > 1) templates untouched.
  if (Array.isArray(raw.clinicalTemplates) && raw.schemaVersion < '1.9.0') {
    const codesToRefresh = new Set<string>();
    if (raw.schemaVersion < '1.7.0') {
      codesToRefresh.add('ANAM-ODONTO');
      codesToRefresh.add('ANAM-BMF');
      codesToRefresh.add('ANAM-IMPLANT');
    }
    codesToRefresh.add('ANAM-MEDICA');
    codesToRefresh.add('ANAM-PEDIATRIA');

    const freshByCode = new Map(freshSystemTemplates.map((t) => [t.code, t]));
    nextTemplates = raw.clinicalTemplates.map((existing) => {
      if (
        existing.isSystemDefault &&
        existing.version === 1 &&
        codesToRefresh.has(existing.code)
      ) {
        const replacement = freshByCode.get(existing.code);
        if (replacement) {
          return {
            ...replacement,
            id: existing.id,
            organizationId: existing.organizationId,
            clinicId: existing.clinicId,
            createdAt: existing.createdAt,
          };
        }
      }
      return existing;
    });
  }

  // HT-DEV-CZ-I005: non-destructively ensure newly introduced specialty default templates
  // (e.g. ANAM-DTM) are available in existing stores without altering or deleting any user data.
  if (Array.isArray(nextTemplates)) {
    const existingCodes = new Set(nextTemplates.map((t) => t.code.trim().toUpperCase()));
    const missingDefaults = freshSystemTemplates.filter(
      (tpl) => !existingCodes.has(tpl.code.trim().toUpperCase())
    );
    if (missingDefaults.length > 0) {
      nextTemplates = [...nextTemplates, ...missingDefaults];
    }
  }

  const todayIso = getTodayIsoDate(
    raw.clinics?.[0]?.timezone ?? DEFAULT_LOCALE_CONFIG.defaultTimezone
  );

  const financialFoundation = createFinancialFoundationSeed(orgId, clinicId, nowIso, todayIso);
  const rawAccounts = Array.isArray(raw.financialAccounts)
    ? raw.financialAccounts
    : financialFoundation.financialAccounts;
  const categories = Array.isArray(raw.financialCategories)
    ? raw.financialCategories
    : financialFoundation.financialCategories;
  const costCenters = Array.isArray(raw.costCenters)
    ? raw.costCenters
    : financialFoundation.costCenters;
  const paymentMethods = Array.isArray(raw.paymentMethods)
    ? raw.paymentMethods
    : financialFoundation.paymentMethods;
  const procedures = Array.isArray(raw.procedures)
    ? raw.procedures
    : createDefaultProcedures(orgId, clinicId, nowIso);

  const shouldSeedReceivables =
    !Array.isArray(raw.receivableTitles) ||
    (raw.schemaVersion < '2.1.0' && raw.receivableTitles.length === 0);

  const receivablesSeed = shouldSeedReceivables
    ? createReceivablesSeed({
        organizationId: orgId,
        clinicId,
        todayIso,
        nowIso,
        accounts: rawAccounts,
        categories,
        costCenters,
        paymentMethods,
        patients: raw.patients ?? [],
        professionals: raw.professionals ?? [],
        procedures,
      })
    : null;

  const shouldSeedPayables =
    !Array.isArray(raw.payableTitles) ||
    (raw.schemaVersion < '2.2.0' && raw.payableTitles.length === 0);

  const payablesSeed = shouldSeedPayables
    ? createPayablesSeed({
        organizationId: orgId,
        clinicId,
        todayIso,
        nowIso,
        accounts: rawAccounts,
        categories,
        costCenters,
        paymentMethods,
      })
    : null;

  const shouldSeedCashFlow =
    !Array.isArray(raw.accountTransfers) ||
    (raw.schemaVersion < '2.3.0' && raw.accountTransfers.length === 0);

  const cashFlowSeed = shouldSeedCashFlow
    ? createCashFlowSeed({
        organizationId: orgId,
        clinicId,
        todayIso,
        nowIso,
        accounts: rawAccounts,
      })
    : null;

  const shouldSeedBudgets =
    !Array.isArray(raw.budgets) ||
    (raw.schemaVersion < '2.4.0' && raw.budgets.length === 0);

  const budgetsSeed = shouldSeedBudgets
    ? createBudgetsSeed({
        organizationId: orgId,
        clinicId,
        todayIso,
        nowIso,
        patients: raw.patients ?? [],
        professionals: raw.professionals ?? [],
        procedures,
        treatmentPlans: raw.treatmentPlans ?? [],
        categories,
        costCenters,
        paymentMethods,
      })
    : null;

  const shouldSeedCommissions =
    !Array.isArray(raw.commissionRules) ||
    (raw.schemaVersion < '2.5.0' && raw.commissionRules.length === 0);

  const commissionsSeed = shouldSeedCommissions
    ? createCommissionsSeed({
        organizationId: orgId,
        clinicId,
        todayIso,
        nowIso,
        professionals: raw.professionals ?? [],
        procedures,
        patients: raw.patients ?? [],
        accounts: rawAccounts,
        paymentMethods,
        categories,
      })
    : null;

  const existingMovements = Array.isArray(raw.financialMovements) ? raw.financialMovements : [];
  const allMovements: FinancialMovement[] = [
    ...existingMovements,
    ...(receivablesSeed ? receivablesSeed.financialMovements : []),
    ...(payablesSeed ? payablesSeed.financialMovements : []),
    ...(cashFlowSeed ? cashFlowSeed.financialMovements : []),
    ...(commissionsSeed ? commissionsSeed.financialMovements : []),
  ];

  // HT-BUG-004: Backfill initialBalanceDate on legacy accounts without altering current balances
  const accounts = migrateAccountOpeningDates(rawAccounts, allMovements, todayIso);

  const baseReceivableTitles = receivablesSeed
    ? receivablesSeed.receivableTitles
    : (raw.receivableTitles ?? []);
  const baseReceivableInstallments = receivablesSeed
    ? receivablesSeed.receivableInstallments
    : (raw.receivableInstallments ?? []);

  const shouldSeedPricing =
    !Array.isArray(raw.careStructureProfiles) ||
    (raw.schemaVersion < '2.8.0' && raw.careStructureProfiles.length === 0);

  const pricingSeed = shouldSeedPricing
    ? createPricingSeedData({
        organizationId: orgId,
        clinicId,
        clinicName: raw.clinics?.[0]?.tradeName ?? raw.clinics?.[0]?.name ?? 'Clínica Demo',
        todayIso,
        nowIso,
        professionals: raw.professionals ?? [],
        procedures,
        costCenters,
        paymentMethods,
      })
    : null;

  const resolvedCareProfiles = pricingSeed
    ? pricingSeed.careStructureProfiles
    : (raw.careStructureProfiles ?? []);
  const resolvedBudgets = budgetsSeed ? budgetsSeed.budgets : (raw.budgets ?? []);
  const resolvedPayables = payablesSeed ? payablesSeed.payableTitles : (raw.payableTitles ?? []);

  const shouldSeedSurgery =
    !Array.isArray(raw.surgicalProtocolTemplates) ||
    (raw.schemaVersion < '2.9.0' &&
      (!Array.isArray(raw.surgicalCases) || raw.surgicalCases.length === 0));

  const surgerySeed = shouldSeedSurgery
    ? createSurgerySeedData({
        organizationId: orgId,
        clinicId,
        clinicName: raw.clinics?.[0]?.tradeName ?? raw.clinics?.[0]?.name ?? 'Clínica Demo',
        todayIso,
        nowIso,
        patients: raw.patients ?? [],
        professionals: raw.professionals ?? [],
        procedures,
        appointments: raw.appointments ?? [],
        treatmentPlans: raw.treatmentPlans ?? [],
        budgets: resolvedBudgets,
        careStructureProfiles: resolvedCareProfiles,
        clinicalDocuments: raw.clinicalDocuments ?? [],
        clinicalAttachments: raw.clinicalAttachments ?? [],
        payableTitles: resolvedPayables,
      })
    : null;

  const resolvedSuppliers = payablesSeed ? payablesSeed.suppliers : (raw.suppliers ?? []);
  const resolvedSurgicalCases =
    Array.isArray(raw.surgicalCases) && raw.surgicalCases.length > 0
      ? raw.surgicalCases
      : (surgerySeed?.surgicalCases ?? []);
  const resolvedSurgicalMaterials =
    Array.isArray(raw.surgicalMaterialItems) && raw.surgicalMaterialItems.length > 0
      ? raw.surgicalMaterialItems
      : (surgerySeed?.surgicalMaterialItems ?? []);
  const resolvedPricingMaterials = pricingSeed
    ? pricingSeed.pricingMaterials
    : (raw.pricingMaterials ?? []);

  const shouldSeedInventory =
    !Array.isArray(raw.inventoryProducts) ||
    (raw.schemaVersion !== '2.10.0' &&
      (!Array.isArray(raw.inventoryLocations) || raw.inventoryLocations.length === 0));

  const inventorySeed = shouldSeedInventory
    ? createInventorySeedData({
        organizationId: orgId,
        clinicId,
        clinicName: raw.clinics?.[0]?.tradeName ?? raw.clinics?.[0]?.name ?? 'Clínica Demo',
        todayIso,
        nowIso,
        professionals: raw.professionals ?? [],
        patients: raw.patients ?? [],
        suppliers: resolvedSuppliers,
        financialCategories: categories,
        careStructureProfiles: resolvedCareProfiles,
        pricingMaterials: resolvedPricingMaterials,
        procedures,
        surgicalCases: resolvedSurgicalCases,
        surgicalMaterialItems: resolvedSurgicalMaterials,
      })
    : null;

  const finalSuppliers = inventorySeed
    ? [
        ...resolvedSuppliers.map((s) => ({
          ...s,
          ...(inventorySeed.enrichedSupplierPatches[s.id] ?? {}),
        })),
        ...inventorySeed.additionalSuppliers,
      ]
    : resolvedSuppliers;

  const finalPayables = inventorySeed
    ? [...resolvedPayables, ...inventorySeed.additionalPayableTitles]
    : resolvedPayables;

  const shouldSeedCrm =
    !Array.isArray(raw.crmAcquisitionChannels) ||
    !Array.isArray(raw.crmPipelineStages) ||
    (raw.schemaVersion !== '2.11.0' && (!Array.isArray(raw.crmLeads) || raw.crmLeads.length === 0));

  const crmSeed = shouldSeedCrm
    ? createCrmSeedData({
        organizationId: orgId,
        clinicId,
        todayIso,
        nowIso,
        professionals: raw.professionals ?? [],
        patients: raw.patients ?? [],
        appointments: raw.appointments ?? [],
        budgets: resolvedBudgets,
        procedures,
        careStructureProfiles: resolvedCareProfiles,
        payableTitles: finalPayables,
      })
    : null;

  const shouldSeedAnalytics =
    !Array.isArray(raw.managerialGoals) ||
    !raw.executiveDashboardPrefs;

  const analyticsSeed = shouldSeedAnalytics
    ? createAnalyticsSeedData({
        organizationId: orgId,
        clinicId,
        todayIso,
        nowIso,
        professionals: raw.professionals ?? [],
        careStructureProfiles: resolvedCareProfiles,
      })
    : null;

  const shouldSeedOrganization =
    !Array.isArray(raw.organizationProfiles) ||
    raw.organizationProfiles.length === 0 ||
    !Array.isArray(raw.serviceLocations) ||
    raw.serviceLocations.length === 0;

  const organizationSeed = shouldSeedOrganization
    ? createOrganizationSeedData({
        organizationId: orgId,
        clinicId,
        clinicName: raw.clinics?.[0]?.tradeName ?? raw.clinics?.[0]?.name ?? 'Clínica Demo',
        todayIso,
        nowIso,
        professionals: raw.professionals ?? [],
        users: raw.users ?? [],
        appointments: raw.appointments ?? [],
        procedures,
        costCenters,
        careStructureProfiles: resolvedCareProfiles,
      })
    : null;

  const shouldSeedInsurance =
    !Array.isArray(raw.insuranceOperators) ||
    raw.insuranceOperators.length === 0 ||
    !raw.insuranceSettings;

  const insuranceSeed = shouldSeedInsurance
    ? createInsuranceSeedData({
        organizationId: orgId,
        clinicId,
        todayIso,
        nowIso,
        professionals: raw.professionals ?? [],
        patients: raw.patients ?? [],
        procedures,
        appointments: raw.appointments ?? [],
        serviceLocations:
          Array.isArray(raw.serviceLocations) && raw.serviceLocations.length > 0
            ? raw.serviceLocations
            : (organizationSeed?.serviceLocations ?? []),
      })
    : null;

  const migratedStore: StorageSchemaV1 = {
    ...(raw as StorageSchemaV1),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    professionalAvailabilities: Array.isArray(raw.professionalAvailabilities)
      ? raw.professionalAvailabilities
      : [],
    scheduleBlocks: Array.isArray(raw.scheduleBlocks) ? raw.scheduleBlocks : [],
    waitlistEntries: Array.isArray(raw.waitlistEntries) ? raw.waitlistEntries : [],
    procedures,
    treatmentPlans: Array.isArray(raw.treatmentPlans) ? raw.treatmentPlans : [],
    clinicalTemplates: nextTemplates,
    clinicalFormRecords: Array.isArray(raw.clinicalFormRecords) ? raw.clinicalFormRecords : [],
    patientClinicalAlerts: Array.isArray(raw.patientClinicalAlerts)
      ? raw.patientClinicalAlerts
      : [],
    clinicalDocuments: Array.isArray(raw.clinicalDocuments) ? raw.clinicalDocuments : [],
    clinicalAttachments: Array.isArray(raw.clinicalAttachments) ? raw.clinicalAttachments : [],
    odontogramRecords: Array.isArray(raw.odontogramRecords) ? raw.odontogramRecords : [],
    vitalSignsRecords: Array.isArray(raw.vitalSignsRecords) ? raw.vitalSignsRecords : [],
    financialAccounts: accounts,
    financialCategories: categories,
    costCenters,
    paymentMethods,
    receivableTitles: [
      ...baseReceivableTitles,
      ...(budgetsSeed ? budgetsSeed.linkedReceivableTitles : []),
    ],
    receivableInstallments: [
      ...baseReceivableInstallments,
      ...(budgetsSeed ? budgetsSeed.linkedReceivableInstallments : []),
    ],
    receiptRecords: receivablesSeed
      ? receivablesSeed.receiptRecords
      : (raw.receiptRecords ?? []),
    cardSettlements: receivablesSeed
      ? receivablesSeed.cardSettlements
      : (raw.cardSettlements ?? []),
    suppliers: finalSuppliers,
    payableTitles: finalPayables,
    paymentRecords: payablesSeed ? payablesSeed.paymentRecords : (raw.paymentRecords ?? []),
    recurringExpenseTemplates: payablesSeed
      ? payablesSeed.recurringExpenseTemplates
      : (raw.recurringExpenseTemplates ?? []),
    financialMovements: allMovements,
    accountTransfers: cashFlowSeed
      ? cashFlowSeed.accountTransfers
      : (raw.accountTransfers ?? []),
    financialReversals: Array.isArray(raw.financialReversals) ? raw.financialReversals : [],
    budgets: resolvedBudgets,
    commissionRules: commissionsSeed ? commissionsSeed.commissionRules : (raw.commissionRules ?? []),
    commissionEntries: commissionsSeed
      ? commissionsSeed.commissionEntries
      : (raw.commissionEntries ?? []),
    professionalPayouts: commissionsSeed
      ? commissionsSeed.professionalPayouts
      : (raw.professionalPayouts ?? []),
    careStructureProfiles: resolvedCareProfiles,
    pricingCostItems: pricingSeed
      ? pricingSeed.pricingCostItems
      : (raw.pricingCostItems ?? []),
    productiveCapacityConfigs: pricingSeed
      ? pricingSeed.productiveCapacityConfigs
      : (raw.productiveCapacityConfigs ?? []),
    pricingMaterials: resolvedPricingMaterials,
    procedureTechnicalSheets: pricingSeed
      ? pricingSeed.procedureTechnicalSheets
      : (raw.procedureTechnicalSheets ?? []),
    pricingSnapshots: pricingSeed
      ? pricingSeed.pricingSnapshots
      : (raw.pricingSnapshots ?? []),
    pricingSimulationScenarios: pricingSeed
      ? pricingSeed.pricingSimulationScenarios
      : (raw.pricingSimulationScenarios ?? []),
    pricingSettings:
      raw.pricingSettings ?? pricingSeed?.pricingSettings ?? createDefaultPricingSettings(nowIso),
    surgicalCases: resolvedSurgicalCases,
    surgicalOperativeRecords:
      Array.isArray(raw.surgicalOperativeRecords) && raw.surgicalOperativeRecords.length > 0
        ? raw.surgicalOperativeRecords
        : (surgerySeed?.surgicalOperativeRecords ?? []),
    surgicalMaterialItems: resolvedSurgicalMaterials,
    postOpFollowUpPlans:
      Array.isArray(raw.postOpFollowUpPlans) && raw.postOpFollowUpPlans.length > 0
        ? raw.postOpFollowUpPlans
        : (surgerySeed?.postOpFollowUpPlans ?? []),
    postOpEvolutions:
      Array.isArray(raw.postOpEvolutions) && raw.postOpEvolutions.length > 0
        ? raw.postOpEvolutions
        : (surgerySeed?.postOpEvolutions ?? []),
    postOpComplications:
      Array.isArray(raw.postOpComplications) && raw.postOpComplications.length > 0
        ? raw.postOpComplications
        : (surgerySeed?.postOpComplications ?? []),
    postOpContacts:
      Array.isArray(raw.postOpContacts) && raw.postOpContacts.length > 0
        ? raw.postOpContacts
        : (surgerySeed?.postOpContacts ?? []),
    surgicalProtocolTemplates:
      Array.isArray(raw.surgicalProtocolTemplates) && raw.surgicalProtocolTemplates.length > 0
        ? raw.surgicalProtocolTemplates
        : (surgerySeed?.surgicalProtocolTemplates ?? []),
    inventoryProducts:
      Array.isArray(raw.inventoryProducts) && raw.inventoryProducts.length > 0
        ? raw.inventoryProducts
        : (inventorySeed?.inventoryProducts ?? []),
    inventoryProductVariants:
      Array.isArray(raw.inventoryProductVariants) && raw.inventoryProductVariants.length > 0
        ? raw.inventoryProductVariants
        : (inventorySeed?.inventoryProductVariants ?? []),
    productSupplierLinks:
      Array.isArray(raw.productSupplierLinks) && raw.productSupplierLinks.length > 0
        ? raw.productSupplierLinks
        : (inventorySeed?.productSupplierLinks ?? []),
    inventoryLocations:
      Array.isArray(raw.inventoryLocations) && raw.inventoryLocations.length > 0
        ? raw.inventoryLocations
        : (inventorySeed?.inventoryLocations ?? []),
    inventoryLots:
      Array.isArray(raw.inventoryLots) && raw.inventoryLots.length > 0
        ? raw.inventoryLots
        : (inventorySeed?.inventoryLots ?? []),
    inventorySerialItems:
      Array.isArray(raw.inventorySerialItems) && raw.inventorySerialItems.length > 0
        ? raw.inventorySerialItems
        : (inventorySeed?.inventorySerialItems ?? []),
    inventoryMovements:
      Array.isArray(raw.inventoryMovements) && raw.inventoryMovements.length > 0
        ? raw.inventoryMovements
        : (inventorySeed?.inventoryMovements ?? []),
    inventoryReservations:
      Array.isArray(raw.inventoryReservations) && raw.inventoryReservations.length > 0
        ? raw.inventoryReservations
        : (inventorySeed?.inventoryReservations ?? []),
    inventoryConsumptionPendings: Array.isArray(raw.inventoryConsumptionPendings)
      ? raw.inventoryConsumptionPendings
      : (inventorySeed?.inventoryConsumptionPendings ?? []),
    purchaseRequisitions:
      Array.isArray(raw.purchaseRequisitions) && raw.purchaseRequisitions.length > 0
        ? raw.purchaseRequisitions
        : (inventorySeed?.purchaseRequisitions ?? []),
    purchaseQuotes:
      Array.isArray(raw.purchaseQuotes) && raw.purchaseQuotes.length > 0
        ? raw.purchaseQuotes
        : (inventorySeed?.purchaseQuotes ?? []),
    purchaseOrders:
      Array.isArray(raw.purchaseOrders) && raw.purchaseOrders.length > 0
        ? raw.purchaseOrders
        : (inventorySeed?.purchaseOrders ?? []),
    purchaseReceipts:
      Array.isArray(raw.purchaseReceipts) && raw.purchaseReceipts.length > 0
        ? raw.purchaseReceipts
        : (inventorySeed?.purchaseReceipts ?? []),
    inventoryCounts:
      Array.isArray(raw.inventoryCounts) && raw.inventoryCounts.length > 0
        ? raw.inventoryCounts
        : (inventorySeed?.inventoryCounts ?? []),
    inventorySettings:
      raw.inventorySettings ??
      inventorySeed?.inventorySettings ??
      createDefaultInventorySettings(orgId, nowIso),
    externalMaterialWithdrawals: Array.isArray(raw.externalMaterialWithdrawals)
      ? raw.externalMaterialWithdrawals
      : [],
    procedureExecutions: Array.isArray(raw.procedureExecutions)
      ? raw.procedureExecutions
      : [],
    crmAcquisitionChannels:
      Array.isArray(raw.crmAcquisitionChannels) && raw.crmAcquisitionChannels.length > 0
        ? raw.crmAcquisitionChannels
        : (crmSeed?.crmAcquisitionChannels ?? []),
    crmLeads:
      Array.isArray(raw.crmLeads) && raw.crmLeads.length > 0
        ? raw.crmLeads
        : (crmSeed?.crmLeads ?? []),
    crmPipelineStages:
      Array.isArray(raw.crmPipelineStages) && raw.crmPipelineStages.length > 0
        ? raw.crmPipelineStages
        : (crmSeed?.crmPipelineStages ?? []),
    crmOpportunities:
      Array.isArray(raw.crmOpportunities) && raw.crmOpportunities.length > 0
        ? raw.crmOpportunities
        : (crmSeed?.crmOpportunities ?? []),
    crmContactLogs:
      Array.isArray(raw.crmContactLogs) && raw.crmContactLogs.length > 0
        ? raw.crmContactLogs
        : (crmSeed?.crmContactLogs ?? []),
    crmTasks:
      Array.isArray(raw.crmTasks) && raw.crmTasks.length > 0
        ? raw.crmTasks
        : (crmSeed?.crmTasks ?? []),
    crmMessageTemplates:
      Array.isArray(raw.crmMessageTemplates) && raw.crmMessageTemplates.length > 0
        ? raw.crmMessageTemplates
        : (crmSeed?.crmMessageTemplates ?? []),
    crmCampaigns:
      Array.isArray(raw.crmCampaigns) && raw.crmCampaigns.length > 0
        ? raw.crmCampaigns
        : (crmSeed?.crmCampaigns ?? []),
    crmCampaignInvestments:
      Array.isArray(raw.crmCampaignInvestments) && raw.crmCampaignInvestments.length > 0
        ? raw.crmCampaignInvestments
        : (crmSeed?.crmCampaignInvestments ?? []),
    crmPatientContactPreferences:
      Array.isArray(raw.crmPatientContactPreferences) && raw.crmPatientContactPreferences.length > 0
        ? raw.crmPatientContactPreferences
        : (crmSeed?.crmPatientContactPreferences ?? []),
    crmSettings:
      raw.crmSettings ?? crmSeed?.crmSettings ?? createDefaultCrmSettings(orgId, nowIso),
    executiveDashboardPrefs:
      raw.executiveDashboardPrefs ??
      analyticsSeed?.executiveDashboardPrefs ??
      createDefaultExecutiveDashboardPreferences(nowIso),
    managerialGoals:
      Array.isArray(raw.managerialGoals)
        ? raw.managerialGoals
        : (analyticsSeed?.managerialGoals ?? []),
    alertStates: Array.isArray(raw.alertStates)
      ? raw.alertStates
      : (analyticsSeed?.alertStates ?? []),
    favoriteReportIds: Array.isArray(raw.favoriteReportIds)
      ? raw.favoriteReportIds
      : (analyticsSeed?.favoriteReportIds ?? createDefaultFavoriteReportIds()),
    organizationProfiles:
      Array.isArray(raw.organizationProfiles) && raw.organizationProfiles.length > 0
        ? raw.organizationProfiles
        : (organizationSeed?.organizationProfiles ?? []),
    departments:
      Array.isArray(raw.departments) && raw.departments.length > 0
        ? raw.departments
        : (organizationSeed?.departments ?? []),
    serviceLocations:
      Array.isArray(raw.serviceLocations) && raw.serviceLocations.length > 0
        ? raw.serviceLocations
        : (organizationSeed?.serviceLocations ?? []),
    careRooms:
      Array.isArray(raw.careRooms) && raw.careRooms.length > 0
        ? raw.careRooms
        : (organizationSeed?.careRooms ?? []),
    sharedResources:
      Array.isArray(raw.sharedResources) && raw.sharedResources.length > 0
        ? raw.sharedResources
        : (organizationSeed?.sharedResources ?? []),
    resourceReservations: Array.isArray(raw.resourceReservations)
      ? raw.resourceReservations
      : (organizationSeed?.resourceReservations ?? []),
    travelBufferRules:
      Array.isArray(raw.travelBufferRules) && raw.travelBufferRules.length > 0
        ? raw.travelBufferRules
        : (organizationSeed?.travelBufferRules ?? []),
    professionalScheduleVersions: Array.isArray(raw.professionalScheduleVersions)
      ? raw.professionalScheduleVersions
      : (organizationSeed?.professionalScheduleVersions ?? []),
    absenceRecords: Array.isArray(raw.absenceRecords)
      ? raw.absenceRecords
      : (organizationSeed?.absenceRecords ?? []),
    professionalExtendedProfiles:
      Array.isArray(raw.professionalExtendedProfiles) &&
      raw.professionalExtendedProfiles.length > 0
        ? raw.professionalExtendedProfiles
        : (organizationSeed?.professionalExtendedProfiles ?? []),
    professionalOrgLinks:
      Array.isArray(raw.professionalOrgLinks) && raw.professionalOrgLinks.length > 0
        ? raw.professionalOrgLinks
        : (organizationSeed?.professionalOrgLinks ?? []),
    employeeProfiles: Array.isArray(raw.employeeProfiles)
      ? raw.employeeProfiles
      : (organizationSeed?.employeeProfiles ?? []),
    organizationTeams: Array.isArray(raw.organizationTeams)
      ? raw.organizationTeams
      : (organizationSeed?.organizationTeams ?? []),
    accessInvitations: Array.isArray(raw.accessInvitations)
      ? raw.accessInvitations
      : (organizationSeed?.accessInvitations ?? []),
    remunerationConditions: Array.isArray(raw.remunerationConditions)
      ? raw.remunerationConditions
      : (organizationSeed?.remunerationConditions ?? []),
    locationRentalAgreements: Array.isArray(raw.locationRentalAgreements)
      ? raw.locationRentalAgreements
      : (organizationSeed?.locationRentalAgreements ?? []),
    feeCalculationRecords: Array.isArray(raw.feeCalculationRecords)
      ? raw.feeCalculationRecords
      : (organizationSeed?.feeCalculationRecords ?? []),
    internalTasks: Array.isArray(raw.internalTasks)
      ? raw.internalTasks
      : (organizationSeed?.internalTasks ?? []),
    recurringTaskTemplates: Array.isArray(raw.recurringTaskTemplates)
      ? raw.recurringTaskTemplates
      : (organizationSeed?.recurringTaskTemplates ?? []),
    internalAnnouncements: Array.isArray(raw.internalAnnouncements)
      ? raw.internalAnnouncements
      : (organizationSeed?.internalAnnouncements ?? []),
    userWorkspacePreferences: Array.isArray(raw.userWorkspacePreferences)
      ? raw.userWorkspacePreferences
      : (organizationSeed?.userWorkspacePreferences ?? []),
    insuranceOperators:
      Array.isArray(raw.insuranceOperators) && raw.insuranceOperators.length > 0
        ? raw.insuranceOperators
        : (insuranceSeed?.insuranceOperators ?? []),
    insurancePlans:
      Array.isArray(raw.insurancePlans) && raw.insurancePlans.length > 0
        ? raw.insurancePlans
        : (insuranceSeed?.insurancePlans ?? []),
    insuranceProviderContracts: Array.isArray(raw.insuranceProviderContracts)
      ? raw.insuranceProviderContracts
      : (insuranceSeed?.insuranceProviderContracts ?? []),
    terminologyEntries:
      Array.isArray(raw.terminologyEntries) && raw.terminologyEntries.length > 0
        ? raw.terminologyEntries
        : (insuranceSeed?.terminologyEntries ?? []),
    procedureTerminologyMappings: Array.isArray(raw.procedureTerminologyMappings)
      ? raw.procedureTerminologyMappings
      : (insuranceSeed?.procedureTerminologyMappings ?? []),
    contractualPriceEntries: Array.isArray(raw.contractualPriceEntries)
      ? raw.contractualPriceEntries
      : (insuranceSeed?.contractualPriceEntries ?? []),
    patientInsurances: Array.isArray(raw.patientInsurances)
      ? raw.patientInsurances
      : (insuranceSeed?.patientInsurances ?? []),
    eligibilityVerifications: Array.isArray(raw.eligibilityVerifications)
      ? raw.eligibilityVerifications
      : (insuranceSeed?.eligibilityVerifications ?? []),
    authorizationRequests: Array.isArray(raw.authorizationRequests)
      ? raw.authorizationRequests
      : (insuranceSeed?.authorizationRequests ?? []),
    insuranceGuides: Array.isArray(raw.insuranceGuides)
      ? raw.insuranceGuides
      : (insuranceSeed?.insuranceGuides ?? []),
    billingBatches: Array.isArray(raw.billingBatches)
      ? raw.billingBatches
      : (insuranceSeed?.billingBatches ?? []),
    glosaRecords: Array.isArray(raw.glosaRecords)
      ? raw.glosaRecords
      : (insuranceSeed?.glosaRecords ?? []),
    glosaAppeals: Array.isArray(raw.glosaAppeals)
      ? raw.glosaAppeals
      : (insuranceSeed?.glosaAppeals ?? []),
    insuranceReconciliations: Array.isArray(raw.insuranceReconciliations)
      ? raw.insuranceReconciliations
      : (insuranceSeed?.insuranceReconciliations ?? []),
    insuranceSettings:
      raw.insuranceSettings ??
      insuranceSeed?.insuranceSettings ??
      createDefaultInsuranceSettings(orgId, nowIso),
    documentTemplates:
      Array.isArray(raw.documentTemplates) && raw.documentTemplates.length > 0
        ? raw.documentTemplates
        : createDocumentTemplatesSeed({
            organizationId: orgId,
            clinicId,
            createdAt: nowIso,
          }),
    documentRevocations: Array.isArray(raw.documentRevocations)
      ? raw.documentRevocations
      : [],
    signatureRequests: Array.isArray(raw.signatureRequests)
      ? raw.signatureRequests
      : [],
    documentShareRecords: Array.isArray(raw.documentShareRecords)
      ? raw.documentShareRecords
      : [],
    documentAuditEvents: Array.isArray(raw.documentAuditEvents)
      ? raw.documentAuditEvents
      : [],
    documentControlSettings:
      raw.documentControlSettings ?? createDefaultDocumentControlSettings(nowIso),
  };

  return { ok: true, data: { store: migratedStore, migrated: true } };
}

export class LocalStorageClinicRepository implements ClinicStoreRepository {
  async initializeIfEmpty(): Promise<RepositoryResult<StorageSchemaV1>> {
    const readRes = safeReadLocalStorage<unknown>(APP_STORAGE_KEY);
    if (!readRes.ok) {
      return { ok: false, error: readRes.error };
    }

    if (readRes.data === null) {
      const seed = createDemoSeedData();
      const writeRes = safeWriteLocalStorage(APP_STORAGE_KEY, seed);
      if (!writeRes.ok) {
        return { ok: false, error: writeRes.error };
      }
      return { ok: true, data: seed };
    }

    if (!isCompatibleStoreStructure(readRes.data)) {
      return {
        ok: false,
        error:
          'Estrutura de armazenamento local incompatível com a versão atual do esquema. Utilize a restauração demonstrativa em Configurações ou limpe o armazenamento do navegador.',
      };
    }

    const migrationRes = migrateStoreIfNeeded(readRes.data);
    if (!migrationRes.ok || !migrationRes.data) {
      return {
        ok: false,
        error: migrationRes.error ?? 'Falha ao migrar o armazenamento demonstrativo.',
      };
    }

    const { store, migrated } = migrationRes.data;
    if (migrated) {
      const writeRes = safeWriteLocalStorage(APP_STORAGE_KEY, store);
      if (!writeRes.ok) {
        return { ok: false, error: writeRes.error };
      }
    }

    return { ok: true, data: store };
  }

  async getStore(): Promise<RepositoryResult<StorageSchemaV1>> {
    return this.initializeIfEmpty();
  }

  async saveStore(store: StorageSchemaV1): Promise<RepositoryResult<StorageSchemaV1>> {
    return safeWriteLocalStorage(APP_STORAGE_KEY, store);
  }

  async resetDemoStore(): Promise<RepositoryResult<StorageSchemaV1>> {
    const seed = createDemoSeedData();
    return safeWriteLocalStorage(APP_STORAGE_KEY, seed);
  }
}

export class LocalStorageSessionRepository implements SessionRepository {
  async getSession(): Promise<RepositoryResult<DemoSession | null>> {
    return safeReadLocalStorage<DemoSession | null>(SESSION_STORAGE_KEY);
  }

  async saveSession(session: DemoSession): Promise<RepositoryResult<DemoSession>> {
    return safeWriteLocalStorage(SESSION_STORAGE_KEY, session);
  }

  async clearSession(): Promise<RepositoryResult<void>> {
    return safeRemoveLocalStorage(SESSION_STORAGE_KEY);
  }
}

export const clinicStoreRepository: ClinicStoreRepository = new LocalStorageClinicRepository();
export const sessionRepository: SessionRepository = new LocalStorageSessionRepository();
