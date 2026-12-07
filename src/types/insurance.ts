import type { BasisPoints, EntityId, MoneyCents, Timestamps } from './models';

// ============================================================================
// HEALTHTECH — PACOTE 018: CONVÊNIOS E FATURAMENTO (V0.11.0 – V0.11.9)
// Exclusivamente demonstrativo — sem transmissão real, sem conformidade ANS/TISS.
// ============================================================================

export type InsuranceOperatorCategory = 'medica' | 'odontologica' | 'mista';
export type InsuranceOperatorStatus = 'ativa' | 'em_credenciamento' | 'suspensa' | 'inativa';

export interface InsuranceOperator extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  tradeName: string;
  legalName: string;
  ansRegistrationNumber?: string;
  /** Nunca afirmar registro ANS como oficialmente verificado sem fonte oficial validada. */
  ansRegistrationVerified: boolean;
  cnpj?: string;
  category: InsuranceOperatorCategory;
  administrativeContact?: string;
  billingContact?: string;
  portalUrl?: string;
  commercialConditions?: string;
  paymentTermDays: number;
  billingCycleDescription?: string;
  submissionDeadlineDays: number;
  contractReferences?: string;
  status: InsuranceOperatorStatus;
  notes?: string;
}

export interface InsurancePlan extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  operatorId: EntityId;
  name: string;
  category: InsuranceOperatorCategory;
  reportedCoverage?: string;
  contractualConditions?: string;
  requiresAuthorization: boolean;
  hasCopayment: boolean;
  defaultCopaymentPercentBp?: BasisPoints;
  defaultCopaymentFixedCents?: MoneyCents;
  priceTableName?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  status: 'ativo' | 'inativo';
  notes?: string;
}

export type ProviderContractHolderKind =
  | 'profissional_autonomo'
  | 'clinica'
  | 'organizacao'
  | 'unidade';

export interface ProviderContractHistoryEntry {
  versionNumber: number;
  changedAt: string;
  changedByName: string;
  summary: string;
  effectiveFrom: string;
  effectiveTo?: string;
  commercialRulesSummary: string;
}

export interface InsuranceProviderContract extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  operatorId: EntityId;
  holderKind: ProviderContractHolderKind;
  clinicId?: EntityId;
  serviceLocationId?: EntityId;
  professionalId?: EntityId;
  providerCodeAtOperator: string;
  commercialRules: string;
  effectiveFrom: string;
  effectiveTo?: string;
  status: 'vigente' | 'suspenso' | 'encerrado';
  versionNumber: number;
  history: ProviderContractHistoryEntry[];
  notes?: string;
}

// ============================================================================
// 018-C: TISS, TUSS E TABELAS CONTRATUAIS
// ============================================================================

export type TissComponentKind =
  | 'organizacional'
  | 'conteudo_estrutura'
  | 'comunicacao'
  | 'seguranca_privacidade'
  | 'representacao_conceitos';

export interface TissRegulatoryComponentVersion {
  component: TissComponentKind;
  label: string;
  versionLabel: string;
  referenceSource: string;
  officialVerified: boolean;
  effectiveFrom?: string;
  notes: string;
}

export type TerminologySourceTable =
  | 'TUSS_22_PROCEDIMENTOS'
  | 'TUSS_19_MATERIAIS'
  | 'TUSS_20_MEDICAMENTOS'
  | 'TABELA_PROPRIA_DEMO'
  | 'OUTRA';

export type TerminologyVerificationStatus =
  | 'oficial_verificado'
  | 'exemplo_sintetico_nao_oficial';

export interface TerminologyEntry extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  code: string;
  description: string;
  sourceTable: TerminologySourceTable;
  tableVersion: string;
  effectiveFrom: string;
  effectiveTo?: string;
  sourceReference: string;
  verificationStatus: TerminologyVerificationStatus;
  active: boolean;
}

export interface ProcedureTerminologyMapping extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  procedureId: EntityId;
  terminologyEntryId: EntityId;
  codeSnapshot: string;
  descriptionSnapshot: string;
  sourceTableSnapshot: TerminologySourceTable;
  tableVersionSnapshot: string;
  verificationStatusSnapshot: TerminologyVerificationStatus;
  effectiveFrom: string;
  effectiveTo?: string;
  active: boolean;
  notes?: string;
}

export interface ContractualPriceEntry extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  operatorId: EntityId;
  planId?: EntityId;
  procedureId: EntityId;
  terminologyEntryId?: EntityId;
  professionalId?: EntityId;
  serviceLocationId?: EntityId;
  unitValueCents: MoneyCents;
  operatorShareCents?: MoneyCents;
  patientCopaymentCents?: MoneyCents;
  maxQuantityPerGuide?: number;
  requiresAuthorization: boolean;
  contractualAdjustmentBp?: BasisPoints;
  effectiveFrom: string;
  effectiveTo?: string;
  versionNumber: number;
  active: boolean;
  notes?: string;
}

// ============================================================================
// 018-D: BENEFICIÁRIOS E ELEGIBILIDADE
// ============================================================================

export type PatientInsuranceDependency = 'titular' | 'dependente' | 'agregado';
export type PatientInsuranceStatus = 'ativo' | 'suspenso' | 'inativo' | 'expirado';

export interface PatientInsurance extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  patientId: EntityId;
  operatorId: EntityId;
  planId: EntityId;
  beneficiaryNumber: string;
  cardNumber: string;
  cardExpirationDate?: string;
  holderName: string;
  holderRelationship: PatientInsuranceDependency;
  legalGuardianName?: string;
  legalGuardianContact?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  isPrimary: boolean;
  status: PatientInsuranceStatus;
  notes?: string;
}

export type EligibilityStatus =
  | 'nao_verificada'
  | 'elegivel_conforme_resposta'
  | 'inelegivel_conforme_resposta'
  | 'pendente'
  | 'expirada'
  | 'nao_foi_possivel_verificar';

export type EligibilityVerificationSource =
  | 'portal_operadora'
  | 'telefone'
  | 'email'
  | 'manual_recepcao'
  | 'outro';

export interface EligibilityVerification extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  patientId: EntityId;
  patientInsuranceId: EntityId;
  operatorId: EntityId;
  planId: EntityId;
  verifiedAt: string;
  source: EligibilityVerificationSource;
  responsibleName: string;
  protocolNumber?: string;
  result: EligibilityStatus;
  validUntil?: string;
  notes?: string;
}

export type AppointmentBillingType = 'particular' | 'convenio' | 'misto';

// ============================================================================
// 018-E: AUTORIZAÇÕES
// ============================================================================

export type AuthorizationStatus =
  | 'rascunho'
  | 'solicitada'
  | 'pendente'
  | 'parcialmente_autorizada'
  | 'autorizada'
  | 'negada'
  | 'expirada'
  | 'cancelada';

export type AuthorizationItemStatus =
  | 'solicitado'
  | 'pendente'
  | 'autorizado'
  | 'parcialmente_autorizado'
  | 'negado'
  | 'cancelado';

export interface AuthorizationItem {
  id: EntityId;
  procedureId: EntityId;
  procedureNameSnapshot: string;
  terminologyCodeSnapshot?: string;
  requestedQuantity: number;
  authorizedQuantity: number;
  usedQuantity: number;
  status: AuthorizationItemStatus;
  denialReason?: string;
  restrictions?: string;
  toothFdi?: string;
  dentalRegion?: string;
  dentalFaces?: string[];
}

export interface AuthorizationUsageRecord {
  id: EntityId;
  authorizationItemId: EntityId;
  guideId?: EntityId;
  appointmentId?: EntityId;
  clinicalReferenceId?: EntityId;
  quantityUsed: number;
  usedAt: string;
  /** Chave idempotente impedindo consumo administrativo duplicado para o mesmo evento. */
  usageKey: string;
  administrativePendingReason?: string;
}

export interface AuthorizationRequest extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  patientInsuranceId: EntityId;
  operatorId: EntityId;
  planId: EntityId;
  professionalId: EntityId;
  requestedAt: string;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  surgicalCaseId?: EntityId;
  relatedDocumentIds: EntityId[];
  requestProtocol?: string;
  authorizationPassword?: string;
  responseProtocol?: string;
  responseRecordedAt?: string;
  validUntil?: string;
  restrictions?: string;
  denialReason?: string;
  reportedResponse?: string;
  status: AuthorizationStatus;
  items: AuthorizationItem[];
  usageRecords: AuthorizationUsageRecord[];
  notes?: string;
}

// ============================================================================
// 018-F: GUIAS MÉDICAS E ODONTOLÓGICAS
// ============================================================================

export type GuideFlowType =
  | 'consulta_medica'
  | 'procedimento_ambulatorial'
  | 'tratamento_odontologico'
  | 'exame'
  | 'procedimento_cirurgico'
  | 'honorario_profissional'
  | 'materiais_medicamentos';

export type TissFutureGuideMapping =
  | 'TISS_CONSULTA'
  | 'TISS_SP_SADT'
  | 'TISS_ODONTOLOGICO'
  | 'TISS_RESUMO_INTERNACAO'
  | 'TISS_HONORARIOS'
  | 'TISS_OUTRAS_DESPESAS'
  | 'NAO_MAPEADO';

export type GuideStatus =
  | 'rascunho'
  | 'aguardando_documentacao'
  | 'aguardando_autorizacao'
  | 'pronta_para_faturamento'
  | 'incluida_em_lote'
  | 'envio_informado'
  | 'em_analise'
  | 'parcialmente_aprovada'
  | 'aprovada'
  | 'parcialmente_glosada'
  | 'glosada'
  | 'paga'
  | 'conciliada'
  | 'cancelada';

export interface GuideItem {
  id: EntityId;
  procedureId: EntityId;
  procedureNameSnapshot: string;
  terminologyEntryId?: EntityId;
  terminologyCodeSnapshot?: string;
  terminologyTableSnapshot?: TerminologySourceTable;
  terminologyVerifiedSnapshot: boolean;
  authorizationRequestId?: EntityId;
  authorizationItemId?: EntityId;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  surgicalCaseId?: EntityId;
  clinicalNoteId?: EntityId;
  executionRecordId?: EntityId;
  toothFdi?: string;
  dentalRegion?: string;
  dentalFaces?: string[];
  executionDate: string;
  /** Somente procedimentos efetivamente realizados podem avançar para faturamento. */
  servicePerformed: boolean;
  quantity: number;
  contractualPriceEntryId?: EntityId;
  /** Snapshots históricos imutáveis congelados na emissão da guia. */
  unitContractualValueCents: MoneyCents;
  adjustmentCents: MoneyCents;
  totalContractualValueCents: MoneyCents;
  operatorShareCents: MoneyCents;
  patientCopaymentCents: MoneyCents;
  approvedValueCents?: MoneyCents;
  glosaValueCents?: MoneyCents;
  /** Chave de unicidade para impedir faturamento/guia duplicada do mesmo item executado. */
  billableItemKey: string;
  /** Identidade canônica derivada dos registros de origem (HT-TEC-010), independente de string arbitrária da interface. */
  canonicalEventKey?: string;
}

export interface GuideStatusHistoryEntry {
  fromStatus?: GuideStatus;
  toStatus: GuideStatus;
  changedAt: string;
  changedByName: string;
  reason?: string;
}

export interface InsuranceGuide extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  guideNumber: string;
  flowType: GuideFlowType;
  tissFutureMapping: TissFutureGuideMapping;
  operatorId: EntityId;
  planId: EntityId;
  patientId: EntityId;
  patientInsuranceId: EntityId;
  beneficiaryNumberSnapshot: string;
  providerContractId?: EntityId;
  providerCodeSnapshot?: string;
  executingProfessionalId: EntityId;
  serviceLocationId?: EntityId;
  authorizationRequestId?: EntityId;
  authorizationPasswordSnapshot?: string;
  appointmentId?: EntityId;
  surgicalCaseId?: EntityId;
  treatmentPlanId?: EntityId;
  issueDate: string;
  executionDate: string;
  items: GuideItem[];
  totalContractualCents: MoneyCents;
  totalAdjustmentCents: MoneyCents;
  totalOperatorShareCents: MoneyCents;
  totalPatientCopaymentCents: MoneyCents;
  totalGuideCents: MoneyCents;
  relatedDocumentIds: EntityId[];
  batchId?: EntityId;
  receivableTitleId?: EntityId;
  patientCopaymentReceivableId?: EntityId;
  administrativePendingReasons: string[];
  status: GuideStatus;
  versionNumber: number;
  statusHistory: GuideStatusHistoryEntry[];
  notes?: string;
}

// ============================================================================
// 018-G: FATURAMENTO E LOTES
// ============================================================================

export type BillingBatchStatus =
  | 'rascunho'
  | 'validado'
  | 'envio_informado'
  | 'em_analise'
  | 'retorno_parcial'
  | 'retorno_completo'
  | 'rejeitado'
  | 'cancelado';

export interface BillingBatch extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  batchCode: string;
  operatorId: EntityId;
  providerContractId?: EntityId;
  periodStart: string;
  periodEnd: string;
  guideIds: EntityId[];
  totalPresentedCents: MoneyCents;
  totalApprovedCents: MoneyCents;
  totalGlosaCents: MoneyCents;
  responsibleName: string;
  createdDate: string;
  status: BillingBatchStatus;
  submissionDate?: string;
  submissionProtocol?: string;
  submissionChannel?: string;
  operatorResponseDate?: string;
  operatorResponseSummary?: string;
  rejectionReasons?: string;
  receivableTitleId?: EntityId;
  xmlPreparationVersion?: string;
  notes?: string;
}

// ============================================================================
// 018-H: GLOSAS E RECURSOS
// ============================================================================

export type GlosaStatus =
  | 'aberta'
  | 'em_recurso'
  | 'recuperada_parcialmente'
  | 'recuperada_integralmente'
  | 'glosa_definitiva'
  | 'cancelada';

export interface GlosaRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  operatorId: EntityId;
  batchId?: EntityId;
  guideId: EntityId;
  guideItemId: EntityId;
  presentedValueCents: MoneyCents;
  approvedValueCents: MoneyCents;
  glosaValueCents: MoneyCents;
  glosaQuantity: number;
  reasonDescription: string;
  verifiedGlosaCode?: string;
  glosaCodeVerified: boolean;
  glosaDate: string;
  operatorResponse?: string;
  appealDeadlineDate?: string;
  responsibleName: string;
  recoveredValueCents: MoneyCents;
  definitiveGlosaCents: MoneyCents;
  status: GlosaStatus;
  /** Glosa nunca é transferida automaticamente ao paciente. */
  transferredToPatient: boolean;
  patientTransferContractBasis?: string;
  notes?: string;
}

export type GlosaAppealStatus =
  | 'rascunho'
  | 'envio_informado'
  | 'aguardando_resposta'
  | 'aceito_integralmente'
  | 'aceito_parcialmente'
  | 'negado'
  | 'encerrado';

export interface GlosaAppealHistoryEntry {
  status: GlosaAppealStatus;
  changedAt: string;
  changedByName: string;
  note?: string;
}

export interface GlosaAppeal extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  glosaId: EntityId;
  guideId: EntityId;
  operatorId: EntityId;
  contestedValueCents: MoneyCents;
  recoveredValueCents: MoneyCents;
  documentationSummary: string;
  relatedDocumentIds: EntityId[];
  submissionDate?: string;
  protocolNumber?: string;
  responseDate?: string;
  operatorDecisionNotes?: string;
  status: GlosaAppealStatus;
  history: GlosaAppealHistoryEntry[];
  notes?: string;
}

// ============================================================================
// 018-I: CONCILIAÇÃO E CONFIGURAÇÕES DO MÓDULO CONVÊNIOS
// ============================================================================

export type ReconciliationTargetKind = 'lote' | 'guia' | 'item' | 'titulo';

export type ReconciliationDivergenceType =
  | 'pagamento_integral'
  | 'pagamento_parcial'
  | 'retencao_tributaria'
  | 'glosa'
  | 'desconto_contratual'
  | 'valor_excedente'
  | 'valor_nao_identificado'
  | 'estorno';

export interface ReconciliationInstallmentAllocation {
  installmentId: EntityId;
  installmentNumber: number;
  totalSettledCents: MoneyCents;
  cashAppliedCents: MoneyCents;
  nonCashAppliedCents: MoneyCents;
}

export interface InsuranceReconciliationRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  operatorId: EntityId;
  targetKind: ReconciliationTargetKind;
  batchId?: EntityId;
  guideId?: EntityId;
  guideItemId?: EntityId;
  receivableTitleId?: EntityId;
  receiptRecordId?: EntityId;
  receiptRecordIds?: EntityId[];
  financialAccountId?: EntityId;
  paymentMethodId?: EntityId;
  financialMovementIds?: EntityId[];
  financialReversalId?: EntityId;
  reversedReconciliationId?: EntityId;
  idempotencyKey?: string;
  settledInstallmentAllocations?: ReconciliationInstallmentAllocation[];
  expectedValueCents: MoneyCents;
  approvedValueCents: MoneyCents;
  depositedValueCents: MoneyCents;
  retentionCents: MoneyCents;
  contractualDiscountCents: MoneyCents;
  glosaCents: MoneyCents;
  surplusCents: MoneyCents;
  unidentifiedValueCents: MoneyCents;
  reversalCents: MoneyCents;
  outstandingBalanceCents: MoneyCents;
  divergenceType: ReconciliationDivergenceType;
  retentionJustification?: string;
  reconciliationDate: string;
  responsibleName: string;
  notes?: string;
}

export interface InsuranceModuleSettings {
  organizationId: EntityId;
  tissReferenceUrl: string;
  tissOfficialComplianceClaimed: false;
  xmlOfficialTransmissionEnabled: false;
  tissComponentVersions: TissRegulatoryComponentVersion[];
  defaultEligibilityAlertDays: number;
  defaultAuthorizationAlertDays: number;
  defaultAppealAlertDays: number;
  updatedAt: string;
}
