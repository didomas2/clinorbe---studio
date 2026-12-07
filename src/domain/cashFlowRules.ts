import {
  deriveFinancialAccountBalanceCents,
  deriveFinancialAccountOpeningBalanceAtStartCents,
} from '@/src/domain/financialMath';
import { isValidCivilDate } from '@/src/lib/date';
import {
  CardSettlementRecord,
  EntityId,
  FinancialAccount,
  FinancialMovement,
  FinancialMovementOrigin,
  MoneyCents,
  Patient,
  PayableTitle,
  PaymentRecord,
  ReceiptRecord,
  ReceivableTitle,
  ReversalTargetType,
  Supplier,
} from '@/src/types/models';
import { derivePayableTitleStatus } from './payablesRules';

export interface AccountTransferInput {
  sourceAccountId: EntityId;
  destinationAccountId: EntityId;
  amountCents: MoneyCents;
  transferDate: string;
  description: string;
  notes?: string;
}

export interface FinancialReversalInput {
  targetType: ReversalTargetType;
  targetId: EntityId;
  amountCents: MoneyCents;
  reversedAt: string;
  reason: string;
}

export interface RealizedCashFlowFilter {
  startDate?: string;
  endDate?: string;
  accountId?: EntityId | 'all';
  categoryId?: EntityId | 'all';
  costCenterId?: EntityId | 'all';
  origin?: FinancialMovementOrigin | 'all';
}

export interface RealizedCashFlowSummary {
  openingBalanceCents: MoneyCents;
  openingBalancesEnteredInPeriodCents: MoneyCents;
  operationalInflowsCents: MoneyCents;
  operationalOutflowsCents: MoneyCents;
  transfersInCents: MoneyCents;
  transfersOutCents: MoneyCents;
  adjustmentsNetCents: MoneyCents;
  periodCashResultCents: MoneyCents;
  closingBalanceCents: MoneyCents;
  excludedPriorMovementsCount: number;
  hasAnalyticalDimensionFilter: boolean;
  movements: FinancialMovement[];
}

export interface ProjectedCashFlowItem {
  id: string;
  date: string;
  kind: 'receivable_installment' | 'card_settlement' | 'payable_title';
  direction: 'in' | 'out';
  description: string;
  partyName?: string;
  amountCents: MoneyCents;
  categoryId?: EntityId;
  costCenterId?: EntityId;
  isOverdue: boolean;
}

export interface ProjectedCashFlowSummary {
  projectedInflowsCents: MoneyCents;
  projectedOutflowsCents: MoneyCents;
  projectedNetCents: MoneyCents;
  overdueInflowsCents: MoneyCents;
  overdueOutflowsCents: MoneyCents;
  items: ProjectedCashFlowItem[];
}

export function validateAccountTransferInput(
  input: AccountTransferInput
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.sourceAccountId) {
    errors.sourceAccountId = 'Selecione a conta de origem.';
  }
  if (!input.destinationAccountId) {
    errors.destinationAccountId = 'Selecione a conta de destino.';
  }
  if (
    input.sourceAccountId &&
    input.destinationAccountId &&
    input.sourceAccountId === input.destinationAccountId
  ) {
    errors.destinationAccountId = 'A conta de destino deve ser diferente da conta de origem.';
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    errors.amountCents = 'Informe um valor positivo em centavos para a transferência.';
  }
  if (!isValidCivilDate(input.transferDate)) {
    errors.transferDate = 'Data de transferência inválida.';
  }
  if (!input.description.trim() || input.description.trim().length < 3) {
    errors.description = 'Informe uma descrição para a transferência.';
  }
  return errors;
}

export function getReversibleAmountCents(params: {
  targetType: ReversalTargetType;
  targetId: EntityId;
  receiptRecords: ReceiptRecord[];
  paymentRecords: PaymentRecord[];
  cardSettlements: CardSettlementRecord[];
}): {
  reversibleCents: MoneyCents;
  requiresFullAmount: boolean;
  blockedReason?: string;
} {
  const { targetType, targetId, receiptRecords, paymentRecords, cardSettlements } = params;

  if (targetType === 'receipt') {
    const rec = receiptRecords.find((r) => r.id === targetId);
    if (!rec) {
      return { reversibleCents: 0, requiresFullAmount: false, blockedReason: 'Recebimento não encontrado.' };
    }
    if (rec.cardSettlementId) {
      const settlement = cardSettlements.find((s) => s.id === rec.cardSettlementId);
      if (settlement && settlement.status === 'liquidada') {
        return {
          reversibleCents: 0,
          requiresFullAmount: true,
          blockedReason:
            'Este recebimento em cartão já foi liquidado no banco. Estorne primeiro a liquidação do cartão.',
        };
      }
      if (settlement && settlement.status === 'estornada') {
        return {
          reversibleCents: 0,
          requiresFullAmount: true,
          blockedReason: 'Este recebimento em cartão já foi estornado.',
        };
      }
      const rem = Math.max(0, rec.grossAmountCents - rec.reversedAmountCents);
      return {
        reversibleCents: rem,
        requiresFullAmount: true,
        blockedReason: rem <= 0 ? 'Recebimento já estornado integralmente.' : undefined,
      };
    }

    const rem = Math.max(0, rec.netAmountCents - rec.reversedAmountCents);
    return {
      reversibleCents: rem,
      requiresFullAmount: false,
      blockedReason: rem <= 0 ? 'Recebimento já estornado integralmente.' : undefined,
    };
  }

  if (targetType === 'payment') {
    const pay = paymentRecords.find((p) => p.id === targetId);
    if (!pay) {
      return { reversibleCents: 0, requiresFullAmount: false, blockedReason: 'Pagamento não encontrado.' };
    }
    const rem = Math.max(0, pay.totalOutflowCents - pay.reversedAmountCents);
    return {
      reversibleCents: rem,
      requiresFullAmount: false,
      blockedReason: rem <= 0 ? 'Pagamento já estornado integralmente.' : undefined,
    };
  }

  // card_settlement
  const settlement = cardSettlements.find((s) => s.id === targetId);
  if (!settlement) {
    return {
      reversibleCents: 0,
      requiresFullAmount: true,
      blockedReason: 'Liquidação de cartão não encontrada.',
    };
  }
  if (settlement.status !== 'liquidada') {
    return {
      reversibleCents: 0,
      requiresFullAmount: true,
      blockedReason: 'Somente liquidações de cartão com status "Liquidada" podem ser estornadas.',
    };
  }
  const settledNet = settlement.settledNetAmountCents ?? settlement.expectedNetAmountCents;
  return { reversibleCents: settledNet, requiresFullAmount: true };
}

export function validateFinancialReversalInput(
  input: FinancialReversalInput,
  reversibleInfo: {
    reversibleCents: MoneyCents;
    requiresFullAmount: boolean;
    blockedReason?: string;
  }
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (reversibleInfo.blockedReason) {
    errors.targetId = reversibleInfo.blockedReason;
    return errors;
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    errors.amountCents = 'Informe um valor de estorno maior que zero.';
  } else if (input.amountCents > reversibleInfo.reversibleCents) {
    errors.amountCents = 'O valor de estorno excede o saldo disponível para estorno.';
  } else if (
    reversibleInfo.requiresFullAmount &&
    input.amountCents !== reversibleInfo.reversibleCents
  ) {
    errors.amountCents =
      'Para operações de cartão, o estorno deve corresponder ao valor integral do lançamento.';
  }
  if (!isValidCivilDate(input.reversedAt)) {
    errors.reversedAt = 'Data de estorno inválida.';
  }
  if (!input.reason.trim() || input.reason.trim().length < 5) {
    errors.reason = 'Informe uma justificativa clara (mínimo de 5 caracteres) para o estorno.';
  }
  return errors;
}

export function computeRealizedCashFlow(
  accounts: FinancialAccount[],
  allMovements: FinancialMovement[],
  filter: RealizedCashFlowFilter
): RealizedCashFlowSummary {
  const accountId = filter.accountId && filter.accountId !== 'all' ? filter.accountId : undefined;
  const categoryId =
    filter.categoryId && filter.categoryId !== 'all' ? filter.categoryId : undefined;
  const costCenterId =
    filter.costCenterId && filter.costCenterId !== 'all' ? filter.costCenterId : undefined;
  const origin = filter.origin && filter.origin !== 'all' ? filter.origin : undefined;

  const hasAnalyticalDimensionFilter = Boolean(categoryId || costCenterId || origin);
  const matchingAccounts = accountId
    ? accounts.filter((a) => a.id === accountId)
    : accounts;
  const accountById = new Map(accounts.map((a) => [a.id, a]));

  let openingBalanceCents = 0;
  let openingBalancesEnteredInPeriodCents = 0;
  if (!hasAnalyticalDimensionFilter) {
    if (filter.startDate) {
      for (const acc of matchingAccounts) {
        openingBalanceCents += deriveFinancialAccountOpeningBalanceAtStartCents(
          acc,
          allMovements,
          filter.startDate
        );
        if (
          acc.initialBalanceDate &&
          acc.initialBalanceDate > filter.startDate &&
          (!filter.endDate || acc.initialBalanceDate <= filter.endDate)
        ) {
          openingBalancesEnteredInPeriodCents += Math.round(acc.initialBalanceCents);
        }
      }
    } else {
      for (const acc of matchingAccounts) {
        if (!acc.initialBalanceDate || !filter.endDate || acc.initialBalanceDate <= filter.endDate) {
          openingBalanceCents += Math.round(acc.initialBalanceCents);
        }
      }
    }
  }

  let excludedPriorMovementsCount = 0;
  const filteredMovements = allMovements
    .filter((m) => {
      if (accountId && m.accountId !== accountId) return false;
      if (categoryId && m.categoryId !== categoryId) return false;
      if (costCenterId && m.costCenterId !== costCenterId) return false;
      if (origin && m.origin !== origin) return false;
      if (filter.startDate && m.occurredAt < filter.startDate) return false;
      if (filter.endDate && m.occurredAt > filter.endDate) return false;
      const acc = accountById.get(m.accountId);
      if (acc?.initialBalanceDate && m.occurredAt < acc.initialBalanceDate) {
        excludedPriorMovementsCount += 1;
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const dateCmp = b.occurredAt.localeCompare(a.occurredAt);
      if (dateCmp !== 0) return dateCmp;
      return b.createdAt.localeCompare(a.createdAt);
    });

  let operationalInflowsCents = 0;
  let operationalOutflowsCents = 0;
  let transfersInCents = 0;
  let transfersOutCents = 0;
  let adjustmentsNetCents = 0;

  for (const m of filteredMovements) {
    if (m.isTransfer) {
      if (m.direction === 'in') transfersInCents += m.amountCents;
      else transfersOutCents += m.amountCents;
      continue;
    }
    if (m.origin === 'ajuste_manual') {
      adjustmentsNetCents += m.direction === 'in' ? m.amountCents : -m.amountCents;
      continue;
    }
    if (m.direction === 'in') {
      operationalInflowsCents += m.amountCents;
    } else {
      operationalOutflowsCents += m.amountCents;
    }
  }

  // Operational cash result explicitly excludes internal transfers and manual adjustments
  const periodCashResultCents = operationalInflowsCents - operationalOutflowsCents;

  let closingBalanceCents: MoneyCents;
  if (hasAnalyticalDimensionFilter) {
    closingBalanceCents = periodCashResultCents;
  } else {
    closingBalanceCents = matchingAccounts.reduce(
      (sum, acc) => sum + deriveFinancialAccountBalanceCents(acc, allMovements, filter.endDate),
      0
    );
  }

  return {
    openingBalanceCents,
    openingBalancesEnteredInPeriodCents,
    operationalInflowsCents,
    operationalOutflowsCents,
    transfersInCents,
    transfersOutCents,
    adjustmentsNetCents,
    periodCashResultCents,
    closingBalanceCents,
    excludedPriorMovementsCount,
    hasAnalyticalDimensionFilter,
    movements: filteredMovements,
  };
}

export function computeProjectedCashFlow(params: {
  receivableTitles: ReceivableTitle[];
  cardSettlements: CardSettlementRecord[];
  payableTitles: PayableTitle[];
  patients: Patient[];
  suppliers: Supplier[];
  startDate?: string;
  endDate?: string;
  referenceDateIso: string;
}): ProjectedCashFlowSummary {
  const {
    receivableTitles,
    cardSettlements,
    payableTitles,
    patients,
    suppliers,
    startDate,
    endDate,
    referenceDateIso,
  } = params;

  const patientsMap = new Map(patients.map((p) => [p.id, p.fullName]));
  const suppliersMap = new Map(suppliers.map((s) => [s.id, s.name]));
  const titlesMap = new Map(receivableTitles.map((t) => [t.id, t]));

  const items: ProjectedCashFlowItem[] = [];

  // 1. Open/partial/overdue receivable installments (excluding card-paid ones whose pending == 0)
  for (const title of receivableTitles) {
    if (title.canceledAt || title.status === 'cancelada') continue;
    for (const inst of title.installments) {
      const pending = Math.max(0, inst.amountCents - inst.paidAmountCents);
      if (pending <= 0) continue;
      if (startDate && inst.dueDate < startDate) continue;
      if (endDate && inst.dueDate > endDate) continue;

      items.push({
        id: `rec-inst-${inst.id}`,
        date: inst.dueDate,
        kind: 'receivable_installment',
        direction: 'in',
        description: `${title.description} (Parc. ${inst.installmentNumber}/${inst.totalInstallments})`,
        partyName: title.patientId ? patientsMap.get(title.patientId) : undefined,
        amountCents: pending,
        categoryId: title.categoryId,
        costCenterId: title.costCenterId,
        isOverdue: inst.dueDate < referenceDateIso,
      });
    }
  }

  // 2. Pending card settlements (net expected amount at expectedSettlementDate)
  for (const cs of cardSettlements) {
    if (cs.status !== 'pendente') continue;
    if (startDate && cs.expectedSettlementDate < startDate) continue;
    if (endDate && cs.expectedSettlementDate > endDate) continue;

    const title = titlesMap.get(cs.receivableTitleId);
    items.push({
      id: `card-${cs.id}`,
      date: cs.expectedSettlementDate,
      kind: 'card_settlement',
      direction: 'in',
      description: `Liquidação prevista de cartão — ${title?.description ?? 'Recebimento em cartão'}`,
      partyName: title?.patientId ? patientsMap.get(title.patientId) : undefined,
      amountCents: cs.expectedNetAmountCents,
      categoryId: title?.categoryId,
      costCenterId: title?.costCenterId,
      isOverdue: cs.expectedSettlementDate < referenceDateIso,
    });
  }

  // 3. Pending payables
  for (const pay of payableTitles) {
    const derived = derivePayableTitleStatus(pay, referenceDateIso);
    if (derived === 'cancelada' || derived === 'paga') continue;
    const pending = Math.max(0, pay.amountCents - pay.paidAmountCents);
    if (pending <= 0) continue;
    if (startDate && pay.dueDate < startDate) continue;
    if (endDate && pay.dueDate > endDate) continue;

    items.push({
      id: `pay-${pay.id}`,
      date: pay.dueDate,
      kind: 'payable_title',
      direction: 'out',
      description: pay.description,
      partyName: pay.supplierId
        ? suppliersMap.get(pay.supplierId) ?? pay.supplierNameSnapshot
        : pay.supplierNameSnapshot,
      amountCents: pending,
      categoryId: pay.categoryId,
      costCenterId: pay.costCenterId,
      isOverdue: pay.dueDate < referenceDateIso,
    });
  }

  items.sort((a, b) => a.date.localeCompare(b.date));

  let projectedInflowsCents = 0;
  let projectedOutflowsCents = 0;
  let overdueInflowsCents = 0;
  let overdueOutflowsCents = 0;

  for (const it of items) {
    if (it.direction === 'in') {
      projectedInflowsCents += it.amountCents;
      if (it.isOverdue) overdueInflowsCents += it.amountCents;
    } else {
      projectedOutflowsCents += it.amountCents;
      if (it.isOverdue) overdueOutflowsCents += it.amountCents;
    }
  }

  return {
    projectedInflowsCents,
    projectedOutflowsCents,
    projectedNetCents: projectedInflowsCents - projectedOutflowsCents,
    overdueInflowsCents,
    overdueOutflowsCents,
    items,
  };
}
