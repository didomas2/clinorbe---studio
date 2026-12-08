import {
  AppointmentInput,
  OverbookingConfirmationInput,
  validateAppointmentInput,
} from '@/src/domain/appointmentRules';
import {
  OutOfScheduleConfirmationInput,
  validateAvailabilityDays,
} from '@/src/domain/availabilityRules';
import {
  hasEffectiveScheduleChange,
  validateDragDropTargetContext,
} from '@/src/domain/appointmentDragDrop';
import { validateAndPlanAppointmentResourceSync } from '@/src/domain/organization/resourceAndScheduleRules';
import type { PermissionCode } from '@/shared/authContracts';
import {
  ClinicalNoteInput,
  MedicalHistoryInput,
  validateClinicalNoteInput,
  validateMedicalHistoryInput,
} from '@/src/domain/clinicalRecordRules';
import {
  canEditClinicalAlerts,
  diffMedicalHistorySnapshots,
  extractMedicalHistorySnapshot,
} from '@/src/domain/anamnesisAndAlertsRules';
import {
  findExistingEncounterDraftNote,
  resolveEncounterPermissions,
  validateCompleteEncounterTransition,
  validateStartEncounterTransition,
} from '@/src/domain/encounterWorkflowRules';
import { PatientInput, QuickPatientInput } from '@/src/domain/patientValidation';
import {
  FlexibleBlockExceptionInput,
  ScheduleBlockInput,
  validateScheduleBlockInput,
} from '@/src/domain/scheduleBlockRules';
import { ProcedureCatalogItemInput } from '@/src/domain/procedureRules';
import {
  WaitlistEntryInput,
  validateWaitlistEntryInput,
} from '@/src/domain/waitlistRules';
import {
  TreatmentPlanInput,
  findDuplicateTreatmentStages,
  validateTreatmentPlanInput,
} from '@/src/domain/treatmentPlanRules';
import {
  ClinicalFormRecordInput,
  ClinicalTemplateInput,
  isClinicalTemplateReferenced,
  normalizeFieldKey,
  validateClinicalFormRecordInput,
  validateClinicalTemplateInput,
} from '@/src/domain/clinicalTemplateRules';
import {
  OdontogramRecordInput,
  getDefaultCategoryForKind,
  validateOdontogramRecordInput,
  validateTeethAndSurfaces,
} from '@/src/domain/odontogramRules';
import { validateClinicalDateTime } from '@/src/domain/clinicalRecordRules';
import {
  CostCenterInput,
  FinancialAccountInput,
  FinancialCategoryInput,
  ManualBalanceAdjustmentInput,
  PaymentMethodInput,
  isCostCenterReferenced,
  isFinancialCategoryReferenced,
  validateCostCenterInput,
  validateFinancialAccountInput,
  validateFinancialCategoryInput,
  validateManualBalanceAdjustmentInput,
  validatePaymentMethodInput,
} from '@/src/domain/financialFoundationRules';
import {
  CreateReceivableInput,
  RegisterReceiptInput,
  SettleCardSettlementInput,
  buildInstallmentsForReceivable,
  computeCardReceiptAmounts,
  deriveInstallmentStatus,
  deriveReceivableTitleStatus,
  validateCreateReceivableInput,
  validateRegisterReceiptInput,
} from '@/src/domain/receivablesRules';
import {
  CreatePayableInput,
  RecurringExpenseTemplateInput,
  RegisterPaymentInput,
  SupplierInput,
  computePaymentTotalOutflowCents,
  derivePayableTitleStatus,
  previewRecurringOccurrences,
  validateCreatePayableInput,
  validateRecurringTemplateInput,
  validateRegisterPaymentInput,
  validateSupplierInput,
} from '@/src/domain/payablesRules';
import {
  AccountTransferInput,
  FinancialReversalInput,
  getReversibleAmountCents,
  validateAccountTransferInput,
  validateFinancialReversalInput,
} from '@/src/domain/cashFlowRules';
import {
  BudgetInput,
  BudgetItemInput,
  ConvertBudgetToReceivableInput,
  PatientFacingQuotationView,
  buildBudgetReceivableInput,
  buildPatientFacingQuotationView,
  buildQuotationItemsFromTreatmentPlan,
  computeBudgetTotals,
  computeConfigurableValidUntil,
  computePartialAcceptanceTotals,
  generateBudgetRevisionCode,
  generateNextBudgetCode,
  isBudgetEditable,
  mapNormalizedItemsToBudgetItems,
  validateBudgetInput,
  validateConvertBudgetInput,
} from '@/src/domain/budgetRules';
import {
  CommissionRuleInput,
  ManualCommissionEntryInput,
  ProfessionalPayoutInput,
  buildPendingCommissionCandidates,
  calculateCommissionCents,
  formatRuleDescriptionSnapshot,
  resolveCommissionRule,
  validateCommissionRuleInput,
  validateManualCommissionEntryInput,
  validateProfessionalPayoutInput,
} from '@/src/domain/commissionRules';
import { computeNetAmountCents } from '@/src/domain/financialMath';
import { isValidEntityId } from '@/src/domain/validation/centralValidationRules';
import { addDaysToIsoDate, getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';
import { VitalSignsInput, validateVitalSignsInput } from '@/src/domain/vitalSignsRules';
import { generateUuid } from '@/src/lib/uuid';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import {
  backupService,
  DemoBackupSummary,
  ExportDemoBackupOptions,
  ImportDemoBackupOptions,
  RollbackSafetyBackupOptions,
  SafetyBackupSummary,
} from '@/src/services/backupService';
import { patientService } from '@/src/services/patientService';
import {
  ClinicSettingsInput,
  ProfessionalSettingsInput,
  settingsService,
} from '@/src/services/settingsService';
import { TreatmentServiceWriteOptions, treatmentService } from '@/src/services/treatmentService';
import {
  AppointmentQueryParams,
  PatientQueryParams,
  VerticalSlicePaginatedResult,
  verticalSliceAdapter,
} from '@/src/services/verticalSliceAdapter';
import {
  AccountTransfer,
  Appointment,
  Budget,
  BudgetNegotiationEntry,
  BudgetStatus,
  CardSettlementRecord,
  Clinic,
  ClinicalAlertCategory,
  ClinicalAlertContradictionResolution,
  ClinicalAlertStatus,
  ClinicalAttachmentRecord,
  ClinicalDocumentRecord,
  ClinicalFormRecord,
  ClinicalNote,
  ClinicalTemplate,
  CommissionEntry,
  CommissionRule,
  CostCenter,
  DayAvailabilityConfig,
  DentitionMode,
  EntityId,
  FinancialAccount,
  FinancialCategory,
  FinancialMovement,
  FinancialReversal,
  MedicalHistory,
  MedicalHistoryVersionEntry,
  MoneyCents,
  OdontogramRecord,
  Patient,
  PatientClinicalAlertEntry,
  PatientClinicalAlertsRecord,
  PayableTitle,
  PaymentMethodConfig,
  PaymentRecord,
  PediatricInformantSnapshot,
  ProcedureCatalogItem,
  Professional,
  ProfessionalAvailability,
  ProfessionalPayout,
  ReceiptRecord,
  ReceivableTitle,
  RecurringExpenseTemplate,
  RepositoryResult,
  RescheduleHistoryEntry,
  RescheduleReason,
  ScheduleBlock,
  StorageSchemaV1,
  Supplier,
  ToothSurface,
  TreatmentPlan,
  TreatmentPlanStage,
  TreatmentPlanStatus,
  VitalSignsRecord,
  WaitlistEntry,
  WeekdayKey,
} from '@/src/types/models';

export type {
  DemoBackupSummary,
  SafetyBackupSummary,
  ClinicSettingsInput,
  ProfessionalSettingsInput,
};

export interface DragDropRescheduleInput {
  appointmentId: EntityId;
  newDate: string;
  newStartTime: string;
  newEndTime: string;
  newProfessionalId: EntityId;
  reason?: RescheduleReason;
  professionalChangeConfirmed?: boolean;
  changedByUserId: EntityId;
  changedByProfessionalId?: EntityId;
  changedByName?: string;
  overbookingConfirmation?: OverbookingConfirmationInput;
  outOfScheduleConfirmation?: OutOfScheduleConfirmationInput;
  flexibleBlockExceptionConfirmation?: FlexibleBlockExceptionInput;
}

/**
 * HT-BUG-006 / HT-DEV-CZ-I001: Validates active organization/clinic scope,
 * identifier syntax, entity existence, tenant/clinic ownership, and compatible
 * patient/appointment relationships for clinical writes.
 */
function validateActiveClinicalScope(store: StorageSchemaV1): string | null {
  const orgId = store.selectedOrganizationId;
  const clinicId = store.selectedClinicId;

  if (!isValidEntityId(orgId) || !isValidEntityId(clinicId)) {
    return 'Contexto ativo de organização ou clínica inválido.';
  }
  const activeOrg = store.organizations.find((o) => o.id === orgId);
  if (!activeOrg) {
    return 'Organização ativa não encontrada no contexto autorizado.';
  }
  const activeClinic = store.clinics.find(
    (c) => c.id === clinicId && c.organizationId === activeOrg.id
  );
  if (!activeClinic) {
    return 'Clínica ativa não encontrada ou incompatível com a organização selecionada.';
  }
  return null;
}

function validateClinicalEntityLinks(
  store: StorageSchemaV1,
  links: {
    patientId: EntityId;
    professionalId?: EntityId;
    requireProfessional?: boolean;
    appointmentId?: EntityId;
  }
): string | null {
  const scopeError = validateActiveClinicalScope(store);
  if (scopeError) {
    return scopeError;
  }

  const orgId = store.selectedOrganizationId;
  const clinicId = store.selectedClinicId;

  if (!isValidEntityId(links.patientId)) {
    return 'Identificador de paciente inválido.';
  }

  const patient = store.patients.find((p) => p.id === links.patientId);
  if (!patient) {
    return 'Paciente não encontrado.';
  }
  if (patient.organizationId !== orgId || patient.clinicId !== clinicId) {
    return 'O paciente selecionado não pertence à organização/clínica ativa.';
  }

  if (links.requireProfessional && (links.professionalId === undefined || links.professionalId === '')) {
    return 'Profissional responsável é obrigatório.';
  }

  if (links.professionalId !== undefined) {
    if (!isValidEntityId(links.professionalId)) {
      return 'Identificador de profissional responsável inválido.';
    }
    const professional = store.professionals.find((p) => p.id === links.professionalId);
    if (!professional) {
      return 'Profissional responsável não encontrado.';
    }
    if (professional.organizationId !== orgId || professional.clinicId !== clinicId) {
      return 'O profissional selecionado não pertence à organização/clínica ativa.';
    }
  }

  if (links.appointmentId !== undefined && links.appointmentId !== '') {
    if (!isValidEntityId(links.appointmentId)) {
      return 'Identificador de atendimento vinculado inválido.';
    }
    const appointment = store.appointments.find((a) => a.id === links.appointmentId);
    if (!appointment) {
      return 'Atendimento vinculado não encontrado.';
    }
    if (appointment.organizationId !== orgId || appointment.clinicId !== clinicId) {
      return 'O atendimento vinculado não pertence à organização/clínica ativa.';
    }
    if (appointment.patientId !== patient.id) {
      return 'O atendimento vinculado pertence a outro paciente e não pode ser associado a este prontuário.';
    }
  }

  return null;
}

function validateClinicalNoteAmendmentParent(
  store: StorageSchemaV1,
  parentNoteId: EntityId,
  expectedPatientId: EntityId,
  editingNoteId?: EntityId
): string | null {
  if (!isValidEntityId(parentNoteId)) {
    return 'Identificador do registro original para retificação inválido.';
  }
  if (editingNoteId && parentNoteId === editingNoteId) {
    return 'Uma evolução clínica não pode referenciar a si mesma como retificação.';
  }
  const parentNote = store.clinicalNotes.find((n) => n.id === parentNoteId);
  if (!parentNote) {
    return 'Registro original para retificação não encontrado.';
  }
  if (
    parentNote.organizationId !== store.selectedOrganizationId ||
    parentNote.clinicId !== store.selectedClinicId
  ) {
    return 'O registro original para retificação não pertence à organização/clínica ativa.';
  }
  if (parentNote.patientId !== expectedPatientId) {
    return 'A retificação não pode referenciar uma evolução clínica de outro paciente.';
  }
  if (parentNote.status !== 'finalized') {
    return 'Somente evoluções clínicas finalizadas podem receber retificação vinculada.';
  }
  return null;
}

function buildSnapshot(store: StorageSchemaV1): ClinicDataSnapshot {
  const organization =
    store.organizations.find((o) => o.id === store.selectedOrganizationId) ??
    store.organizations[0];
  const clinic =
    store.clinics.find(
      (c) => c.id === store.selectedClinicId && c.organizationId === organization.id
    ) ?? store.clinics[0];

  const orgId = organization.id;
  const clinicId = clinic.id;

  return {
    organization,
    clinic,
    selectedOrganizationId: orgId,
    selectedClinicId: clinicId,
    professionals: store.professionals.filter(
      (p) => p.organizationId === orgId && p.clinicId === clinicId
    ),
    patients: store.patients.filter(
      (p) => p.organizationId === orgId && p.clinicId === clinicId
    ),
    appointments: store.appointments.filter(
      (a) => a.organizationId === orgId && a.clinicId === clinicId
    ),
    medicalHistories: store.medicalHistories.filter(
      (m) => m.organizationId === orgId && m.clinicId === clinicId
    ),
    clinicalNotes: store.clinicalNotes.filter(
      (n) => n.organizationId === orgId && n.clinicId === clinicId
    ),
    professionalAvailabilities: (store.professionalAvailabilities ?? []).filter(
      (a) => a.organizationId === orgId && a.clinicId === clinicId
    ),
    scheduleBlocks: (store.scheduleBlocks ?? []).filter(
      (b) => b.organizationId === orgId && b.clinicId === clinicId
    ),
    waitlistEntries: (store.waitlistEntries ?? []).filter(
      (w) => w.organizationId === orgId && w.clinicId === clinicId
    ),
    procedures: (store.procedures ?? []).filter(
      (p) => p.organizationId === orgId && p.clinicId === clinicId
    ),
    treatmentPlans: (store.treatmentPlans ?? []).filter(
      (tp) => tp.organizationId === orgId && tp.clinicId === clinicId
    ),
    clinicalTemplates: (store.clinicalTemplates ?? []).filter(
      (tpl) => tpl.organizationId === orgId && tpl.clinicId === clinicId
    ),
    clinicalFormRecords: (store.clinicalFormRecords ?? []).filter(
      (rec) => rec.organizationId === orgId && rec.clinicId === clinicId
    ),
    patientClinicalAlerts: (store.patientClinicalAlerts ?? []).filter(
      (al) => al.organizationId === orgId && al.clinicId === clinicId
    ),
    clinicalDocuments: (store.clinicalDocuments ?? []).filter(
      (doc) => doc.organizationId === orgId && doc.clinicId === clinicId
    ),
    clinicalAttachments: (store.clinicalAttachments ?? []).filter(
      (att) => att.organizationId === orgId && att.clinicId === clinicId
    ),
    odontogramRecords: (store.odontogramRecords ?? []).filter(
      (odo) => odo.organizationId === orgId && odo.clinicId === clinicId
    ),
    vitalSignsRecords: (store.vitalSignsRecords ?? []).filter(
      (vs) => vs.organizationId === orgId && vs.clinicId === clinicId
    ),
    financialAccounts: (store.financialAccounts ?? []).filter(
      (a) => a.organizationId === orgId && a.clinicId === clinicId
    ),
    financialCategories: (store.financialCategories ?? []).filter(
      (c) => c.organizationId === orgId && c.clinicId === clinicId
    ),
    costCenters: (store.costCenters ?? []).filter(
      (cc) => cc.organizationId === orgId && cc.clinicId === clinicId
    ),
    paymentMethods: (store.paymentMethods ?? []).filter(
      (pm) => pm.organizationId === orgId && pm.clinicId === clinicId
    ),
    receivableTitles: (store.receivableTitles ?? []).filter(
      (rt) => rt.organizationId === orgId && rt.clinicId === clinicId
    ),
    receivableInstallments: (store.receivableTitles ?? [])
      .filter((rt) => rt.organizationId === orgId && rt.clinicId === clinicId)
      .flatMap((rt) => rt.installments),
    receiptRecords: (store.receiptRecords ?? []).filter(
      (rr) => rr.organizationId === orgId && rr.clinicId === clinicId
    ),
    cardSettlements: (store.cardSettlements ?? []).filter(
      (cs) => cs.organizationId === orgId && cs.clinicId === clinicId
    ),
    suppliers: (store.suppliers ?? []).filter(
      (s) => s.organizationId === orgId && s.clinicId === clinicId
    ),
    payableTitles: (store.payableTitles ?? []).filter(
      (pt) => pt.organizationId === orgId && pt.clinicId === clinicId
    ),
    paymentRecords: (store.paymentRecords ?? []).filter(
      (pr) => pr.organizationId === orgId && pr.clinicId === clinicId
    ),
    recurringExpenseTemplates: (store.recurringExpenseTemplates ?? []).filter(
      (ret) => ret.organizationId === orgId && ret.clinicId === clinicId
    ),
    financialMovements: (store.financialMovements ?? []).filter(
      (fm) => fm.organizationId === orgId && fm.clinicId === clinicId
    ),
    accountTransfers: (store.accountTransfers ?? []).filter(
      (at) => at.organizationId === orgId && at.clinicId === clinicId
    ),
    financialReversals: (store.financialReversals ?? []).filter(
      (fr) => fr.organizationId === orgId && fr.clinicId === clinicId
    ),
    budgets: (store.budgets ?? []).filter(
      (b) => b.organizationId === orgId && b.clinicId === clinicId
    ),
    commissionRules: (store.commissionRules ?? []).filter(
      (cr) => cr.organizationId === orgId && cr.clinicId === clinicId
    ),
    commissionEntries: (store.commissionEntries ?? []).filter(
      (ce) => ce.organizationId === orgId && ce.clinicId === clinicId
    ),
    professionalPayouts: (store.professionalPayouts ?? []).filter(
      (pp) => pp.organizationId === orgId && pp.clinicId === clinicId
    ),
    careStructureProfiles: (store.careStructureProfiles ?? []).filter(
      (cp) => cp.organizationId === orgId
    ),
    pricingCostItems: (store.pricingCostItems ?? []).filter(
      (ci) => ci.organizationId === orgId
    ),
    productiveCapacityConfigs: (store.productiveCapacityConfigs ?? []).filter(
      (cc) => cc.organizationId === orgId
    ),
    pricingMaterials: (store.pricingMaterials ?? []).filter(
      (pm) => pm.organizationId === orgId
    ),
    procedureTechnicalSheets: (store.procedureTechnicalSheets ?? []).filter(
      (ts) => ts.organizationId === orgId
    ),
    pricingSnapshots: (store.pricingSnapshots ?? []).filter(
      (ps) => ps.organizationId === orgId
    ),
    pricingSimulationScenarios: (store.pricingSimulationScenarios ?? []).filter(
      (sc) => sc.organizationId === orgId
    ),
    pricingSettings: store.pricingSettings,
    surgicalCases: (store.surgicalCases ?? []).filter((sc) => sc.organizationId === orgId),
    surgicalOperativeRecords: (store.surgicalOperativeRecords ?? []).filter(
      (rec) => rec.organizationId === orgId
    ),
    surgicalMaterialItems: (store.surgicalMaterialItems ?? []).filter(
      (mat) => mat.organizationId === orgId
    ),
    postOpFollowUpPlans: (store.postOpFollowUpPlans ?? []).filter(
      (plan) => plan.organizationId === orgId
    ),
    postOpEvolutions: (store.postOpEvolutions ?? []).filter((ev) => ev.organizationId === orgId),
    postOpComplications: (store.postOpComplications ?? []).filter(
      (comp) => comp.organizationId === orgId
    ),
    postOpContacts: (store.postOpContacts ?? []).filter((ct) => ct.organizationId === orgId),
    surgicalProtocolTemplates: (store.surgicalProtocolTemplates ?? []).filter(
      (tpl) => tpl.organizationId === orgId
    ),
    inventoryProducts: (store.inventoryProducts ?? []).filter((p) => p.organizationId === orgId),
    inventoryProductVariants: (store.inventoryProductVariants ?? []).filter(
      (v) => v.organizationId === orgId
    ),
    productSupplierLinks: (store.productSupplierLinks ?? []).filter(
      (l) => l.organizationId === orgId
    ),
    inventoryLocations: (store.inventoryLocations ?? []).filter((l) => l.organizationId === orgId),
    inventoryLots: (store.inventoryLots ?? []).filter((l) => l.organizationId === orgId),
    inventorySerialItems: (store.inventorySerialItems ?? []).filter(
      (s) => s.organizationId === orgId
    ),
    inventoryMovements: (store.inventoryMovements ?? []).filter((m) => m.organizationId === orgId),
    inventoryReservations: (store.inventoryReservations ?? []).filter(
      (r) => r.organizationId === orgId
    ),
    inventoryConsumptionPendings: (store.inventoryConsumptionPendings ?? []).filter(
      (p) => p.organizationId === orgId
    ),
    purchaseRequisitions: (store.purchaseRequisitions ?? []).filter(
      (r) => r.organizationId === orgId
    ),
    purchaseQuotes: (store.purchaseQuotes ?? []).filter((q) => q.organizationId === orgId),
    purchaseOrders: (store.purchaseOrders ?? []).filter((po) => po.organizationId === orgId),
    purchaseReceipts: (store.purchaseReceipts ?? []).filter((rec) => rec.organizationId === orgId),
    inventoryCounts: (store.inventoryCounts ?? []).filter((c) => c.organizationId === orgId),
    inventorySettings: store.inventorySettings,
    externalMaterialWithdrawals: (store.externalMaterialWithdrawals ?? []).filter(
      (w) => w.organizationId === orgId
    ),
    procedureExecutions: (store.procedureExecutions ?? []).filter(
      (e) => e.organizationId === orgId
    ),
    crmAcquisitionChannels: (store.crmAcquisitionChannels ?? []).filter(
      (c) => c.organizationId === orgId
    ),
    crmLeads: (store.crmLeads ?? []).filter((l) => l.organizationId === orgId),
    crmPipelineStages: (store.crmPipelineStages ?? []).filter((s) => s.organizationId === orgId),
    crmOpportunities: (store.crmOpportunities ?? []).filter((o) => o.organizationId === orgId),
    crmContactLogs: (store.crmContactLogs ?? []).filter((l) => l.organizationId === orgId),
    crmTasks: (store.crmTasks ?? []).filter((t) => t.organizationId === orgId),
    crmMessageTemplates: (store.crmMessageTemplates ?? []).filter(
      (t) => t.organizationId === orgId
    ),
    crmCampaigns: (store.crmCampaigns ?? []).filter((c) => c.organizationId === orgId),
    crmCampaignInvestments: (store.crmCampaignInvestments ?? []).filter(
      (i) => i.organizationId === orgId
    ),
    crmPatientContactPreferences: (store.crmPatientContactPreferences ?? []).filter(
      (p) => p.organizationId === orgId
    ),
    crmSettings: store.crmSettings,
    executiveDashboardPrefs: store.executiveDashboardPrefs,
    managerialGoals: (store.managerialGoals ?? []).filter((g) => g.organizationId === orgId),
    alertStates: store.alertStates ?? [],
    favoriteReportIds: store.favoriteReportIds ?? [],
    organizationProfiles: (store.organizationProfiles ?? []).filter(
      (o) => o.organizationId === orgId
    ),
    departments: (store.departments ?? []).filter((d) => d.organizationId === orgId),
    serviceLocations: (store.serviceLocations ?? []).filter((l) => l.organizationId === orgId),
    careRooms: (store.careRooms ?? []).filter((r) => r.organizationId === orgId),
    sharedResources: (store.sharedResources ?? []).filter((r) => r.organizationId === orgId),
    resourceReservations: (store.resourceReservations ?? []).filter(
      (r) => r.organizationId === orgId
    ),
    travelBufferRules: (store.travelBufferRules ?? []).filter((t) => t.organizationId === orgId),
    professionalScheduleVersions: (store.professionalScheduleVersions ?? []).filter(
      (s) => s.organizationId === orgId
    ),
    absenceRecords: (store.absenceRecords ?? []).filter((a) => a.organizationId === orgId),
    professionalExtendedProfiles: (store.professionalExtendedProfiles ?? []).filter(
      (p) => p.organizationId === orgId
    ),
    professionalOrgLinks: (store.professionalOrgLinks ?? []).filter(
      (l) => l.organizationId === orgId
    ),
    employeeProfiles: (store.employeeProfiles ?? []).filter((e) => e.organizationId === orgId),
    organizationTeams: (store.organizationTeams ?? []).filter((t) => t.organizationId === orgId),
    accessInvitations: (store.accessInvitations ?? []).filter((i) => i.organizationId === orgId),
    remunerationConditions: (store.remunerationConditions ?? []).filter(
      (c) => c.organizationId === orgId
    ),
    locationRentalAgreements: (store.locationRentalAgreements ?? []).filter(
      (a) => a.organizationId === orgId
    ),
    feeCalculationRecords: (store.feeCalculationRecords ?? []).filter(
      (f) => f.organizationId === orgId
    ),
    internalTasks: (store.internalTasks ?? []).filter((t) => t.organizationId === orgId),
    recurringTaskTemplates: (store.recurringTaskTemplates ?? []).filter(
      (t) => t.organizationId === orgId
    ),
    internalAnnouncements: (store.internalAnnouncements ?? []).filter(
      (a) => a.organizationId === orgId
    ),
    userWorkspacePreferences: (store.userWorkspacePreferences ?? []).filter(
      (p) => p.organizationId === orgId
    ),
    insuranceOperators: (store.insuranceOperators ?? []).filter(
      (o) => o.organizationId === orgId
    ),
    insurancePlans: (store.insurancePlans ?? []).filter((p) => p.organizationId === orgId),
    insuranceProviderContracts: (store.insuranceProviderContracts ?? []).filter(
      (c) => c.organizationId === orgId
    ),
    terminologyEntries: (store.terminologyEntries ?? []).filter(
      (t) => t.organizationId === orgId
    ),
    procedureTerminologyMappings: (store.procedureTerminologyMappings ?? []).filter(
      (m) => m.organizationId === orgId
    ),
    contractualPriceEntries: (store.contractualPriceEntries ?? []).filter(
      (p) => p.organizationId === orgId
    ),
    patientInsurances: (store.patientInsurances ?? []).filter((i) => i.organizationId === orgId),
    eligibilityVerifications: (store.eligibilityVerifications ?? []).filter(
      (e) => e.organizationId === orgId
    ),
    authorizationRequests: (store.authorizationRequests ?? []).filter(
      (a) => a.organizationId === orgId
    ),
    insuranceGuides: (store.insuranceGuides ?? []).filter((g) => g.organizationId === orgId),
    billingBatches: (store.billingBatches ?? []).filter((b) => b.organizationId === orgId),
    glosaRecords: (store.glosaRecords ?? []).filter((g) => g.organizationId === orgId),
    glosaAppeals: (store.glosaAppeals ?? []).filter((a) => a.organizationId === orgId),
    insuranceReconciliations: (store.insuranceReconciliations ?? []).filter(
      (r) => r.organizationId === orgId
    ),
    insuranceSettings:
      store.insuranceSettings && store.insuranceSettings.organizationId === orgId
        ? store.insuranceSettings
        : undefined,
    documentTemplates: (store.documentTemplates ?? []).filter(
      (t) => t.organizationId === orgId && t.clinicId === clinicId
    ),
    documentRevocations: (store.documentRevocations ?? []).filter(
      (r) => r.organizationId === orgId && r.clinicId === clinicId
    ),
    signatureRequests: (store.signatureRequests ?? []).filter(
      (s) => s.organizationId === orgId && s.clinicId === clinicId
    ),
    documentShareRecords: (store.documentShareRecords ?? []).filter(
      (s) => s.organizationId === orgId && s.clinicId === clinicId
    ),
    documentAuditEvents: (store.documentAuditEvents ?? []).filter(
      (e) => e.organizationId === orgId && e.clinicId === clinicId
    ),
    documentControlSettings: store.documentControlSettings,
  };
}

export const clinicService = {
  async loadSnapshot(): Promise<RepositoryResult<ClinicDataSnapshot>> {
    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.loadBackendSnapshot();
    }
    const res = await clinicStoreRepository.initializeIfEmpty();
    if (!res.ok || !res.data) {
      return { ok: false, error: res.error ?? 'Erro ao carregar dados da clínica.' };
    }
    return { ok: true, data: buildSnapshot(res.data) };
  },

  async resetDemoData(): Promise<RepositoryResult<ClinicDataSnapshot>> {
    if (verticalSliceAdapter.isBackendActive()) {
      return {
        ok: false,
        error:
          'Restauração de dados demonstrativos locais não está disponível no modo backend.',
      };
    }
    const res = await clinicStoreRepository.resetDemoStore();
    if (!res.ok || !res.data) {
      return { ok: false, error: res.error ?? 'Erro ao restaurar dados demonstrativos.' };
    }
    return { ok: true, data: buildSnapshot(res.data) };
  },

  async queryPatients(
    params?: PatientQueryParams
  ): Promise<RepositoryResult<VerticalSlicePaginatedResult<Patient>>> {
    return patientService.queryPatients(params);
  },

  async getPatientById(patientId: EntityId): Promise<RepositoryResult<Patient>> {
    return patientService.getPatientById(patientId);
  },

  async createQuickPatient(input: QuickPatientInput): Promise<RepositoryResult<Patient>> {
    return patientService.createQuickPatient(input);
  },

  async createPatient(input: PatientInput): Promise<RepositoryResult<Patient>> {
    return patientService.createPatient(input);
  },

  async updatePatient(
    patientId: EntityId,
    input: PatientInput,
    expectedRowVersion?: number
  ): Promise<RepositoryResult<Patient>> {
    return patientService.updatePatient(patientId, input, expectedRowVersion);
  },

  async togglePatientStatus(
    patientId: EntityId,
    nextStatus: 'active' | 'inactive',
    expectedRowVersion?: number
  ): Promise<RepositoryResult<Patient>> {
    return patientService.togglePatientStatus(patientId, nextStatus, expectedRowVersion);
  },

  async queryAppointments(
    params: AppointmentQueryParams = {}
  ): Promise<RepositoryResult<VerticalSlicePaginatedResult<Appointment>>> {
    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.queryAppointments(params);
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.max(1, Math.min(100, params.pageSize ?? 100));
    const filtered = store.appointments.filter((a) => {
      if (
        a.organizationId !== store.selectedOrganizationId ||
        a.clinicId !== store.selectedClinicId
      ) {
        return false;
      }
      if (params.professionalId && params.professionalId !== 'all' && a.professionalId !== params.professionalId) {
        return false;
      }
      if (params.patientId && a.patientId !== params.patientId) return false;
      if (params.status && params.status !== 'all' && a.status !== params.status) return false;
      if (params.dateFrom && a.date < params.dateFrom) return false;
      if (params.dateTo && a.date > params.dateTo) return false;
      return true;
    });
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    return {
      ok: true,
      data: {
        items: filtered.slice(start, start + pageSize),
        page: safePage,
        pageSize,
        total,
        totalPages,
        source: 'demo_local',
      },
    };
  },

  async createAppointment(input: AppointmentInput): Promise<RepositoryResult<Appointment>> {
    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.createAppointment(input);
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const activeClinic =
      store.clinics.find(
        (c) => c.id === store.selectedClinicId && c.organizationId === store.selectedOrganizationId
      ) ?? store.clinics[0];

    const {
      errors,
      conflictDetail,
      conflictDetails,
      patientConflictDetails,
      resolvedOverbooking,
      outOfScheduleDetail,
      resolvedOutOfSchedule,
      scheduleBlockConflicts,
      hasRestrictiveBlockConflict,
      resolvedFlexibleBlockException,
      resolvedModality,
      resolvedTeleconsultation,
    } = validateAppointmentInput(input, store.appointments, undefined, {
      organizationId: store.selectedOrganizationId,
      timezone: activeClinic?.timezone,
      patients: store.patients,
      professionals: store.professionals,
      availabilities: store.professionalAvailabilities ?? [],
      scheduleBlocks: store.scheduleBlocks ?? [],
    });
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return {
        ok: false,
        error: firstError,
        conflictDetail,
        conflictDetails,
        patientConflictDetails,
        outOfScheduleDetail,
        scheduleBlockConflicts,
        hasRestrictiveBlockConflict,
      };
    }

    const selectedProc = input.procedureId
      ? (store.procedures ?? []).find((p) => p.id === input.procedureId)
      : undefined;

    const now = new Date().toISOString();
    const newAppointmentId = generateUuid();
    const resourceSync = validateAndPlanAppointmentResourceSync({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      appointmentId: newAppointmentId,
      professionalId: input.professionalId,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      status: input.status,
      serviceLocationId: input.serviceLocationId,
      roomId: input.roomId,
      reservedResourceIds: input.reservedResourceIds,
      teamId: input.teamId,
      nowIso: now,
      generateId: generateUuid,
      appointments: store.appointments,
      locations: store.serviceLocations ?? [],
      rooms: store.careRooms ?? [],
      resources: store.sharedResources ?? [],
      existingReservations: store.resourceReservations ?? [],
      travelRules: store.travelBufferRules ?? [],
    });
    if (!resourceSync.ok) {
      return { ok: false, error: resourceSync.error };
    }

    const newAppointment: Appointment = {
      id: newAppointmentId,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId,
      professionalId: input.professionalId,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      type: input.type,
      status: input.status,
      notes: (input.notes ?? '').trim(),
      procedureId: selectedProc?.id,
      procedureNameSnapshot: selectedProc?.name,
      plannedDurationMinutesSnapshot: selectedProc?.defaultDurationMinutes,
      waitlistEntryId: input.waitlistEntryId,
      treatmentPlanId: input.treatmentPlanId || undefined,
      treatmentStageId: input.treatmentStageId || undefined,
      serviceLocationId: input.serviceLocationId || undefined,
      roomId: input.roomId || undefined,
      reservedResourceIds: input.reservedResourceIds?.length ? [...input.reservedResourceIds] : undefined,
      teamId: input.teamId || undefined,
      billingType: input.billingType ?? 'particular',
      patientInsuranceId: input.patientInsuranceId || undefined,
      authorizationRequestId: input.authorizationRequestId || undefined,
      overbooking: resolvedOverbooking,
      outOfSchedule: resolvedOutOfSchedule,
      flexibleBlockException: resolvedFlexibleBlockException,
      modality: resolvedModality,
      teleconsultation: resolvedTeleconsultation,
      createdAt: now,
      updatedAt: now,
    };

    const nextWaitlist = input.waitlistEntryId
      ? (store.waitlistEntries ?? []).map((w) =>
          w.id === input.waitlistEntryId
            ? {
                ...w,
                status: 'agendado' as const,
                linkedAppointmentId: newAppointment.id,
                updatedAt: now,
              }
            : w
        )
      : store.waitlistEntries ?? [];

    const nextTreatmentPlans =
      input.treatmentPlanId && input.treatmentStageId
        ? (store.treatmentPlans ?? []).map((plan) => {
            if (plan.id !== input.treatmentPlanId) return plan;
            return {
              ...plan,
              stages: plan.stages.map((st) =>
                st.id === input.treatmentStageId
                  ? {
                      ...st,
                      linkedAppointmentId: newAppointment.id,
                      // Only advance 'planejada' -> 'agendada'; never override 'realizada'
                      status: st.status === 'planejada' ? ('agendada' as const) : st.status,
                    }
                  : st
              ),
              updatedAt: now,
            };
          })
        : store.treatmentPlans ?? [];

    const nextStore: StorageSchemaV1 = {
      ...store,
      appointments: [...store.appointments, newAppointment],
      resourceReservations: resourceSync.nextReservations ?? store.resourceReservations ?? [],
      waitlistEntries: nextWaitlist,
      treatmentPlans: nextTreatmentPlans,
    };
    const saveRes = await clinicStoreRepository.saveStore(nextStore);
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: newAppointment };
  },

  async updateAppointment(
    appointmentId: EntityId,
    input: AppointmentInput,
    expectedRowVersion?: number
  ): Promise<RepositoryResult<Appointment>> {
    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.updateAppointment(appointmentId, input, expectedRowVersion);
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = store.appointments.find((a) => a.id === appointmentId);
    if (!existing) {
      return { ok: false, error: 'Agendamento não encontrado.' };
    }

    const activeClinic =
      store.clinics.find(
        (c) => c.id === existing.clinicId && c.organizationId === existing.organizationId
      ) ?? store.clinics[0];

    const sameScheduleSlot =
      existing.date === input.date &&
      existing.startTime === input.startTime &&
      existing.endTime === input.endTime &&
      existing.professionalId === input.professionalId;

    const effectiveInput: AppointmentInput =
      !input.outOfScheduleConfirmation &&
      sameScheduleSlot &&
      existing.outOfSchedule?.authorized &&
      input.status !== 'cancelado'
        ? {
            ...input,
            outOfScheduleConfirmation: {
              confirmed: true,
              reason: existing.outOfSchedule.reason,
              justification: existing.outOfSchedule.justification,
              authorizedByUserId: existing.outOfSchedule.authorizedByUserId,
              authorizedByProfessionalId: existing.outOfSchedule.authorizedByProfessionalId,
              authorizedByName: existing.outOfSchedule.authorizedByName,
            },
          }
        : input;

    const effectiveWithFlex: AppointmentInput =
      !effectiveInput.flexibleBlockExceptionConfirmation &&
      sameScheduleSlot &&
      existing.flexibleBlockException?.authorized &&
      effectiveInput.status !== 'cancelado'
        ? {
            ...effectiveInput,
            flexibleBlockExceptionConfirmation: {
              confirmed: true,
              acknowledgedBlockIds: existing.flexibleBlockException.blockIds,
              justification: existing.flexibleBlockException.justification,
              authorizedByUserId: existing.flexibleBlockException.authorizedByUserId,
              authorizedByProfessionalId:
                existing.flexibleBlockException.authorizedByProfessionalId,
              authorizedByName: existing.flexibleBlockException.authorizedByName,
            },
          }
        : effectiveInput;

    const effectiveWithTele: AppointmentInput =
      effectiveWithFlex.modality === undefined &&
      effectiveWithFlex.teleconsultation === undefined &&
      existing.modality === 'teleconsulta' &&
      existing.teleconsultation
        ? {
            ...effectiveWithFlex,
            modality: existing.modality,
            teleconsultation: existing.teleconsultation,
          }
        : effectiveWithFlex;

    const {
      errors,
      conflictDetail,
      conflictDetails,
      patientConflictDetails,
      resolvedOverbooking,
      outOfScheduleDetail,
      resolvedOutOfSchedule,
      scheduleBlockConflicts,
      hasRestrictiveBlockConflict,
      resolvedFlexibleBlockException,
      resolvedModality,
      resolvedTeleconsultation,
    } = validateAppointmentInput(effectiveWithTele, store.appointments, appointmentId, {
      organizationId: existing.organizationId,
      timezone: activeClinic?.timezone,
      patients: store.patients,
      professionals: store.professionals,
      availabilities: store.professionalAvailabilities ?? [],
      scheduleBlocks: store.scheduleBlocks ?? [],
    });
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return {
        ok: false,
        error: firstError,
        conflictDetail,
        conflictDetails,
        patientConflictDetails,
        outOfScheduleDetail,
        scheduleBlockConflicts,
        hasRestrictiveBlockConflict,
      };
    }

    const finalOutOfSchedule =
      sameScheduleSlot &&
      existing.outOfSchedule?.authorized &&
      !input.outOfScheduleConfirmation &&
      resolvedOutOfSchedule
        ? existing.outOfSchedule
        : resolvedOutOfSchedule;

    const finalFlexibleException =
      sameScheduleSlot &&
      existing.flexibleBlockException?.authorized &&
      !input.flexibleBlockExceptionConfirmation &&
      resolvedFlexibleBlockException
        ? existing.flexibleBlockException
        : resolvedFlexibleBlockException;

    // Preserve existing procedure snapshot when procedureId did not change,
    // so editing the catalog never mutates historical appointment snapshots.
    const nextProcedureId = input.procedureId || undefined;
    let nextProcNameSnapshot = existing.procedureNameSnapshot;
    let nextProcDurationSnapshot = existing.plannedDurationMinutesSnapshot;

    if (nextProcedureId !== existing.procedureId) {
      if (nextProcedureId) {
        const proc = (store.procedures ?? []).find((p) => p.id === nextProcedureId);
        nextProcNameSnapshot = proc?.name;
        nextProcDurationSnapshot = proc?.defaultDurationMinutes;
      } else {
        nextProcNameSnapshot = undefined;
        nextProcDurationSnapshot = undefined;
      }
    }

    const now = new Date().toISOString();
    const hasOwn = <K extends keyof AppointmentInput>(key: K): boolean =>
      Object.prototype.hasOwnProperty.call(input, key);

    const resolvedLocationId = hasOwn('serviceLocationId')
      ? input.serviceLocationId || undefined
      : existing.serviceLocationId;

    let resolvedRoomId = hasOwn('roomId') ? input.roomId || undefined : existing.roomId;
    if (
      resolvedLocationId !== existing.serviceLocationId &&
      !hasOwn('roomId') &&
      resolvedRoomId
    ) {
      const roomMatchesLocation =
        Boolean(resolvedLocationId) &&
        (store.careRooms ?? []).some(
          (r) =>
            r.id === resolvedRoomId &&
            r.organizationId === existing.organizationId &&
            r.serviceLocationId === resolvedLocationId
        );
      if (!roomMatchesLocation) {
        resolvedRoomId = undefined;
      }
    }

    const resolvedResourceIds = hasOwn('reservedResourceIds')
      ? input.reservedResourceIds
      : existing.reservedResourceIds;
    const resolvedTeamId = hasOwn('teamId') ? input.teamId || undefined : existing.teamId;

    const effectiveBillingType = input.billingType ?? existing.billingType ?? 'particular';
    const resolvedPatientInsuranceId =
      effectiveBillingType === 'particular'
        ? undefined
        : hasOwn('patientInsuranceId')
          ? input.patientInsuranceId || undefined
          : existing.patientInsuranceId;
    const resolvedAuthorizationRequestId =
      effectiveBillingType === 'particular'
        ? undefined
        : hasOwn('authorizationRequestId')
          ? input.authorizationRequestId || undefined
          : existing.authorizationRequestId;

    const resourceSync = validateAndPlanAppointmentResourceSync({
      organizationId: existing.organizationId,
      clinicId: existing.clinicId,
      appointmentId: existing.id,
      professionalId: input.professionalId,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      status: input.status,
      serviceLocationId: resolvedLocationId,
      roomId: resolvedRoomId,
      reservedResourceIds: resolvedResourceIds,
      teamId: resolvedTeamId,
      nowIso: now,
      generateId: generateUuid,
      appointments: store.appointments,
      locations: store.serviceLocations ?? [],
      rooms: store.careRooms ?? [],
      resources: store.sharedResources ?? [],
      existingReservations: store.resourceReservations ?? [],
      travelRules: store.travelBufferRules ?? [],
    });
    if (!resourceSync.ok) {
      return { ok: false, error: resourceSync.error };
    }

    const updated: Appointment = {
      ...existing,
      patientId: input.patientId,
      professionalId: input.professionalId,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      type: input.type,
      status: input.status,
      notes: (input.notes ?? '').trim(),
      procedureId: nextProcedureId,
      procedureNameSnapshot: nextProcNameSnapshot,
      plannedDurationMinutesSnapshot: nextProcDurationSnapshot,
      treatmentPlanId: input.treatmentPlanId ?? existing.treatmentPlanId,
      treatmentStageId: input.treatmentStageId ?? existing.treatmentStageId,
      serviceLocationId: resolvedLocationId || undefined,
      roomId: resolvedRoomId || undefined,
      reservedResourceIds: resolvedResourceIds?.length ? [...resolvedResourceIds] : undefined,
      teamId: resolvedTeamId || undefined,
      billingType: effectiveBillingType,
      patientInsuranceId: resolvedPatientInsuranceId,
      authorizationRequestId: resolvedAuthorizationRequestId,
      overbooking: resolvedOverbooking,
      outOfSchedule: finalOutOfSchedule,
      flexibleBlockException: finalFlexibleException,
      modality: resolvedModality,
      teleconsultation:
        resolvedModality === 'teleconsulta'
          ? resolvedTeleconsultation ?? existing.teleconsultation
          : undefined,
      updatedAt: now,
    };

    // If cancelled, revert linked 'agendada' stage back to 'planejada' (never auto-complete or alter 'realizada')
    const nextTreatmentPlans =
      input.status === 'cancelado' && existing.treatmentPlanId && existing.treatmentStageId
        ? (store.treatmentPlans ?? []).map((plan) => {
            if (plan.id !== existing.treatmentPlanId) return plan;
            return {
              ...plan,
              stages: plan.stages.map((st) => {
                if (
                  st.id === existing.treatmentStageId &&
                  st.linkedAppointmentId === existing.id &&
                  st.status === 'agendada'
                ) {
                  return {
                    ...st,
                    status: 'planejada' as const,
                    linkedAppointmentId: undefined,
                  };
                }
                return st;
              }),
              updatedAt: now,
            };
          })
        : store.treatmentPlans ?? [];

    // Sincroniza data/horário previstos em casos cirúrgicos NÃO realizados vinculados a este agendamento
    // (NUNCA altera histórico de cirurgias já realizadas, em acompanhamento ou encerradas).
    const nextSurgicalCases = (store.surgicalCases ?? []).map((sc) => {
      if (sc.linkedAppointmentId !== appointmentId) return sc;
      if (
        sc.status === 'realizada' ||
        sc.status === 'em_acompanhamento' ||
        sc.status === 'encerrada'
      ) {
        return sc;
      }
      return {
        ...sc,
        plannedDate: updated.date,
        plannedStartTime: updated.startTime,
        updatedAt: now,
      };
    });

    const nextStore: StorageSchemaV1 = {
      ...store,
      appointments: store.appointments.map((a) => (a.id === appointmentId ? updated : a)),
      resourceReservations: resourceSync.nextReservations ?? store.resourceReservations ?? [],
      treatmentPlans: nextTreatmentPlans,
      surgicalCases: nextSurgicalCases,
    };
    const saveRes = await clinicStoreRepository.saveStore(nextStore);
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  /**
   * HT-DEV-CZ-I004: Inicia atendimento clínico a partir de um agendamento válido.
   * - Valida organização/clínica ativa, paciente, profissional, permissão assistencial e transição de status.
   * - Rejeita agendamentos cancelados, não compareceu, já concluídos ou fora do escopo autorizado.
   * - Idempotente quando já está em_atendimento (não duplica evento de início).
   * - Nunca altera financeiro, estoque, plano de tratamento ou termos automaticamente.
   */
  async startEncounter(
    appointmentId: EntityId,
    options?: {
      actorUserId?: EntityId;
      actorProfessionalId?: EntityId;
      actorName?: string;
      effectivePermissions?: readonly PermissionCode[];
    }
  ): Promise<RepositoryResult<Appointment>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    if (verticalSliceAdapter.isBackendActive()) {
      return {
        ok: false,
        error:
          'Fluxo de início de atendimento clínico vinculado ao prontuário ainda não está disponível no modo backend. Nenhum fallback para LocalStorage foi executado.',
      };
    }
    if (!isValidEntityId(appointmentId)) {
      return { ok: false, error: 'Identificador de agendamento inválido.' };
    }
    if (options?.effectivePermissions) {
      const perms = resolveEncounterPermissions(options.effectivePermissions);
      if (!perms.canCreateClinicalRecords) {
        return {
          ok: false,
          error:
            'Acesso negado: o perfil atual não possui permissão assistencial para iniciar atendimento clínico.',
        };
      }
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }

    const existing = store.appointments.find((a) => a.id === appointmentId);
    if (!existing) {
      return { ok: false, error: 'Agendamento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Acesso negado: o agendamento não pertence à organização/clínica ativa.',
      };
    }

    const linkError = validateClinicalEntityLinks(store, {
      patientId: existing.patientId,
      professionalId: existing.professionalId,
      requireProfessional: true,
      appointmentId: existing.id,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    if (options?.actorProfessionalId) {
      const actorProfError = validateClinicalEntityLinks(store, {
        patientId: existing.patientId,
        professionalId: options.actorProfessionalId,
        requireProfessional: true,
      });
      if (actorProfError) {
        return { ok: false, error: actorProfError };
      }
    }

    const transition = validateStartEncounterTransition(existing);
    if (!transition.allowed) {
      return { ok: false, error: transition.error ?? 'Não é possível iniciar este atendimento.' };
    }
    if (transition.alreadyInProgress) {
      return { ok: true, data: existing };
    }

    const now = new Date().toISOString();
    const actorProf = store.professionals.find(
      (p) => p.id === (options?.actorProfessionalId ?? existing.professionalId)
    );
    const updated: Appointment = {
      ...existing,
      status: 'em_atendimento',
      encounterStartedAt: existing.encounterStartedAt ?? now,
      encounterStartedByProfessionalId:
        existing.encounterStartedByProfessionalId ??
        options?.actorProfessionalId ??
        existing.professionalId,
      encounterHistory: [
        ...(existing.encounterHistory ?? []),
        {
          id: generateUuid(),
          action: 'started',
          previousStatus: existing.status,
          newStatus: 'em_atendimento',
          changedAt: now,
          actorUserId: options?.actorUserId ?? actorProf?.id,
          actorProfessionalId: options?.actorProfessionalId ?? existing.professionalId,
          actorName: options?.actorName ?? actorProf?.name,
        },
      ],
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      appointments: store.appointments.map((a) =>
        a.id === existing.id &&
        a.organizationId === store.selectedOrganizationId &&
        a.clinicId === store.selectedClinicId
          ? updated
          : a
      ),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error ?? 'Falha ao iniciar atendimento clínico.' };
    }
    return { ok: true, data: updated };
  },

  /**
   * HT-DEV-CZ-I004: Conclui atendimento clínico em andamento.
   * - Exige status atual em_atendimento e bloqueia conclusões duplicadas (já concluído).
   * - Mantém finalização de evoluções clínicas completamente separada da conclusão do agendamento.
   * - NUNCA gera contas a receber, pagamentos, baixa de estoque, conclusão de procedimentos ou termos automaticamente.
   * - Preserva integralmente o histórico do agendamento e todas as evoluções/anamnese.
   */
  async completeEncounter(
    appointmentId: EntityId,
    options?: {
      actorUserId?: EntityId;
      actorProfessionalId?: EntityId;
      actorName?: string;
      completionNotes?: string;
      effectivePermissions?: readonly PermissionCode[];
    }
  ): Promise<RepositoryResult<Appointment>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    if (verticalSliceAdapter.isBackendActive()) {
      return {
        ok: false,
        error:
          'Fluxo de conclusão de atendimento clínico vinculado ao prontuário ainda não está disponível no modo backend. Nenhum fallback para LocalStorage foi executado.',
      };
    }
    if (!isValidEntityId(appointmentId)) {
      return { ok: false, error: 'Identificador de agendamento inválido.' };
    }
    if (options?.effectivePermissions) {
      const perms = resolveEncounterPermissions(options.effectivePermissions);
      if (!perms.canCreateClinicalRecords) {
        return {
          ok: false,
          error:
            'Acesso negado: o perfil atual não possui permissão assistencial para concluir atendimento clínico.',
        };
      }
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }

    const existing = store.appointments.find((a) => a.id === appointmentId);
    if (!existing) {
      return { ok: false, error: 'Agendamento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Acesso negado: o agendamento não pertence à organização/clínica ativa.',
      };
    }

    const linkError = validateClinicalEntityLinks(store, {
      patientId: existing.patientId,
      professionalId: existing.professionalId,
      requireProfessional: true,
      appointmentId: existing.id,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    if (options?.actorProfessionalId) {
      const actorProfError = validateClinicalEntityLinks(store, {
        patientId: existing.patientId,
        professionalId: options.actorProfessionalId,
        requireProfessional: true,
      });
      if (actorProfError) {
        return { ok: false, error: actorProfError };
      }
    }

    const transition = validateCompleteEncounterTransition(existing);
    if (!transition.allowed) {
      return { ok: false, error: transition.error ?? 'Não é possível concluir este atendimento.' };
    }

    const now = new Date().toISOString();
    const actorProf = store.professionals.find(
      (p) => p.id === (options?.actorProfessionalId ?? existing.professionalId)
    );
    const updated: Appointment = {
      ...existing,
      status: 'concluido',
      encounterCompletedAt: now,
      encounterCompletedByProfessionalId:
        options?.actorProfessionalId ?? existing.professionalId,
      encounterHistory: [
        ...(existing.encounterHistory ?? []),
        {
          id: generateUuid(),
          action: 'completed',
          previousStatus: existing.status,
          newStatus: 'concluido',
          changedAt: now,
          actorUserId: options?.actorUserId ?? actorProf?.id,
          actorProfessionalId: options?.actorProfessionalId ?? existing.professionalId,
          actorName: options?.actorName ?? actorProf?.name,
          notes: options?.completionNotes?.trim() || undefined,
        },
      ],
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      appointments: store.appointments.map((a) =>
        a.id === existing.id &&
        a.organizationId === store.selectedOrganizationId &&
        a.clinicId === store.selectedClinicId
          ? updated
          : a
      ),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error ?? 'Falha ao concluir atendimento clínico.' };
    }
    return { ok: true, data: updated };
  },

  async rescheduleAppointmentViaDragDrop(
    input: DragDropRescheduleInput,
    expectedRowVersion?: number
  ): Promise<RepositoryResult<Appointment>> {
    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.updateAppointment(
        input.appointmentId,
        {
          patientId: '',
          professionalId: input.newProfessionalId,
          date: input.newDate,
          startTime: input.newStartTime,
          endTime: input.newEndTime,
          type: 'consulta',
          status: 'agendado',
          notes: '',
          overbookingConfirmation: input.overbookingConfirmation,
        },
        expectedRowVersion
      );
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = store.appointments.find((a) => a.id === input.appointmentId);
    if (!existing) {
      return { ok: false, error: 'Agendamento não encontrado.' };
    }

    const contextCheck = validateDragDropTargetContext({
      appointment: existing,
      newDate: input.newDate,
      newStartTime: input.newStartTime,
      newEndTime: input.newEndTime,
      newProfessionalId: input.newProfessionalId,
      professionals: store.professionals,
    });
    if (!contextCheck.valid) {
      return { ok: false, error: contextCheck.error };
    }

    if (
      !hasEffectiveScheduleChange(existing, {
        date: input.newDate,
        startTime: input.newStartTime,
        endTime: input.newEndTime,
        professionalId: input.newProfessionalId,
      })
    ) {
      return { ok: false, error: 'Nenhuma alteração de data, horário ou profissional foi realizada.' };
    }

    if (
      input.newProfessionalId !== existing.professionalId &&
      !input.professionalChangeConfirmed
    ) {
      return {
        ok: false,
        error: 'Confirme explicitamente a alteração de profissional antes de salvar.',
      };
    }

    const activeClinic =
      store.clinics.find(
        (c) => c.id === existing.clinicId && c.organizationId === existing.organizationId
      ) ?? store.clinics[0];

    const appointmentPayload: AppointmentInput = {
      patientId: existing.patientId,
      professionalId: input.newProfessionalId,
      date: input.newDate,
      startTime: input.newStartTime,
      endTime: input.newEndTime,
      type: existing.type,
      status: existing.status,
      notes: existing.notes,
      overbookingConfirmation: input.overbookingConfirmation,
      outOfScheduleConfirmation: input.outOfScheduleConfirmation,
      flexibleBlockExceptionConfirmation: input.flexibleBlockExceptionConfirmation,
    };

    const {
      errors,
      conflictDetail,
      conflictDetails,
      patientConflictDetails,
      resolvedOverbooking,
      outOfScheduleDetail,
      resolvedOutOfSchedule,
      scheduleBlockConflicts,
      hasRestrictiveBlockConflict,
      resolvedFlexibleBlockException,
    } = validateAppointmentInput(appointmentPayload, store.appointments, existing.id, {
      organizationId: existing.organizationId,
      timezone: activeClinic?.timezone,
      patients: store.patients,
      professionals: store.professionals,
      availabilities: store.professionalAvailabilities ?? [],
      scheduleBlocks: store.scheduleBlocks ?? [],
    });

    const firstError = Object.values(errors)[0];
    if (firstError) {
      return {
        ok: false,
        error: firstError,
        conflictDetail,
        conflictDetails,
        patientConflictDetails,
        outOfScheduleDetail,
        scheduleBlockConflicts,
        hasRestrictiveBlockConflict,
      };
    }

    const now = new Date().toISOString();
    const resourceSync = validateAndPlanAppointmentResourceSync({
      organizationId: existing.organizationId,
      clinicId: existing.clinicId,
      appointmentId: existing.id,
      professionalId: input.newProfessionalId,
      date: input.newDate,
      startTime: input.newStartTime,
      endTime: input.newEndTime,
      status: existing.status,
      serviceLocationId: existing.serviceLocationId,
      roomId: existing.roomId,
      reservedResourceIds: existing.reservedResourceIds,
      teamId: existing.teamId,
      nowIso: now,
      generateId: generateUuid,
      appointments: store.appointments,
      locations: store.serviceLocations ?? [],
      rooms: store.careRooms ?? [],
      resources: store.sharedResources ?? [],
      existingReservations: store.resourceReservations ?? [],
      travelRules: store.travelBufferRules ?? [],
    });
    if (!resourceSync.ok) {
      return { ok: false, error: resourceSync.error };
    }

    const historyEntry: RescheduleHistoryEntry = {
      id: generateUuid(),
      appointmentId: existing.id,
      previousDate: existing.date,
      previousStartTime: existing.startTime,
      previousEndTime: existing.endTime,
      newDate: input.newDate,
      newStartTime: input.newStartTime,
      newEndTime: input.newEndTime,
      previousProfessionalId: existing.professionalId,
      newProfessionalId: input.newProfessionalId,
      changedByUserId: input.changedByUserId,
      changedByProfessionalId: input.changedByProfessionalId,
      changedByName: input.changedByName,
      changedAt: now,
      reason: input.reason ?? 'nao_informado',
      method: 'drag_and_drop',
    };

    const updated: Appointment = {
      ...existing,
      professionalId: input.newProfessionalId,
      date: input.newDate,
      startTime: input.newStartTime,
      endTime: input.newEndTime,
      overbooking: resolvedOverbooking,
      outOfSchedule: resolvedOutOfSchedule,
      flexibleBlockException: resolvedFlexibleBlockException,
      rescheduleHistory: [...(existing.rescheduleHistory ?? []), historyEntry],
      updatedAt: now,
    };

    // Sincroniza data/horário previstos em casos cirúrgicos NÃO realizados quando reagendados por drag and drop
    const nextSurgicalCases = (store.surgicalCases ?? []).map((sc) => {
      if (sc.linkedAppointmentId !== existing.id) return sc;
      if (
        sc.status === 'realizada' ||
        sc.status === 'em_acompanhamento' ||
        sc.status === 'encerrada'
      ) {
        return sc;
      }
      return {
        ...sc,
        plannedDate: updated.date,
        plannedStartTime: updated.startTime,
        updatedAt: now,
      };
    });

    const nextStore: StorageSchemaV1 = {
      ...store,
      appointments: store.appointments.map((a) => (a.id === existing.id ? updated : a)),
      resourceReservations: resourceSync.nextReservations ?? store.resourceReservations ?? [],
      surgicalCases: nextSurgicalCases,
    };
    const saveRes = await clinicStoreRepository.saveStore(nextStore);
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async saveMedicalHistory(
    patientId: EntityId,
    professionalId: EntityId,
    input: MedicalHistoryInput,
    options?: {
      correctionNote?: string;
      rectifiesVersionNumber?: number;
      effectivePermissions?: ReadonlySet<PermissionCode> | readonly PermissionCode[];
    }
  ): Promise<RepositoryResult<MedicalHistory>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    if (options?.effectivePermissions && !canEditClinicalAlerts(options.effectivePermissions)) {
      return {
        ok: false,
        error: 'Perfil sem permissão clínica para registrar ou revisar a anamnese.',
      };
    }
    if (!isValidEntityId(patientId)) {
      return { ok: false, error: 'Identificador de paciente inválido.' };
    }
    if (!isValidEntityId(professionalId)) {
      return { ok: false, error: 'Identificador de profissional responsável inválido.' };
    }
    const errors = validateMedicalHistoryInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const linkError = validateClinicalEntityLinks(store, {
      patientId,
      professionalId,
      requireProfessional: true,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    const now = new Date().toISOString();
    const existing = store.medicalHistories.find(
      (m) =>
        m.patientId === patientId &&
        m.organizationId === store.selectedOrganizationId &&
        m.clinicId === store.selectedClinicId
    );

    const sanitizedInputFields = {
      chiefComplaint: {
        status: input.chiefComplaint.status,
        details: input.chiefComplaint.status === 'informed' ? (input.chiefComplaint.details ?? '').trim() : '',
      },
      medicalHistory: {
        status: input.medicalHistory.status,
        details: input.medicalHistory.status === 'informed' ? (input.medicalHistory.details ?? '').trim() : '',
      },
      preexistingConditions: {
        status: input.preexistingConditions.status,
        details:
          input.preexistingConditions.status === 'informed'
            ? (input.preexistingConditions.details ?? '').trim()
            : '',
      },
      allergies: {
        status: input.allergies.status,
        details: input.allergies.status === 'informed' ? (input.allergies.details ?? '').trim() : '',
      },
      currentMedications: {
        status: input.currentMedications.status,
        details:
          input.currentMedications.status === 'informed'
            ? (input.currentMedications.details ?? '').trim()
            : '',
      },
      surgicalHistory: {
        status: input.surgicalHistory.status,
        details:
          input.surgicalHistory.status === 'informed'
            ? (input.surgicalHistory.details ?? '').trim()
            : '',
      },
      clinicalObservations: (input.clinicalObservations ?? '').trim(),
    };

    const authorProf = store.professionals.find((p) => p.id === professionalId);
    const authorName = authorProf?.name ?? 'Profissional responsável';

    let record: MedicalHistory;
    if (existing) {
      const prevVersion = existing.versionNumber ?? 1;
      const nextVersion = prevVersion + 1;
      const previousSnapshot = extractMedicalHistorySnapshot(existing);
      const currentSnapshot = extractMedicalHistorySnapshot(sanitizedInputFields);
      const changedFields = diffMedicalHistorySnapshots(previousSnapshot, currentSnapshot);
      const correctionNote = options?.correctionNote?.trim() || undefined;

      const versionEntry: MedicalHistoryVersionEntry = {
        id: generateUuid(),
        versionNumber: nextVersion,
        recordedAt: now,
        authorProfessionalId: professionalId,
        authorName,
        previousSnapshot,
        currentSnapshot,
        changedFields,
        correctionNote,
        rectifiesVersionNumber: options?.rectifiesVersionNumber,
      };

      const nextHistory =
        changedFields.length > 0 || correctionNote
          ? [...(existing.history ?? []), versionEntry]
          : [...(existing.history ?? [])];

      record = {
        ...existing,
        ...sanitizedInputFields,
        id: existing.id,
        organizationId: existing.organizationId,
        clinicId: existing.clinicId,
        patientId: existing.patientId,
        createdAt: existing.createdAt,
        updatedByProfessionalId: professionalId,
        updatedAt: now,
        versionNumber: changedFields.length > 0 || correctionNote ? nextVersion : prevVersion,
        history: nextHistory,
      };
    } else {
      record = {
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        clinicId: store.selectedClinicId,
        patientId,
        ...sanitizedInputFields,
        updatedByProfessionalId: professionalId,
        versionNumber: 1,
        history: [],
        createdAt: now,
        updatedAt: now,
      };
    }

    const nextHistories = existing
      ? store.medicalHistories.map((m) =>
          m.id === existing.id &&
          m.organizationId === store.selectedOrganizationId &&
          m.clinicId === store.selectedClinicId
            ? record
            : m
        )
      : [...store.medicalHistories, record];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      medicalHistories: nextHistories,
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error ?? 'Falha ao persistir a anamnese.' };
    }
    return { ok: true, data: record };
  },

  async saveClinicalNote(params: {
    noteId?: EntityId;
    input: ClinicalNoteInput;
    finalize: boolean;
    parentNoteId?: EntityId;
    preventDuplicateDraftForAppointment?: boolean;
    effectivePermissions?: readonly PermissionCode[];
  }): Promise<RepositoryResult<ClinicalNote>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    if (
      params.effectivePermissions &&
      !params.effectivePermissions.includes('clinical_records.create')
    ) {
      return {
        ok: false,
        error: 'Permissão insuficiente para registrar ou editar evoluções clínicas.',
      };
    }
    if (params.noteId !== undefined && !isValidEntityId(params.noteId)) {
      return { ok: false, error: 'Identificador da evolução clínica inválido.' };
    }
    if (params.parentNoteId !== undefined && !isValidEntityId(params.parentNoteId)) {
      return { ok: false, error: 'Identificador do registro original para retificação inválido.' };
    }

    const errors = validateClinicalNoteInput(params.input, params.finalize);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }

    const now = new Date().toISOString();

    const evolutionFormat = params.input.evolutionFormat ?? 'livre';
    const cleanSoap =
      evolutionFormat === 'soap'
        ? {
            subjective: params.input.soap?.subjective?.trim() ?? '',
            objective: params.input.soap?.objective?.trim() ?? '',
            assessment: params.input.soap?.assessment?.trim() ?? '',
            plan: params.input.soap?.plan?.trim() ?? '',
          }
        : undefined;

    const derivedEvolutionDescription =
      params.input.evolutionDescription.trim() ||
      (cleanSoap
        ? [
            cleanSoap.subjective ? `S: ${cleanSoap.subjective}` : '',
            cleanSoap.objective ? `O: ${cleanSoap.objective}` : '',
            cleanSoap.assessment ? `A: ${cleanSoap.assessment}` : '',
          ]
            .filter(Boolean)
            .join('\n')
        : '');

    const derivedConduct =
      params.input.conduct.trim() || (cleanSoap?.plan ? cleanSoap.plan : '');

    // HT-DEV-CZ-I004: Prevenção de rascunho duplicado para o mesmo atendimento quando solicitado
    let resolvedNoteId = params.noteId;
    if (
      resolvedNoteId === undefined &&
      params.preventDuplicateDraftForAppointment &&
      !params.parentNoteId &&
      params.input.appointmentId
    ) {
      const existingDraft = findExistingEncounterDraftNote(store.clinicalNotes, {
        organizationId: store.selectedOrganizationId,
        clinicId: store.selectedClinicId,
        patientId: params.input.patientId,
        appointmentId: params.input.appointmentId,
      });
      if (existingDraft) {
        resolvedNoteId = existingDraft.id;
      }
    }

    if (resolvedNoteId !== undefined) {
      const existing = store.clinicalNotes.find((n) => n.id === resolvedNoteId);
      if (!existing) {
        return { ok: false, error: 'Registro de evolução clínica não encontrado.' };
      }
      if (
        existing.organizationId !== store.selectedOrganizationId ||
        existing.clinicId !== store.selectedClinicId
      ) {
        return {
          ok: false,
          error:
            'Acesso negado: o registro de evolução clínica não pertence à organização/clínica ativa.',
        };
      }
      if (existing.status === 'finalized') {
        return {
          ok: false,
          error:
            'Registros finalizados não podem ser sobrescritos. Utilize a opção de retificação vinculada.',
        };
      }
      if (params.input.patientId !== existing.patientId) {
        return {
          ok: false,
          error: 'Não é permitido reatribuir o paciente de uma evolução clínica existente.',
        };
      }
      if (params.parentNoteId !== undefined && params.parentNoteId !== existing.parentNoteId) {
        return {
          ok: false,
          error:
            'Não é permitido alterar o vínculo de retificação de uma evolução clínica existente.',
        };
      }

      const effectiveAppointmentId =
        params.input.appointmentId !== undefined
          ? params.input.appointmentId || undefined
          : existing.appointmentId;

      const linkError = validateClinicalEntityLinks(store, {
        patientId: existing.patientId,
        professionalId: params.input.professionalId,
        requireProfessional: true,
        appointmentId: effectiveAppointmentId,
      });
      if (linkError) {
        return { ok: false, error: linkError };
      }

      if (effectiveAppointmentId && effectiveAppointmentId !== existing.appointmentId) {
        const linkedAppt = store.appointments.find((a) => a.id === effectiveAppointmentId);
        if (linkedAppt?.status === 'cancelado') {
          return {
            ok: false,
            error: 'Não é permitido vincular uma evolução clínica a um agendamento cancelado.',
          };
        }
      }

      if (existing.parentNoteId) {
        const parentError = validateClinicalNoteAmendmentParent(
          store,
          existing.parentNoteId,
          existing.patientId,
          existing.id
        );
        if (parentError) {
          return { ok: false, error: parentError };
        }
      }

      const updated: ClinicalNote = {
        ...existing,
        id: existing.id,
        organizationId: existing.organizationId,
        clinicId: existing.clinicId,
        patientId: existing.patientId,
        professionalId: existing.professionalId,
        appointmentId: effectiveAppointmentId,
        parentNoteId: existing.parentNoteId,
        isRectification: existing.isRectification,
        templateKey: params.input.templateKey ?? existing.templateKey,
        createdAt: existing.createdAt,
        dateTime: params.input.dateTime,
        reason: params.input.reason.trim(),
        evolutionFormat,
        soap: cleanSoap,
        evolutionDescription: derivedEvolutionDescription,
        conduct: derivedConduct,
        guidance: params.input.guidance.trim(),
        complementaryNotes: params.input.complementaryNotes.trim(),
        status: params.finalize ? 'finalized' : 'draft',
        finalizedAt: params.finalize ? now : undefined,
        updatedAt: now,
      };

      const saveRes = await clinicStoreRepository.saveStore({
        ...store,
        clinicalNotes: store.clinicalNotes.map((n) =>
          n.id === existing.id &&
          n.organizationId === store.selectedOrganizationId &&
          n.clinicId === store.selectedClinicId
            ? updated
            : n
        ),
      });
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error ?? 'Falha ao persistir a evolução clínica.' };
      }
      return { ok: true, data: updated };
    }

    const linkError = validateClinicalEntityLinks(store, {
      patientId: params.input.patientId,
      professionalId: params.input.professionalId,
      requireProfessional: true,
      appointmentId: params.input.appointmentId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    if (params.input.appointmentId) {
      const linkedAppt = store.appointments.find((a) => a.id === params.input.appointmentId);
      if (linkedAppt?.status === 'cancelado') {
        return {
          ok: false,
          error: 'Não é permitido vincular uma nova evolução clínica a um agendamento cancelado.',
        };
      }
    }

    if (params.parentNoteId !== undefined) {
      const parentError = validateClinicalNoteAmendmentParent(
        store,
        params.parentNoteId,
        params.input.patientId
      );
      if (parentError) {
        return { ok: false, error: parentError };
      }
    }

    const created: ClinicalNote = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: params.input.patientId,
      professionalId: params.input.professionalId,
      appointmentId: params.input.appointmentId || undefined,
      dateTime: params.input.dateTime,
      reason: params.input.reason.trim(),
      evolutionFormat,
      soap: cleanSoap,
      evolutionDescription: derivedEvolutionDescription,
      conduct: derivedConduct,
      guidance: params.input.guidance.trim(),
      complementaryNotes: params.input.complementaryNotes.trim(),
      status: params.finalize ? 'finalized' : 'draft',
      finalizedAt: params.finalize ? now : undefined,
      parentNoteId: params.parentNoteId,
      isRectification: Boolean(params.parentNoteId),
      templateKey: params.input.templateKey || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalNotes: [created, ...store.clinicalNotes],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error ?? 'Falha ao persistir a evolução clínica.' };
    }
    return { ok: true, data: created };
  },

  async updateClinicSettings(
    clinicId: EntityId,
    input: ClinicSettingsInput
  ): Promise<RepositoryResult<Clinic>> {
    return settingsService.updateClinicSettings(clinicId, input);
  },

  async updateProfessionalSettings(
    professionalId: EntityId,
    input: ProfessionalSettingsInput
  ): Promise<RepositoryResult<Professional>> {
    return settingsService.updateProfessionalSettings(professionalId, input);
  },

  async saveProfessionalAvailability(
    professionalId: EntityId,
    days: Record<WeekdayKey, DayAvailabilityConfig>
  ): Promise<RepositoryResult<ProfessionalAvailability>> {
    const validation = validateAvailabilityDays(days);
    if (!validation.valid) {
      return { ok: false, error: validation.firstError ?? 'Configuração de horários inválida.' };
    }

    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.saveProfessionalAvailability(professionalId, days);
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const professional = store.professionals.find(
      (p) =>
        p.id === professionalId &&
        p.organizationId === store.selectedOrganizationId &&
        p.clinicId === store.selectedClinicId
    );
    if (!professional) {
      return { ok: false, error: 'Profissional não encontrado na clínica atual.' };
    }

    const now = new Date().toISOString();
    const list = store.professionalAvailabilities ?? [];
    const existing = list.find(
      (a) =>
        a.professionalId === professionalId &&
        a.organizationId === store.selectedOrganizationId &&
        a.clinicId === store.selectedClinicId
    );

    const sanitizedDays = Object.fromEntries(
      Object.entries(days).map(([k, cfg]) => [
        k,
        {
          ...cfg,
          periods: cfg.enabled
            ? [...cfg.periods].sort((a, b) => a.startTime.localeCompare(b.startTime))
            : [],
        },
      ])
    ) as Record<WeekdayKey, DayAvailabilityConfig>;

    const record: ProfessionalAvailability = existing
      ? {
          ...existing,
          days: sanitizedDays,
          updatedAt: now,
        }
      : {
          id: generateUuid(),
          organizationId: store.selectedOrganizationId,
          clinicId: store.selectedClinicId,
          professionalId,
          days: sanitizedDays,
          createdAt: now,
          updatedAt: now,
        };

    const nextList = existing
      ? list.map((a) => (a.id === existing.id ? record : a))
      : [...list, record];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      professionalAvailabilities: nextList,
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: record };
  },

  async clearProfessionalAvailability(professionalId: EntityId): Promise<RepositoryResult<void>> {
    if (verticalSliceAdapter.isBackendActive()) {
      return verticalSliceAdapter.clearProfessionalAvailability(professionalId);
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const professional = store.professionals.find((p) => p.id === professionalId);
    if (!professional) {
      return { ok: false, error: 'Profissional não encontrado.' };
    }

    const nextList = (store.professionalAvailabilities ?? []).filter(
      (a) =>
        !(
          a.professionalId === professionalId &&
          a.organizationId === store.selectedOrganizationId &&
          a.clinicId === store.selectedClinicId
        )
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      professionalAvailabilities: nextList,
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true };
  },

  async createScheduleBlock(
    input: ScheduleBlockInput,
    createdBy?: { userId?: EntityId; name?: string }
  ): Promise<RepositoryResult<ScheduleBlock>> {
    const errors = validateScheduleBlockInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const now = new Date().toISOString();

    const block: ScheduleBlock = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      professionalId: input.professionalId || undefined,
      title: input.title.trim(),
      type: input.type,
      modality: input.modality,
      startDate: input.startDate,
      endDate: input.endDate,
      allDay: input.allDay,
      startTime: input.allDay ? undefined : input.startTime,
      endTime: input.allDay ? undefined : input.endTime,
      recurrence: input.recurrence,
      recurrenceWeekdays: input.recurrence === 'weekly' ? input.recurrenceWeekdays : undefined,
      reason: input.reason?.trim() || undefined,
      createdByUserId: createdBy?.userId,
      createdByName: createdBy?.name,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      scheduleBlocks: [...(store.scheduleBlocks ?? []), block],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: block };
  },

  async updateScheduleBlock(
    blockId: EntityId,
    input: ScheduleBlockInput
  ): Promise<RepositoryResult<ScheduleBlock>> {
    const errors = validateScheduleBlockInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.scheduleBlocks ?? []).find((b) => b.id === blockId);
    if (!existing) {
      return { ok: false, error: 'Bloqueio de agenda não encontrado.' };
    }

    const updated: ScheduleBlock = {
      ...existing,
      professionalId: input.professionalId || undefined,
      title: input.title.trim(),
      type: input.type,
      modality: input.modality,
      startDate: input.startDate,
      endDate: input.endDate,
      allDay: input.allDay,
      startTime: input.allDay ? undefined : input.startTime,
      endTime: input.allDay ? undefined : input.endTime,
      recurrence: input.recurrence,
      recurrenceWeekdays: input.recurrence === 'weekly' ? input.recurrenceWeekdays : undefined,
      reason: input.reason?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      scheduleBlocks: (store.scheduleBlocks ?? []).map((b) => (b.id === blockId ? updated : b)),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async deleteScheduleBlock(blockId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const nextBlocks = (store.scheduleBlocks ?? []).filter((b) => b.id !== blockId);
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      scheduleBlocks: nextBlocks,
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true };
  },

  async createWaitlistEntry(input: WaitlistEntryInput): Promise<RepositoryResult<WaitlistEntry>> {
    const errors = validateWaitlistEntryInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const now = new Date().toISOString();

    const entry: WaitlistEntry = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId,
      preferredProfessionalId: input.preferredProfessionalId || undefined,
      preferredAppointmentType: input.preferredAppointmentType,
      preferredShift: input.preferredShift,
      preferredDateStart: input.preferredDateStart || undefined,
      preferredDateEnd: input.preferredDateEnd || undefined,
      priority: input.priority,
      status: input.status,
      notes: (input.notes ?? '').trim(),
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      waitlistEntries: [entry, ...(store.waitlistEntries ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: entry };
  },

  async updateWaitlistEntry(
    entryId: EntityId,
    input: WaitlistEntryInput
  ): Promise<RepositoryResult<WaitlistEntry>> {
    const errors = validateWaitlistEntryInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.waitlistEntries ?? []).find((w) => w.id === entryId);
    if (!existing) {
      return { ok: false, error: 'Registro da lista de espera não encontrado.' };
    }

    const updated: WaitlistEntry = {
      ...existing,
      patientId: input.patientId,
      preferredProfessionalId: input.preferredProfessionalId || undefined,
      preferredAppointmentType: input.preferredAppointmentType,
      preferredShift: input.preferredShift,
      preferredDateStart: input.preferredDateStart || undefined,
      preferredDateEnd: input.preferredDateEnd || undefined,
      priority: input.priority,
      status: input.status,
      notes: (input.notes ?? '').trim(),
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      waitlistEntries: (store.waitlistEntries ?? []).map((w) => (w.id === entryId ? updated : w)),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async deleteWaitlistEntry(entryId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      waitlistEntries: (store.waitlistEntries ?? []).filter((w) => w.id !== entryId),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true };
  },

  async createProcedure(
    input: ProcedureCatalogItemInput
  ): Promise<RepositoryResult<ProcedureCatalogItem>> {
    return treatmentService.createProcedure(input);
  },

  async updateProcedure(
    procedureId: EntityId,
    input: ProcedureCatalogItemInput
  ): Promise<RepositoryResult<ProcedureCatalogItem>> {
    return treatmentService.updateProcedure(procedureId, input);
  },

  async toggleProcedureActive(
    procedureId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<ProcedureCatalogItem>> {
    return treatmentService.toggleProcedureActive(procedureId, active);
  },

  async deleteProcedure(procedureId: EntityId): Promise<RepositoryResult<void>> {
    return treatmentService.deleteProcedure(procedureId);
  },

  async createTreatmentPlan(
    input: TreatmentPlanInput,
    options?: TreatmentServiceWriteOptions
  ): Promise<RepositoryResult<TreatmentPlan>> {
    return treatmentService.createTreatmentPlan(input, options);
  },

  async updateTreatmentPlan(
    planId: EntityId,
    input: TreatmentPlanInput,
    options?: TreatmentServiceWriteOptions
  ): Promise<RepositoryResult<TreatmentPlan>> {
    return treatmentService.updateTreatmentPlan(planId, input, options);
  },

  async updateTreatmentPlanStatus(
    planId: EntityId,
    status: TreatmentPlanStatus,
    options?: TreatmentServiceWriteOptions
  ): Promise<RepositoryResult<TreatmentPlan>> {
    return treatmentService.updateTreatmentPlanStatus(planId, status, options);
  },

  async completeTreatmentPlanStage(
    planId: EntityId,
    stageId: EntityId,
    options?: TreatmentServiceWriteOptions
  ): Promise<RepositoryResult<TreatmentPlan>> {
    return treatmentService.completeTreatmentPlanStage(planId, stageId, options);
  },

  async deleteTreatmentPlan(
    planId: EntityId,
    options?: TreatmentServiceWriteOptions
  ): Promise<RepositoryResult<void>> {
    return treatmentService.deleteTreatmentPlan(planId, options);
  },

  async computeCurrentStoreFingerprint(): Promise<RepositoryResult<string>> {
    return backupService.computeCurrentStoreFingerprint();
  },

  async exportDemoBackup(
    options?: ExportDemoBackupOptions
  ): Promise<
    RepositoryResult<{ jsonString: string; filename: string; summary: DemoBackupSummary }>
  > {
    return backupService.exportDemoBackup(options);
  },

  validateDemoBackupPayload(
    rawText: string
  ): RepositoryResult<{ store: StorageSchemaV1; summary: DemoBackupSummary }> {
    return backupService.validateDemoBackupPayload(rawText);
  },

  async importDemoBackup(
    rawText: string,
    options?: ImportDemoBackupOptions
  ): Promise<
    RepositoryResult<{
      snapshot: ClinicDataSnapshot;
      summary: DemoBackupSummary;
      safetyBackupRecorded: boolean;
    }>
  > {
    return backupService.importDemoBackup(rawText, buildSnapshot, options);
  },

  async getSafetyBackupSummary(): Promise<RepositoryResult<SafetyBackupSummary | null>> {
    return backupService.getSafetyBackupSummary();
  },

  async rollbackToSafetyBackup(
    options?: RollbackSafetyBackupOptions
  ): Promise<
    RepositoryResult<{ snapshot: ClinicDataSnapshot; restoredFrom: SafetyBackupSummary }>
  > {
    return backupService.rollbackToSafetyBackup(buildSnapshot, options);
  },

  async createClinicalTemplate(
    input: ClinicalTemplateInput
  ): Promise<RepositoryResult<ClinicalTemplate>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const errors = validateClinicalTemplateInput(input, store.clinicalTemplates ?? []);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const now = new Date().toISOString();
    const normalizedSections = input.sections.map((sec, sIdx) => ({
      id: sec.id || generateUuid(),
      title: sec.title.trim(),
      description: sec.description?.trim() || undefined,
      order: sIdx + 1,
      fields: sec.fields.map((f, fIdx) => ({
        ...f,
        id: f.id || generateUuid(),
        key: normalizeFieldKey(f.key || f.label),
        label: f.label.trim(),
        placeholder: f.placeholder?.trim() || undefined,
        helpText: f.helpText?.trim() || undefined,
        options:
          f.type === 'single_select' || f.type === 'multi_select'
            ? (f.options ?? []).map((o) => o.trim()).filter(Boolean)
            : undefined,
        order: fIdx + 1,
      })),
    }));

    const created: ClinicalTemplate = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      category: input.category,
      targetKind: input.targetKind,
      specialtyHint: input.specialtyHint?.trim() || undefined,
      description: input.description?.trim() || undefined,
      version: 1,
      active: input.active,
      isSystemDefault: false,
      sections: normalizedSections,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalTemplates: [...(store.clinicalTemplates ?? []), created],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: created };
  },

  async updateClinicalTemplate(
    templateId: EntityId,
    input: ClinicalTemplateInput
  ): Promise<RepositoryResult<ClinicalTemplate>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.clinicalTemplates ?? []).find((t) => t.id === templateId);
    if (!existing) {
      return { ok: false, error: 'Modelo clínico não encontrado.' };
    }

    const errors = validateClinicalTemplateInput(
      input,
      store.clinicalTemplates ?? [],
      templateId
    );
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const now = new Date().toISOString();
    const normalizedSections = input.sections.map((sec, sIdx) => ({
      id: sec.id || generateUuid(),
      title: sec.title.trim(),
      description: sec.description?.trim() || undefined,
      order: sIdx + 1,
      fields: sec.fields.map((f, fIdx) => ({
        ...f,
        id: f.id || generateUuid(),
        key: normalizeFieldKey(f.key || f.label),
        label: f.label.trim(),
        placeholder: f.placeholder?.trim() || undefined,
        helpText: f.helpText?.trim() || undefined,
        options:
          f.type === 'single_select' || f.type === 'multi_select'
            ? (f.options ?? []).map((o) => o.trim()).filter(Boolean)
            : undefined,
        order: fIdx + 1,
      })),
    }));

    // Version increments on template edit; historical ClinicalFormRecords keep snapshots & previous version number.
    const updated: ClinicalTemplate = {
      ...existing,
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      category: input.category,
      targetKind: input.targetKind,
      specialtyHint: input.specialtyHint?.trim() || undefined,
      description: input.description?.trim() || undefined,
      version: existing.version + 1,
      active: input.active,
      sections: normalizedSections,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalTemplates: (store.clinicalTemplates ?? []).map((t) =>
        t.id === templateId ? updated : t
      ),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async toggleClinicalTemplateActive(
    templateId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<ClinicalTemplate>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.clinicalTemplates ?? []).find((t) => t.id === templateId);
    if (!existing) {
      return { ok: false, error: 'Modelo clínico não encontrado.' };
    }

    const updated: ClinicalTemplate = {
      ...existing,
      active,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalTemplates: (store.clinicalTemplates ?? []).map((t) =>
        t.id === templateId ? updated : t
      ),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async deleteClinicalTemplate(templateId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.clinicalTemplates ?? []).find((t) => t.id === templateId);
    if (!existing) {
      return { ok: false, error: 'Modelo clínico não encontrado.' };
    }

    const ref = isClinicalTemplateReferenced(templateId, store.clinicalFormRecords ?? []);
    if (ref.referenced) {
      return {
        ok: false,
        error: `Este modelo está vinculado a ${ref.count} registro(s) clínico(s) e não pode ser excluído. Utilize a inativação para preservar o histórico.`,
      };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalTemplates: (store.clinicalTemplates ?? []).filter((t) => t.id !== templateId),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true };
  },

  async saveClinicalFormRecord(params: {
    recordId?: EntityId;
    input: ClinicalFormRecordInput;
    finalize: boolean;
    parentRecordId?: EntityId;
    effectivePermissions?: ReadonlySet<PermissionCode> | readonly PermissionCode[];
  }): Promise<RepositoryResult<ClinicalFormRecord>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    if (params.effectivePermissions && !canEditClinicalAlerts(params.effectivePermissions)) {
      return {
        ok: false,
        error: 'Perfil sem permissão clínica para salvar fichas ou formulários do prontuário.',
      };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const linkError = validateClinicalEntityLinks(store, {
      patientId: params.input.patientId,
      professionalId: params.input.professionalId,
      requireProfessional: true,
      appointmentId: params.input.appointmentId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }
    const template = (store.clinicalTemplates ?? []).find(
      (t) =>
        t.id === params.input.templateId &&
        t.organizationId === store.selectedOrganizationId &&
        t.clinicId === store.selectedClinicId
    );
    const errors = validateClinicalFormRecordInput(params.input, template, params.finalize);
    const firstError = Object.values(errors)[0];
    if (firstError || !template) {
      return { ok: false, error: firstError ?? 'Modelo clínico não encontrado no contexto ativo.' };
    }

    if (params.parentRecordId !== undefined && params.parentRecordId !== '') {
      if (!isValidEntityId(params.parentRecordId)) {
        return { ok: false, error: 'Identificador do registro original para retificação é inválido.' };
      }
      if (params.recordId && params.parentRecordId === params.recordId) {
        return { ok: false, error: 'Um registro clínico não pode retificar a si mesmo.' };
      }
      const parentRec = (store.clinicalFormRecords ?? []).find(
        (r) => r.id === params.parentRecordId
      );
      if (!parentRec) {
        return { ok: false, error: 'Registro clínico original não encontrado para retificação.' };
      }
      if (
        parentRec.organizationId !== store.selectedOrganizationId ||
        parentRec.clinicId !== store.selectedClinicId
      ) {
        return {
          ok: false,
          error: 'O registro clínico original não pertence à organização/clínica ativa.',
        };
      }
      if (parentRec.patientId !== params.input.patientId) {
        return {
          ok: false,
          error: 'Não é permitido vincular retificação a um registro de outro paciente.',
        };
      }
      if (parentRec.status !== 'finalized') {
        return {
          ok: false,
          error: 'Apenas fichas clínicas já finalizadas podem receber retificação vinculada.',
        };
      }
    }

    const now = new Date().toISOString();
    const fieldMetaMap = new Map(
      template.sections.flatMap((sec) =>
        sec.fields.map((f) => [f.key, { field: f, sectionTitle: sec.title }])
      )
    );

    const sanitizedResponses = params.input.responses.map((resp) => {
      const meta = fieldMetaMap.get(resp.fieldKey);
      return {
        ...resp,
        fieldId: meta?.field.id ?? resp.fieldId,
        fieldLabelSnapshot: meta?.field.label ?? resp.fieldLabelSnapshot,
        fieldTypeSnapshot: meta?.field.type ?? resp.fieldTypeSnapshot,
        sectionTitleSnapshot: meta?.sectionTitle ?? resp.sectionTitleSnapshot,
        details: resp.details?.trim() || undefined,
      };
    });

    let pediatricInformantSnapshot: PediatricInformantSnapshot | undefined;
    if (template.category === 'pediatria') {
      const patient = store.patients.find((p) => p.id === params.input.patientId);
      const legalFromContacts = (patient?.contactsGuardians ?? [])
        .filter((c) => c.isLegalGuardian)
        .map((c) => `${c.name}${c.relationship ? ` (${c.relationship})` : ''}`);
      const legalGuardiansSnapshot =
        legalFromContacts.length > 0
          ? legalFromContacts
          : patient?.guardianName?.trim()
            ? [patient.guardianName.trim()]
            : [];
      const informantItem = sanitizedResponses.find((r) => r.fieldKey === 'ped_informante');
      const informantName =
        typeof informantItem?.value === 'string' && informantItem.value.trim()
          ? informantItem.value.trim()
          : undefined;
      pediatricInformantSnapshot = {
        informantName,
        legalGuardiansSnapshot,
      };
    }

    if (params.recordId) {
      const existing = (store.clinicalFormRecords ?? []).find(
        (r) => r.id === params.recordId
      );
      if (!existing) {
        return { ok: false, error: 'Registro clínico não encontrado.' };
      }
      if (
        existing.organizationId !== store.selectedOrganizationId ||
        existing.clinicId !== store.selectedClinicId
      ) {
        return {
          ok: false,
          error: 'Este registro clínico pertence a outra organização/clínica e não pode ser alterado.',
        };
      }
      if (existing.patientId !== params.input.patientId) {
        return {
          ok: false,
          error: 'Não é permitido reatribuir um registro clínico para outro paciente.',
        };
      }
      if (existing.status === 'finalized') {
        return {
          ok: false,
          error:
            'Registros finalizados não podem ser sobrescritos pela interface. Utilize a retificação vinculada.',
        };
      }

      const updated: ClinicalFormRecord = {
        ...existing,
        professionalId: existing.professionalId,
        appointmentId: params.input.appointmentId || undefined,
        attendedAt: params.input.attendedAt,
        responses: sanitizedResponses,
        generalNotes: params.input.generalNotes?.trim() || undefined,
        implantTraceabilityPrep: params.input.implantTraceabilityPrep
          ? {
              plannedImplantSystem:
                params.input.implantTraceabilityPrep.plannedImplantSystem?.trim() || undefined,
              componentSlotNote:
                params.input.implantTraceabilityPrep.componentSlotNote?.trim() || undefined,
              futureLotTraceabilityReady: Boolean(
                params.input.implantTraceabilityPrep.futureLotTraceabilityReady
              ),
            }
          : existing.implantTraceabilityPrep,
        pediatricInformantSnapshot:
          pediatricInformantSnapshot ?? existing.pediatricInformantSnapshot,
        status: params.finalize ? 'finalized' : 'draft',
        finalizedAt: params.finalize ? now : undefined,
        updatedAt: now,
      };

      const saveRes = await clinicStoreRepository.saveStore({
        ...store,
        clinicalFormRecords: (store.clinicalFormRecords ?? []).map((r) =>
          r.id === existing.id ? updated : r
        ),
      });
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }
      return { ok: true, data: updated };
    }

    const created: ClinicalFormRecord = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: params.input.patientId,
      professionalId: params.input.professionalId,
      appointmentId: params.input.appointmentId || undefined,
      attendedAt: params.input.attendedAt,
      templateId: template.id,
      templateNameSnapshot: template.name,
      templateCategorySnapshot: template.category,
      templateVersion: template.version,
      status: params.finalize ? 'finalized' : 'draft',
      finalizedAt: params.finalize ? now : undefined,
      parentRecordId: params.parentRecordId,
      isRectification: Boolean(params.parentRecordId),
      responses: sanitizedResponses,
      generalNotes: params.input.generalNotes?.trim() || undefined,
      implantTraceabilityPrep: params.input.implantTraceabilityPrep
        ? {
            plannedImplantSystem:
              params.input.implantTraceabilityPrep.plannedImplantSystem?.trim() || undefined,
            componentSlotNote:
              params.input.implantTraceabilityPrep.componentSlotNote?.trim() || undefined,
            futureLotTraceabilityReady: Boolean(
              params.input.implantTraceabilityPrep.futureLotTraceabilityReady
            ),
          }
        : undefined,
      pediatricInformantSnapshot,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalFormRecords: [created, ...(store.clinicalFormRecords ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: created };
  },

  async savePatientClinicalAlerts(
    patientId: EntityId,
    professionalId: EntityId,
    entries: PatientClinicalAlertEntry[],
    options?: {
      effectivePermissions?: ReadonlySet<PermissionCode> | readonly PermissionCode[];
    }
  ): Promise<RepositoryResult<PatientClinicalAlertsRecord>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    if (options?.effectivePermissions && !canEditClinicalAlerts(options.effectivePermissions)) {
      return {
        ok: false,
        error: 'Perfil sem permissão clínica para alterar alertas clínicos do paciente.',
      };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const linkError = validateClinicalEntityLinks(store, {
      patientId,
      professionalId,
      requireProfessional: true,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }
    const now = new Date().toISOString();
    const list = store.patientClinicalAlerts ?? [];
    const existing = list.find(
      (a) =>
        a.patientId === patientId &&
        a.organizationId === store.selectedOrganizationId &&
        a.clinicId === store.selectedClinicId
    );

    const sanitizedEntries = entries.map((e) => ({
      category: e.category,
      status: e.status,
      details: e.status === 'present' ? e.details.trim() : '',
    }));

    for (const item of sanitizedEntries) {
      if (item.status === 'present' && !item.details) {
        return {
          ok: false,
          error: 'Descreva os detalhes sempre que marcar uma condição clínica como "Presente".',
        };
      }
    }

    const record: PatientClinicalAlertsRecord = existing
      ? {
          ...existing,
          updatedByProfessionalId: professionalId,
          entries: sanitizedEntries,
          updatedAt: now,
        }
      : {
          id: generateUuid(),
          organizationId: store.selectedOrganizationId,
          clinicId: store.selectedClinicId,
          patientId,
          updatedByProfessionalId: professionalId,
          entries: sanitizedEntries,
          contradictionResolutions: [],
          createdAt: now,
          updatedAt: now,
        };

    const nextList = existing
      ? list.map((a) => (a.id === existing.id ? record : a))
      : [record, ...list];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      patientClinicalAlerts: nextList,
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: record };
  },

  /**
   * HT-DEV-CZ-I005: Records an explicit clinician review resolving a contradiction
   * between clinical sources (legacy anamnesis, specialty template forms, dedicated alerts).
   * Preserves all historical sources untouched (no silent overwrite of finalized forms or legacy history).
   */
  async resolveClinicalAlertContradiction(params: {
    patientId: EntityId;
    professionalId: EntityId;
    category: ClinicalAlertCategory;
    chosenStatus: ClinicalAlertStatus;
    chosenDetails: string;
    resolutionNote: string;
    sourceSignature: string;
    effectivePermissions?: ReadonlySet<PermissionCode> | readonly PermissionCode[];
  }): Promise<RepositoryResult<PatientClinicalAlertsRecord>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    if (params.effectivePermissions && !canEditClinicalAlerts(params.effectivePermissions)) {
      return {
        ok: false,
        error: 'Perfil sem permissão clínica para revisar divergências de alertas clínicos.',
      };
    }
    const cleanNote = (params.resolutionNote ?? '').trim();
    if (!cleanNote) {
      return {
        ok: false,
        error: 'Informe uma justificativa clínica objetiva para registrar a revisão da divergência.',
      };
    }
    const cleanDetails = params.chosenStatus === 'present' ? (params.chosenDetails ?? '').trim() : '';
    if (params.chosenStatus === 'present' && !cleanDetails) {
      return {
        ok: false,
        error: 'Descreva os detalhes da condição quando confirmar a situação como "Condição presente".',
      };
    }
    if (!params.sourceSignature.trim()) {
      return {
        ok: false,
        error: 'Assinatura da divergência clínica ausente.',
      };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const linkError = validateClinicalEntityLinks(store, {
      patientId: params.patientId,
      professionalId: params.professionalId,
      requireProfessional: true,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    const now = new Date().toISOString();
    const prof = store.professionals.find((p) => p.id === params.professionalId);
    const list = store.patientClinicalAlerts ?? [];
    const existing = list.find(
      (a) =>
        a.patientId === params.patientId &&
        a.organizationId === store.selectedOrganizationId &&
        a.clinicId === store.selectedClinicId
    );

    const resolution: ClinicalAlertContradictionResolution = {
      id: generateUuid(),
      category: params.category,
      resolvedAt: now,
      resolvedByProfessionalId: params.professionalId,
      resolvedByName: prof?.name ?? 'Profissional responsável',
      chosenStatus: params.chosenStatus,
      chosenDetails: cleanDetails,
      resolutionNote: cleanNote,
      sourceSignature: params.sourceSignature.trim(),
    };

    const existingEntries = existing?.entries ?? [];
    const hasCategory = existingEntries.some((e) => e.category === params.category);
    const nextEntries: PatientClinicalAlertEntry[] = hasCategory
      ? existingEntries.map((e) =>
          e.category === params.category
            ? { category: params.category, status: params.chosenStatus, details: cleanDetails }
            : e
        )
      : [
          ...existingEntries,
          { category: params.category, status: params.chosenStatus, details: cleanDetails },
        ];

    const record: PatientClinicalAlertsRecord = existing
      ? {
          ...existing,
          updatedByProfessionalId: params.professionalId,
          entries: nextEntries,
          contradictionResolutions: [...(existing.contradictionResolutions ?? []), resolution],
          updatedAt: now,
        }
      : {
          id: generateUuid(),
          organizationId: store.selectedOrganizationId,
          clinicId: store.selectedClinicId,
          patientId: params.patientId,
          updatedByProfessionalId: params.professionalId,
          entries: nextEntries,
          contradictionResolutions: [resolution],
          createdAt: now,
          updatedAt: now,
        };

    const nextList = existing
      ? list.map((a) => (a.id === existing.id ? record : a))
      : [record, ...list];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      patientClinicalAlerts: nextList,
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: record };
  },

  async createClinicalDocument(input: {
    patientId: EntityId;
    professionalId: EntityId;
    appointmentId?: EntityId;
    title: string;
    documentType: ClinicalDocumentRecord['documentType'];
    content: string;
    finalize: boolean;
  }): Promise<RepositoryResult<ClinicalDocumentRecord>> {
    if (!input.title.trim() || !input.content.trim()) {
      return { ok: false, error: 'Título e conteúdo demonstrativo do documento são obrigatórios.' };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const linkError = validateClinicalEntityLinks(store, {
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }
    const now = new Date().toISOString();
    const created: ClinicalDocumentRecord = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId || undefined,
      title: input.title.trim(),
      documentType: input.documentType,
      content: input.content.trim(),
      status: input.finalize ? 'finalized' : 'draft',
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalDocuments: [created, ...(store.clinicalDocuments ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: created };
  },

  async finalizeClinicalDocument(
    documentId: EntityId
  ): Promise<RepositoryResult<ClinicalDocumentRecord>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.clinicalDocuments ?? []).find((d) => d.id === documentId);
    if (!existing) {
      return { ok: false, error: 'Documento demonstrativo não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Documento demonstrativo não pertence à organização/clínica ativa.',
      };
    }
    if (existing.status === 'finalized') {
      return {
        ok: false,
        error:
          'Este documento demonstrativo já foi finalizado e não pode ser sobrescrito ou refinalizado.',
      };
    }
    const linkError = validateClinicalEntityLinks(store, {
      patientId: existing.patientId,
      professionalId: existing.professionalId,
      appointmentId: existing.appointmentId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }
    const updated: ClinicalDocumentRecord = {
      ...existing,
      status: 'finalized',
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalDocuments: (store.clinicalDocuments ?? []).map((d) =>
        d.id === documentId ? updated : d
      ),
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async createClinicalAttachment(input: {
    patientId: EntityId;
    professionalId: EntityId;
    appointmentId?: EntityId;
    title: string;
    category: ClinicalAttachmentRecord['category'];
    fileNameDemo: string;
    recordedAt: string;
    notes?: string;
  }): Promise<RepositoryResult<ClinicalAttachmentRecord>> {
    if (!input.title.trim() || !input.fileNameDemo.trim()) {
      return { ok: false, error: 'Título e nome de referência do anexo são obrigatórios.' };
    }
    if (!isValidCivilDate(input.recordedAt)) {
      return { ok: false, error: 'Data de registro do anexo inválida.' };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const linkError = validateClinicalEntityLinks(store, {
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }
    const now = new Date().toISOString();
    const created: ClinicalAttachmentRecord = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId || undefined,
      title: input.title.trim(),
      category: input.category,
      fileNameDemo: input.fileNameDemo.trim(),
      recordedAt: input.recordedAt,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalAttachments: [created, ...(store.clinicalAttachments ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: created };
  },

  async saveOdontogramRecord(params: {
    recordId?: EntityId;
    input: OdontogramRecordInput;
    finalize: boolean;
    parentRecordId?: EntityId;
    effectivePermissions?: readonly PermissionCode[];
  }): Promise<RepositoryResult<OdontogramRecord>> {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    if (params.effectivePermissions) {
      const requiredPerm: PermissionCode = params.parentRecordId
        ? 'clinical_records.amend'
        : 'clinical_records.create';
      if (!params.effectivePermissions.includes(requiredPerm)) {
        return {
          ok: false,
          error: `Permissão insuficiente (${requiredPerm}) para registrar informações no odontograma.`,
        };
      }
      if (params.finalize && !params.effectivePermissions.includes('clinical_records.finalize')) {
        return {
          ok: false,
          error: 'Permissão insuficiente (clinical_records.finalize) para finalizar registro no odontograma.',
        };
      }
    }
    if (params.recordId !== undefined && !isValidEntityId(params.recordId)) {
      return { ok: false, error: 'Identificador do registro do odontograma inválido.' };
    }
    if (params.parentRecordId !== undefined && !isValidEntityId(params.parentRecordId)) {
      return {
        ok: false,
        error: 'Identificador do registro original do odontograma para retificação inválido.',
      };
    }
    if (params.recordId && params.parentRecordId && params.recordId === params.parentRecordId) {
      return {
        ok: false,
        error: 'Um registro do odontograma não pode retificar a si mesmo.',
      };
    }

    const errors = validateOdontogramRecordInput(params.input, params.finalize);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const linkError = validateClinicalEntityLinks(store, {
      patientId: params.input.patientId,
      professionalId: params.input.professionalId,
      requireProfessional: true,
      appointmentId: params.input.appointmentId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;

    // Validate optional procedure / treatment plan / stage / surgicalCase links
    let selectedProc: ProcedureCatalogItem | undefined;
    if (params.input.procedureId) {
      if (!isValidEntityId(params.input.procedureId)) {
        return { ok: false, error: 'Identificador de procedimento inválido.' };
      }
      selectedProc = (store.procedures ?? []).find((p) => p.id === params.input.procedureId);
      if (!selectedProc) {
        return { ok: false, error: 'Procedimento vinculado não encontrado no catálogo.' };
      }
      if (selectedProc.organizationId !== orgId || selectedProc.clinicId !== clinicId) {
        return {
          ok: false,
          error: 'Acesso negado: o procedimento vinculado não pertence à organização/clínica ativa.',
        };
      }
    }

    if (params.input.treatmentPlanId) {
      if (!isValidEntityId(params.input.treatmentPlanId)) {
        return { ok: false, error: 'Identificador do plano de tratamento vinculado inválido.' };
      }
      const linkedPlan = (store.treatmentPlans ?? []).find(
        (tp) => tp.id === params.input.treatmentPlanId
      );
      if (!linkedPlan) {
        return { ok: false, error: 'Plano de tratamento vinculado não encontrado.' };
      }
      if (linkedPlan.organizationId !== orgId || linkedPlan.clinicId !== clinicId) {
        return {
          ok: false,
          error: 'Acesso negado: o plano de tratamento não pertence à organização/clínica ativa.',
        };
      }
      if (linkedPlan.patientId !== params.input.patientId) {
        return {
          ok: false,
          error: 'Vínculo incompatível: o plano de tratamento pertence a outro paciente.',
        };
      }
      if (params.input.treatmentStageId) {
        const linkedStage = linkedPlan.stages.find((s) => s.id === params.input.treatmentStageId);
        if (!linkedStage) {
          return {
            ok: false,
            error: 'Etapa vinculada não pertence ao plano de tratamento informado.',
          };
        }
      }
    } else if (params.input.treatmentStageId) {
      return {
        ok: false,
        error: 'Informe o plano de tratamento correspondente ao vincular uma etapa no odontograma.',
      };
    }

    if (params.input.surgicalCaseId) {
      if (!isValidEntityId(params.input.surgicalCaseId)) {
        return { ok: false, error: 'Identificador do caso cirúrgico inválido.' };
      }
      const linkedCase = (store.surgicalCases ?? []).find(
        (sc) => sc.id === params.input.surgicalCaseId
      );
      if (!linkedCase) {
        return { ok: false, error: 'Caso cirúrgico vinculado não encontrado.' };
      }
      if (linkedCase.organizationId !== orgId || linkedCase.clinicId !== clinicId) {
        return {
          ok: false,
          error: 'Acesso negado: o caso cirúrgico não pertence à organização/clínica ativa.',
        };
      }
      if (linkedCase.patientId !== params.input.patientId) {
        return {
          ok: false,
          error: 'Vínculo incompatível: o caso cirúrgico pertence a outro paciente.',
        };
      }
    }

    const now = new Date().toISOString();
    const category =
      params.input.category ?? getDefaultCategoryForKind(params.input.kind);
    const uniqueTeeth = Array.from(new Set(params.input.teeth.map((t) => t.trim())));
    const uniqueSurfaces = Array.from(new Set(params.input.surfaces));

    if (params.recordId) {
      const existing = (store.odontogramRecords ?? []).find(
        (r) => r.id === params.recordId
      );
      if (!existing) {
        return { ok: false, error: 'Registro do odontograma não encontrado.' };
      }
      if (existing.organizationId !== orgId || existing.clinicId !== clinicId) {
        return {
          ok: false,
          error: 'Acesso negado: o registro do odontograma não pertence à organização/clínica ativa.',
        };
      }
      if (existing.status === 'finalized') {
        return {
          ok: false,
          error:
            'Registros finalizados do odontograma não podem ser sobrescritos. Utilize a opção de retificação vinculada.',
        };
      }
      if (params.input.patientId !== existing.patientId) {
        return {
          ok: false,
          error: 'Não é permitido reatribuir o paciente de um registro existente do odontograma.',
        };
      }
      if (params.input.professionalId !== existing.professionalId) {
        return {
          ok: false,
          error:
            'Não é permitido alterar a autoria profissional original de um registro do odontograma.',
        };
      }
      if (
        params.parentRecordId !== undefined &&
        params.parentRecordId !== existing.parentRecordId
      ) {
        return {
          ok: false,
          error:
            'Não é permitido alterar o vínculo de retificação original de um registro existente.',
        };
      }

      const nextProcName =
        params.input.procedureId === existing.procedureId
          ? existing.procedureNameSnapshot
          : selectedProc?.name;

      const updated: OdontogramRecord = {
        ...existing,
        dentitionMode: params.input.dentitionMode,
        teeth: uniqueTeeth,
        surfaces: uniqueSurfaces,
        kind: params.input.kind,
        category,
        description: params.input.description.trim(),
        professionalId: existing.professionalId,
        recordedAt: params.input.recordedAt,
        appointmentId: params.input.appointmentId || undefined,
        treatmentPlanId: params.input.treatmentPlanId || existing.treatmentPlanId,
        treatmentStageId: params.input.treatmentStageId || existing.treatmentStageId,
        procedureId: params.input.procedureId || undefined,
        surgicalCaseId: params.input.surgicalCaseId || existing.surgicalCaseId,
        procedureNameSnapshot: nextProcName,
        anatomicalRegion: params.input.anatomicalRegion?.trim() || undefined,
        isHistorical: params.input.isHistorical ?? existing.isHistorical,
        status: params.finalize ? 'finalized' : 'draft',
        finalizedAt: params.finalize ? now : undefined,
        updatedAt: now,
      };

      const saveRes = await clinicStoreRepository.saveStore({
        ...store,
        odontogramRecords: (store.odontogramRecords ?? []).map((r) =>
          r.id === existing.id ? updated : r
        ),
      });
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }
      return { ok: true, data: updated };
    }

    // Validate rectification parent when creating a linked amendment
    if (params.parentRecordId) {
      const parent = (store.odontogramRecords ?? []).find(
        (r) => r.id === params.parentRecordId
      );
      if (!parent) {
        return {
          ok: false,
          error: 'Registro original do odontograma para retificação não encontrado.',
        };
      }
      if (parent.organizationId !== orgId || parent.clinicId !== clinicId) {
        return {
          ok: false,
          error:
            'Acesso negado: o registro original para retificação não pertence à organização/clínica ativa.',
        };
      }
      if (parent.patientId !== params.input.patientId) {
        return {
          ok: false,
          error:
            'Vínculo incompatível: não é permitido retificar um registro pertencente a outro paciente.',
        };
      }
      if (parent.status !== 'finalized') {
        return {
          ok: false,
          error:
            'Apenas registros finalizados do odontograma podem receber retificação vinculada.',
        };
      }
    }

    const created: OdontogramRecord = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId,
      patientId: params.input.patientId,
      dentitionMode: params.input.dentitionMode,
      teeth: uniqueTeeth,
      surfaces: uniqueSurfaces,
      kind: params.input.kind,
      category,
      description: params.input.description.trim(),
      professionalId: params.input.professionalId,
      recordedAt: params.input.recordedAt,
      status: params.finalize ? 'finalized' : 'draft',
      finalizedAt: params.finalize ? now : undefined,
      appointmentId: params.input.appointmentId || undefined,
      treatmentPlanId: params.input.treatmentPlanId || undefined,
      treatmentStageId: params.input.treatmentStageId || undefined,
      procedureId: selectedProc?.id ?? (params.input.procedureId || undefined),
      surgicalCaseId: params.input.surgicalCaseId || undefined,
      procedureNameSnapshot: selectedProc?.name,
      parentRecordId: params.parentRecordId,
      isRectification: Boolean(params.parentRecordId),
      anatomicalRegion: params.input.anatomicalRegion?.trim() || undefined,
      isHistorical: params.input.isHistorical || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      odontogramRecords: [created, ...(store.odontogramRecords ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: created };
  },

  async addProcedureStageFromOdontogram(params: {
    patientId: EntityId;
    professionalId: EntityId;
    dentitionMode: DentitionMode;
    teeth: string[];
    surfaces: ToothSurface[];
    procedureId?: EntityId;
    customTitle?: string;
    existingPlanId?: EntityId;
    newPlanTitle?: string;
    alternativeId?: EntityId;
    phaseName?: string;
    phaseOrder?: number;
    anatomicalRegion?: string;
    dependsOnStageIds?: EntityId[];
    sourceOdontogramRecordId?: EntityId;
    description?: string;
    recordedAt: string;
    finalizeRecord?: boolean;
    effectivePermissions?: readonly PermissionCode[];
  }): Promise<
    RepositoryResult<{ plan: TreatmentPlan; stage: TreatmentPlanStage; record: OdontogramRecord }>
  > {
    const crossModuleError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (crossModuleError) {
      return { ok: false, error: crossModuleError };
    }
    if (params.effectivePermissions) {
      if (!params.effectivePermissions.includes('clinical_records.create')) {
        return {
          ok: false,
          error: 'Permissão insuficiente (clinical_records.create) para planejar etapa pelo odontograma.',
        };
      }
      if (
        params.finalizeRecord &&
        !params.effectivePermissions.includes('clinical_records.finalize')
      ) {
        return {
          ok: false,
          error:
            'Permissão insuficiente (clinical_records.finalize) para finalizar o registro no odontograma.',
        };
      }
    }

    const anatomyCheck = validateTeethAndSurfaces({
      dentitionMode: params.dentitionMode,
      teeth: params.teeth,
      surfaces: params.surfaces,
    });
    if (anatomyCheck.dentitionError || anatomyCheck.teethError || anatomyCheck.surfacesError) {
      return {
        ok: false,
        error:
          anatomyCheck.dentitionError ?? anatomyCheck.teethError ?? anatomyCheck.surfacesError!,
      };
    }

    const dtCheck = validateClinicalDateTime(params.recordedAt);
    if (!dtCheck.valid) {
      return { ok: false, error: dtCheck.error ?? 'Data e horário inválidos.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const linkError = validateClinicalEntityLinks(store, {
      patientId: params.patientId,
      professionalId: params.professionalId,
      requireProfessional: true,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }

    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;

    let proc: ProcedureCatalogItem | undefined;
    if (params.procedureId) {
      proc = (store.procedures ?? []).find((p) => p.id === params.procedureId);
      if (!proc) {
        return { ok: false, error: 'Procedimento do catálogo não encontrado.' };
      }
      if (proc.organizationId !== orgId || proc.clinicId !== clinicId) {
        return {
          ok: false,
          error: 'Acesso negado: o procedimento não pertence à organização/clínica ativa.',
        };
      }
    }

    if (params.sourceOdontogramRecordId) {
      const sourceRec = (store.odontogramRecords ?? []).find(
        (r) => r.id === params.sourceOdontogramRecordId
      );
      if (!sourceRec) {
        return { ok: false, error: 'Achado de origem no odontograma não encontrado.' };
      }
      if (sourceRec.organizationId !== orgId || sourceRec.clinicId !== clinicId) {
        return {
          ok: false,
          error: 'Acesso negado: o achado do odontograma não pertence à organização/clínica ativa.',
        };
      }
      if (sourceRec.patientId !== params.patientId) {
        return {
          ok: false,
          error: 'Vínculo incompatível: o achado do odontograma pertence a outro paciente.',
        };
      }
      if (sourceRec.status !== 'finalized') {
        return {
          ok: false,
          error:
            'Apenas achados do odontograma confirmados (finalizados) pelo profissional podem originar etapas no plano de tratamento.',
        };
      }
    }

    const procLabel = proc?.name ?? params.customTitle?.trim();
    if (!procLabel) {
      return {
        ok: false,
        error: 'Selecione um procedimento do catálogo ou informe um título para a etapa.',
      };
    }

    const uniqueTeeth = Array.from(new Set(params.teeth.map((t) => t.trim())));
    const uniqueSurfaces = Array.from(new Set(params.surfaces));
    const teethLabel = uniqueTeeth.join(', ');
    const surfacesLabel = uniqueSurfaces.join('/');
    const stageTitle = `${procLabel} — Dente(s) ${teethLabel} (${surfacesLabel})`;
    const now = new Date().toISOString();

    const newStageId = generateUuid();
    let targetPlan: TreatmentPlan | undefined;
    let nextPlans: TreatmentPlan[];

    const newStage: TreatmentPlanStage = {
      id: newStageId,
      order: 1,
      procedureId: proc?.id,
      procedureNameSnapshot: procLabel,
      title: stageTitle,
      description: params.description?.trim() || undefined,
      professionalId: params.professionalId,
      plannedDurationMinutes: proc?.defaultDurationMinutes,
      status: 'planejada',
      alternativeId: params.alternativeId || undefined,
      phaseName: params.phaseName?.trim() || undefined,
      phaseOrder: params.phaseOrder,
      dependsOnStageIds:
        params.dependsOnStageIds && params.dependsOnStageIds.length > 0
          ? Array.from(new Set(params.dependsOnStageIds))
          : undefined,
      anatomicalRegion: params.anatomicalRegion?.trim() || undefined,
      teeth: uniqueTeeth,
      surfaces: uniqueSurfaces,
      sourceOdontogramRecordId: params.sourceOdontogramRecordId || undefined,
      notes: `Originado pelo odontograma — Dente(s) FDI: ${teethLabel} · Faces: ${surfacesLabel}.`,
    };

    if (params.existingPlanId) {
      const found = (store.treatmentPlans ?? []).find((tp) => tp.id === params.existingPlanId);
      if (!found) {
        return { ok: false, error: 'Plano de tratamento selecionado não encontrado.' };
      }
      if (found.organizationId !== orgId || found.clinicId !== clinicId) {
        return {
          ok: false,
          error: 'Acesso negado: o plano de tratamento não pertence à organização/clínica ativa.',
        };
      }
      if (found.patientId !== params.patientId) {
        return {
          ok: false,
          error: 'Vínculo incompatível: o plano de tratamento pertence a outro paciente.',
        };
      }

      newStage.order = found.stages.length + 1;
      const candidateStages = [...found.stages, newStage];
      const duplicates = findDuplicateTreatmentStages(candidateStages);
      if (duplicates.length > 0) {
        return {
          ok: false,
          error:
            'Etapa duplicada detectada: este plano já possui uma etapa ativa equivalente para este elemento/achado na mesma alternativa.',
        };
      }

      const planValidation = validateTreatmentPlanInput(
        {
          patientId: found.patientId,
          responsibleProfessionalId: found.responsibleProfessionalId,
          title: found.title,
          objective: found.objective,
          specialty: found.specialty,
          status: found.status,
          alternatives: found.alternatives,
          selectedAlternativeId: found.selectedAlternativeId,
          stages: candidateStages,
          generalNotes: found.generalNotes,
          financialPrep: found.financialPrep,
        },
        found
      );
      const firstPlanErr = Object.values(planValidation)[0];
      if (firstPlanErr) {
        return { ok: false, error: firstPlanErr };
      }

      targetPlan = {
        ...found,
        stages: candidateStages,
        updatedAt: now,
      };
      nextPlans = (store.treatmentPlans ?? []).map((tp) =>
        tp.id === found.id ? targetPlan! : tp
      );
    } else {
      const planId = generateUuid();
      targetPlan = {
        id: planId,
        organizationId: orgId,
        clinicId,
        patientId: params.patientId,
        responsibleProfessionalId: params.professionalId,
        title: params.newPlanTitle?.trim() || 'Plano Odontológico (via Odontograma)',
        objective: `Planejamento odontológico iniciado a partir do odontograma para elemento(s) ${teethLabel}.`,
        specialty: proc?.specialty ?? 'Odontologia Clínica',
        status: 'rascunho',
        stages: [newStage],
        clinicalIndicationAt: now,
        clinicalIndicationByProfessionalId: params.professionalId,
        generalNotes: 'Criado a partir de seleção no odontograma demonstrativo.',
        createdAt: now,
        updatedAt: now,
      };
      const planValidation = validateTreatmentPlanInput({
        patientId: targetPlan.patientId,
        responsibleProfessionalId: targetPlan.responsibleProfessionalId,
        title: targetPlan.title,
        objective: targetPlan.objective,
        specialty: targetPlan.specialty,
        status: targetPlan.status,
        stages: targetPlan.stages,
      });
      const firstPlanErr = Object.values(planValidation)[0];
      if (firstPlanErr) {
        return { ok: false, error: firstPlanErr };
      }
      nextPlans = [targetPlan, ...(store.treatmentPlans ?? [])];
    }

    const createdRecord: OdontogramRecord = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId,
      patientId: params.patientId,
      dentitionMode: params.dentitionMode,
      teeth: uniqueTeeth,
      surfaces: uniqueSurfaces,
      kind: 'procedimento_planejado',
      category: 'procedimento_planejado',
      description:
        params.description?.trim() ||
        `Planejado no plano "${targetPlan.title}": ${stageTitle}.`,
      professionalId: params.professionalId,
      recordedAt: params.recordedAt,
      status: params.finalizeRecord ? 'finalized' : 'draft',
      finalizedAt: params.finalizeRecord ? now : undefined,
      treatmentPlanId: targetPlan.id,
      treatmentStageId: newStageId,
      procedureId: proc?.id,
      procedureNameSnapshot: procLabel,
      anatomicalRegion: params.anatomicalRegion?.trim() || undefined,
      isRectification: false,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      treatmentPlans: nextPlans,
      odontogramRecords: [createdRecord, ...(store.odontogramRecords ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }

    const createdStage = targetPlan.stages.find((s) => s.id === newStageId)!;
    return {
      ok: true,
      data: {
        plan: targetPlan,
        stage: createdStage,
        record: createdRecord,
      },
    };
  },

  /**
   * HT-DEV-CZ-I006: Creates a treatment plan stage directly from an existing
   * clinician-confirmed (finalized) odontogram finding without modifying the
   * finalized finding record and keeping clinical indication independent from
   * commercial acceptance, consent, and execution.
   */
  async createTreatmentStageFromOdontogramFinding(params: {
    sourceOdontogramRecordId: EntityId;
    professionalId?: EntityId;
    procedureId?: EntityId;
    customTitle?: string;
    existingPlanId?: EntityId;
    newPlanTitle?: string;
    alternativeId?: EntityId;
    phaseName?: string;
    phaseOrder?: number;
    anatomicalRegion?: string;
    dependsOnStageIds?: EntityId[];
    description?: string;
    recordedAt: string;
    finalizePlannedRecord?: boolean;
    effectivePermissions?: readonly PermissionCode[];
  }): Promise<
    RepositoryResult<{ plan: TreatmentPlan; stage: TreatmentPlanStage; record: OdontogramRecord }>
  > {
    if (!isValidEntityId(params.sourceOdontogramRecordId)) {
      return { ok: false, error: 'Identificador do achado no odontograma inválido.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Falha ao acessar o armazenamento local.' };
    }
    const store = storeRes.data;
    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) {
      return { ok: false, error: scopeError };
    }

    const finding = (store.odontogramRecords ?? []).find(
      (r) => r.id === params.sourceOdontogramRecordId
    );
    if (!finding) {
      return { ok: false, error: 'Achado do odontograma não encontrado.' };
    }
    if (
      finding.organizationId !== store.selectedOrganizationId ||
      finding.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'Acesso negado: o achado do odontograma não pertence à organização/clínica ativa.',
      };
    }
    if (finding.status !== 'finalized') {
      return {
        ok: false,
        error:
          'Somente achados do odontograma confirmados (finalizados) pelo profissional podem gerar etapas no plano de tratamento.',
      };
    }

    return this.addProcedureStageFromOdontogram({
      patientId: finding.patientId,
      professionalId: params.professionalId ?? finding.professionalId,
      dentitionMode: finding.dentitionMode,
      teeth: finding.teeth,
      surfaces: finding.surfaces,
      procedureId: params.procedureId ?? finding.procedureId,
      customTitle:
        params.customTitle ??
        finding.procedureNameSnapshot ??
        `Tratamento para achado (${finding.kind})`,
      existingPlanId: params.existingPlanId,
      newPlanTitle: params.newPlanTitle,
      alternativeId: params.alternativeId,
      phaseName: params.phaseName,
      phaseOrder: params.phaseOrder,
      anatomicalRegion: params.anatomicalRegion ?? finding.anatomicalRegion,
      dependsOnStageIds: params.dependsOnStageIds,
      sourceOdontogramRecordId: finding.id,
      description: params.description ?? finding.description,
      recordedAt: params.recordedAt,
      finalizeRecord: params.finalizePlannedRecord ?? false,
      effectivePermissions: params.effectivePermissions,
    });
  },

  async createVitalSignsRecord(
    input: VitalSignsInput
  ): Promise<
    RepositoryResult<VitalSignsRecord> & {
      unusualValues?: string[];
      requiresOutOfRangeConfirmation?: boolean;
    }
  > {
    const validation = validateVitalSignsInput(input);
    const firstError = Object.values(validation.errors)[0];
    if (firstError) {
      return { ok: false, error: firstError };
    }

    if (validation.requiresOutOfRangeConfirmation) {
      return {
        ok: false,
        error:
          'Valores incomuns identificados. Confirme explicitamente os números aferidos antes de salvar.',
        unusualValues: validation.unusualValues,
        requiresOutOfRangeConfirmation: true,
      };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const linkError = validateClinicalEntityLinks(store, {
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId,
    });
    if (linkError) {
      return { ok: false, error: linkError };
    }
    const now = new Date().toISOString();

    const created: VitalSignsRecord = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId || undefined,
      measuredAt: input.measuredAt,
      systolicMmHg: input.systolicMmHg,
      diastolicMmHg: input.diastolicMmHg,
      heartRateBpm: input.heartRateBpm,
      respiratoryRateIrpm: input.respiratoryRateIrpm,
      temperatureC: input.temperatureC,
      oxygenSaturationPct: input.oxygenSaturationPct,
      weightKg: input.weightKg,
      heightCm: input.heightCm,
      headCircumferenceCm: input.headCircumferenceCm,
      bmiKgM2: validation.bmiKgM2,
      outOfRangeConfirmed: validation.unusualValues.length > 0 ? Boolean(input.outOfRangeConfirmed) : undefined,
      outOfRangeNotes:
        validation.unusualValues.length > 0 ? input.outOfRangeNotes?.trim() || undefined : undefined,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      vitalSignsRecords: [created, ...(store.vitalSignsRecords ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: created };
  },

  // =========================================================================
  // PACOTE 009-A — FUNDAÇÃO FINANCEIRA (Contas, Categorias, Centros, Meios)
  // =========================================================================

  async createFinancialAccount(
    input: FinancialAccountInput
  ): Promise<RepositoryResult<FinancialAccount>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const accounts = store.financialAccounts ?? [];
    const errors = validateFinancialAccountInput(input, accounts);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const now = new Date().toISOString();
    const activeClinic = store.clinics.find((c) => c.id === store.selectedClinicId);
    const defaultOpeningDate = getTodayIsoDate(activeClinic?.timezone);
    const created: FinancialAccount = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      name: input.name.trim(),
      type: input.type,
      institutionDemo: input.institutionDemo?.trim() || undefined,
      initialBalanceCents: Math.round(input.initialBalanceCents),
      initialBalanceDate: input.initialBalanceDate?.trim() || defaultOpeningDate,
      initialBalanceDateSource: 'configured',
      active: input.active,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      financialAccounts: [...accounts, created],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  async updateFinancialAccount(
    accountId: EntityId,
    input: FinancialAccountInput
  ): Promise<RepositoryResult<FinancialAccount>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const accounts = store.financialAccounts ?? [];
    const existing = accounts.find((a) => a.id === accountId);
    if (!existing) return { ok: false, error: 'Conta financeira não encontrada.' };

    const errors = validateFinancialAccountInput(input, accounts, accountId);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const activeClinic = store.clinics.find((c) => c.id === store.selectedClinicId);
    const resolvedOpeningDate =
      input.initialBalanceDate?.trim() ||
      existing.initialBalanceDate ||
      getTodayIsoDate(activeClinic?.timezone);

    const updated: FinancialAccount = {
      ...existing,
      name: input.name.trim(),
      type: input.type,
      institutionDemo: input.institutionDemo?.trim() || undefined,
      initialBalanceCents: Math.round(input.initialBalanceCents),
      initialBalanceDate: resolvedOpeningDate,
      initialBalanceDateSource: 'configured',
      active: input.active,
      notes: input.notes?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      financialAccounts: accounts.map((a) => (a.id === accountId ? updated : a)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async toggleFinancialAccountActive(
    accountId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<FinancialAccount>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const accounts = store.financialAccounts ?? [];
    const existing = accounts.find((a) => a.id === accountId);
    if (!existing) return { ok: false, error: 'Conta financeira não encontrada.' };

    const updated: FinancialAccount = {
      ...existing,
      active,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      financialAccounts: accounts.map((a) => (a.id === accountId ? updated : a)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async adjustFinancialAccountBalance(
    input: ManualBalanceAdjustmentInput,
    actor?: { userId?: EntityId; name?: string }
  ): Promise<RepositoryResult<FinancialMovement>> {
    const errors = validateManualBalanceAdjustmentInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const account = (store.financialAccounts ?? []).find((a) => a.id === input.accountId);
    if (!account) return { ok: false, error: 'Conta financeira não encontrada.' };

    const now = new Date().toISOString();
    const movement: FinancialMovement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      accountId: account.id,
      direction: input.direction,
      origin: 'ajuste_manual',
      amountCents: Math.round(input.amountCents),
      occurredAt: input.occurredAt,
      competenceDate: input.occurredAt,
      sourceType: 'manual_adjustment',
      sourceId: generateUuid(),
      description: `Ajuste manual de saldo — ${account.name}`,
      justification: input.justification.trim(),
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: false,
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      financialMovements: [movement, ...(store.financialMovements ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: movement };
  },

  async createFinancialCategory(
    input: FinancialCategoryInput
  ): Promise<RepositoryResult<FinancialCategory>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const categories = store.financialCategories ?? [];
    const errors = validateFinancialCategoryInput(input, categories);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const now = new Date().toISOString();
    const created: FinancialCategory = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      name: input.name.trim(),
      kind: input.kind,
      expenseBehavior:
        input.kind === 'expense' ? input.expenseBehavior ?? 'unclassified' : undefined,
      active: input.active,
      isSystemDefault: false,
      description: input.description?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      financialCategories: [...categories, created],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  async updateFinancialCategory(
    categoryId: EntityId,
    input: FinancialCategoryInput
  ): Promise<RepositoryResult<FinancialCategory>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const categories = store.financialCategories ?? [];
    const existing = categories.find((c) => c.id === categoryId);
    if (!existing) return { ok: false, error: 'Categoria financeira não encontrada.' };

    const errors = validateFinancialCategoryInput(input, categories, categoryId);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const updated: FinancialCategory = {
      ...existing,
      name: input.name.trim(),
      kind: input.kind,
      expenseBehavior:
        input.kind === 'expense' ? input.expenseBehavior ?? 'unclassified' : undefined,
      active: input.active,
      description: input.description?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      financialCategories: categories.map((c) => (c.id === categoryId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async toggleFinancialCategoryActive(
    categoryId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<FinancialCategory>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const categories = store.financialCategories ?? [];
    const existing = categories.find((c) => c.id === categoryId);
    if (!existing) return { ok: false, error: 'Categoria financeira não encontrada.' };

    const updated: FinancialCategory = {
      ...existing,
      active,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      financialCategories: categories.map((c) => (c.id === categoryId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async deleteFinancialCategory(categoryId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const categories = store.financialCategories ?? [];
    const existing = categories.find((c) => c.id === categoryId);
    if (!existing) return { ok: false, error: 'Categoria financeira não encontrada.' };

    if (isFinancialCategoryReferenced(store, categoryId)) {
      return {
        ok: false,
        error:
          'Esta categoria possui títulos ou movimentações vinculadas e não pode ser excluída. Utilize a opção Inativar.',
      };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      financialCategories: categories.filter((c) => c.id !== categoryId),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true };
  },

  async createCostCenter(input: CostCenterInput): Promise<RepositoryResult<CostCenter>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const costCenters = store.costCenters ?? [];
    const errors = validateCostCenterInput(input, costCenters);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const now = new Date().toISOString();
    const created: CostCenter = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      code: input.code?.trim() || undefined,
      name: input.name.trim(),
      description: input.description?.trim() || undefined,
      active: input.active,
      futureAllocationReady: true,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      costCenters: [...costCenters, created],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  async updateCostCenter(
    costCenterId: EntityId,
    input: CostCenterInput
  ): Promise<RepositoryResult<CostCenter>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const costCenters = store.costCenters ?? [];
    const existing = costCenters.find((cc) => cc.id === costCenterId);
    if (!existing) return { ok: false, error: 'Centro de custo não encontrado.' };

    const errors = validateCostCenterInput(input, costCenters, costCenterId);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const updated: CostCenter = {
      ...existing,
      code: input.code?.trim() || undefined,
      name: input.name.trim(),
      description: input.description?.trim() || undefined,
      active: input.active,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      costCenters: costCenters.map((cc) => (cc.id === costCenterId ? updated : cc)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async toggleCostCenterActive(
    costCenterId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<CostCenter>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const costCenters = store.costCenters ?? [];
    const existing = costCenters.find((cc) => cc.id === costCenterId);
    if (!existing) return { ok: false, error: 'Centro de custo não encontrado.' };

    const updated: CostCenter = {
      ...existing,
      active,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      costCenters: costCenters.map((cc) => (cc.id === costCenterId ? updated : cc)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async deleteCostCenter(costCenterId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const costCenters = store.costCenters ?? [];
    const existing = costCenters.find((cc) => cc.id === costCenterId);
    if (!existing) return { ok: false, error: 'Centro de custo não encontrado.' };

    if (isCostCenterReferenced(store, costCenterId)) {
      return {
        ok: false,
        error:
          'Este centro de custo possui lançamentos vinculados e não pode ser excluído. Utilize Inativar.',
      };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      costCenters: costCenters.filter((cc) => cc.id !== costCenterId),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true };
  },

  async createPaymentMethod(
    input: PaymentMethodInput
  ): Promise<RepositoryResult<PaymentMethodConfig>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const methods = store.paymentMethods ?? [];
    const errors = validatePaymentMethodInput(input, methods);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const now = new Date().toISOString();
    const created: PaymentMethodConfig = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      name: input.name.trim(),
      kind: input.kind,
      supportsInstallments: input.supportsInstallments,
      requiresCardSettlement: input.requiresCardSettlement,
      defaultSettlementDays: Math.round(input.defaultSettlementDays),
      defaultFeeBp: Math.round(input.defaultFeeBp),
      defaultAccountId: input.defaultAccountId || undefined,
      active: input.active,
      isSystemDefault: false,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      paymentMethods: [...methods, created],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  async updatePaymentMethod(
    methodId: EntityId,
    input: PaymentMethodInput
  ): Promise<RepositoryResult<PaymentMethodConfig>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const methods = store.paymentMethods ?? [];
    const existing = methods.find((m) => m.id === methodId);
    if (!existing) return { ok: false, error: 'Meio de pagamento não encontrado.' };

    const errors = validatePaymentMethodInput(input, methods, methodId);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const updated: PaymentMethodConfig = {
      ...existing,
      name: input.name.trim(),
      kind: input.kind,
      supportsInstallments: input.supportsInstallments,
      requiresCardSettlement: input.requiresCardSettlement,
      defaultSettlementDays: Math.round(input.defaultSettlementDays),
      defaultFeeBp: Math.round(input.defaultFeeBp),
      defaultAccountId: input.defaultAccountId || undefined,
      active: input.active,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      paymentMethods: methods.map((m) => (m.id === methodId ? updated : m)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async togglePaymentMethodActive(
    methodId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<PaymentMethodConfig>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const methods = store.paymentMethods ?? [];
    const existing = methods.find((m) => m.id === methodId);
    if (!existing) return { ok: false, error: 'Meio de pagamento não encontrado.' };

    const updated: PaymentMethodConfig = {
      ...existing,
      active,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      paymentMethods: methods.map((m) => (m.id === methodId ? updated : m)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  // =========================================================================
  // PACOTE 009-B — CONTAS A RECEBER, PARCELAS, RECEBIMENTOS E CARTÕES
  // =========================================================================

  async createReceivableTitle(
    input: CreateReceivableInput,
    options?: { effectivePermissions?: readonly PermissionCode[] }
  ): Promise<RepositoryResult<ReceivableTitle>> {
    const modeError = getIncompatibleCrossModuleWriteError('finance');
    if (modeError) return { ok: false, error: modeError };

    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('finance.manage_budgets') &&
      !options.effectivePermissions.includes('finance.register_receipt')
    ) {
      return { ok: false, error: 'Permissão insuficiente para criar título a receber.' };
    }

    const errors = validateCreateReceivableInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    // Prevent generating receivables from non-accepted budgets or duplicating active receivables for the same budget family
    if (input.budgetId) {
      const linkedBudget = (store.budgets ?? []).find((b) => b.id === input.budgetId);
      if (!linkedBudget || linkedBudget.organizationId !== store.selectedOrganizationId) {
        return { ok: false, error: 'Orçamento vinculado não encontrado na organização ativa.' };
      }
      if (linkedBudget.status !== 'aceito') {
        return {
          ok: false,
          error: 'Contas a receber vinculadas a orçamento só podem ser geradas após aceite explícito.',
        };
      }
      const familyId = linkedBudget.budgetFamilyId ?? linkedBudget.id;
      const familyIds = new Set(
        (store.budgets ?? [])
          .filter((b) => (b.budgetFamilyId ?? b.id) === familyId)
          .map((b) => b.id)
      );
      const duplicate = (store.receivableTitles ?? []).find(
        (t) => t.status !== 'cancelada' && t.budgetId && familyIds.has(t.budgetId)
      );
      if (duplicate) {
        return {
          ok: false,
          error: 'Já existe um título a receber ativo para este orçamento. Geração duplicada bloqueada.',
        };
      }
    }

    const category = (store.financialCategories ?? []).find((c) => c.id === input.categoryId);
    if (!category || category.kind !== 'income') {
      return { ok: false, error: 'Selecione uma categoria financeira de receita válida.' };
    }

    const clinic =
      store.clinics.find((c) => c.id === store.selectedClinicId) ?? store.clinics[0];
    const todayIso = getTodayIsoDate(clinic?.timezone);
    const now = new Date().toISOString();

    const proc = input.procedureId
      ? (store.procedures ?? []).find((p) => p.id === input.procedureId)
      : undefined;

    const installments = buildInstallmentsForReceivable(input, todayIso);
    const netAmountCents = computeNetAmountCents(
      input.grossAmountCents,
      input.discountCents,
      input.additionCents
    );

    const created: ReceivableTitle = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId || undefined,
      professionalId: input.professionalId || undefined,
      appointmentId: input.appointmentId || undefined,
      treatmentPlanId: input.treatmentPlanId || undefined,
      budgetId: input.budgetId || undefined,
      procedureId: proc?.id ?? (input.procedureId || undefined),
      procedureNameSnapshot: input.procedureNameSnapshot?.trim() || proc?.name,
      categoryId: category.id,
      costCenterId: input.costCenterId || undefined,
      origin: input.origin,
      description: input.description.trim(),
      grossAmountCents: Math.round(input.grossAmountCents),
      discountCents: Math.round(input.discountCents),
      additionCents: Math.round(input.additionCents),
      netAmountCents,
      issueDate: input.issueDate,
      competenceDate: input.competenceDate,
      dueDate: installments[0]?.dueDate ?? input.firstDueDate,
      paymentMethodId: input.paymentMethodId || undefined,
      financialResponsibleName: input.financialResponsibleName?.trim() || undefined,
      installments,
      status: deriveReceivableTitleStatus(installments, false, todayIso),
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const nextTitles = [created, ...(store.receivableTitles ?? [])];
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      receivableTitles: nextTitles,
      receivableInstallments: nextTitles.flatMap((t) => t.installments),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  /**
   * Concede desconto comercial adicional sobre saldo em aberto de um título a receber,
   * reduzindo apenas parcelas com saldo pendente (em centavos inteiros) sem jamais
   * reduzir o valor líquido abaixo do montante já recebido.
   */
  async applyReceivableDiscount(
    receivableTitleId: EntityId,
    additionalDiscountCents: MoneyCents,
    reason: string,
    options?: { effectivePermissions?: readonly PermissionCode[] }
  ): Promise<RepositoryResult<ReceivableTitle>> {
    const modeError = getIncompatibleCrossModuleWriteError('finance');
    if (modeError) return { ok: false, error: modeError };

    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('finance.manage_budgets') &&
      !options.effectivePermissions.includes('finance.register_receipt')
    ) {
      return { ok: false, error: 'Permissão insuficiente para conceder desconto em título a receber.' };
    }

    if (!Number.isInteger(additionalDiscountCents) || additionalDiscountCents <= 0) {
      return { ok: false, error: 'Informe um desconto válido maior que zero em centavos inteiros.' };
    }
    if (!reason.trim()) {
      return { ok: false, error: 'Informe a justificativa do desconto concedido.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const list = store.receivableTitles ?? [];
    const target = list.find((t) => t.id === receivableTitleId);
    if (!target || target.organizationId !== store.selectedOrganizationId) {
      return { ok: false, error: 'Título a receber não encontrado na organização ativa.' };
    }
    if (target.status === 'cancelada') {
      return { ok: false, error: 'Não é permitido conceder desconto em título cancelado.' };
    }

    const totalOutstanding = target.installments.reduce(
      (sum, inst) => sum + Math.max(0, inst.amountCents - inst.paidAmountCents),
      0
    );
    if (totalOutstanding <= 0) {
      return { ok: false, error: 'Título já quitado integralmente não possui saldo em aberto para desconto.' };
    }
    if (additionalDiscountCents > totalOutstanding) {
      return {
        ok: false,
        error: 'O desconto não pode exceder o saldo em aberto do título (valores já recebidos exigem estorno/devolução).',
      };
    }

    const clinic =
      store.clinics.find((c) => c.id === store.selectedClinicId) ?? store.clinics[0];
    const todayIso = getTodayIsoDate(clinic?.timezone);
    const now = new Date().toISOString();

    // Deduct greedily from the latest open installments backward so earliest due installments remain predictable
    let remainingDiscount = additionalDiscountCents;
    const reversedInstallments = [...target.installments].reverse().map((inst) => {
      if (remainingDiscount <= 0) return inst;
      const open = Math.max(0, inst.amountCents - inst.paidAmountCents);
      if (open <= 0) return inst;
      const cut = Math.min(open, remainingDiscount);
      remainingDiscount -= cut;
      const nextAmt = inst.amountCents - cut;
      const nextStatus = deriveInstallmentStatus(
        {
          amountCents: nextAmt,
          paidAmountCents: inst.paidAmountCents,
          dueDate: inst.dueDate,
        },
        false,
        todayIso
      );
      return {
        ...inst,
        amountCents: nextAmt,
        status: nextStatus,
        updatedAt: now,
      };
    });
    const updatedInstallments = reversedInstallments.reverse();
    const nextDiscountCents = target.discountCents + additionalDiscountCents;
    const nextNetAmountCents = computeNetAmountCents(
      target.grossAmountCents,
      nextDiscountCents,
      target.additionCents
    );

    const updatedTitle: ReceivableTitle = {
      ...target,
      discountCents: nextDiscountCents,
      netAmountCents: nextNetAmountCents,
      installments: updatedInstallments,
      status: deriveReceivableTitleStatus(updatedInstallments, false, todayIso),
      notes: [target.notes, `Desconto adicional (${additionalDiscountCents} centavos): ${reason.trim()}`]
        .filter(Boolean)
        .join(' | '),
      updatedAt: now,
    };

    const nextTitles = list.map((t) => (t.id === updatedTitle.id ? updatedTitle : t));
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      receivableTitles: nextTitles,
      receivableInstallments: nextTitles.flatMap((t) => t.installments),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updatedTitle };
  },

  async cancelReceivableTitle(
    titleId: EntityId,
    reason: string
  ): Promise<RepositoryResult<ReceivableTitle>> {
    if (!reason.trim()) {
      return { ok: false, error: 'Informe o motivo do cancelamento do título.' };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const titles = store.receivableTitles ?? [];
    const existing = titles.find((t) => t.id === titleId);
    if (!existing) return { ok: false, error: 'Título a receber não encontrado.' };
    if (existing.canceledAt || existing.status === 'cancelada') {
      return { ok: false, error: 'Este título já foi cancelado.' };
    }

    const totalPaid = existing.installments.reduce((acc, i) => acc + i.paidAmountCents, 0);
    if (totalPaid > 0) {
      return {
        ok: false,
        error:
          'Este título já possui valores recebidos. Realize o estorno correspondente no Fluxo de Caixa antes de cancelá-lo.',
      };
    }

    const now = new Date().toISOString();
    const updated: ReceivableTitle = {
      ...existing,
      status: 'cancelada',
      canceledAt: now,
      cancelReason: reason.trim(),
      installments: existing.installments.map((inst) => ({
        ...inst,
        status: 'cancelada',
      })),
      updatedAt: now,
    };

    const nextTitles = titles.map((t) => (t.id === titleId ? updated : t));
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      receivableTitles: nextTitles,
      receivableInstallments: nextTitles.flatMap((t) => t.installments),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async registerReceivableReceipt(
    input: RegisterReceiptInput,
    actor?: { userId?: EntityId; name?: string }
  ): Promise<
    RepositoryResult<{
      title: ReceivableTitle;
      receipt: ReceiptRecord;
      cardSettlement?: CardSettlementRecord;
      movement?: FinancialMovement;
    }>
  > {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const titles = store.receivableTitles ?? [];
    const title = titles.find((t) => t.id === input.receivableTitleId);
    if (!title) return { ok: false, error: 'Título a receber não encontrado.' };

    const installment = title.installments.find((i) => i.id === input.installmentId);
    if (!installment) return { ok: false, error: 'Parcela não encontrada.' };

    const paymentMethod = (store.paymentMethods ?? []).find(
      (pm) => pm.id === input.paymentMethodId
    );
    if (!paymentMethod) return { ok: false, error: 'Meio de pagamento não encontrado.' };

    const account = (store.financialAccounts ?? []).find(
      (a) => a.id === input.financialAccountId
    );
    if (!account) return { ok: false, error: 'Conta financeira não encontrada.' };

    const errors = validateRegisterReceiptInput(input, title, installment, paymentMethod);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const clinic =
      store.clinics.find((c) => c.id === store.selectedClinicId) ?? store.clinics[0];
    const todayIso = getTodayIsoDate(clinic?.timezone);
    const now = new Date().toISOString();

    const grossAmountCents = Math.round(input.amountCents);
    const isCard = paymentMethod.requiresCardSettlement;
    const feeBp = isCard ? (input.operatorFeeBp ?? paymentMethod.defaultFeeBp) : 0;
    const { feeCents, netCents } = isCard
      ? computeCardReceiptAmounts(grossAmountCents, feeBp)
      : { feeCents: 0, netCents: grossAmountCents };

    const receiptId = generateUuid();
    const cardSettlementId = isCard ? generateUuid() : undefined;

    const receipt: ReceiptRecord = {
      id: receiptId,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      receivableTitleId: title.id,
      installmentId: installment.id,
      paymentMethodId: paymentMethod.id,
      financialAccountId: account.id,
      receivedAt: input.receivedAt,
      grossAmountCents,
      feeCents,
      netAmountCents: netCents,
      isCardPendingSettlement: isCard,
      cardSettlementId,
      reversedAmountCents: 0,
      notes: input.notes?.trim() || undefined,
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    let cardSettlement: CardSettlementRecord | undefined;
    let movement: FinancialMovement | undefined;

    if (isCard && cardSettlementId) {
      // Card receipt waits for settlement before crediting destination bank account
      const expectedDate =
        input.expectedSettlementDate ||
        addDaysToIsoDate(input.receivedAt, paymentMethod.defaultSettlementDays || 1);

      const bankFallback =
        (store.financialAccounts ?? []).find(
          (a) => a.active && a.type !== 'cartao_recebimento'
        ) ?? account;
      const destAccountId =
        account.type === 'cartao_recebimento' ? bankFallback.id : account.id;

      cardSettlement = {
        id: cardSettlementId,
        organizationId: store.selectedOrganizationId,
        clinicId: store.selectedClinicId,
        receiptRecordId: receiptId,
        receivableTitleId: title.id,
        installmentId: installment.id,
        paymentMethodId: paymentMethod.id,
        destinationAccountId: destAccountId,
        transactionDate: input.receivedAt,
        expectedSettlementDate: expectedDate,
        grossAmountCents,
        operatorFeeBp: feeBp,
        operatorFeeCents: feeCents,
        expectedNetAmountCents: netCents,
        status: 'pendente',
        notes: input.notes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };
    } else {
      // Non-card receipt enters selected account immediately (once per receiptId)
      movement = {
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        clinicId: store.selectedClinicId,
        accountId: account.id,
        direction: 'in',
        origin: 'recebimento',
        amountCents: netCents,
        occurredAt: input.receivedAt,
        competenceDate: title.competenceDate,
        categoryId: title.categoryId,
        costCenterId: title.costCenterId,
        patientId: title.patientId,
        professionalId: title.professionalId,
        paymentMethodId: paymentMethod.id,
        sourceType: 'receipt',
        sourceId: receiptId,
        description: `Recebimento ${installment.installmentNumber}/${installment.totalInstallments} — ${title.description}`,
        isTransfer: false,
        isReversal: false,
        affectsOperationalResult: true,
        recordedByUserId: actor?.userId,
        recordedByName: actor?.name,
        createdAt: now,
        updatedAt: now,
      };
    }

    const updatedInstallments = title.installments.map((inst) => {
      if (inst.id !== installment.id) return inst;
      const nextPaid = inst.paidAmountCents + grossAmountCents;
      const status = deriveInstallmentStatus(
        { amountCents: inst.amountCents, paidAmountCents: nextPaid, dueDate: inst.dueDate },
        false,
        todayIso
      );
      return {
        ...inst,
        paidAmountCents: nextPaid,
        status,
        paidAt: nextPaid >= inst.amountCents ? input.receivedAt : inst.paidAt,
      };
    });

    const updatedTitle: ReceivableTitle = {
      ...title,
      installments: updatedInstallments,
      status: deriveReceivableTitleStatus(updatedInstallments, false, todayIso),
      updatedAt: now,
    };

    const nextTitles = titles.map((t) => (t.id === title.id ? updatedTitle : t));
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      receivableTitles: nextTitles,
      receivableInstallments: nextTitles.flatMap((t) => t.installments),
      receiptRecords: [receipt, ...(store.receiptRecords ?? [])],
      cardSettlements: cardSettlement
        ? [cardSettlement, ...(store.cardSettlements ?? [])]
        : (store.cardSettlements ?? []),
      financialMovements: movement
        ? [movement, ...(store.financialMovements ?? [])]
        : (store.financialMovements ?? []),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return {
      ok: true,
      data: {
        title: updatedTitle,
        receipt,
        cardSettlement,
        movement,
      },
    };
  },

  async settleCardSettlement(
    input: SettleCardSettlementInput,
    actor?: { userId?: EntityId; name?: string }
  ): Promise<RepositoryResult<{ settlement: CardSettlementRecord; movement: FinancialMovement }>> {
    if (!isValidCivilDate(input.actualSettlementDate)) {
      return { ok: false, error: 'Data de liquidação inválida.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const settlements = store.cardSettlements ?? [];
    const existing = settlements.find((s) => s.id === input.cardSettlementId);
    if (!existing) return { ok: false, error: 'Registro de liquidação de cartão não encontrado.' };
    if (existing.status !== 'pendente') {
      return {
        ok: false,
        error: 'Este recebível de cartão já foi liquidado ou estornado anteriormente.',
      };
    }

    // Deduplication check: ensure no movement already exists for this card_settlement
    const alreadyMoved = (store.financialMovements ?? []).some(
      (m) => m.sourceType === 'card_settlement' && m.sourceId === existing.id
    );
    if (alreadyMoved) {
      return {
        ok: false,
        error: 'Movimentação bancária desta liquidação já foi registrada.',
      };
    }

    const destAccount = (store.financialAccounts ?? []).find(
      (a) => a.id === input.destinationAccountId
    );
    if (!destAccount) return { ok: false, error: 'Conta de destino não encontrada.' };

    const settledNetCents =
      input.settledNetAmountCents !== undefined
        ? Math.round(input.settledNetAmountCents)
        : existing.expectedNetAmountCents;

    if (!Number.isInteger(settledNetCents) || settledNetCents <= 0 || settledNetCents > existing.grossAmountCents) {
      return {
        ok: false,
        error:
          'Valor líquido liquidado inválido (deve ser positivo e não superior ao valor bruto da venda).',
      };
    }

    const title = (store.receivableTitles ?? []).find(
      (t) => t.id === existing.receivableTitleId
    );
    const now = new Date().toISOString();

    const updatedSettlement: CardSettlementRecord = {
      ...existing,
      destinationAccountId: destAccount.id,
      actualSettlementDate: input.actualSettlementDate,
      settledNetAmountCents: settledNetCents,
      operatorFeeCents: existing.grossAmountCents - settledNetCents,
      status: 'liquidada',
      notes: input.notes?.trim() || existing.notes,
      updatedAt: now,
    };

    const movement: FinancialMovement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      accountId: destAccount.id,
      direction: 'in',
      origin: 'liquidacao_cartao',
      amountCents: settledNetCents,
      occurredAt: input.actualSettlementDate,
      competenceDate: title?.competenceDate ?? existing.transactionDate,
      categoryId: title?.categoryId,
      costCenterId: title?.costCenterId,
      patientId: title?.patientId,
      professionalId: title?.professionalId,
      paymentMethodId: existing.paymentMethodId,
      sourceType: 'card_settlement',
      sourceId: existing.id,
      description: `Liquidação de cartão — ${title?.description ?? 'Recebível em cartão'}`,
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    const nextReceipts = (store.receiptRecords ?? []).map((r) =>
      r.id === existing.receiptRecordId
        ? {
            ...r,
            isCardPendingSettlement: false,
            netAmountCents: settledNetCents,
            feeCents: existing.grossAmountCents - settledNetCents,
            updatedAt: now,
          }
        : r
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      cardSettlements: settlements.map((s) =>
        s.id === existing.id ? updatedSettlement : s
      ),
      receiptRecords: nextReceipts,
      financialMovements: [movement, ...(store.financialMovements ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { settlement: updatedSettlement, movement } };
  },

  // =========================================================================
  // PACOTE 009-C — FORNECEDORES, CONTAS A PAGAR, BAIXAS E RECORRÊNCIAS
  // =========================================================================

  async createSupplier(input: SupplierInput): Promise<RepositoryResult<Supplier>> {
    const errors = validateSupplierInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const now = new Date().toISOString();
    const created: Supplier = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      name: input.name.trim(),
      categoryHint: input.categoryHint?.trim() || undefined,
      documentDemo: input.documentDemo?.trim() || undefined,
      phone: input.phone?.trim() || undefined,
      email: input.email?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      active: input.active,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      suppliers: [created, ...(store.suppliers ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  async updateSupplier(
    supplierId: EntityId,
    input: SupplierInput
  ): Promise<RepositoryResult<Supplier>> {
    const errors = validateSupplierInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const list = store.suppliers ?? [];
    const existing = list.find((s) => s.id === supplierId);
    if (!existing) return { ok: false, error: 'Fornecedor não encontrado.' };

    const updated: Supplier = {
      ...existing,
      name: input.name.trim(),
      categoryHint: input.categoryHint?.trim() || undefined,
      documentDemo: input.documentDemo?.trim() || undefined,
      phone: input.phone?.trim() || undefined,
      email: input.email?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      active: input.active,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      suppliers: list.map((s) => (s.id === supplierId ? updated : s)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async toggleSupplierActive(
    supplierId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<Supplier>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const list = store.suppliers ?? [];
    const existing = list.find((s) => s.id === supplierId);
    if (!existing) return { ok: false, error: 'Fornecedor não encontrado.' };

    const updated: Supplier = {
      ...existing,
      active,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      suppliers: list.map((s) => (s.id === supplierId ? updated : s)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createPayableTitle(input: CreatePayableInput): Promise<RepositoryResult<PayableTitle>> {
    const errors = validateCreatePayableInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const category = (store.financialCategories ?? []).find((c) => c.id === input.categoryId);
    if (!category || category.kind !== 'expense') {
      return { ok: false, error: 'Selecione uma categoria financeira de despesa válida.' };
    }

    const supplier = input.supplierId
      ? (store.suppliers ?? []).find((s) => s.id === input.supplierId)
      : undefined;

    const clinic =
      store.clinics.find((c) => c.id === store.selectedClinicId) ?? store.clinics[0];
    const todayIso = getTodayIsoDate(clinic?.timezone);
    const now = new Date().toISOString();

    const created: PayableTitle = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      supplierId: supplier?.id,
      supplierNameSnapshot: supplier?.name,
      categoryId: category.id,
      costCenterId: input.costCenterId || undefined,
      expenseBehavior: input.expenseBehavior,
      description: input.description.trim(),
      amountCents: Math.round(input.amountCents),
      issueDate: input.issueDate,
      competenceDate: input.competenceDate,
      dueDate: input.dueDate,
      paidAmountCents: 0,
      status: derivePayableTitleStatus(
        { amountCents: Math.round(input.amountCents), paidAmountCents: 0, dueDate: input.dueDate },
        todayIso
      ),
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      payableTitles: [created, ...(store.payableTitles ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  async cancelPayableTitle(
    payableId: EntityId,
    reason: string
  ): Promise<RepositoryResult<PayableTitle>> {
    if (!reason.trim()) {
      return { ok: false, error: 'Informe o motivo do cancelamento.' };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const titles = store.payableTitles ?? [];
    const existing = titles.find((t) => t.id === payableId);
    if (!existing) return { ok: false, error: 'Título a pagar não encontrado.' };
    if (existing.canceledAt || existing.status === 'cancelada') {
      return { ok: false, error: 'Este título já foi cancelado.' };
    }
    if (existing.paidAmountCents > 0) {
      return {
        ok: false,
        error:
          'Este título já possui pagamentos registrados. Realize o estorno correspondente no Fluxo de Caixa antes de cancelá-lo.',
      };
    }

    const now = new Date().toISOString();
    const updated: PayableTitle = {
      ...existing,
      status: 'cancelada',
      canceledAt: now,
      cancelReason: reason.trim(),
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      payableTitles: titles.map((t) => (t.id === payableId ? updated : t)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async registerPayablePayment(
    input: RegisterPaymentInput,
    actor?: { userId?: EntityId; name?: string }
  ): Promise<
    RepositoryResult<{ title: PayableTitle; payment: PaymentRecord; movement: FinancialMovement }>
  > {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const titles = store.payableTitles ?? [];
    const existing = titles.find((t) => t.id === input.payableTitleId);
    if (!existing) return { ok: false, error: 'Título a pagar não encontrado.' };

    const account = (store.financialAccounts ?? []).find(
      (a) => a.id === input.financialAccountId
    );
    if (!account) return { ok: false, error: 'Conta financeira de origem não encontrada.' };

    const method = (store.paymentMethods ?? []).find((m) => m.id === input.paymentMethodId);
    if (!method) return { ok: false, error: 'Meio de pagamento não encontrado.' };

    const errors = validateRegisterPaymentInput(input, existing);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const clinic =
      store.clinics.find((c) => c.id === store.selectedClinicId) ?? store.clinics[0];
    const todayIso = getTodayIsoDate(clinic?.timezone);
    const now = new Date().toISOString();

    const principalPaidCents = Math.round(input.principalPaidCents);
    const interestCents = Math.round(input.interestCents);
    const fineCents = Math.round(input.fineCents);
    const discountCents = Math.round(input.discountCents);
    const totalOutflowCents = computePaymentTotalOutflowCents({
      principalPaidCents,
      interestCents,
      fineCents,
      discountCents,
    });

    const paymentId = generateUuid();
    const payment: PaymentRecord = {
      id: paymentId,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      payableTitleId: existing.id,
      paymentMethodId: method.id,
      financialAccountId: account.id,
      paidAt: input.paidAt,
      principalPaidCents,
      interestCents,
      fineCents,
      discountCents,
      totalOutflowCents,
      reversedAmountCents: 0,
      notes: input.notes?.trim() || undefined,
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    // Deduplicate movement by sourceType: 'payment', sourceId: paymentId
    const existingMovements = store.financialMovements ?? [];
    const alreadyExists = existingMovements.some(
      (m) => m.sourceType === 'payment' && m.sourceId === paymentId
    );
    if (alreadyExists) {
      return { ok: false, error: 'Movimentação de pagamento duplicada detectada.' };
    }

    const movement: FinancialMovement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      accountId: account.id,
      direction: 'out',
      origin: 'pagamento',
      amountCents: totalOutflowCents,
      occurredAt: input.paidAt,
      competenceDate: existing.competenceDate,
      categoryId: existing.categoryId,
      costCenterId: existing.costCenterId,
      paymentMethodId: method.id,
      sourceType: 'payment',
      sourceId: paymentId,
      description: `Pagamento — ${existing.description}`,
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    const nextPaid = existing.paidAmountCents + principalPaidCents;
    const updatedTitle: PayableTitle = {
      ...existing,
      paidAmountCents: nextPaid,
      status: derivePayableTitleStatus(
        {
          amountCents: existing.amountCents,
          paidAmountCents: nextPaid,
          dueDate: existing.dueDate,
        },
        todayIso
      ),
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      payableTitles: titles.map((t) => (t.id === existing.id ? updatedTitle : t)),
      paymentRecords: [payment, ...(store.paymentRecords ?? [])],
      financialMovements: [movement, ...existingMovements],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { title: updatedTitle, payment, movement } };
  },

  async createRecurringExpenseTemplate(
    input: RecurringExpenseTemplateInput
  ): Promise<RepositoryResult<RecurringExpenseTemplate>> {
    const errors = validateRecurringTemplateInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const category = (store.financialCategories ?? []).find((c) => c.id === input.categoryId);
    if (!category || category.kind !== 'expense') {
      return { ok: false, error: 'Selecione uma categoria de despesa válida.' };
    }

    const now = new Date().toISOString();
    const created: RecurringExpenseTemplate = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      description: input.description.trim(),
      supplierId: input.supplierId || undefined,
      categoryId: category.id,
      costCenterId: input.costCenterId || undefined,
      expenseBehavior: input.expenseBehavior,
      amountCents: Math.round(input.amountCents),
      frequency: input.frequency,
      customIntervalDays:
        input.frequency === 'custom_days' ? input.customIntervalDays : undefined,
      startDate: input.startDate,
      endDate: input.endDate || undefined,
      maxOccurrences: input.maxOccurrences,
      active: input.active,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      recurringExpenseTemplates: [created, ...(store.recurringExpenseTemplates ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  async updateRecurringExpenseTemplate(
    templateId: EntityId,
    input: RecurringExpenseTemplateInput
  ): Promise<RepositoryResult<RecurringExpenseTemplate>> {
    const errors = validateRecurringTemplateInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const templates = store.recurringExpenseTemplates ?? [];
    const existing = templates.find((t) => t.id === templateId);
    if (!existing) return { ok: false, error: 'Modelo de despesa recorrente não encontrado.' };

    // Updating the template strictly preserves all previously generated/paid PayableTitles!
    const updated: RecurringExpenseTemplate = {
      ...existing,
      description: input.description.trim(),
      supplierId: input.supplierId || undefined,
      categoryId: input.categoryId,
      costCenterId: input.costCenterId || undefined,
      expenseBehavior: input.expenseBehavior,
      amountCents: Math.round(input.amountCents),
      frequency: input.frequency,
      customIntervalDays:
        input.frequency === 'custom_days' ? input.customIntervalDays : undefined,
      startDate: input.startDate,
      endDate: input.endDate || undefined,
      maxOccurrences: input.maxOccurrences,
      active: input.active,
      notes: input.notes?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      recurringExpenseTemplates: templates.map((t) => (t.id === templateId ? updated : t)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async toggleRecurringExpenseTemplateActive(
    templateId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<RecurringExpenseTemplate>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const templates = store.recurringExpenseTemplates ?? [];
    const existing = templates.find((t) => t.id === templateId);
    if (!existing) return { ok: false, error: 'Modelo de despesa recorrente não encontrado.' };

    const updated: RecurringExpenseTemplate = {
      ...existing,
      active,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      recurringExpenseTemplates: templates.map((t) => (t.id === templateId ? updated : t)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async generatePayablesFromRecurringTemplate(
    templateId: EntityId,
    selectedOccurrenceKeys: string[]
  ): Promise<RepositoryResult<{ created: PayableTitle[]; skippedCount: number }>> {
    if (selectedOccurrenceKeys.length === 0) {
      return { ok: false, error: 'Selecione ao menos uma ocorrência para gerar.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const template = (store.recurringExpenseTemplates ?? []).find((t) => t.id === templateId);
    if (!template) return { ok: false, error: 'Modelo de despesa recorrente não encontrado.' };

    const existingPayables = store.payableTitles ?? [];
    const existingKeys = new Set(
      existingPayables.map((p) => p.recurringOccurrenceKey).filter(Boolean)
    );
    const previews = previewRecurringOccurrences(template, existingPayables);
    const previewMap = new Map(previews.map((p) => [p.occurrenceKey, p]));

    const supplier = template.supplierId
      ? (store.suppliers ?? []).find((s) => s.id === template.supplierId)
      : undefined;
    const clinic =
      store.clinics.find((c) => c.id === store.selectedClinicId) ?? store.clinics[0];
    const todayIso = getTodayIsoDate(clinic?.timezone);
    const now = new Date().toISOString();

    const created: PayableTitle[] = [];
    let skippedCount = 0;

    for (const key of selectedOccurrenceKeys) {
      const occ = previewMap.get(key);
      if (!occ) continue;
      if (occ.alreadyExists || existingKeys.has(key)) {
        skippedCount += 1;
        continue;
      }
      existingKeys.add(key);

      created.push({
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        clinicId: store.selectedClinicId,
        supplierId: supplier?.id,
        supplierNameSnapshot: supplier?.name,
        categoryId: template.categoryId,
        costCenterId: template.costCenterId,
        expenseBehavior: template.expenseBehavior,
        description: `${template.description} (${occ.occurrenceIndex}/${previews.length})`,
        amountCents: occ.amountCents,
        issueDate: todayIso,
        competenceDate: occ.dueDate,
        dueDate: occ.dueDate,
        paidAmountCents: 0,
        status: derivePayableTitleStatus(
          { amountCents: occ.amountCents, paidAmountCents: 0, dueDate: occ.dueDate },
          todayIso
        ),
        recurringTemplateId: template.id,
        recurringOccurrenceKey: occ.occurrenceKey,
        notes: template.notes,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (created.length === 0) {
      return {
        ok: false,
        error:
          'Todas as ocorrências selecionadas já foram geradas anteriormente (duplicidade bloqueada).',
      };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      payableTitles: [...created, ...existingPayables],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { created, skippedCount } };
  },

  // =========================================================================
  // PACOTE 009-D — FLUXO DE CAIXA, TRANSFERÊNCIAS E ESTORNOS
  // =========================================================================

  async createAccountTransfer(
    input: AccountTransferInput,
    actor?: { userId?: EntityId; name?: string }
  ): Promise<
    RepositoryResult<{
      transfer: AccountTransfer;
      outMovement: FinancialMovement;
      inMovement: FinancialMovement;
    }>
  > {
    const errors = validateAccountTransferInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const accounts = store.financialAccounts ?? [];
    const sourceAcc = accounts.find((a) => a.id === input.sourceAccountId);
    const destAcc = accounts.find((a) => a.id === input.destinationAccountId);
    if (!sourceAcc || !destAcc) {
      return { ok: false, error: 'Conta de origem ou destino não encontrada.' };
    }
    if (!sourceAcc.active || !destAcc.active) {
      return { ok: false, error: 'Ambas as contas da transferência precisam estar ativas.' };
    }

    const now = new Date().toISOString();
    const transferId = generateUuid();
    const amountCents = Math.round(input.amountCents);

    const transfer: AccountTransfer = {
      id: transferId,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      sourceAccountId: sourceAcc.id,
      destinationAccountId: destAcc.id,
      amountCents,
      transferDate: input.transferDate,
      description: input.description.trim(),
      notes: input.notes?.trim() || undefined,
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    const outMovement: FinancialMovement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      accountId: sourceAcc.id,
      direction: 'out',
      origin: 'transferencia_saida',
      amountCents,
      occurredAt: input.transferDate,
      sourceType: 'account_transfer',
      sourceId: transferId,
      description: `${input.description.trim()} (para ${destAcc.name})`,
      isTransfer: true,
      isReversal: false,
      affectsOperationalResult: false,
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    const inMovement: FinancialMovement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      accountId: destAcc.id,
      direction: 'in',
      origin: 'transferencia_entrada',
      amountCents,
      occurredAt: input.transferDate,
      sourceType: 'account_transfer',
      sourceId: transferId,
      description: `${input.description.trim()} (de ${sourceAcc.name})`,
      isTransfer: true,
      isReversal: false,
      affectsOperationalResult: false,
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      accountTransfers: [transfer, ...(store.accountTransfers ?? [])],
      financialMovements: [inMovement, outMovement, ...(store.financialMovements ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { transfer, outMovement, inMovement } };
  },

  async createFinancialReversal(
    input: FinancialReversalInput,
    actor?: { userId?: EntityId; name?: string }
  ): Promise<
    RepositoryResult<{ reversal: FinancialReversal; movement?: FinancialMovement }>
  > {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const receiptRecords = store.receiptRecords ?? [];
    const paymentRecords = store.paymentRecords ?? [];
    const cardSettlements = store.cardSettlements ?? [];

    const revInfo = getReversibleAmountCents({
      targetType: input.targetType,
      targetId: input.targetId,
      receiptRecords,
      paymentRecords,
      cardSettlements,
    });

    const errors = validateFinancialReversalInput(input, revInfo);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const clinic =
      store.clinics.find((c) => c.id === store.selectedClinicId) ?? store.clinics[0];
    const todayIso = getTodayIsoDate(clinic?.timezone);
    const now = new Date().toISOString();
    const amountCents = Math.round(input.amountCents);
    const reversalId = generateUuid();

    let nextReceipts = receiptRecords;
    let nextPayments = paymentRecords;
    let nextSettlements = cardSettlements;
    let nextReceivables = store.receivableTitles ?? [];
    let nextPayables = store.payableTitles ?? [];
    let movement: FinancialMovement | undefined;
    let accountIdForReversal = '';

    if (input.targetType === 'receipt') {
      const rec = receiptRecords.find((r) => r.id === input.targetId)!;
      const title = nextReceivables.find((t) => t.id === rec.receivableTitleId);
      accountIdForReversal = rec.financialAccountId;

      if (rec.cardSettlementId) {
        // Pending card receipt: mark settlement reversed and roll back installment without creating bank movement
        nextSettlements = cardSettlements.map((s) =>
          s.id === rec.cardSettlementId ? { ...s, status: 'estornada', updatedAt: now } : s
        );
        nextReceipts = receiptRecords.map((r) =>
          r.id === rec.id
            ? {
                ...r,
                isCardPendingSettlement: false,
                reversedAmountCents: rec.grossAmountCents,
                updatedAt: now,
              }
            : r
        );
      } else {
        const movId = generateUuid();
        movement = {
          id: movId,
          organizationId: store.selectedOrganizationId,
          clinicId: store.selectedClinicId,
          accountId: rec.financialAccountId,
          direction: 'out',
          origin: 'estorno',
          amountCents,
          occurredAt: input.reversedAt,
          competenceDate: title?.competenceDate,
          categoryId: title?.categoryId,
          costCenterId: title?.costCenterId,
          patientId: title?.patientId,
          professionalId: title?.professionalId,
          paymentMethodId: rec.paymentMethodId,
          sourceType: 'reversal',
          sourceId: reversalId,
          description: `Estorno de recebimento — ${title?.description ?? 'Título a receber'}`,
          justification: input.reason.trim(),
          isTransfer: false,
          isReversal: true,
          affectsOperationalResult: true,
          recordedByUserId: actor?.userId,
          recordedByName: actor?.name,
          createdAt: now,
          updatedAt: now,
        };

        nextReceipts = receiptRecords.map((r) =>
          r.id === rec.id
            ? { ...r, reversedAmountCents: r.reversedAmountCents + amountCents, updatedAt: now }
            : r
        );
      }

      if (title) {
        const updatedInstallments = title.installments.map((inst) => {
          if (inst.id !== rec.installmentId) return inst;
          const nextPaid = Math.max(0, inst.paidAmountCents - amountCents);
          return {
            ...inst,
            paidAmountCents: nextPaid,
            paidAt: nextPaid < inst.amountCents ? undefined : inst.paidAt,
            status: deriveInstallmentStatus(
              { amountCents: inst.amountCents, paidAmountCents: nextPaid, dueDate: inst.dueDate },
              Boolean(title.canceledAt),
              todayIso
            ),
          };
        });
        const updatedTitle: ReceivableTitle = {
          ...title,
          installments: updatedInstallments,
          status: deriveReceivableTitleStatus(
            updatedInstallments,
            Boolean(title.canceledAt),
            todayIso
          ),
          updatedAt: now,
        };
        nextReceivables = nextReceivables.map((t) => (t.id === title.id ? updatedTitle : t));
      }
    } else if (input.targetType === 'card_settlement') {
      const settlement = cardSettlements.find((s) => s.id === input.targetId)!;
      const rec = receiptRecords.find((r) => r.id === settlement.receiptRecordId);
      const title = nextReceivables.find((t) => t.id === settlement.receivableTitleId);
      accountIdForReversal = settlement.destinationAccountId;

      const movId = generateUuid();
      movement = {
        id: movId,
        organizationId: store.selectedOrganizationId,
        clinicId: store.selectedClinicId,
        accountId: settlement.destinationAccountId,
        direction: 'out',
        origin: 'estorno',
        amountCents,
        occurredAt: input.reversedAt,
        competenceDate: title?.competenceDate ?? settlement.transactionDate,
        categoryId: title?.categoryId,
        costCenterId: title?.costCenterId,
        patientId: title?.patientId,
        professionalId: title?.professionalId,
        paymentMethodId: settlement.paymentMethodId,
        sourceType: 'reversal',
        sourceId: reversalId,
        description: `Estorno de liquidação de cartão — ${title?.description ?? 'Recebível'}`,
        justification: input.reason.trim(),
        isTransfer: false,
        isReversal: true,
        affectsOperationalResult: true,
        recordedByUserId: actor?.userId,
        recordedByName: actor?.name,
        createdAt: now,
        updatedAt: now,
      };

      nextSettlements = cardSettlements.map((s) =>
        s.id === settlement.id ? { ...s, status: 'estornada', updatedAt: now } : s
      );

      if (rec) {
        nextReceipts = receiptRecords.map((r) =>
          r.id === rec.id
            ? {
                ...r,
                isCardPendingSettlement: false,
                reversedAmountCents: rec.grossAmountCents,
                updatedAt: now,
              }
            : r
        );
      }

      if (title) {
        const rollbackGross = rec ? rec.grossAmountCents : settlement.grossAmountCents;
        const updatedInstallments = title.installments.map((inst) => {
          if (inst.id !== settlement.installmentId) return inst;
          const nextPaid = Math.max(0, inst.paidAmountCents - rollbackGross);
          return {
            ...inst,
            paidAmountCents: nextPaid,
            paidAt: nextPaid < inst.amountCents ? undefined : inst.paidAt,
            status: deriveInstallmentStatus(
              { amountCents: inst.amountCents, paidAmountCents: nextPaid, dueDate: inst.dueDate },
              Boolean(title.canceledAt),
              todayIso
            ),
          };
        });
        const updatedTitle: ReceivableTitle = {
          ...title,
          installments: updatedInstallments,
          status: deriveReceivableTitleStatus(
            updatedInstallments,
            Boolean(title.canceledAt),
            todayIso
          ),
          updatedAt: now,
        };
        nextReceivables = nextReceivables.map((t) => (t.id === title.id ? updatedTitle : t));
      }
    } else {
      // payment
      const pay = paymentRecords.find((p) => p.id === input.targetId)!;
      const title = nextPayables.find((t) => t.id === pay.payableTitleId);
      accountIdForReversal = pay.financialAccountId;

      const movId = generateUuid();
      movement = {
        id: movId,
        organizationId: store.selectedOrganizationId,
        clinicId: store.selectedClinicId,
        accountId: pay.financialAccountId,
        direction: 'in',
        origin: 'estorno',
        amountCents,
        occurredAt: input.reversedAt,
        competenceDate: title?.competenceDate,
        categoryId: title?.categoryId,
        costCenterId: title?.costCenterId,
        paymentMethodId: pay.paymentMethodId,
        sourceType: 'reversal',
        sourceId: reversalId,
        description: `Estorno de pagamento — ${title?.description ?? 'Conta a pagar'}`,
        justification: input.reason.trim(),
        isTransfer: false,
        isReversal: true,
        affectsOperationalResult: true,
        recordedByUserId: actor?.userId,
        recordedByName: actor?.name,
        createdAt: now,
        updatedAt: now,
      };

      const prevRolledPrincipal = Math.min(pay.principalPaidCents, pay.reversedAmountCents);
      const nextReversedTotal = pay.reversedAmountCents + amountCents;
      const newRolledPrincipal = Math.min(pay.principalPaidCents, nextReversedTotal);
      const principalDelta = newRolledPrincipal - prevRolledPrincipal;

      nextPayments = paymentRecords.map((p) =>
        p.id === pay.id
          ? { ...p, reversedAmountCents: nextReversedTotal, updatedAt: now }
          : p
      );

      if (title) {
        const nextPaid = Math.max(0, title.paidAmountCents - principalDelta);
        const updatedTitle: PayableTitle = {
          ...title,
          paidAmountCents: nextPaid,
          status: derivePayableTitleStatus(
            {
              amountCents: title.amountCents,
              paidAmountCents: nextPaid,
              dueDate: title.dueDate,
              canceledAt: title.canceledAt,
            },
            todayIso
          ),
          updatedAt: now,
        };
        nextPayables = nextPayables.map((t) => (t.id === title.id ? updatedTitle : t));
      }
    }

    const reversal: FinancialReversal = {
      id: reversalId,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      targetType: input.targetType,
      targetId: input.targetId,
      accountId: accountIdForReversal,
      amountCents,
      reversedAt: input.reversedAt,
      reason: input.reason.trim(),
      compensatingMovementId: movement?.id ?? 'no_bank_movement',
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      receiptRecords: nextReceipts,
      paymentRecords: nextPayments,
      cardSettlements: nextSettlements,
      receivableTitles: nextReceivables,
      receivableInstallments: nextReceivables.flatMap((t) => t.installments),
      payableTitles: nextPayables,
      financialReversals: [reversal, ...(store.financialReversals ?? [])],
      financialMovements: movement
        ? [movement, ...(store.financialMovements ?? [])]
        : (store.financialMovements ?? []),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { reversal, movement } };
  },

  async createBudget(
    input: BudgetInput,
    options?: { effectivePermissions?: readonly PermissionCode[] }
  ): Promise<RepositoryResult<Budget>> {
    const modeError = getIncompatibleCrossModuleWriteError('finance');
    if (modeError) return { ok: false, error: modeError };

    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('finance.manage_budgets')
    ) {
      return { ok: false, error: 'Permissão insuficiente para criar ou gerenciar orçamentos.' };
    }

    const errors = validateBudgetInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const linkError = validateClinicalEntityLinks(store, {
      patientId: input.patientId,
      professionalId: input.professionalId,
      requireProfessional: true,
    });
    if (linkError) return { ok: false, error: linkError };

    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;

    if (input.treatmentPlanId) {
      if (!isValidEntityId(input.treatmentPlanId)) {
        return { ok: false, error: 'Identificador de plano de tratamento inválido.' };
      }
      const plan = (store.treatmentPlans ?? []).find((p) => p.id === input.treatmentPlanId);
      if (!plan) {
        return { ok: false, error: 'Plano de tratamento vinculado não encontrado.' };
      }
      if (plan.organizationId !== orgId || plan.clinicId !== clinicId) {
        return {
          ok: false,
          error: 'O plano de tratamento vinculado não pertence à organização/clínica ativa.',
        };
      }
      if (plan.patientId !== input.patientId) {
        return {
          ok: false,
          error: 'O plano de tratamento vinculado pertence a outro paciente.',
        };
      }
    }

    const existingBudgets = store.budgets ?? [];
    const totals = computeBudgetTotals(input.items, input.globalDiscountCents);
    const now = new Date().toISOString();
    const resolvedValidUntil = computeConfigurableValidUntil(
      input.issueDate,
      input.validityDays,
      input.validUntil
    );

    const budgetId = generateUuid();
    const budget: Budget = {
      id: budgetId,
      organizationId: orgId,
      clinicId,
      code: generateNextBudgetCode(existingBudgets),
      budgetFamilyId: generateUuid(),
      versionNumber: 1,
      patientId: input.patientId,
      professionalId: input.professionalId,
      treatmentPlanId: input.treatmentPlanId || undefined,
      treatmentAlternativeId: input.treatmentAlternativeId || undefined,
      selectedPhaseNames:
        input.selectedPhaseNames && input.selectedPhaseNames.length > 0
          ? [...input.selectedPhaseNames]
          : undefined,
      title: input.title.trim(),
      status: input.status,
      issueDate: input.issueDate,
      validUntil: resolvedValidUntil || undefined,
      validityDays: input.validityDays,
      items: mapNormalizedItemsToBudgetItems(totals.normalizedItems, generateUuid),
      subtotalCents: totals.subtotalCents,
      itemDiscountsTotalCents: totals.itemDiscountsTotalCents,
      globalDiscountCents: totals.globalDiscountCents,
      netTotalCents: totals.netTotalCents,
      suggestedInstallmentCount: input.suggestedInstallmentCount,
      suggestedDownPaymentCents: input.suggestedDownPaymentCents,
      suggestedIntervalDays: input.suggestedIntervalDays,
      suggestedPaymentSummary: input.suggestedPaymentSummary?.trim() || undefined,
      negotiationNotes: input.negotiationNotes?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      legalGuardianName: input.legalGuardianName?.trim() || undefined,
      legalGuardianContact: input.legalGuardianContact?.trim() || undefined,
      legalGuardianDocumentDemo: input.legalGuardianDocumentDemo?.trim() || undefined,
      financialResponsibleName: input.financialResponsibleName?.trim() || undefined,
      financialResponsibleContact: input.financialResponsibleContact?.trim() || undefined,
      financialResponsibleDocumentDemo: input.financialResponsibleDocumentDemo?.trim() || undefined,
      financialResponsibleRelation: input.financialResponsibleRelation?.trim() || undefined,
      acceptedAt: input.status === 'aceito' ? now : undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      budgets: [budget, ...existingBudgets],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: budget };
  },

  async createBudgetFromTreatmentPlan(
    params: {
      treatmentPlanId: EntityId;
      alternativeId?: EntityId;
      selectedPhaseNames?: string[];
      selectedStageIds?: EntityId[];
      unitPriceOverridesByStageId?: Record<EntityId, number>;
      fallbackUnitPriceCents?: number;
      title?: string;
      status?: BudgetStatus;
      issueDate?: string;
      validityDays?: number;
      validUntil?: string;
      globalDiscountCents?: number;
      suggestedInstallmentCount?: number;
      suggestedDownPaymentCents?: number;
      suggestedIntervalDays?: number;
      suggestedPaymentSummary?: string;
      notes?: string;
      legalGuardianName?: string;
      legalGuardianContact?: string;
      legalGuardianDocumentDemo?: string;
      financialResponsibleName?: string;
      financialResponsibleContact?: string;
      financialResponsibleDocumentDemo?: string;
      financialResponsibleRelation?: string;
    },
    options?: { effectivePermissions?: readonly PermissionCode[] }
  ): Promise<RepositoryResult<Budget>> {
    const modeError = getIncompatibleCrossModuleWriteError('finance');
    if (modeError) return { ok: false, error: modeError };

    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('finance.manage_budgets')
    ) {
      return { ok: false, error: 'Permissão insuficiente para gerar orçamento do plano.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) return { ok: false, error: scopeError };

    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;

    if (!isValidEntityId(params.treatmentPlanId)) {
      return { ok: false, error: 'Identificador de plano de tratamento inválido.' };
    }

    const plan = (store.treatmentPlans ?? []).find((p) => p.id === params.treatmentPlanId);
    if (!plan) {
      return { ok: false, error: 'Plano de tratamento não encontrado.' };
    }
    if (plan.organizationId !== orgId || plan.clinicId !== clinicId) {
      return {
        ok: false,
        error: 'O plano de tratamento não pertence à organização/clínica ativa.',
      };
    }

    const scopedProcedures = (store.procedures ?? []).filter(
      (p) => p.organizationId === orgId && p.clinicId === clinicId
    );
    const scopedPricingSnapshots = (store.pricingSnapshots ?? []).filter(
      (s) => s.organizationId === orgId
    );

    const built = buildQuotationItemsFromTreatmentPlan({
      plan,
      procedures: scopedProcedures,
      pricingSnapshots: scopedPricingSnapshots,
      alternativeId: params.alternativeId,
      selectedPhaseNames: params.selectedPhaseNames,
      selectedStageIds: params.selectedStageIds,
      unitPriceOverridesByStageId: params.unitPriceOverridesByStageId,
      fallbackUnitPriceCents: params.fallbackUnitPriceCents,
    });
    if (!built.ok) {
      return { ok: false, error: built.error };
    }

    const clinic = store.clinics.find((c) => c.id === clinicId);
    const issueDate = params.issueDate || getTodayIsoDate(clinic?.timezone);
    const altLabel = params.alternativeId
      ? (plan.alternatives ?? []).find((a) => a.id === params.alternativeId)?.label
      : undefined;
    const defaultTitle = altLabel
      ? `Orçamento — ${plan.title} (${altLabel})`
      : `Orçamento — ${plan.title}`;

    return this.createBudget(
      {
        patientId: plan.patientId,
        professionalId: plan.responsibleProfessionalId,
        treatmentPlanId: plan.id,
        treatmentAlternativeId: params.alternativeId,
        selectedPhaseNames: params.selectedPhaseNames,
        title: params.title?.trim() || defaultTitle,
        status: params.status ?? 'apresentado',
        issueDate,
        validityDays: params.validityDays ?? 15,
        validUntil: params.validUntil,
        items: built.items,
        globalDiscountCents: params.globalDiscountCents ?? 0,
        suggestedInstallmentCount: params.suggestedInstallmentCount,
        suggestedDownPaymentCents: params.suggestedDownPaymentCents,
        suggestedIntervalDays: params.suggestedIntervalDays,
        suggestedPaymentSummary: params.suggestedPaymentSummary,
        notes: params.notes,
        legalGuardianName: params.legalGuardianName,
        legalGuardianContact: params.legalGuardianContact,
        legalGuardianDocumentDemo: params.legalGuardianDocumentDemo,
        financialResponsibleName: params.financialResponsibleName,
        financialResponsibleContact: params.financialResponsibleContact,
        financialResponsibleDocumentDemo: params.financialResponsibleDocumentDemo,
        financialResponsibleRelation: params.financialResponsibleRelation,
      },
      options
    );
  },

  async updateBudget(
    budgetId: EntityId,
    input: BudgetInput,
    options?: { effectivePermissions?: readonly PermissionCode[] }
  ): Promise<RepositoryResult<Budget>> {
    const modeError = getIncompatibleCrossModuleWriteError('finance');
    if (modeError) return { ok: false, error: modeError };

    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('finance.manage_budgets')
    ) {
      return { ok: false, error: 'Permissão insuficiente para editar orçamentos.' };
    }

    const errors = validateBudgetInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) return { ok: false, error: scopeError };

    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;

    const existingBudgets = store.budgets ?? [];
    const existing = existingBudgets.find((b) => b.id === budgetId);
    if (!existing) {
      return { ok: false, error: 'Orçamento não encontrado.' };
    }
    if (existing.organizationId !== orgId || existing.clinicId !== clinicId) {
      return {
        ok: false,
        error: 'O orçamento selecionado não pertence à organização/clínica ativa.',
      };
    }
    if (input.patientId !== existing.patientId) {
      return {
        ok: false,
        error: 'Não é permitido reatribuir um orçamento para outro paciente.',
      };
    }

    const linkError = validateClinicalEntityLinks(store, {
      patientId: input.patientId,
      professionalId: input.professionalId,
      requireProfessional: true,
    });
    if (linkError) return { ok: false, error: linkError };

    if (!isBudgetEditable(existing)) {
      return {
        ok: false,
        error:
          'Este orçamento já foi aceito, substituído por uma revisão posterior, convertido em conta a receber ou cancelado e não pode ser sobrescrito.',
      };
    }

    const totals = computeBudgetTotals(input.items, input.globalDiscountCents);
    const now = new Date().toISOString();
    const resolvedValidUntil = computeConfigurableValidUntil(
      input.issueDate,
      input.validityDays,
      input.validUntil
    );

    const updated: Budget = {
      ...existing,
      patientId: input.patientId,
      professionalId: input.professionalId,
      treatmentPlanId: input.treatmentPlanId || undefined,
      treatmentAlternativeId: input.treatmentAlternativeId ?? existing.treatmentAlternativeId,
      selectedPhaseNames: input.selectedPhaseNames ?? existing.selectedPhaseNames,
      title: input.title.trim(),
      status: input.status,
      issueDate: input.issueDate,
      validUntil: resolvedValidUntil || undefined,
      validityDays: input.validityDays ?? existing.validityDays,
      items: mapNormalizedItemsToBudgetItems(totals.normalizedItems, generateUuid),
      subtotalCents: totals.subtotalCents,
      itemDiscountsTotalCents: totals.itemDiscountsTotalCents,
      globalDiscountCents: totals.globalDiscountCents,
      netTotalCents: totals.netTotalCents,
      suggestedInstallmentCount:
        input.suggestedInstallmentCount ?? existing.suggestedInstallmentCount,
      suggestedDownPaymentCents:
        input.suggestedDownPaymentCents ?? existing.suggestedDownPaymentCents,
      suggestedIntervalDays: input.suggestedIntervalDays ?? existing.suggestedIntervalDays,
      suggestedPaymentSummary: input.suggestedPaymentSummary?.trim() || undefined,
      negotiationNotes: input.negotiationNotes?.trim() ?? existing.negotiationNotes,
      notes: input.notes?.trim() || undefined,
      legalGuardianName: input.legalGuardianName?.trim() ?? existing.legalGuardianName,
      legalGuardianContact: input.legalGuardianContact?.trim() ?? existing.legalGuardianContact,
      legalGuardianDocumentDemo:
        input.legalGuardianDocumentDemo?.trim() ?? existing.legalGuardianDocumentDemo,
      financialResponsibleName:
        input.financialResponsibleName?.trim() ?? existing.financialResponsibleName,
      financialResponsibleContact:
        input.financialResponsibleContact?.trim() ?? existing.financialResponsibleContact,
      financialResponsibleDocumentDemo:
        input.financialResponsibleDocumentDemo?.trim() ?? existing.financialResponsibleDocumentDemo,
      financialResponsibleRelation:
        input.financialResponsibleRelation?.trim() ?? existing.financialResponsibleRelation,
      acceptedAt: input.status === 'aceito' ? (existing.acceptedAt ?? now) : existing.acceptedAt,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      budgets: existingBudgets.map((b) => (b.id === budgetId ? updated : b)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createBudgetRevision(
    parentBudgetId: EntityId,
    params: {
      title?: string;
      issueDate?: string;
      validityDays?: number;
      validUntil?: string;
      items?: BudgetItemInput[];
      globalDiscountCents?: number;
      suggestedInstallmentCount?: number;
      suggestedDownPaymentCents?: number;
      suggestedIntervalDays?: number;
      suggestedPaymentSummary?: string;
      negotiationSummary?: string;
      actorName?: string;
      notes?: string;
      legalGuardianName?: string;
      legalGuardianContact?: string;
      legalGuardianDocumentDemo?: string;
      financialResponsibleName?: string;
      financialResponsibleContact?: string;
      financialResponsibleDocumentDemo?: string;
      financialResponsibleRelation?: string;
    },
    options?: { effectivePermissions?: readonly PermissionCode[] }
  ): Promise<RepositoryResult<{ parent: Budget; revision: Budget }>> {
    const modeError = getIncompatibleCrossModuleWriteError('finance');
    if (modeError) return { ok: false, error: modeError };

    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('finance.manage_budgets')
    ) {
      return { ok: false, error: 'Permissão insuficiente para criar revisão de orçamento.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) return { ok: false, error: scopeError };

    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const existingBudgets = store.budgets ?? [];
    const parent = existingBudgets.find((b) => b.id === parentBudgetId);
    if (!parent) {
      return { ok: false, error: 'Orçamento de origem não encontrado.' };
    }
    if (parent.organizationId !== orgId || parent.clinicId !== clinicId) {
      return {
        ok: false,
        error: 'O orçamento de origem não pertence à organização/clínica ativa.',
      };
    }
    if (parent.supersededByBudgetId) {
      return {
        ok: false,
        error: 'Este orçamento já foi substituído por uma revisão posterior. Crie a nova revisão a partir da versão vigente.',
      };
    }
    if (parent.status === 'aceito' || parent.convertedReceivableTitleId) {
      return {
        ok: false,
        error: 'Orçamento já aceito ou convertido não pode ser substituído por revisão. Crie um orçamento complementar.',
      };
    }
    if (parent.status === 'cancelado') {
      return {
        ok: false,
        error: 'Orçamento cancelado não pode receber nova revisão.',
      };
    }

    const familyId = parent.budgetFamilyId ?? parent.id;
    const familyMembers = existingBudgets.filter(
      (b) => (b.budgetFamilyId ?? b.id) === familyId
    );
    const maxVersion = familyMembers.reduce(
      (max, b) => Math.max(max, b.versionNumber ?? 1),
      parent.versionNumber ?? 1
    );
    const nextVersion = maxVersion + 1;

    const clinic = store.clinics.find((c) => c.id === clinicId);
    const issueDate = params.issueDate || getTodayIsoDate(clinic?.timezone);
    const validityDays = params.validityDays ?? parent.validityDays ?? 15;
    const validUntil = computeConfigurableValidUntil(
      issueDate,
      validityDays,
      params.validUntil
    );

    const revisionItemsInput: BudgetItemInput[] =
      params.items ??
      parent.items.map((it) => ({
        procedureId: it.procedureId,
        procedureCodeSnapshot: it.procedureCodeSnapshot,
        nameSnapshot: it.nameSnapshot,
        specialtySnapshot: it.specialtySnapshot,
        quantity: it.quantity,
        unitPriceCents: it.unitPriceCents,
        discountCents: it.discountCents,
        notes: it.notes,
        treatmentPlanStageId: it.treatmentPlanStageId,
        alternativeId: it.alternativeId,
        phaseName: it.phaseName,
        phaseOrder: it.phaseOrder,
        teeth: it.teeth ? [...it.teeth] : undefined,
        anatomicalRegion: it.anatomicalRegion,
        pricingSnapshotId: it.pricingSnapshotId,
        pricingUnitSnapshotCents: it.pricingUnitSnapshotCents,
        pricingSnapshotCapturedAt: it.pricingSnapshotCapturedAt,
        internalCostSnapshotCents: it.internalCostSnapshotCents,
        internalMarginBpSnapshot: it.internalMarginBpSnapshot,
        acceptanceStatus: 'pendente',
      }));

    const globalDiscountCents = params.globalDiscountCents ?? parent.globalDiscountCents;
    const validationErrors = validateBudgetInput({
      patientId: parent.patientId,
      professionalId: parent.professionalId,
      treatmentPlanId: parent.treatmentPlanId,
      title: params.title?.trim() || parent.title,
      status: 'em_negociacao',
      issueDate,
      validUntil,
      validityDays,
      items: revisionItemsInput,
      globalDiscountCents,
      suggestedInstallmentCount:
        params.suggestedInstallmentCount ?? parent.suggestedInstallmentCount,
      suggestedDownPaymentCents:
        params.suggestedDownPaymentCents ?? parent.suggestedDownPaymentCents,
      suggestedIntervalDays: params.suggestedIntervalDays ?? parent.suggestedIntervalDays,
    });
    const firstErr = Object.values(validationErrors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    const totals = computeBudgetTotals(revisionItemsInput, globalDiscountCents);
    const now = new Date().toISOString();
    const revisionId = generateUuid();

    const negotiationEntry: BudgetNegotiationEntry = {
      id: generateUuid(),
      recordedAt: now,
      actorName: params.actorName?.trim() || 'Equipe Comercial (Demo)',
      summary:
        params.negotiationSummary?.trim() ||
        `Revisão v${nextVersion} criada a partir de ${parent.code}.`,
      discountDeltaCents: globalDiscountCents - parent.globalDiscountCents,
      installmentCount: params.suggestedInstallmentCount ?? parent.suggestedInstallmentCount,
      notes: params.notes?.trim() || undefined,
    };

    const updatedParent: Budget = {
      ...parent,
      budgetFamilyId: familyId,
      versionNumber: parent.versionNumber ?? 1,
      supersededByBudgetId: revisionId,
      updatedAt: now,
    };

    const revision: Budget = {
      id: revisionId,
      organizationId: orgId,
      clinicId,
      code: generateBudgetRevisionCode(parent.code, nextVersion),
      budgetFamilyId: familyId,
      versionNumber: nextVersion,
      parentBudgetId: parent.id,
      patientId: parent.patientId,
      professionalId: parent.professionalId,
      treatmentPlanId: parent.treatmentPlanId,
      treatmentAlternativeId: parent.treatmentAlternativeId,
      selectedPhaseNames: parent.selectedPhaseNames ? [...parent.selectedPhaseNames] : undefined,
      title: params.title?.trim() || parent.title,
      status: 'em_negociacao',
      issueDate,
      validUntil: validUntil || undefined,
      validityDays,
      items: mapNormalizedItemsToBudgetItems(totals.normalizedItems, generateUuid),
      subtotalCents: totals.subtotalCents,
      itemDiscountsTotalCents: totals.itemDiscountsTotalCents,
      globalDiscountCents: totals.globalDiscountCents,
      netTotalCents: totals.netTotalCents,
      suggestedInstallmentCount:
        params.suggestedInstallmentCount ?? parent.suggestedInstallmentCount,
      suggestedDownPaymentCents:
        params.suggestedDownPaymentCents ?? parent.suggestedDownPaymentCents,
      suggestedIntervalDays: params.suggestedIntervalDays ?? parent.suggestedIntervalDays,
      suggestedPaymentSummary:
        params.suggestedPaymentSummary?.trim() ?? parent.suggestedPaymentSummary,
      negotiationNotes: params.negotiationSummary?.trim() ?? parent.negotiationNotes,
      negotiationHistory: [...(parent.negotiationHistory ?? []), negotiationEntry],
      notes: params.notes?.trim() ?? parent.notes,
      legalGuardianName: params.legalGuardianName?.trim() ?? parent.legalGuardianName,
      legalGuardianContact: params.legalGuardianContact?.trim() ?? parent.legalGuardianContact,
      legalGuardianDocumentDemo:
        params.legalGuardianDocumentDemo?.trim() ?? parent.legalGuardianDocumentDemo,
      financialResponsibleName:
        params.financialResponsibleName?.trim() ?? parent.financialResponsibleName,
      financialResponsibleContact:
        params.financialResponsibleContact?.trim() ?? parent.financialResponsibleContact,
      financialResponsibleDocumentDemo:
        params.financialResponsibleDocumentDemo?.trim() ?? parent.financialResponsibleDocumentDemo,
      financialResponsibleRelation:
        params.financialResponsibleRelation?.trim() ?? parent.financialResponsibleRelation,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      budgets: [
        revision,
        ...existingBudgets.map((b) => (b.id === parent.id ? updatedParent : b)),
      ],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: { parent: updatedParent, revision } };
  },

  async recordBudgetNegotiation(
    budgetId: EntityId,
    params: {
      actorName: string;
      summary: string;
      discountDeltaCents?: number;
      installmentCount?: number;
      suggestedDownPaymentCents?: number;
      suggestedPaymentSummary?: string;
      notes?: string;
    },
    options?: { effectivePermissions?: readonly PermissionCode[] }
  ): Promise<RepositoryResult<Budget>> {
    const modeError = getIncompatibleCrossModuleWriteError('finance');
    if (modeError) return { ok: false, error: modeError };

    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('finance.manage_budgets')
    ) {
      return { ok: false, error: 'Permissão insuficiente para registrar negociação.' };
    }

    if (!params.summary.trim()) {
      return { ok: false, error: 'Descreva o resumo da negociação comercial.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) return { ok: false, error: scopeError };

    const existingBudgets = store.budgets ?? [];
    const existing = existingBudgets.find((b) => b.id === budgetId);
    if (!existing) {
      return { ok: false, error: 'Orçamento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'O orçamento selecionado não pertence à organização/clínica ativa.',
      };
    }
    if (!isBudgetEditable(existing)) {
      return {
        ok: false,
        error: 'Este orçamento não pode mais receber registros de negociação.',
      };
    }

    const now = new Date().toISOString();
    const entry: BudgetNegotiationEntry = {
      id: generateUuid(),
      recordedAt: now,
      actorName: params.actorName.trim() || 'Equipe Comercial (Demo)',
      summary: params.summary.trim(),
      discountDeltaCents: params.discountDeltaCents,
      installmentCount: params.installmentCount,
      notes: params.notes?.trim() || undefined,
    };

    const nextGlobalDiscount =
      params.discountDeltaCents !== undefined
        ? Math.max(0, existing.globalDiscountCents + Math.round(params.discountDeltaCents))
        : existing.globalDiscountCents;
    const maxGlobalDiscount = Math.max(
      0,
      existing.subtotalCents - existing.itemDiscountsTotalCents - 1
    );
    const boundedGlobalDiscount = Math.min(nextGlobalDiscount, maxGlobalDiscount);
    const nextNetTotal = Math.max(
      1,
      existing.subtotalCents - existing.itemDiscountsTotalCents - boundedGlobalDiscount
    );

    const updated: Budget = {
      ...existing,
      status: 'em_negociacao',
      globalDiscountCents: boundedGlobalDiscount,
      netTotalCents: nextNetTotal,
      suggestedInstallmentCount: params.installmentCount ?? existing.suggestedInstallmentCount,
      suggestedDownPaymentCents:
        params.suggestedDownPaymentCents ?? existing.suggestedDownPaymentCents,
      suggestedPaymentSummary:
        params.suggestedPaymentSummary?.trim() ?? existing.suggestedPaymentSummary,
      negotiationNotes: params.summary.trim(),
      negotiationHistory: [...(existing.negotiationHistory ?? []), entry],
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      budgets: existingBudgets.map((b) => (b.id === budgetId ? updated : b)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async acceptBudget(
    budgetId: EntityId,
    params: {
      acceptedItemIds?: EntityId[];
      acceptedPhaseNames?: string[];
      acceptedByName?: string;
      legalGuardianName?: string;
      legalGuardianContact?: string;
      legalGuardianDocumentDemo?: string;
      financialResponsibleName?: string;
      financialResponsibleContact?: string;
      financialResponsibleDocumentDemo?: string;
      financialResponsibleRelation?: string;
      installmentCount?: number;
      downPaymentCents?: number;
    },
    options?: { effectivePermissions?: readonly PermissionCode[] }
  ): Promise<RepositoryResult<Budget>> {
    const modeError = getIncompatibleCrossModuleWriteError('finance');
    if (modeError) return { ok: false, error: modeError };

    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('finance.manage_budgets')
    ) {
      return { ok: false, error: 'Permissão insuficiente para registrar aceite de orçamento.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) return { ok: false, error: scopeError };

    const existingBudgets = store.budgets ?? [];
    const existing = existingBudgets.find((b) => b.id === budgetId);
    if (!existing) {
      return { ok: false, error: 'Orçamento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'O orçamento selecionado não pertence à organização/clínica ativa.',
      };
    }

    if (existing.supersededByBudgetId) {
      return {
        ok: false,
        error: 'Esta versão do orçamento foi substituída por uma revisão posterior e não pode ser aceita.',
      };
    }
    if (existing.status === 'aceito' || existing.acceptedAt) {
      return {
        ok: false,
        error: 'Este orçamento já recebeu aceite comercial e não pode ser aceito novamente.',
      };
    }
    if (existing.convertedReceivableTitleId) {
      return {
        ok: false,
        error: 'Este orçamento já foi convertido em conta a receber.',
      };
    }
    if (
      existing.status === 'cancelado' ||
      existing.status === 'recusado' ||
      existing.status === 'expirado'
    ) {
      return {
        ok: false,
        error: `Orçamentos com status "${existing.status}" não podem receber aceite comercial.`,
      };
    }

    // Prevent duplicate commercial acceptance across versions of the same quotation family
    const familyId = existing.budgetFamilyId ?? existing.id;
    const siblingAccepted = existingBudgets.find(
      (b) =>
        b.id !== existing.id &&
        (b.budgetFamilyId ?? b.id) === familyId &&
        (b.status === 'aceito' || Boolean(b.acceptedAt) || Boolean(b.convertedReceivableTitleId))
    );
    if (siblingAccepted) {
      return {
        ok: false,
        error: `Outra versão desta família de orçamento (${siblingAccepted.code}) já foi aceita. Aceite duplicado bloqueado.`,
      };
    }

    const calc = computePartialAcceptanceTotals(existing, {
      acceptedItemIds: params.acceptedItemIds,
      acceptedPhaseNames: params.acceptedPhaseNames,
      installmentCount: params.installmentCount,
      downPaymentCents: params.downPaymentCents,
    });
    if (!calc.ok) {
      return { ok: false, error: calc.error };
    }

    const acceptedSet = new Set(calc.data.acceptedItemIds);
    const now = new Date().toISOString();

    const updatedItems = existing.items.map((item) => {
      const isAccepted = acceptedSet.has(item.id);
      return {
        ...item,
        acceptanceStatus: (isAccepted ? 'aceito' : 'recusado') as 'aceito' | 'recusado',
        acceptedAt: isAccepted ? now : undefined,
        acceptedTotalCents: isAccepted ? item.totalCents : 0,
      };
    });

    const updated: Budget = {
      ...existing,
      status: 'aceito',
      acceptedAt: now,
      acceptedByName: params.acceptedByName?.trim() || existing.acceptedByName || 'Aceite comercial (Demo)',
      partialAcceptance: calc.data.isPartial,
      acceptedItemIds: calc.data.acceptedItemIds,
      acceptedPhaseNames: calc.data.acceptedPhaseNames,
      acceptedSubtotalCents: calc.data.acceptedSubtotalCents,
      acceptedDiscountCents: calc.data.acceptedDiscountCents,
      acceptedTotalCents: calc.data.acceptedTotalCents,
      suggestedInstallmentCount: params.installmentCount ?? existing.suggestedInstallmentCount,
      suggestedDownPaymentCents: params.downPaymentCents ?? existing.suggestedDownPaymentCents,
      legalGuardianName: params.legalGuardianName?.trim() || existing.legalGuardianName,
      legalGuardianContact: params.legalGuardianContact?.trim() || existing.legalGuardianContact,
      legalGuardianDocumentDemo:
        params.legalGuardianDocumentDemo?.trim() || existing.legalGuardianDocumentDemo,
      financialResponsibleName:
        params.financialResponsibleName?.trim() || existing.financialResponsibleName,
      financialResponsibleContact:
        params.financialResponsibleContact?.trim() || existing.financialResponsibleContact,
      financialResponsibleDocumentDemo:
        params.financialResponsibleDocumentDemo?.trim() ||
        existing.financialResponsibleDocumentDemo,
      financialResponsibleRelation:
        params.financialResponsibleRelation?.trim() || existing.financialResponsibleRelation,
      items: updatedItems,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      budgets: existingBudgets.map((b) => (b.id === budgetId ? updated : b)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async getPatientFacingQuotation(
    budgetId: EntityId
  ): Promise<RepositoryResult<PatientFacingQuotationView>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) return { ok: false, error: scopeError };

    const budget = (store.budgets ?? []).find((b) => b.id === budgetId);
    if (!budget) {
      return { ok: false, error: 'Orçamento não encontrado.' };
    }
    if (
      budget.organizationId !== store.selectedOrganizationId ||
      budget.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'O orçamento selecionado não pertence à organização/clínica ativa.',
      };
    }

    const patient = store.patients.find((p) => p.id === budget.patientId);
    const clinic = store.clinics.find((c) => c.id === budget.clinicId);
    const professional = store.professionals.find((p) => p.id === budget.professionalId);

    return {
      ok: true,
      data: buildPatientFacingQuotationView({ budget, patient, clinic, professional }),
    };
  },

  async updateBudgetStatus(
    budgetId: EntityId,
    status: BudgetStatus,
    options?: { effectivePermissions?: readonly PermissionCode[] }
  ): Promise<RepositoryResult<Budget>> {
    const modeError = getIncompatibleCrossModuleWriteError('finance');
    if (modeError) return { ok: false, error: modeError };

    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('finance.manage_budgets')
    ) {
      return { ok: false, error: 'Permissão insuficiente para alterar status de orçamento.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) return { ok: false, error: scopeError };

    const existingBudgets = store.budgets ?? [];
    const existing = existingBudgets.find((b) => b.id === budgetId);
    if (!existing) {
      return { ok: false, error: 'Orçamento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return {
        ok: false,
        error: 'O orçamento selecionado não pertence à organização/clínica ativa.',
      };
    }
    if (existing.supersededByBudgetId) {
      return {
        ok: false,
        error: 'Esta versão do orçamento foi substituída por uma revisão posterior e é somente leitura.',
      };
    }
    if (existing.convertedReceivableTitleId && status !== 'aceito') {
      return {
        ok: false,
        error:
          'Orçamento já convertido em conta a receber permanece com status comercial aceito. Gerencie o título em Contas a receber.',
      };
    }
    if (existing.status === 'aceito' && status !== 'aceito' && status !== 'cancelado') {
      return {
        ok: false,
        error:
          'Orçamento já aceito não pode retornar para rascunho ou negociação. Cancele o orçamento ou gere uma nova revisão.',
      };
    }
    if (status === 'aceito') {
      if (
        existing.status === 'cancelado' ||
        existing.status === 'recusado' ||
        existing.status === 'expirado'
      ) {
        return {
          ok: false,
          error:
            'Orçamentos cancelados, recusados ou expirados não podem ser aceitos diretamente. Crie uma nova revisão comercial.',
        };
      }
      if (existing.status === 'aceito' || existing.acceptedAt) {
        return {
          ok: false,
          error: 'Este orçamento já recebeu aceite comercial e não pode ser aceito novamente.',
        };
      }
      const familyId = existing.budgetFamilyId ?? existing.id;
      const siblingAccepted = existingBudgets.find(
        (b) =>
          b.id !== existing.id &&
          (b.budgetFamilyId ?? b.id) === familyId &&
          (b.status === 'aceito' || Boolean(b.acceptedAt) || Boolean(b.convertedReceivableTitleId))
      );
      if (siblingAccepted) {
        return {
          ok: false,
          error: `Outra versão desta família de orçamento (${siblingAccepted.code}) já foi aceita.`,
        };
      }
    }

    const now = new Date().toISOString();
    const updated: Budget = {
      ...existing,
      status,
      acceptedAt: status === 'aceito' ? (existing.acceptedAt ?? now) : existing.acceptedAt,
      acceptedItemIds:
        status === 'aceito'
          ? (existing.acceptedItemIds ?? existing.items.map((it) => it.id))
          : existing.acceptedItemIds,
      acceptedSubtotalCents:
        status === 'aceito'
          ? (existing.acceptedSubtotalCents ?? existing.subtotalCents)
          : existing.acceptedSubtotalCents,
      acceptedDiscountCents:
        status === 'aceito'
          ? (existing.acceptedDiscountCents ??
            existing.itemDiscountsTotalCents + existing.globalDiscountCents)
          : existing.acceptedDiscountCents,
      acceptedTotalCents:
        status === 'aceito'
          ? (existing.acceptedTotalCents ?? existing.netTotalCents)
          : existing.acceptedTotalCents,
      partialAcceptance:
        status === 'aceito' ? (existing.partialAcceptance ?? false) : existing.partialAcceptance,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      budgets: existingBudgets.map((b) => (b.id === budgetId ? updated : b)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async convertBudgetToReceivables(
    budgetId: EntityId,
    input: ConvertBudgetToReceivableInput,
    options?: { effectivePermissions?: readonly PermissionCode[] }
  ): Promise<RepositoryResult<{ budget: Budget; receivableTitle: ReceivableTitle }>> {
    const modeError = getIncompatibleCrossModuleWriteError('finance');
    if (modeError) return { ok: false, error: modeError };

    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('finance.manage_budgets') &&
      !options.effectivePermissions.includes('finance.register_receipt')
    ) {
      return {
        ok: false,
        error: 'Permissão insuficiente para converter orçamento em conta a receber.',
      };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const scopeError = validateActiveClinicalScope(store);
    if (scopeError) return { ok: false, error: scopeError };

    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;

    const existingBudgets = store.budgets ?? [];
    const budget = existingBudgets.find((b) => b.id === budgetId);
    if (!budget) {
      return { ok: false, error: 'Orçamento não encontrado.' };
    }
    if (budget.organizationId !== orgId || budget.clinicId !== clinicId) {
      return {
        ok: false,
        error: 'O orçamento selecionado não pertence à organização/clínica ativa.',
      };
    }

    // Prevent duplicate receivable generation across the same budget or sibling versions in the same family
    const familyId = budget.budgetFamilyId ?? budget.id;
    const familyBudgetIds = new Set(
      existingBudgets
        .filter((b) => (b.budgetFamilyId ?? b.id) === familyId)
        .map((b) => b.id)
    );
    const existingActiveReceivable = (store.receivableTitles ?? []).find(
      (rt) =>
        rt.status !== 'cancelada' &&
        rt.budgetId &&
        familyBudgetIds.has(rt.budgetId)
    );
    if (existingActiveReceivable) {
      return {
        ok: false,
        error:
          'Já existe um título a receber ativo gerado para este orçamento (ou para outra revisão da mesma família). Geração duplicada bloqueada.',
      };
    }

    const errors = validateConvertBudgetInput(budget, input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const clinic =
      store.clinics.find((c) => c.id === store.selectedClinicId) ?? store.clinics[0];
    const todayIso = getTodayIsoDate(clinic?.timezone);
    const now = new Date().toISOString();

    const recInput = buildBudgetReceivableInput(budget, input);
    const installments = buildInstallmentsForReceivable(recInput, todayIso);
    const netAmountCents = computeNetAmountCents(
      recInput.grossAmountCents,
      recInput.discountCents,
      recInput.additionCents
    );

    const receivableTitle: ReceivableTitle = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId,
      patientId: recInput.patientId,
      professionalId: recInput.professionalId,
      treatmentPlanId: recInput.treatmentPlanId,
      budgetId: budget.id,
      categoryId: recInput.categoryId,
      costCenterId: recInput.costCenterId || undefined,
      origin: 'orcamento',
      description: recInput.description,
      grossAmountCents: recInput.grossAmountCents,
      discountCents: recInput.discountCents,
      additionCents: recInput.additionCents,
      netAmountCents,
      issueDate: recInput.issueDate,
      competenceDate: recInput.competenceDate,
      dueDate: installments[0]?.dueDate ?? recInput.firstDueDate,
      paymentMethodId: recInput.paymentMethodId || undefined,
      financialResponsibleName: recInput.financialResponsibleName || undefined,
      installments,
      status: deriveReceivableTitleStatus(installments, false, todayIso),
      notes: recInput.notes,
      createdAt: now,
      updatedAt: now,
    };

    const updatedBudget: Budget = {
      ...budget,
      status: 'aceito',
      acceptedAt: budget.acceptedAt ?? now,
      convertedReceivableTitleId: receivableTitle.id,
      convertedAt: now,
      updatedAt: now,
    };

    const nextReceivables = [receivableTitle, ...(store.receivableTitles ?? [])];
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      budgets: existingBudgets.map((b) => (b.id === budget.id ? updatedBudget : b)),
      receivableTitles: nextReceivables,
      receivableInstallments: nextReceivables.flatMap((t) => t.installments),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { budget: updatedBudget, receivableTitle } };
  },

  async createCommissionRule(input: CommissionRuleInput): Promise<RepositoryResult<CommissionRule>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existingRules = store.commissionRules ?? [];
    const errors = validateCommissionRuleInput(input, existingRules);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const now = new Date().toISOString();
    const rule: CommissionRule = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      professionalId: input.professionalId,
      procedureId: input.procedureId || undefined,
      modality: input.modality,
      fixedAmountCents:
        input.modality === 'fixed_cents' ? Math.round(input.fixedAmountCents ?? 0) : undefined,
      percentageBp:
        input.modality === 'percentage_bp' ? Math.round(input.percentageBp ?? 0) : undefined,
      calculationBase: input.calculationBase,
      trigger: input.trigger,
      active: input.active,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      commissionRules: [rule, ...existingRules],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: rule };
  },

  async updateCommissionRule(
    ruleId: EntityId,
    input: CommissionRuleInput
  ): Promise<RepositoryResult<CommissionRule>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existingRules = store.commissionRules ?? [];
    const existing = existingRules.find((r) => r.id === ruleId);
    if (!existing) {
      return { ok: false, error: 'Regra de comissão não encontrada.' };
    }

    const errors = validateCommissionRuleInput(input, existingRules, ruleId);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const updated: CommissionRule = {
      ...existing,
      professionalId: input.professionalId,
      procedureId: input.procedureId || undefined,
      modality: input.modality,
      fixedAmountCents:
        input.modality === 'fixed_cents' ? Math.round(input.fixedAmountCents ?? 0) : undefined,
      percentageBp:
        input.modality === 'percentage_bp' ? Math.round(input.percentageBp ?? 0) : undefined,
      calculationBase: input.calculationBase,
      trigger: input.trigger,
      active: input.active,
      notes: input.notes?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      commissionRules: existingRules.map((r) => (r.id === ruleId ? updated : r)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async toggleCommissionRuleActive(
    ruleId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<CommissionRule>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existingRules = store.commissionRules ?? [];
    const existing = existingRules.find((r) => r.id === ruleId);
    if (!existing) {
      return { ok: false, error: 'Regra de comissão não encontrada.' };
    }

    if (active) {
      const conflict = existingRules.find(
        (r) =>
          r.id !== ruleId &&
          r.active &&
          r.professionalId === existing.professionalId &&
          (r.procedureId ?? '') === (existing.procedureId ?? '')
      );
      if (conflict) {
        return {
          ok: false,
          error:
            'Já existe outra regra ativa para o mesmo profissional e escopo de procedimento.',
        };
      }
    }

    const updated: CommissionRule = {
      ...existing,
      active,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      commissionRules: existingRules.map((r) => (r.id === ruleId ? updated : r)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async generatePendingCommissionEntries(): Promise<RepositoryResult<CommissionEntry[]>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const rules = store.commissionRules ?? [];
    const existingEntries = store.commissionEntries ?? [];
    const drafts = buildPendingCommissionCandidates({
      rules,
      existingEntries,
      appointments: store.appointments,
      treatmentPlans: store.treatmentPlans ?? [],
      receivableTitles: store.receivableTitles ?? [],
      receiptRecords: store.receiptRecords ?? [],
      procedures: store.procedures ?? [],
    });

    if (drafts.length === 0) {
      return { ok: true, data: [] };
    }

    const now = new Date().toISOString();
    const created: CommissionEntry[] = drafts.map((d) => ({
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      professionalId: d.professionalId,
      patientId: d.patientId,
      procedureId: d.procedureId,
      procedureNameSnapshot: d.procedureNameSnapshot,
      appointmentId: d.appointmentId,
      treatmentPlanId: d.treatmentPlanId,
      treatmentStageId: d.treatmentStageId,
      receivableTitleId: d.receivableTitleId,
      receiptRecordId: d.receiptRecordId,
      ruleId: d.ruleId,
      ruleDescriptionSnapshot: d.ruleDescriptionSnapshot,
      sourceKey: d.sourceKey,
      baseAmountCents: d.baseAmountCents,
      commissionAmountCents: d.commissionAmountCents,
      referenceDate: d.referenceDate,
      status: 'pending_approval',
      notes: d.notes,
      createdAt: now,
      updatedAt: now,
    }));

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      commissionEntries: [...created, ...existingEntries],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  async createManualCommissionEntry(
    input: ManualCommissionEntryInput
  ): Promise<RepositoryResult<CommissionEntry>> {
    const errors = validateManualCommissionEntryInput(input);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const rules = store.commissionRules ?? [];
    const matchedRule = resolveCommissionRule(rules, input.professionalId, input.procedureId);
    const proc = input.procedureId
      ? (store.procedures ?? []).find((p) => p.id === input.procedureId)
      : undefined;

    let amountCents = input.commissionAmountCents ?? 0;
    let ruleDesc = 'Lançamento manual demonstrativo';
    if (input.commissionAmountCents === undefined) {
      if (!matchedRule || matchedRule.modality === 'none') {
        return {
          ok: false,
          error:
            'Nenhuma regra de comissão ativa encontrada para calcular automaticamente. Informe o valor manual.',
        };
      }
      amountCents = calculateCommissionCents(matchedRule, input.baseAmountCents);
      ruleDesc = formatRuleDescriptionSnapshot(matchedRule, proc?.name);
    } else if (matchedRule) {
      ruleDesc = `${formatRuleDescriptionSnapshot(matchedRule, proc?.name)} (ajuste manual)`;
    }

    if (amountCents <= 0) {
      return { ok: false, error: 'O valor calculado da comissão deve ser maior que zero.' };
    }

    const now = new Date().toISOString();
    const id = generateUuid();
    const entry: CommissionEntry = {
      id,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      professionalId: input.professionalId,
      patientId: input.patientId || undefined,
      procedureId: input.procedureId || undefined,
      procedureNameSnapshot: input.procedureNameSnapshot.trim(),
      ruleId: matchedRule?.id,
      ruleDescriptionSnapshot: ruleDesc,
      sourceKey: `manual:${id}`,
      baseAmountCents: Math.round(input.baseAmountCents),
      commissionAmountCents: Math.round(amountCents),
      referenceDate: input.referenceDate,
      status: 'pending_approval',
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      commissionEntries: [entry, ...(store.commissionEntries ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: entry };
  },

  async approveCommissionEntries(entryIds: EntityId[]): Promise<RepositoryResult<CommissionEntry[]>> {
    if (!entryIds || entryIds.length === 0) {
      return { ok: false, error: 'Selecione ao menos uma comissão para aprovar.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const targetSet = new Set(entryIds);
    const existingEntries = store.commissionEntries ?? [];
    const eligible = existingEntries.filter(
      (e) => targetSet.has(e.id) && (e.status === 'pending_approval' || e.status === 'calculated')
    );
    if (eligible.length === 0) {
      return {
        ok: false,
        error: 'Nenhuma comissão selecionada está pendente de aprovação.',
      };
    }

    const now = new Date().toISOString();
    const eligibleSet = new Set(eligible.map((e) => e.id));
    const nextEntries = existingEntries.map((e) =>
      eligibleSet.has(e.id) ? { ...e, status: 'approved' as const, updatedAt: now } : e
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      commissionEntries: nextEntries,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: nextEntries.filter((e) => eligibleSet.has(e.id)) };
  },

  async reverseCommissionEntry(
    entryId: EntityId,
    reason: string
  ): Promise<RepositoryResult<CommissionEntry>> {
    if (!reason.trim()) {
      return { ok: false, error: 'Informe a justificativa do estorno da comissão.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existingEntries = store.commissionEntries ?? [];
    const existing = existingEntries.find((e) => e.id === entryId);
    if (!existing) {
      return { ok: false, error: 'Lançamento de comissão não encontrado.' };
    }
    if (existing.status === 'paid' || existing.payoutId) {
      return {
        ok: false,
        error: 'Comissão já paga em repasse não pode ser estornada diretamente aqui.',
      };
    }
    if (existing.status === 'reversed') {
      return { ok: false, error: 'Esta comissão já foi estornada.' };
    }

    const now = new Date().toISOString();
    const updated: CommissionEntry = {
      ...existing,
      status: 'reversed',
      notes: existing.notes
        ? `${existing.notes}\nEstorno: ${reason.trim()}`
        : `Estorno: ${reason.trim()}`,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      commissionEntries: existingEntries.map((e) => (e.id === entryId ? updated : e)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createProfessionalPayout(
    input: ProfessionalPayoutInput,
    actor?: { userId?: EntityId; name?: string }
  ): Promise<RepositoryResult<{ payout: ProfessionalPayout; movement: FinancialMovement }>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const existingEntries = store.commissionEntries ?? [];
    const errors = validateProfessionalPayoutInput(input, existingEntries);
    const firstError = Object.values(errors)[0];
    if (firstError) return { ok: false, error: firstError };

    const account = (store.financialAccounts ?? []).find((a) => a.id === input.financialAccountId);
    if (!account || !account.active) {
      return { ok: false, error: 'Conta financeira pagadora inválida ou inativa.' };
    }
    const pm = (store.paymentMethods ?? []).find((m) => m.id === input.paymentMethodId);
    if (!pm || !pm.active) {
      return { ok: false, error: 'Meio de pagamento inválido ou inativo.' };
    }
    const prof = store.professionals.find((p) => p.id === input.professionalId);
    if (!prof) {
      return { ok: false, error: 'Profissional não encontrado.' };
    }

    const selectedSet = new Set(input.commissionEntryIds);
    const selectedEntries = existingEntries.filter((e) => selectedSet.has(e.id));
    const totalAmountCents = selectedEntries.reduce((sum, e) => sum + e.commissionAmountCents, 0);

    const catRepasse =
      (store.financialCategories ?? []).find(
        (c) => c.kind === 'expense' && c.name.toLowerCase().includes('repasse')
      ) ?? (store.financialCategories ?? []).find((c) => c.kind === 'expense');

    const now = new Date().toISOString();
    const payoutId = generateUuid();
    const movementId = generateUuid();

    const payout: ProfessionalPayout = {
      id: payoutId,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      professionalId: input.professionalId,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      paidAt: input.paidAt,
      financialAccountId: input.financialAccountId,
      paymentMethodId: input.paymentMethodId,
      commissionEntryIds: [...input.commissionEntryIds],
      totalAmountCents,
      movementId,
      notes: input.notes?.trim() || undefined,
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    // One single movement on the bank/cash account — no duplicate PayableTitle created
    const movement: FinancialMovement = {
      id: movementId,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      accountId: input.financialAccountId,
      direction: 'out',
      origin: 'repasse',
      amountCents: totalAmountCents,
      occurredAt: input.paidAt,
      competenceDate: input.paidAt,
      categoryId: catRepasse?.id,
      professionalId: input.professionalId,
      paymentMethodId: input.paymentMethodId,
      sourceType: 'professional_payout',
      sourceId: payoutId,
      description: `Repasse a profissional — ${prof.name} (${selectedEntries.length} item(ns))`,
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      recordedByUserId: actor?.userId,
      recordedByName: actor?.name,
      createdAt: now,
      updatedAt: now,
    };

    const nextEntries = existingEntries.map((e) =>
      selectedSet.has(e.id) ? { ...e, status: 'paid' as const, payoutId, updatedAt: now } : e
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      commissionEntries: nextEntries,
      professionalPayouts: [payout, ...(store.professionalPayouts ?? [])],
      financialMovements: [movement, ...(store.financialMovements ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { payout, movement } };
  },
};
