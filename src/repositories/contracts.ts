import {
  AccountTransfer,
  AnalyticsAlertState,
  AnalyticsReportId,
  Appointment,
  Budget,
  CardSettlementRecord,
  CareStructureProfile,
  Clinic,
  ClinicalAttachmentRecord,
  ClinicalDocumentRecord,
  ClinicalFormRecord,
  ClinicalNote,
  ClinicalTemplate,
  CommissionEntry,
  CommissionRule,
  CostCenter,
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
  DemoSession,
  DocumentAuditEvent,
  DocumentAuthorizationRevocation,
  DocumentControlSettings,
  DocumentShareRecord,
  DocumentTemplate,
  EntityId,
  ExecutiveDashboardPreferences,
  ExternalMaterialWithdrawal,
  FinancialAccount,
  FinancialCategory,
  FinancialMovement,
  FinancialReversal,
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
  ManagerialGoal,
  MedicalHistory,
  OdontogramRecord,
  Organization,
  Patient,
  PatientClinicalAlertsRecord,
  PayableTitle,
  PaymentMethodConfig,
  PaymentRecord,
  PricingCalculationSnapshot,
  PricingCostItem,
  PricingMaterialItem,
  PricingModuleSettings,
  PricingSimulationScenario,
  ProcedureCatalogItem,
  ProcedureExecutionRecord,
  ProcedureTechnicalSheet,
  ProductiveCapacityConfig,
  ProductSupplierLink,
  Professional,
  ProfessionalAvailability,
  ProfessionalPayout,
  PurchaseOrder,
  PurchaseQuote,
  PurchaseReceipt,
  PurchaseRequisition,
  ReceiptRecord,
  ReceivableInstallment,
  ReceivableTitle,
  RecurringExpenseTemplate,
  RepositoryResult,
  ScheduleBlock,
  SignatureRequestRecord,
  PostOpComplication,
  PostOpContactLog,
  PostOpEvolutionEntry,
  PostOpFollowUpPlan,
  StorageSchemaV1,
  Supplier,
  SurgicalCase,
  SurgicalMaterialItem,
  SurgicalOperativeRecord,
  SurgicalProtocolTemplate,
  TreatmentPlan,
  VitalSignsRecord,
  WaitlistEntry,
  AbsenceRecord,
  AccessInvitation,
  CareRoom,
  Department,
  EmployeeProfile,
  FeeCalculationRecord,
  InternalAnnouncement,
  InternalTask,
  LocationRentalAgreement,
  OrganizationProfile,
  OrganizationTeam,
  ProfessionalExtendedProfile,
  ProfessionalOrgLink,
  ProfessionalScheduleVersion,
  RecurringTaskTemplate,
  RemunerationCondition,
  ResourceReservation,
  ServiceLocation,
  SharedResource,
  TravelBufferRule,
  UserWorkspacePreference,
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
} from '@/src/types/models';

export type RepositoryErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VERSION_CONFLICT'
  | 'DUPLICATE_OPERATION'
  | 'FORBIDDEN'
  | 'STORAGE_QUOTA_EXCEEDED'
  | 'PERSISTENCE_UNAVAILABLE'
  | 'INTEGRITY_ERROR'
  | 'UNKNOWN_ERROR';

export interface StructuredRepositoryError {
  code: RepositoryErrorCode;
  message: string;
  fieldErrors?: Record<string, string>;
  retryable?: boolean;
}

export interface PaginationParams {
  page: number;
  pageSize: number;
}

export interface PaginatedResult<T> {
  items: T[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface EntityQueryFilter {
  organizationId: EntityId;
  clinicId?: EntityId;
  search?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface OptimisticConcurrencyMeta {
  /** Versão monotônica de linha (ETag / row_version) para detectar edição concorrente no backend futuro. */
  expectedVersion?: number;
  /** Último updatedAt conhecido pelo cliente para prevenção de lost update. */
  expectedUpdatedAt?: string;
  /** Chave de idempotência para operações financeiras, baixas de estoque e conversões. */
  idempotencyKey?: string;
}

export type CompositeTransactionalOperationKind =
  | 'budget_to_receivables'
  | 'receivable_receipt_and_cash'
  | 'payable_payment_and_cash'
  | 'account_transfer'
  | 'financial_reversal'
  | 'clinical_consumption_and_reservation'
  | 'purchase_receipt_and_stock_entry'
  | 'crm_lead_to_patient_and_appointment'
  | 'demo_backup_import';

export interface CompositeOperationDescriptor {
  kind: CompositeTransactionalOperationKind;
  organizationId: EntityId;
  idempotencyKey?: string;
  affectedEntities: string[];
  requiresAcidTransactionInBackend: true;
}

/**
 * Contrato conceitual para anexos em produção: metadados no banco relacional
 * e binários armazenados exclusivamente em Object Storage com URL assinada temporária.
 */
export interface AttachmentMetadataReference {
  id: EntityId;
  organizationId: EntityId;
  clinicId?: EntityId;
  patientId?: EntityId;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hex?: string;
  storageProvider: 'demo_metadata_only' | 'object_storage_s3_compatible';
  storageObjectKey?: string;
  createdAt: string;
}

/**
 * Contrato genérico assíncrono de repositório por entidade (preparado para futura API HTTP / SQL).
 */
export interface DomainRepositoryContract<TEntity, TCreateInput, TUpdateInput> {
  list(
    filter: EntityQueryFilter,
    pagination?: PaginationParams
  ): Promise<RepositoryResult<PaginatedResult<TEntity>>>;
  getById(organizationId: EntityId, id: EntityId): Promise<RepositoryResult<TEntity | null>>;
  create(
    organizationId: EntityId,
    input: TCreateInput,
    meta?: OptimisticConcurrencyMeta
  ): Promise<RepositoryResult<TEntity>>;
  update(
    organizationId: EntityId,
    id: EntityId,
    input: TUpdateInput,
    meta?: OptimisticConcurrencyMeta
  ): Promise<RepositoryResult<TEntity>>;
  archive?(
    organizationId: EntityId,
    id: EntityId,
    meta?: OptimisticConcurrencyMeta
  ): Promise<RepositoryResult<void>>;
}

export interface SafetyBackupSnapshotPayload {
  backedUpAt: string;
  reason: string;
  previousSchemaVersion: string;
  previousAppVersion: string;
  data: StorageSchemaV1;
}

export interface ClinicStoreRepository {
  initializeIfEmpty(): Promise<RepositoryResult<StorageSchemaV1>>;
  getStore(): Promise<RepositoryResult<StorageSchemaV1>>;
  saveStore(store: StorageSchemaV1): Promise<RepositoryResult<StorageSchemaV1>>;
  resetDemoStore(): Promise<RepositoryResult<StorageSchemaV1>>;
}

export interface SessionRepository {
  getSession(): Promise<RepositoryResult<DemoSession | null>>;
  saveSession(session: DemoSession): Promise<RepositoryResult<DemoSession>>;
  clearSession(): Promise<RepositoryResult<void>>;
}

export interface SafetyBackupRepository {
  writeSafetyBackup(
    payload: SafetyBackupSnapshotPayload
  ): Promise<RepositoryResult<SafetyBackupSnapshotPayload>>;
  readSafetyBackup?(): Promise<RepositoryResult<SafetyBackupSnapshotPayload | null>>;
  clearSafetyBackup?(): Promise<RepositoryResult<void>>;
}

export interface ClinicBackendSnapshotMeta {
  activePatientsTotal: number;
  totalPatientsCount: number;
  patientsTruncated: boolean;
  weekAppointmentsRange: { from: string; to: string };
  weekAppointmentsTotal: number;
  appointmentsTruncated: boolean;
}

export interface ClinicDataSnapshot {
  organization: Organization;
  clinic: Clinic;
  professionals: Professional[];
  patients: Patient[];
  appointments: Appointment[];
  backendMeta?: ClinicBackendSnapshotMeta;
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
  financialAccounts: FinancialAccount[];
  financialCategories: FinancialCategory[];
  costCenters: CostCenter[];
  paymentMethods: PaymentMethodConfig[];
  receivableTitles: ReceivableTitle[];
  receivableInstallments: ReceivableInstallment[];
  receiptRecords: ReceiptRecord[];
  cardSettlements: CardSettlementRecord[];
  suppliers: Supplier[];
  payableTitles: PayableTitle[];
  paymentRecords: PaymentRecord[];
  recurringExpenseTemplates: RecurringExpenseTemplate[];
  financialMovements: FinancialMovement[];
  accountTransfers: AccountTransfer[];
  financialReversals: FinancialReversal[];
  budgets: Budget[];
  commissionRules: CommissionRule[];
  commissionEntries: CommissionEntry[];
  professionalPayouts: ProfessionalPayout[];
  // Pacote 010 — Precificação, Custos e Rentabilidade (opcional para compatibilidade de testes legados)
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
  // Pacote 018 — Convênios e Faturamento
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
  // Pacote 019 — Parte 1/2 — Central de Documentos
  documentTemplates?: DocumentTemplate[];
  documentRevocations?: DocumentAuthorizationRevocation[];
  // Pacote 019 — Parte 2/2 — Assinaturas demonstrativas, compartilhamento controlado, auditoria e retenção
  signatureRequests?: SignatureRequestRecord[];
  documentShareRecords?: DocumentShareRecord[];
  documentAuditEvents?: DocumentAuditEvent[];
  documentControlSettings?: DocumentControlSettings;
  selectedOrganizationId: EntityId;
  selectedClinicId: EntityId;
}
