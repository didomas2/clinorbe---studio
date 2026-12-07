import type {
  AccountTransfer,
  Budget,
  CardSettlementRecord,
  CommissionEntry,
  CommissionRule,
  CostCenter,
  FinancialAccount,
  FinancialCategory,
  FinancialMovement,
  FinancialPricingPrep,
  FinancialReversal,
  PayableTitle,
  PaymentMethodConfig,
  PaymentRecord,
  ProfessionalPayout,
  ReceiptRecord,
  ReceivableInstallment,
  ReceivableTitle,
  RecurringExpenseTemplate,
  Supplier,
} from './financial';

import type {
  CareStructureProfile,
  PricingCalculationSnapshot,
  PricingCostItem,
  PricingMaterialItem,
  PricingModuleSettings,
  PricingSimulationScenario,
  ProcedureTechnicalSheet,
  ProductiveCapacityConfig,
} from './pricing';

import type {
  PostOpComplication,
  PostOpContactLog,
  PostOpEvolutionEntry,
  PostOpFollowUpPlan,
  SurgicalCase,
  SurgicalMaterialItem,
  SurgicalOperativeRecord,
  SurgicalProtocolTemplate,
} from './surgery';

import type {
  ClinicalDocumentStatus,
  ConsentDocumentSnapshot,
  DocumentAuthorizationRevocation,
  DocumentCategory,
  DocumentDynamicFieldKey,
  DocumentSubtype,
  DocumentTemplate,
  PrescriptionItem,
  ProfessionalDocumentIdentificationSnapshot,
  ServiceAgreementSnapshot,
} from './documents';

import type {
  AttachmentComparisonPhase,
  AttachmentImageAdjustments,
  AttachmentLifecycleStatus,
  AttachmentMalwareScanStatus,
  AttachmentStorageKind,
  ClinicalAttachmentCategoryExtended,
  DicomReferenceMetadata,
  DocumentAuditEvent,
  DocumentControlSettings,
  DocumentShareRecord,
  SignatureRequestRecord,
} from './documentFilesAndControl';

import type {
  ExternalMaterialWithdrawal,
  InventoryConsumptionPendingItem,
  InventoryCount,
  InventoryLocation,
  InventoryLot,
  InventoryModuleSettings,
  InventoryMovement,
  InventoryProduct,
  InventoryProductVariant,
  InventoryReservation,
  InventorySerialItem,
  ProcedureExecutionRecord,
  ProductSupplierLink,
  PurchaseOrder,
  PurchaseQuote,
  PurchaseReceipt,
  PurchaseRequisition,
} from './inventory';

import type {
  CrmAcquisitionChannel,
  CrmCampaign,
  CrmCampaignInvestment,
  CrmContactLog,
  CrmLead,
  CrmMessageTemplate,
  CrmModuleSettings,
  CrmOpportunity,
  CrmPatientContactPreference,
  CrmPipelineStage,
  CrmTask,
} from './crm';

import type {
  AnalyticsAlertState,
  AnalyticsReportId,
  ExecutiveDashboardPreferences,
  ManagerialGoal,
} from './analytics';

import type {
  AbsenceRecord,
  CareRoom,
  Department,
  FeeCalculationRecord,
  LocationRentalAgreement,
  OrganizationProfile,
  ProfessionalScheduleVersion,
  RemunerationCondition,
  ResourceReservation,
  ServiceLocation,
  SharedResource,
  TravelBufferRule,
  UserWorkspacePreference,
} from './organization';

import type {
  AccessInvitation,
  EmployeeProfile,
  InternalAnnouncement,
  InternalTask,
  OrganizationTeam,
  ProfessionalExtendedProfile,
  ProfessionalOrgLink,
  RecurringTaskTemplate,
} from './team';

import type {
  AppointmentBillingType,
  AuthorizationRequest,
  BillingBatch,
  ContractualPriceEntry,
  EligibilityVerification,
  GlosaAppeal,
  GlosaRecord,
  InsuranceGuide,
  InsuranceModuleSettings,
  InsuranceOperator,
  InsurancePlan,
  InsuranceProviderContract,
  InsuranceReconciliationRecord,
  PatientInsurance,
  ProcedureTerminologyMapping,
  TerminologyEntry,
} from './insurance';

export * from './financial';
export * from './pricing';
export * from './surgery';
export * from './inventory';
export * from './crm';
export * from './analytics';
export * from './organization';
export * from './team';
export * from './insurance';

export type EntityId = string;

export interface Timestamps {
  createdAt: string;
  updatedAt: string;
}

export interface Organization extends Timestamps {
  id: EntityId;
  name: string;
  slug: string;
  rowVersion?: number;
}

export interface Clinic extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  name: string;
  tradeName: string;
  phone: string;
  email: string;
  address: string;
  businessHours: string;
  timezone: string;
  locale: 'pt-BR';
  currency: 'BRL';
  rowVersion?: number;
}

export type UserRole = 'demo_practitioner' | 'demo_admin';

export interface User extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  name: string;
  email: string;
  role: UserRole;
  professionalId?: EntityId;
}

export interface Professional extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  name: string;
  category: string;
  specialty: string;
  council: string;
  registrationNumber: string;
  phone: string;
  email: string;
  active: boolean;
  rowVersion?: number;
}

export type PatientSex = 'feminino' | 'masculino' | 'outro' | 'nao_informar';
export type PatientStatus = 'active' | 'inactive';
export type PatientRegistrationCompleteness = 'complete' | 'incomplete';
export type PatientAgeStatus = 'known_adult' | 'known_minor' | 'unknown';
export type ContactPreference = 'whatsapp' | 'ligacao' | 'sms' | 'email' | 'nao_informado';

export interface PatientContactGuardian {
  id: EntityId;
  name: string;
  relationship: string;
  phone: string;
  email?: string;
  isLegalGuardian: boolean;
  isFinancialResponsible: boolean;
  isPrimaryContact: boolean;
  notes?: string;
}

export interface PatientGuardianHistoryEntry {
  id: EntityId;
  recordedAt: string;
  changedByName?: string;
  snapshotGuardians: PatientContactGuardian[];
  legacyGuardianName?: string;
  legacyGuardianContact?: string;
  note?: string;
}

export interface Patient extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  internalCode: string;
  fullName: string;
  socialName?: string;
  /** Data de nascimento civil (YYYY-MM-DD). Pode estar ausente em cadastro rápido (jamais preencher com data fictícia). */
  birthDate?: string;
  sex: PatientSex;
  phone: string;
  secondaryPhone?: string;
  email: string;
  cpf?: string;
  additionalDocument?: string;
  address?: string;
  emergencyContact?: string;
  contactPreference?: ContactPreference;
  /** Motivo inicial de contato (opcional — cadastro rápido e recepção). */
  contactReason?: string;
  /** Vínculo opcional ao canal de aquisição existente do CRM na organização ativa. */
  acquisitionChannelId?: EntityId;
  origin?: string;
  referral?: string;
  referenceProfessionalId?: EntityId;
  insuranceName?: string;
  guardianName?: string;
  guardianContact?: string;
  contactsGuardians?: PatientContactGuardian[];
  guardianHistory?: PatientGuardianHistoryEntry[];
  administrativeNotes?: string;
  /** Situação cadastral (ativo/inativo), independente do estado de completude do cadastro. */
  status: PatientStatus;
  /** Estado de completude demográfica do cadastro, separado da situação ativo/inativo. */
  registrationCompleteness?: PatientRegistrationCompleteness;
  rowVersion?: number;
}

export type AppointmentType =
  | 'consulta'
  | 'avaliacao'
  | 'retorno'
  | 'procedimento'
  | 'cirurgia'
  | 'pos_operatorio'
  | 'teleconsulta';

export type AppointmentModality = 'presencial' | 'teleconsulta';

export interface TeleconsultationDetails {
  /** Link HTTPS externo informado manualmente pelo usuário (sem vídeo embarcado). */
  meetingUrl: string;
  platformLabel?: string;
  /** Registro explícito de consentimento do paciente/responsável para teleconsulta. */
  patientConsentRecorded: boolean;
  patientConsentRecordedAt?: string;
  patientConsentNotes?: string;
  /** Participação de responsável legal/acompanhante quando aplicável. */
  guardianParticipation: boolean;
  guardianName?: string;
  guardianRelationship?: string;
  notes?: string;
}

export type AppointmentStatus =
  | 'agendado'
  | 'confirmado'
  | 'em_atendimento'
  | 'concluido'
  | 'cancelado'
  | 'nao_compareceu';

export type OverbookingReason =
  | 'urgencia_emergencia'
  | 'encaixe_autorizado'
  | 'atendimento_rapido'
  | 'outro';

export interface OverbookingAuthorization {
  isOverbooking: true;
  reason: OverbookingReason;
  justification?: string;
  authorizedByUserId: EntityId;
  authorizedByProfessionalId?: EntityId;
  authorizedByName?: string;
  authorizedAt: string;
  conflictingAppointmentIds: EntityId[];
  patientConflictJustification?: string;
  conflictingPatientAppointmentIds?: EntityId[];
}

export type OutOfScheduleReason =
  | 'urgencia_emergencia'
  | 'atendimento_extraordinario'
  | 'procedimento_programado'
  | 'solicitacao_profissional'
  | 'outro';

export interface OutOfScheduleAuthorization {
  authorized: true;
  reason: OutOfScheduleReason;
  justification?: string;
  authorizedByUserId: EntityId;
  authorizedByProfessionalId?: EntityId;
  authorizedByName?: string;
  authorizedAt: string;
  outOfScheduleSummary: string;
}

export type RescheduleReason =
  | 'solicitacao_paciente'
  | 'solicitacao_profissional'
  | 'reorganizacao_agenda'
  | 'outro'
  | 'nao_informado';

export type RescheduleMethod = 'drag_and_drop';

export interface RescheduleHistoryEntry {
  id: EntityId;
  appointmentId: EntityId;
  previousDate: string;
  previousStartTime: string;
  previousEndTime: string;
  newDate: string;
  newStartTime: string;
  newEndTime: string;
  previousProfessionalId: EntityId;
  newProfessionalId: EntityId;
  changedByUserId: EntityId;
  changedByProfessionalId?: EntityId;
  changedByName?: string;
  changedAt: string;
  reason?: RescheduleReason;
  method: RescheduleMethod;
}

export interface FlexibleBlockExceptionAuthorization {
  authorized: true;
  blockIds: EntityId[];
  justification: string;
  authorizedByUserId: EntityId;
  authorizedByProfessionalId?: EntityId;
  authorizedByName?: string;
  authorizedAt: string;
}

export interface AppointmentEncounterHistoryEntry {
  id: EntityId;
  action: 'started' | 'completed';
  previousStatus: AppointmentStatus;
  newStatus: AppointmentStatus;
  changedAt: string;
  actorUserId?: EntityId;
  actorProfessionalId?: EntityId;
  actorName?: string;
  notes?: string;
}

export interface Appointment extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  professionalId: EntityId;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  type: AppointmentType;
  status: AppointmentStatus;
  notes: string;
  procedureId?: EntityId;
  procedureNameSnapshot?: string;
  plannedDurationMinutesSnapshot?: number;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  overbooking?: OverbookingAuthorization;
  outOfSchedule?: OutOfScheduleAuthorization;
  flexibleBlockException?: FlexibleBlockExceptionAuthorization;
  waitlistEntryId?: EntityId;
  rescheduleHistory?: RescheduleHistoryEntry[];
  /** Pacote 017: vínculo opcional a local de atendimento, sala, recursos reserváveis e equipe */
  serviceLocationId?: EntityId;
  roomId?: EntityId;
  reservedResourceIds?: EntityId[];
  teamId?: EntityId;
  /** Pacote 018: classificação administrativa particular/convênio/misto (nunca bloqueia registro clínico) */
  billingType?: AppointmentBillingType;
  patientInsuranceId?: EntityId;
  authorizationRequestId?: EntityId;
  /** HT-DEV-CZ-I004: rastreabilidade explícita de início/conclusão de atendimento clínico */
  encounterStartedAt?: string;
  encounterStartedByProfessionalId?: EntityId;
  encounterCompletedAt?: string;
  encounterCompletedByProfessionalId?: EntityId;
  encounterHistory?: AppointmentEncounterHistoryEntry[];
  /** I015 (v0.12.29): modalidade de atendimento e metadados de teleconsulta básica (link HTTPS manual) */
  modality?: AppointmentModality;
  teleconsultation?: TeleconsultationDetails;
  rowVersion?: number;
}

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface AvailabilityPeriod {
  id: EntityId;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  label?: string;
}

export interface DayAvailabilityConfig {
  day: WeekdayKey;
  enabled: boolean;
  periods: AvailabilityPeriod[];
}

export interface ProfessionalAvailability extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  professionalId: EntityId;
  days: Record<WeekdayKey, DayAvailabilityConfig>;
}

export type ScheduleBlockType =
  | 'feriado'
  | 'ferias'
  | 'folga'
  | 'reuniao'
  | 'curso_congresso'
  | 'manutencao'
  | 'almoco_intervalo'
  | 'ausencia_medica'
  | 'evento_institucional'
  | 'outro';

export type ScheduleBlockModality = 'restritivo' | 'flexivel';
export type ScheduleBlockRecurrence = 'none' | 'weekly';

export interface ScheduleBlock extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  professionalId?: EntityId; // undefined => applies to entire clinic
  title: string;
  type: ScheduleBlockType;
  modality: ScheduleBlockModality;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  allDay: boolean;
  startTime?: string; // HH:mm when !allDay
  endTime?: string; // HH:mm when !allDay
  recurrence: ScheduleBlockRecurrence;
  recurrenceWeekdays?: WeekdayKey[];
  reason?: string;
  createdByUserId?: EntityId;
  createdByName?: string;
}

export type WaitlistStatus = 'aguardando' | 'contatado' | 'agendado' | 'cancelado';
export type WaitlistPriority = 'baixa' | 'media' | 'alta';
export type WaitlistShift = 'manha' | 'tarde' | 'qualquer';

export interface WaitlistEntry extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  preferredProfessionalId?: EntityId;
  preferredAppointmentType: AppointmentType;
  preferredShift: WaitlistShift;
  preferredDateStart?: string;
  preferredDateEnd?: string;
  priority: WaitlistPriority;
  status: WaitlistStatus;
  notes: string;
  linkedAppointmentId?: EntityId;
}

export type ProcedureClassification = 'consulta' | 'procedimento' | 'cirurgia';

export interface ProcedureCatalogItem extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  code?: string;
  name: string;
  category: string;
  specialty: string;
  classification: ProcedureClassification;
  defaultDurationMinutes: number;
  description?: string;
  observations?: string;
  active: boolean;
  /** Structural readiness for future pricing/insurance increments without active pricing engine. */
  financialPrep?: FinancialPricingPrep & {
    referenceNote?: string;
    eligibleForInsuranceFuture?: boolean;
  };
}

export type TreatmentPlanStatus =
  | 'rascunho'
  | 'proposto'
  | 'aceito'
  | 'em_andamento'
  | 'suspenso'
  | 'concluido'
  | 'cancelado';

export type TreatmentStageStatus =
  | 'planejada'
  | 'agendada'
  | 'em_andamento'
  | 'realizada'
  | 'suspensa'
  | 'cancelada';

export type TreatmentPlanAlternativeStatus = 'ativa' | 'selecionada' | 'arquivada';

export interface TreatmentPlanAlternative {
  id: EntityId;
  code?: string;
  label: string;
  description?: string;
  isRecommendedByClinician?: boolean;
  status: TreatmentPlanAlternativeStatus;
  notes?: string;
}

export interface TreatmentPlanStage {
  id: EntityId;
  order: number;
  procedureId?: EntityId;
  procedureNameSnapshot: string;
  title: string;
  description?: string;
  professionalId?: EntityId;
  plannedDurationMinutes?: number;
  status: TreatmentStageStatus;
  linkedAppointmentId?: EntityId;
  completedAt?: string;
  notes?: string;
  /** HT-DEV-CZ-I006: Therapeutic alternative, phase, dependencies, anatomical site & odontogram link */
  alternativeId?: EntityId;
  phaseName?: string;
  phaseOrder?: number;
  dependsOnStageIds?: EntityId[];
  anatomicalRegion?: string;
  teeth?: string[];
  surfaces?: ToothSurface[];
  sourceOdontogramRecordId?: EntityId;
}

export interface TreatmentPlan extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  responsibleProfessionalId: EntityId;
  title: string;
  objective: string;
  specialty: string;
  status: TreatmentPlanStatus;
  stages: TreatmentPlanStage[];
  /** HT-DEV-CZ-I006: Therapeutic alternatives (independent from commercial acceptance/consent/execution) */
  alternatives?: TreatmentPlanAlternative[];
  selectedAlternativeId?: EntityId;
  clinicalIndicationAt?: string;
  clinicalIndicationByProfessionalId?: EntityId;
  generalNotes?: string;
  /** Administrative demo acknowledgment timestamp — NOT a legal signature. */
  acceptedAt?: string;
  concludedAt?: string;
  /** Structural readiness for future financial increments without active billing logic. */
  financialPrep?: {
    notes?: string;
    estimatedFutureBillingCode?: string;
  };
}

export type ClinicalFieldStatus = 'unanswered' | 'unknown' | 'denied' | 'informed';

export interface ClinicalFieldValue {
  status: ClinicalFieldStatus;
  details: string;
}

export interface MedicalHistorySnapshotPayload {
  chiefComplaint: ClinicalFieldValue;
  medicalHistory: ClinicalFieldValue;
  preexistingConditions: ClinicalFieldValue;
  allergies: ClinicalFieldValue;
  currentMedications: ClinicalFieldValue;
  surgicalHistory: ClinicalFieldValue;
  clinicalObservations: string;
}

export interface MedicalHistoryFieldChange {
  fieldKey: string;
  label: string;
  previousStatus?: ClinicalFieldStatus;
  previousDetails: string;
  currentStatus?: ClinicalFieldStatus;
  currentDetails: string;
}

export interface MedicalHistoryVersionEntry {
  id: EntityId;
  versionNumber: number;
  recordedAt: string;
  authorProfessionalId: EntityId;
  authorName: string;
  previousSnapshot: MedicalHistorySnapshotPayload;
  currentSnapshot: MedicalHistorySnapshotPayload;
  changedFields: MedicalHistoryFieldChange[];
  correctionNote?: string;
  rectifiesVersionNumber?: number;
}

export interface MedicalHistory extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  chiefComplaint: ClinicalFieldValue;
  medicalHistory: ClinicalFieldValue;
  preexistingConditions: ClinicalFieldValue;
  allergies: ClinicalFieldValue;
  currentMedications: ClinicalFieldValue;
  surgicalHistory: ClinicalFieldValue;
  clinicalObservations: string;
  updatedByProfessionalId: EntityId;
  /** HT-DEV-CZ-I005: controle de versão da anamnese básica preservando histórico anterior */
  versionNumber?: number;
  /** HT-DEV-CZ-I005: histórico append-only de revisões e correções da anamnese */
  history?: MedicalHistoryVersionEntry[];
}

export type ClinicalNoteStatus = 'draft' | 'finalized';

export type ClinicalNoteFormat = 'livre' | 'soap';

export interface ClinicalNoteSoapSections {
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
}

export interface ClinicalNote extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  dateTime: string; // ISO string or YYYY-MM-DDTHH:mm
  reason: string;
  evolutionFormat?: ClinicalNoteFormat;
  soap?: ClinicalNoteSoapSections;
  evolutionDescription: string;
  conduct: string;
  guidance: string;
  complementaryNotes: string;
  status: ClinicalNoteStatus;
  finalizedAt?: string;
  parentNoteId?: EntityId;
  isRectification: boolean;
  /** HT-DEV-CZ-I004: chave opcional do modelo neutro utilizado como estrutura inicial */
  templateKey?: string;
}

export type ClinicalTemplateFieldType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'date'
  | 'single_select'
  | 'multi_select'
  | 'yes_no'
  | 'yes_no_unknown'
  | 'observations';

export type ClinicalTemplateCategory =
  | 'geral'
  | 'odontologia'
  | 'bucomaxilofacial'
  | 'implantodontia'
  | 'dtm'
  | 'medica'
  | 'pediatria'
  | 'personalizado';

export type ClinicalTemplateTargetKind = 'anamnese' | 'exame_clinico' | 'atendimento';

export interface ClinicalTemplateField {
  id: EntityId;
  key: string;
  label: string;
  type: ClinicalTemplateFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[];
  order: number;
  optionalByAgeGroup?: boolean;
}

export interface ClinicalTemplateSection {
  id: EntityId;
  title: string;
  description?: string;
  order: number;
  fields: ClinicalTemplateField[];
}

export interface ClinicalTemplate extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  code: string;
  name: string;
  category: ClinicalTemplateCategory;
  targetKind: ClinicalTemplateTargetKind;
  specialtyHint?: string;
  description?: string;
  professionalResponsibilityNotice?: string;
  version: number;
  active: boolean;
  isSystemDefault?: boolean;
  sections: ClinicalTemplateSection[];
}

export type YesNoUnknownValue = 'yes' | 'no' | 'unknown';

export interface ClinicalFormResponseItem {
  fieldId: EntityId;
  fieldKey: string;
  fieldLabelSnapshot: string;
  fieldTypeSnapshot: ClinicalTemplateFieldType;
  sectionTitleSnapshot: string;
  value: string | number | boolean | string[] | YesNoUnknownValue | null;
  details?: string;
}

export interface ImplantTraceabilityPrep {
  plannedImplantSystem?: string;
  componentSlotNote?: string;
  futureLotTraceabilityReady?: boolean;
}

export interface PediatricInformantSnapshot {
  informantName?: string;
  legalGuardiansSnapshot: string[];
}

export interface ClinicalFormRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  attendedAt: string; // YYYY-MM-DDTHH:mm
  templateId: EntityId;
  templateNameSnapshot: string;
  templateCategorySnapshot: ClinicalTemplateCategory;
  templateVersion: number;
  status: ClinicalNoteStatus;
  finalizedAt?: string;
  parentRecordId?: EntityId;
  isRectification: boolean;
  responses: ClinicalFormResponseItem[];
  generalNotes?: string;
  /** Structural readiness for future surgical lot/component traceability without inventory module. */
  implantTraceabilityPrep?: ImplantTraceabilityPrep;
  /** Preserved legal guardians & informant snapshot for pediatric records. */
  pediatricInformantSnapshot?: PediatricInformantSnapshot;
}

export type ClinicalAlertStatus = 'present' | 'denied' | 'unknown' | 'unfilled';

export type ClinicalAlertCategory =
  | 'allergies'
  | 'medications'
  | 'systemic_conditions'
  | 'anticoagulants'
  | 'special_needs'
  | 'other';

export interface PatientClinicalAlertEntry {
  category: ClinicalAlertCategory;
  status: ClinicalAlertStatus;
  details: string;
}

export interface ClinicalAlertContradictionResolution {
  id: EntityId;
  category: ClinicalAlertCategory;
  resolvedAt: string;
  resolvedByProfessionalId: EntityId;
  resolvedByName: string;
  chosenStatus: ClinicalAlertStatus;
  chosenDetails: string;
  resolutionNote: string;
  sourceSignature: string;
}

export interface PatientClinicalAlertsRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  updatedByProfessionalId: EntityId;
  entries: PatientClinicalAlertEntry[];
  /** HT-DEV-CZ-I005: revisões profissionais explícitas de divergências entre fontes clínicas */
  contradictionResolutions?: ClinicalAlertContradictionResolution[];
}

export interface ClinicalDocumentRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  /** I012 (v0.12.22): vínculo opcional com evolução clínica e local de atendimento autorizado. */
  clinicalNoteId?: EntityId;
  serviceLocationId?: EntityId;
  title: string;
  documentType: 'atestado_demo' | 'declaracao_demo' | 'relatorio_demo' | 'termo_demo' | 'outro';
  content: string;
  status: ClinicalDocumentStatus;
  // Pacote 019 — Parte 1/2 (v0.12.1–v0.12.4) — campos opcionais retrocompatíveis
  category?: DocumentCategory;
  subtype?: DocumentSubtype;
  templateId?: EntityId;
  templateFamilyId?: EntityId;
  templateVersionSnapshot?: number;
  templateNameSnapshot?: string;
  headerHtml?: string;
  bodyHtml?: string;
  footerHtml?: string;
  showOrganizationLogo?: boolean;
  logoLabel?: string;
  /** Snapshot histórico congelado na finalização (imutável após finalizar). */
  renderedHtmlSnapshot?: string;
  renderedPlainTextSnapshot?: string;
  resolvedFieldsSnapshot?: Partial<Record<DocumentDynamicFieldKey, string>>;
  missingRequiredFieldsSnapshot?: DocumentDynamicFieldKey[];
  /** Snapshots nominais de responsáveis para preservação histórica. */
  legalGuardianNameSnapshot?: string;
  legalGuardianContactSnapshot?: string;
  financialGuardianNameSnapshot?: string;
  financialGuardianContactSnapshot?: string;
  /** Vínculos integrados opcionais (validados na mesma organização/paciente). */
  treatmentPlanId?: EntityId;
  budgetId?: EntityId;
  surgicalCaseId?: EntityId;
  /** v0.12.2 — Prescrição manual estruturada e distinção administrativa vs. clínica. */
  prescriptionItems?: PrescriptionItem[];
  isAdministrativeDeclaration?: boolean;
  /** v0.12.3 — Snapshot congelado do contrato de prestação de serviços. */
  serviceAgreement?: ServiceAgreementSnapshot;
  /** v0.12.4 — Snapshot congelado de consentimento informado / autorização separada. */
  consentSections?: ConsentDocumentSnapshot;
  /** Imutabilidade, autoria, emissão, versionamento e aditivos vinculados. */
  versionNumber?: number;
  isAmendment?: boolean;
  amendedDocumentId?: EntityId;
  amendmentReason?: string;
  issuedAt?: string;
  authorProfessionalId?: EntityId;
  authorNameSnapshot?: string;
  professionalIdentificationSnapshot?: ProfessionalDocumentIdentificationSnapshot;
  finalizedAt?: string;
  finalizedByName?: string;
  /** Cancelamento explícito (preserva conteúdo original e histórico sem exclusão física). */
  canceledAt?: string;
  canceledByName?: string;
  cancellationReason?: string;
  previousStatusBeforeCancel?: 'draft' | 'finalized';
  /** Revogação apendada (sem alterar conteúdo histórico original). */
  revokedAt?: string;
  revocationId?: EntityId;
  disclaimerLabel?: string;
}

export interface ClinicalAttachmentRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  title: string;
  category: 'imagem' | 'exame_laboratorial' | 'laudo' | 'encaminhamento' | 'outro';
  fileNameDemo: string;
  recordedAt: string;
  notes?: string;
  // Pacote 019 — Parte 2/2 (v0.12.5–v0.12.6) — Extensão retrocompatível de anexos e galeria clínica
  fileCategory?: ClinicalAttachmentCategoryExtended;
  originalFileName?: string;
  storageKey?: string;
  storageKind?: AttachmentStorageKind;
  mimeType?: string;
  sizeBytes?: number;
  uploadedAt?: string;
  uploadedByName?: string;
  examDate?: string; // YYYY-MM-DD
  description?: string;
  clinicalNoteId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  surgicalCaseId?: EntityId;
  documentId?: EntityId;
  procedureId?: EntityId;
  anatomicalRegion?: string;
  comparisonPhase?: AttachmentComparisonPhase;
  isDerivedVariant?: boolean;
  sourceAttachmentId?: EntityId;
  derivedAdjustments?: AttachmentImageAdjustments;
  dicomMetadata?: DicomReferenceMetadata;
  versionNumber?: number;
  status?: AttachmentLifecycleStatus;
  integritySha256?: string;
  binaryAvailable?: boolean;
  storageFailureReason?: string;
  malwareScanStatus?: AttachmentMalwareScanStatus;
}

export type DentitionMode = 'permanent' | 'deciduous' | 'mixed';

export type ToothSurface = 'M' | 'D' | 'V' | 'L' | 'O' | 'whole';

export type OdontogramEntryCategory =
  | 'condicao'
  | 'procedimento_planejado'
  | 'procedimento_realizado';

export type OdontogramEntryKind =
  | 'sem_alteracao'
  | 'carie'
  | 'restauracao'
  | 'fratura'
  | 'ausencia'
  | 'implante'
  | 'coroa'
  | 'protese'
  | 'tratamento_endodontico'
  | 'lesao'
  | 'mobilidade'
  | 'procedimento_planejado'
  | 'procedimento_realizado'
  | 'outra_condicao';

export interface OdontogramRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  dentitionMode: DentitionMode;
  teeth: string[];
  surfaces: ToothSurface[];
  kind: OdontogramEntryKind;
  category: OdontogramEntryCategory;
  description: string;
  professionalId: EntityId;
  recordedAt: string; // YYYY-MM-DDTHH:mm
  status: ClinicalNoteStatus;
  finalizedAt?: string;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  procedureId?: EntityId;
  surgicalCaseId?: EntityId;
  procedureNameSnapshot?: string;
  parentRecordId?: EntityId;
  isRectification: boolean;
  /** HT-DEV-CZ-I006: Optional anatomical region and explicit historical marker */
  anatomicalRegion?: string;
  isHistorical?: boolean;
}

export interface VitalSignsRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  measuredAt: string; // YYYY-MM-DDTHH:mm
  systolicMmHg?: number;
  diastolicMmHg?: number;
  heartRateBpm?: number;
  respiratoryRateIrpm?: number;
  temperatureC?: number;
  oxygenSaturationPct?: number;
  weightKg?: number;
  heightCm?: number;
  headCircumferenceCm?: number;
  bmiKgM2?: number;
  outOfRangeConfirmed?: boolean;
  outOfRangeNotes?: string;
  notes?: string;
}

export interface DemoSession {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  userId: EntityId;
  professionalId: EntityId;
  startedAt: string;
  active: boolean;
  disclaimer: string;
}

export type SupportedSchemaVersion =
  | '1.0.0'
  | '1.1.0'
  | '1.2.0'
  | '1.3.0'
  | '1.4.0'
  | '1.5.0'
  | '1.6.0'
  | '1.7.0'
  | '1.8.0'
  | '1.9.0'
  | '2.0.0'
  | '2.1.0'
  | '2.2.0'
  | '2.3.0'
  | '2.4.0'
  | '2.5.0'
  | '2.6.0'
  | '2.7.0'
  | '2.8.0'
  | '2.9.0'
  | '2.10.0'
  | '2.11.0'
  | '2.12.0'
  | '2.13.0'
  | '2.14.0'
  | '2.15.0'
  | '2.16.0';

export interface StorageSchemaV1 {
  schemaVersion: SupportedSchemaVersion;
  appVersion: string;
  selectedOrganizationId: EntityId;
  selectedClinicId: EntityId;
  organizations: Organization[];
  clinics: Clinic[];
  users: User[];
  professionals: Professional[];
  patients: Patient[];
  appointments: Appointment[];
  medicalHistories: MedicalHistory[];
  clinicalNotes: ClinicalNote[];
  professionalAvailabilities: ProfessionalAvailability[];
  scheduleBlocks: ScheduleBlock[];
  waitlistEntries: WaitlistEntry[];
  procedures: ProcedureCatalogItem[];
  treatmentPlans: TreatmentPlan[];
  clinicalTemplates: ClinicalTemplate[];
  clinicalFormRecords: ClinicalFormRecord[];
  patientClinicalAlerts: PatientClinicalAlertsRecord[];
  clinicalDocuments: ClinicalDocumentRecord[];
  clinicalAttachments: ClinicalAttachmentRecord[];
  odontogramRecords: OdontogramRecord[];
  vitalSignsRecords: VitalSignsRecord[];
  // Pacote 009 — Gestão Financeira Integrada
  financialAccounts?: FinancialAccount[];
  financialCategories?: FinancialCategory[];
  costCenters?: CostCenter[];
  paymentMethods?: PaymentMethodConfig[];
  receivableTitles?: ReceivableTitle[];
  receivableInstallments?: ReceivableInstallment[];
  receiptRecords?: ReceiptRecord[];
  cardSettlements?: CardSettlementRecord[];
  suppliers?: Supplier[];
  payableTitles?: PayableTitle[];
  paymentRecords?: PaymentRecord[];
  recurringExpenseTemplates?: RecurringExpenseTemplate[];
  financialMovements?: FinancialMovement[];
  accountTransfers?: AccountTransfer[];
  financialReversals?: FinancialReversal[];
  budgets?: Budget[];
  commissionRules?: CommissionRule[];
  commissionEntries?: CommissionEntry[];
  professionalPayouts?: ProfessionalPayout[];
  // Pacote 010 — Precificação, Custos e Rentabilidade
  careStructureProfiles?: CareStructureProfile[];
  pricingCostItems?: PricingCostItem[];
  productiveCapacityConfigs?: ProductiveCapacityConfig[];
  pricingMaterials?: PricingMaterialItem[];
  procedureTechnicalSheets?: ProcedureTechnicalSheet[];
  pricingSnapshots?: PricingCalculationSnapshot[];
  pricingSimulationScenarios?: PricingSimulationScenario[];
  pricingSettings?: PricingModuleSettings;
  // Pacote 011 — Gestão Cirúrgica e Acompanhamento Pós-Operatório
  surgicalCases?: SurgicalCase[];
  surgicalOperativeRecords?: SurgicalOperativeRecord[];
  surgicalMaterialItems?: SurgicalMaterialItem[];
  postOpFollowUpPlans?: PostOpFollowUpPlan[];
  postOpEvolutions?: PostOpEvolutionEntry[];
  postOpComplications?: PostOpComplication[];
  postOpContacts?: PostOpContactLog[];
  surgicalProtocolTemplates?: SurgicalProtocolTemplate[];
  // Pacote 012 — Estoque, Compras e Fornecedores
  inventoryProducts?: InventoryProduct[];
  inventoryProductVariants?: InventoryProductVariant[];
  productSupplierLinks?: ProductSupplierLink[];
  inventoryLocations?: InventoryLocation[];
  inventoryLots?: InventoryLot[];
  inventorySerialItems?: InventorySerialItem[];
  inventoryMovements?: InventoryMovement[];
  inventoryReservations?: InventoryReservation[];
  inventoryConsumptionPendings?: InventoryConsumptionPendingItem[];
  purchaseRequisitions?: PurchaseRequisition[];
  purchaseQuotes?: PurchaseQuote[];
  purchaseOrders?: PurchaseOrder[];
  purchaseReceipts?: PurchaseReceipt[];
  inventoryCounts?: InventoryCount[];
  inventorySettings?: InventoryModuleSettings;
  // HT-DEV-CZ-I009 — Retiradas externas (maleta) e execuções clínicas vinculadas a consumo
  externalMaterialWithdrawals?: ExternalMaterialWithdrawal[];
  procedureExecutions?: ProcedureExecutionRecord[];
  // Pacote 013 — CRM, Captação de Pacientes e Gestão Comercial
  crmAcquisitionChannels?: CrmAcquisitionChannel[];
  crmLeads?: CrmLead[];
  crmPipelineStages?: CrmPipelineStage[];
  crmOpportunities?: CrmOpportunity[];
  crmContactLogs?: CrmContactLog[];
  crmTasks?: CrmTask[];
  crmMessageTemplates?: CrmMessageTemplate[];
  crmCampaigns?: CrmCampaign[];
  crmCampaignInvestments?: CrmCampaignInvestment[];
  crmPatientContactPreferences?: CrmPatientContactPreference[];
  crmSettings?: CrmModuleSettings;
  // Pacote 014 — Inteligência Gerencial, Indicadores, Metas, Alertas e Relatórios Integrados
  executiveDashboardPrefs?: ExecutiveDashboardPreferences;
  managerialGoals?: ManagerialGoal[];
  alertStates?: AnalyticsAlertState[];
  favoriteReportIds?: AnalyticsReportId[];
  // Pacote 017 — Gestão Organizacional, Equipes, Unidades, Recursos, Escalas, Contratos e Tarefas
  organizationProfiles?: OrganizationProfile[];
  departments?: Department[];
  serviceLocations?: ServiceLocation[];
  careRooms?: CareRoom[];
  sharedResources?: SharedResource[];
  resourceReservations?: ResourceReservation[];
  travelBufferRules?: TravelBufferRule[];
  professionalScheduleVersions?: ProfessionalScheduleVersion[];
  absenceRecords?: AbsenceRecord[];
  professionalExtendedProfiles?: ProfessionalExtendedProfile[];
  professionalOrgLinks?: ProfessionalOrgLink[];
  employeeProfiles?: EmployeeProfile[];
  organizationTeams?: OrganizationTeam[];
  accessInvitations?: AccessInvitation[];
  remunerationConditions?: RemunerationCondition[];
  locationRentalAgreements?: LocationRentalAgreement[];
  feeCalculationRecords?: FeeCalculationRecord[];
  internalTasks?: InternalTask[];
  recurringTaskTemplates?: RecurringTaskTemplate[];
  internalAnnouncements?: InternalAnnouncement[];
  userWorkspacePreferences?: UserWorkspacePreference[];
  // Pacote 018 — Convênios, TISS/TUSS, Elegibilidade, Autorizações, Guias, Faturamento, Glosas e Conciliação
  insuranceOperators?: InsuranceOperator[];
  insurancePlans?: InsurancePlan[];
  insuranceProviderContracts?: InsuranceProviderContract[];
  terminologyEntries?: TerminologyEntry[];
  procedureTerminologyMappings?: ProcedureTerminologyMapping[];
  contractualPriceEntries?: ContractualPriceEntry[];
  patientInsurances?: PatientInsurance[];
  eligibilityVerifications?: EligibilityVerification[];
  authorizationRequests?: AuthorizationRequest[];
  insuranceGuides?: InsuranceGuide[];
  billingBatches?: BillingBatch[];
  glosaRecords?: GlosaRecord[];
  glosaAppeals?: GlosaAppeal[];
  insuranceReconciliations?: InsuranceReconciliationRecord[];
  insuranceSettings?: InsuranceModuleSettings;
  // Pacote 019 — Parte 1/2 — Central de Documentos (modelos versionados e revogações)
  documentTemplates?: DocumentTemplate[];
  documentRevocations?: DocumentAuthorizationRevocation[];
  // Pacote 019 — Parte 2/2 — Assinaturas demonstrativas, compartilhamento controlado, auditoria e controle documental
  signatureRequests?: SignatureRequestRecord[];
  documentShareRecords?: DocumentShareRecord[];
  documentAuditEvents?: DocumentAuditEvent[];
  documentControlSettings?: DocumentControlSettings;
}

export interface AppointmentConflictDetail {
  conflictingAppointmentId: EntityId;
  date: string;
  startTime: string;
  endTime: string;
  type: AppointmentType;
  patientId: EntityId;
  professionalId: EntityId;
  patientName?: string;
  professionalName?: string;
}

export interface OutOfScheduleDetail {
  professionalId: EntityId;
  professionalName: string;
  date: string;
  intendedStartTime: string;
  intendedEndTime: string;
  regularPeriods: AvailabilityPeriod[];
  dayHasShift: boolean;
  outOfScheduleSummary: string;
}

export interface ScheduleBlockConflictDetail {
  blockId: EntityId;
  title: string;
  type: ScheduleBlockType;
  modality: ScheduleBlockModality;
  scopeLabel: string;
  date: string;
  timeRangeLabel: string;
  reason?: string;
}

export interface RepositoryResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  conflictDetail?: AppointmentConflictDetail;
  conflictDetails?: AppointmentConflictDetail[];
  patientConflictDetails?: AppointmentConflictDetail[];
  outOfScheduleDetail?: OutOfScheduleDetail;
  scheduleBlockConflicts?: ScheduleBlockConflictDetail[];
  hasRestrictiveBlockConflict?: boolean;
}

export type { ClinicDataSnapshot } from '@/src/repositories/contracts';
export * from './documents';
export * from './documentFilesAndControl';
