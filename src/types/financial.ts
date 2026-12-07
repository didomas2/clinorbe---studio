import { EntityId, Timestamps } from './models';

/** All monetary values are stored strictly as integer cents (e.g., 15000 = R$ 150,00). */
export type MoneyCents = number;

/** Percentages stored as integer basis points (e.g., 250 = 2.50%, 10000 = 100.00%). */
export type BasisPoints = number;

/**
 * Structural readiness for future Pricing module (Pacote Precificação).
 * Stored optionally without active margin/pricing calculation engine in V0.3.x.
 */
export interface FinancialPricingPrep {
  standardDurationMinutes?: number;
  estimatedDirectMaterialCostCents?: MoneyCents;
  estimatedAuxiliaryCostCents?: MoneyCents;
  estimatedRoomOperatingCostCents?: MoneyCents;
  defaultProfessionalCommissionRuleId?: EntityId;
  estimatedTaxRateBp?: BasisPoints;
  referenceFeeCents?: MoneyCents;
  suggestedMinimumPriceCents?: MoneyCents;
  suggestedTargetPriceCents?: MoneyCents;
  estimatedContributionMarginBp?: BasisPoints;
  financialCategoryId?: EntityId;
  costCenterId?: EntityId;
}

export type FinancialAccountType =
  | 'caixa_fisico'
  | 'conta_bancaria'
  | 'conta_digital'
  | 'cartao_recebimento'
  | 'outro';

export interface FinancialAccount extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  name: string;
  type: FinancialAccountType;
  institutionDemo?: string;
  initialBalanceCents: MoneyCents;
  /** Opening reference date (YYYY-MM-DD) for initialBalanceCents. Movements strictly prior to this date are already incorporated into initialBalanceCents and are not double-counted. */
  initialBalanceDate?: string;
  /** Tracks whether initialBalanceDate was explicitly configured by the user or derived during legacy migration for review. */
  initialBalanceDateSource?: 'configured' | 'migrated_unreviewed';
  active: boolean;
  notes?: string;
}

export type FinancialCategoryKind = 'income' | 'expense';
export type ExpenseBehavior = 'fixed' | 'variable' | 'unclassified';

export interface FinancialCategory extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  name: string;
  kind: FinancialCategoryKind;
  expenseBehavior?: ExpenseBehavior;
  active: boolean;
  isSystemDefault?: boolean;
  description?: string;
}

export interface CostCenter extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  code?: string;
  name: string;
  description?: string;
  active: boolean;
  futureAllocationReady?: boolean;
}

export type PaymentMethodKind =
  | 'dinheiro'
  | 'pix'
  | 'debito'
  | 'credito_avista'
  | 'credito_parcelado'
  | 'transferencia'
  | 'boleto'
  | 'convenio_futuro'
  | 'outro';

export interface PaymentMethodConfig extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  name: string;
  kind: PaymentMethodKind;
  supportsInstallments: boolean;
  requiresCardSettlement: boolean;
  defaultSettlementDays: number;
  defaultFeeBp: BasisPoints;
  defaultAccountId?: EntityId;
  active: boolean;
  isSystemDefault?: boolean;
}

export type ReceivableOrigin =
  | 'manual'
  | 'atendimento'
  | 'procedimento'
  | 'plano_tratamento'
  | 'orcamento'
  | 'convenio_guia'
  | 'convenio_lote'
  | 'convenio_coparticipacao';

export type ReceivableTitleStatus =
  | 'aberto'
  | 'parcial'
  | 'recebida'
  | 'vencida'
  | 'cancelada';

export interface ReceivableInstallment {
  id: EntityId;
  installmentNumber: number;
  totalInstallments: number;
  dueDate: string; // YYYY-MM-DD
  amountCents: MoneyCents;
  paidAmountCents: MoneyCents;
  status: ReceivableTitleStatus;
  paidAt?: string;
  notes?: string;
}

export interface ReceivableTitle extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId?: EntityId;
  professionalId?: EntityId;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  budgetId?: EntityId;
  procedureId?: EntityId;
  procedureNameSnapshot?: string;
  insuranceOperatorId?: EntityId;
  insuranceGuideId?: EntityId;
  billingBatchId?: EntityId;
  categoryId: EntityId;
  costCenterId?: EntityId;
  origin: ReceivableOrigin;
  description: string;
  grossAmountCents: MoneyCents;
  discountCents: MoneyCents;
  additionCents: MoneyCents;
  netAmountCents: MoneyCents;
  issueDate: string; // YYYY-MM-DD
  competenceDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  paymentMethodId?: EntityId;
  financialResponsibleName?: string;
  installments: ReceivableInstallment[];
  status: ReceivableTitleStatus;
  notes?: string;
  canceledAt?: string;
  cancelReason?: string;
}

export interface ReceiptRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  receivableTitleId: EntityId;
  installmentId: EntityId;
  paymentMethodId: EntityId;
  financialAccountId: EntityId;
  receivedAt: string; // YYYY-MM-DD
  grossAmountCents: MoneyCents;
  feeCents: MoneyCents;
  netAmountCents: MoneyCents;
  isCardPendingSettlement: boolean;
  cardSettlementId?: EntityId;
  reversedAmountCents: MoneyCents;
  notes?: string;
  recordedByUserId?: EntityId;
  recordedByName?: string;
}

export type CardSettlementStatus = 'pendente' | 'liquidada' | 'estornada';

export interface CardSettlementRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  receiptRecordId: EntityId;
  receivableTitleId: EntityId;
  installmentId: EntityId;
  paymentMethodId: EntityId;
  destinationAccountId: EntityId;
  transactionDate: string; // YYYY-MM-DD
  expectedSettlementDate: string; // YYYY-MM-DD
  actualSettlementDate?: string; // YYYY-MM-DD
  grossAmountCents: MoneyCents;
  operatorFeeBp: BasisPoints;
  operatorFeeCents: MoneyCents;
  expectedNetAmountCents: MoneyCents;
  settledNetAmountCents?: MoneyCents;
  status: CardSettlementStatus;
  notes?: string;
}

export interface Supplier extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  name: string;
  /** Razão social fictícia demonstrativa (Pacote 012-B). */
  legalName?: string;
  /** Nome fantasia fictício demonstrativo (Pacote 012-B). */
  tradeName?: string;
  categoryHint?: string;
  /** Categorias de produtos fornecidos (Pacote 012-B). */
  suppliedCategories?: string[];
  documentDemo?: string;
  phone?: string;
  email?: string;
  address?: string;
  commercialContact?: string;
  commercialTerms?: string;
  averageLeadTimeDays?: number;
  notes?: string;
  active: boolean;
}

export type PayableTitleStatus =
  | 'aberto'
  | 'parcial'
  | 'paga'
  | 'vencida'
  | 'cancelada';

export interface PayableTitle extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  supplierId?: EntityId;
  supplierNameSnapshot?: string;
  categoryId: EntityId;
  costCenterId?: EntityId;
  expenseBehavior: ExpenseBehavior;
  description: string;
  amountCents: MoneyCents;
  issueDate: string; // YYYY-MM-DD
  competenceDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  paidAmountCents: MoneyCents;
  status: PayableTitleStatus;
  recurringTemplateId?: EntityId;
  recurringOccurrenceKey?: string;
  /** Vínculo com pedido de compra do módulo de Estoque (impede duplicação de contas a pagar). */
  purchaseOrderId?: EntityId;
  /** Marca se esta obrigação corresponde a reposição/aquisição de estoque (evita dupla contagem aquisição + consumo). */
  isInventoryAcquisition?: boolean;
  notes?: string;
  canceledAt?: string;
  cancelReason?: string;
}

export interface PaymentRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  payableTitleId: EntityId;
  paymentMethodId: EntityId;
  financialAccountId: EntityId;
  paidAt: string; // YYYY-MM-DD
  principalPaidCents: MoneyCents;
  interestCents: MoneyCents;
  fineCents: MoneyCents;
  discountCents: MoneyCents;
  totalOutflowCents: MoneyCents;
  reversedAmountCents: MoneyCents;
  notes?: string;
  recordedByUserId?: EntityId;
  recordedByName?: string;
}

export type RecurrenceFrequency = 'weekly' | 'monthly' | 'annual' | 'custom_days';

export interface RecurringExpenseTemplate extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  description: string;
  supplierId?: EntityId;
  categoryId: EntityId;
  costCenterId?: EntityId;
  expenseBehavior: ExpenseBehavior;
  amountCents: MoneyCents;
  frequency: RecurrenceFrequency;
  customIntervalDays?: number;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  maxOccurrences?: number;
  active: boolean;
  notes?: string;
}

export type FinancialMovementDirection = 'in' | 'out';

export type FinancialMovementOrigin =
  | 'recebimento'
  | 'liquidacao_cartao'
  | 'pagamento'
  | 'transferencia_saida'
  | 'transferencia_entrada'
  | 'ajuste_manual'
  | 'estorno'
  | 'repasse';

export interface FinancialMovement extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  accountId: EntityId;
  direction: FinancialMovementDirection;
  origin: FinancialMovementOrigin;
  amountCents: MoneyCents;
  occurredAt: string; // YYYY-MM-DD
  competenceDate?: string; // YYYY-MM-DD
  categoryId?: EntityId;
  costCenterId?: EntityId;
  patientId?: EntityId;
  professionalId?: EntityId;
  paymentMethodId?: EntityId;
  sourceType: string;
  sourceId: EntityId;
  description: string;
  justification?: string;
  isTransfer: boolean;
  isReversal: boolean;
  affectsOperationalResult: boolean;
  recordedByUserId?: EntityId;
  recordedByName?: string;
}

export interface AccountTransfer extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  sourceAccountId: EntityId;
  destinationAccountId: EntityId;
  amountCents: MoneyCents;
  transferDate: string; // YYYY-MM-DD
  description: string;
  notes?: string;
  recordedByUserId?: EntityId;
  recordedByName?: string;
}

export type ReversalTargetType = 'receipt' | 'payment' | 'card_settlement';

export interface FinancialReversal extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  targetType: ReversalTargetType;
  targetId: EntityId;
  accountId: EntityId;
  amountCents: MoneyCents;
  reversedAt: string; // YYYY-MM-DD
  reason: string;
  compensatingMovementId: EntityId;
  recordedByUserId?: EntityId;
  recordedByName?: string;
}

export type BudgetStatus =
  | 'rascunho'
  | 'apresentado'
  | 'em_negociacao'
  | 'aceito'
  | 'recusado'
  | 'expirado'
  | 'cancelado';

export type BudgetItemAcceptanceStatus = 'pendente' | 'aceito' | 'recusado';

export interface BudgetNegotiationEntry {
  id: EntityId;
  recordedAt: string;
  actorName: string;
  summary: string;
  discountDeltaCents?: MoneyCents;
  installmentCount?: number;
  notes?: string;
}

export interface BudgetItem {
  id: EntityId;
  procedureId?: EntityId;
  procedureCodeSnapshot?: string;
  nameSnapshot: string;
  specialtySnapshot?: string;
  quantity: number;
  unitPriceCents: MoneyCents;
  discountCents: MoneyCents;
  totalCents: MoneyCents;
  notes?: string;
  /** HT-DEV-CZ-I007: Planning linkage, frozen pricing snapshot & partial acceptance */
  treatmentPlanStageId?: EntityId;
  alternativeId?: EntityId;
  phaseName?: string;
  phaseOrder?: number;
  teeth?: string[];
  anatomicalRegion?: string;
  pricingSnapshotId?: EntityId;
  pricingUnitSnapshotCents?: MoneyCents;
  pricingSnapshotCapturedAt?: string;
  /** Strictly internal management reference — NEVER exposed in patient-facing quotations or contracts. */
  internalCostSnapshotCents?: MoneyCents;
  internalMarginBpSnapshot?: BasisPoints;
  acceptanceStatus?: BudgetItemAcceptanceStatus;
  acceptedAt?: string;
  acceptedTotalCents?: MoneyCents;
}

export interface Budget extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  code: string;
  patientId: EntityId;
  professionalId: EntityId;
  treatmentPlanId?: EntityId;
  title: string;
  status: BudgetStatus;
  issueDate: string; // YYYY-MM-DD
  validUntil?: string; // YYYY-MM-DD
  items: BudgetItem[];
  subtotalCents: MoneyCents;
  itemDiscountsTotalCents: MoneyCents;
  globalDiscountCents: MoneyCents;
  netTotalCents: MoneyCents;
  suggestedPaymentSummary?: string;
  notes?: string;
  acceptedAt?: string;
  convertedReceivableTitleId?: EntityId;
  convertedAt?: string;
  /** HT-DEV-CZ-I007: Versioning, negotiation, installments, configurable validity & partial acceptance */
  budgetFamilyId?: EntityId;
  versionNumber?: number;
  parentBudgetId?: EntityId;
  supersededByBudgetId?: EntityId;
  treatmentAlternativeId?: EntityId;
  selectedPhaseNames?: string[];
  validityDays?: number;
  suggestedInstallmentCount?: number;
  suggestedDownPaymentCents?: MoneyCents;
  suggestedIntervalDays?: number;
  negotiationNotes?: string;
  negotiationHistory?: BudgetNegotiationEntry[];
  partialAcceptance?: boolean;
  acceptedItemIds?: EntityId[];
  acceptedPhaseNames?: string[];
  acceptedSubtotalCents?: MoneyCents;
  acceptedDiscountCents?: MoneyCents;
  acceptedTotalCents?: MoneyCents;
  acceptedByName?: string;
  /** Legal guardian (distinct from financial responsible) */
  legalGuardianName?: string;
  legalGuardianContact?: string;
  legalGuardianDocumentDemo?: string;
  /** Financially responsible person (distinct from legal guardian) */
  financialResponsibleName?: string;
  financialResponsibleContact?: string;
  financialResponsibleDocumentDemo?: string;
  financialResponsibleRelation?: string;
}

export type CommissionModality = 'fixed_cents' | 'percentage_bp' | 'none';
export type CommissionBase =
  | 'gross_procedure'
  | 'net_after_discount'
  | 'actually_received'
  | 'custom_base';
export type CommissionTrigger =
  | 'procedure_completed'
  | 'financial_receipt'
  | 'manual_approval';

export interface CommissionRule extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  professionalId: EntityId;
  procedureId?: EntityId; // undefined => default general rule for professional
  modality: CommissionModality;
  fixedAmountCents?: MoneyCents;
  percentageBp?: BasisPoints;
  calculationBase: CommissionBase;
  trigger: CommissionTrigger;
  active: boolean;
  notes?: string;
}

export type CommissionEntryStatus =
  | 'calculated'
  | 'pending_approval'
  | 'approved'
  | 'paid'
  | 'reversed';

export interface CommissionEntry extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  professionalId: EntityId;
  patientId?: EntityId;
  procedureId?: EntityId;
  procedureNameSnapshot: string;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  receivableTitleId?: EntityId;
  receiptRecordId?: EntityId;
  ruleId?: EntityId;
  ruleDescriptionSnapshot: string;
  sourceKey: string; // deduplication key per event/source
  baseAmountCents: MoneyCents;
  commissionAmountCents: MoneyCents;
  referenceDate: string; // YYYY-MM-DD
  status: CommissionEntryStatus;
  payoutId?: EntityId;
  notes?: string;
}

export interface ProfessionalPayout extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  professionalId: EntityId;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  paidAt: string; // YYYY-MM-DD
  financialAccountId: EntityId;
  paymentMethodId: EntityId;
  commissionEntryIds: EntityId[];
  totalAmountCents: MoneyCents;
  movementId: EntityId;
  notes?: string;
  recordedByUserId?: EntityId;
  recordedByName?: string;
}
