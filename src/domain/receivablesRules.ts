import { addDaysToIsoDate, diffIsoDays, isValidCivilDate } from '@/src/lib/date';
import { generateUuid } from '@/src/lib/uuid';
import {
  allocateInstallmentsCents,
  calculateBasisPointsCents,
  computeNetAmountCents,
} from '@/src/domain/financialMath';
import {
  BasisPoints,
  CardSettlementRecord,
  EntityId,
  MoneyCents,
  PaymentMethodConfig,
  ReceivableInstallment,
  ReceivableOrigin,
  ReceivableTitle,
  ReceivableTitleStatus,
} from '@/src/types/models';

export interface CreateReceivableInput {
  patientId?: EntityId;
  professionalId?: EntityId;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  budgetId?: EntityId;
  procedureId?: EntityId;
  procedureNameSnapshot?: string;
  categoryId: EntityId;
  costCenterId?: EntityId;
  origin: ReceivableOrigin;
  description: string;
  grossAmountCents: MoneyCents;
  discountCents: MoneyCents;
  additionCents: MoneyCents;
  issueDate: string; // YYYY-MM-DD
  competenceDate: string; // YYYY-MM-DD
  firstDueDate: string; // YYYY-MM-DD
  installmentCount: number;
  downPaymentCents?: MoneyCents;
  intervalDays?: number; // default 30
  paymentMethodId?: EntityId;
  financialResponsibleName?: string;
  notes?: string;
  customInstallments?: Array<{ dueDate: string; amountCents: MoneyCents }>;
}

export interface RegisterReceiptInput {
  receivableTitleId: EntityId;
  installmentId: EntityId;
  paymentMethodId: EntityId;
  financialAccountId: EntityId;
  receivedAt: string; // YYYY-MM-DD
  amountCents: MoneyCents;
  operatorFeeBp?: BasisPoints;
  expectedSettlementDate?: string; // YYYY-MM-DD
  notes?: string;
}

export interface SettleCardSettlementInput {
  cardSettlementId: EntityId;
  actualSettlementDate: string; // YYYY-MM-DD
  destinationAccountId: EntityId;
  settledNetAmountCents?: MoneyCents;
  notes?: string;
}

export type DelinquencyBucketKey = '1_30' | '31_60' | '61_90' | 'over_90';

export interface DelinquencyBucketSummary {
  key: DelinquencyBucketKey;
  label: string;
  installmentsCount: number;
  pendingCents: MoneyCents;
}

export function deriveInstallmentStatus(
  installment: Pick<ReceivableInstallment, 'amountCents' | 'paidAmountCents' | 'dueDate'>,
  isTitleCanceled: boolean,
  referenceDateIso: string
): ReceivableTitleStatus {
  if (isTitleCanceled) return 'cancelada';
  if (installment.paidAmountCents >= installment.amountCents) return 'recebida';
  if (installment.dueDate < referenceDateIso) return 'vencida';
  if (installment.paidAmountCents > 0) return 'parcial';
  return 'aberto';
}

export function deriveReceivableTitleStatus(
  installments: ReceivableInstallment[],
  isTitleCanceled: boolean,
  referenceDateIso: string
): ReceivableTitleStatus {
  if (isTitleCanceled) return 'cancelada';
  if (installments.length === 0) return 'aberto';

  const allPaid = installments.every((i) => i.paidAmountCents >= i.amountCents);
  if (allPaid) return 'recebida';

  const anyOverdue = installments.some(
    (i) => i.paidAmountCents < i.amountCents && i.dueDate < referenceDateIso
  );
  if (anyOverdue) return 'vencida';

  const anyPaid = installments.some((i) => i.paidAmountCents > 0);
  if (anyPaid) return 'parcial';

  return 'aberto';
}

export function validateCreateReceivableInput(input: CreateReceivableInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.description.trim()) {
    errors.description = 'Informe a descrição do título a receber.';
  }
  if (!input.categoryId) {
    errors.categoryId = 'Selecione a categoria financeira.';
  }
  if (!Number.isInteger(input.grossAmountCents) || input.grossAmountCents <= 0) {
    errors.grossAmountCents = 'Valor bruto deve ser maior que zero.';
  }
  if (!Number.isInteger(input.discountCents) || input.discountCents < 0) {
    errors.discountCents = 'Desconto não pode ser negativo.';
  }
  if (!Number.isInteger(input.additionCents) || input.additionCents < 0) {
    errors.additionCents = 'Acréscimo não pode ser negativo.';
  }

  const net = computeNetAmountCents(
    input.grossAmountCents,
    input.discountCents,
    input.additionCents
  );
  if (net <= 0) {
    errors.discountCents = 'O valor líquido após desconto deve ser maior que zero.';
  }

  if (!isValidCivilDate(input.issueDate)) {
    errors.issueDate = 'Data de emissão inválida.';
  }
  if (!isValidCivilDate(input.competenceDate)) {
    errors.competenceDate = 'Data de competência inválida.';
  }
  if (!isValidCivilDate(input.firstDueDate)) {
    errors.firstDueDate = 'Data de vencimento inválida.';
  }

  if (input.customInstallments && input.customInstallments.length > 0) {
    const sumCustom = input.customInstallments.reduce((acc, i) => acc + i.amountCents, 0);
    if (sumCustom !== net) {
      errors.installments =
        'A soma das parcelas personalizadas deve corresponder exatamente ao valor líquido do título.';
    }
    const badItem = input.customInstallments.find(
      (i) => i.amountCents <= 0 || !isValidCivilDate(i.dueDate)
    );
    if (badItem) {
      errors.installments = 'Todas as parcelas devem possuir valor positivo e data válida.';
    }
  } else {
    if (!Number.isInteger(input.installmentCount) || input.installmentCount < 1 || input.installmentCount > 48) {
      errors.installmentCount = 'Quantidade de parcelas deve estar entre 1 e 48.';
    }
    const down = input.downPaymentCents ?? 0;
    if (!Number.isInteger(down) || down < 0 || down >= net) {
      if (down !== 0) {
        errors.downPaymentCents =
          'O valor de entrada deve ser positivo e menor que o total líquido.';
      }
    }
  }

  return errors;
}

export function buildInstallmentsForReceivable(
  input: CreateReceivableInput,
  referenceDateIso: string
): ReceivableInstallment[] {
  const net = computeNetAmountCents(
    input.grossAmountCents,
    input.discountCents,
    input.additionCents
  );

  if (input.customInstallments && input.customInstallments.length > 0) {
    const total = input.customInstallments.length;
    return input.customInstallments.map((item, idx) => ({
      id: generateUuid(),
      installmentNumber: idx + 1,
      totalInstallments: total,
      dueDate: item.dueDate,
      amountCents: Math.round(item.amountCents),
      paidAmountCents: 0,
      status: deriveInstallmentStatus(
        { amountCents: item.amountCents, paidAmountCents: 0, dueDate: item.dueDate },
        false,
        referenceDateIso
      ),
    }));
  }

  const down = Math.round(input.downPaymentCents ?? 0);
  const count = input.installmentCount;
  const interval = input.intervalDays && input.intervalDays > 0 ? input.intervalDays : 30;

  if (down > 0 && count > 1) {
    const remaining = net - down;
    const restCount = count - 1;
    const restParts = allocateInstallmentsCents(remaining, restCount);
    const amounts = [down, ...restParts];
    return amounts.map((amt, idx) => {
      const dueDate = idx === 0 ? input.firstDueDate : addDaysToIsoDate(input.firstDueDate, idx * interval);
      return {
        id: generateUuid(),
        installmentNumber: idx + 1,
        totalInstallments: count,
        dueDate,
        amountCents: amt,
        paidAmountCents: 0,
        status: deriveInstallmentStatus(
          { amountCents: amt, paidAmountCents: 0, dueDate },
          false,
          referenceDateIso
        ),
      };
    });
  }

  const parts = allocateInstallmentsCents(net, count);
  return parts.map((amt, idx) => {
    const dueDate = addDaysToIsoDate(input.firstDueDate, idx * interval);
    return {
      id: generateUuid(),
      installmentNumber: idx + 1,
      totalInstallments: count,
      dueDate,
      amountCents: amt,
      paidAmountCents: 0,
      status: deriveInstallmentStatus(
        { amountCents: amt, paidAmountCents: 0, dueDate },
        false,
        referenceDateIso
      ),
    };
  });
}

export function validateRegisterReceiptInput(
  input: RegisterReceiptInput,
  title: ReceivableTitle,
  installment: ReceivableInstallment,
  paymentMethod: PaymentMethodConfig
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (title.canceledAt || title.status === 'cancelada') {
    errors.title = 'Não é possível registrar recebimento em um título cancelado.';
    return errors;
  }

  const remaining = Math.max(0, installment.amountCents - installment.paidAmountCents);
  if (remaining <= 0) {
    errors.installment = 'Esta parcela já foi integralmente recebida.';
    return errors;
  }

  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    errors.amountCents = 'Informe um valor recebido maior que zero.';
  } else if (input.amountCents > remaining) {
    errors.amountCents =
      'O valor recebido excede o saldo pendente da parcela.';
  }

  if (!isValidCivilDate(input.receivedAt)) {
    errors.receivedAt = 'Data de recebimento inválida.';
  }

  if (!input.financialAccountId) {
    errors.financialAccountId = 'Selecione a conta financeira.';
  }

  if (paymentMethod.requiresCardSettlement) {
    const feeBp = input.operatorFeeBp ?? paymentMethod.defaultFeeBp;
    if (!Number.isInteger(feeBp) || feeBp < 0 || feeBp >= 10000) {
      errors.operatorFeeBp = 'Taxa da operadora inválida.';
    }
    if (
      input.expectedSettlementDate &&
      !isValidCivilDate(input.expectedSettlementDate)
    ) {
      errors.expectedSettlementDate = 'Data prevista de liquidação inválida.';
    }
    if (
      input.expectedSettlementDate &&
      isValidCivilDate(input.receivedAt) &&
      isValidCivilDate(input.expectedSettlementDate) &&
      input.expectedSettlementDate < input.receivedAt
    ) {
      errors.expectedSettlementDate =
        'A data prevista de liquidação não pode ser anterior à data do recebimento.';
    }
  }

  return errors;
}

export function computeCardReceiptAmounts(
  grossAmountCents: MoneyCents,
  operatorFeeBp: BasisPoints
): { feeCents: MoneyCents; netCents: MoneyCents } {
  const feeCents = calculateBasisPointsCents(grossAmountCents, operatorFeeBp);
  const netCents = Math.max(0, Math.round(grossAmountCents) - feeCents);
  return { feeCents, netCents };
}

export function computeReceivableTotals(
  title: ReceivableTitle,
  referenceDateIso: string
): {
  paidCents: MoneyCents;
  pendingCents: MoneyCents;
  overdueCents: MoneyCents;
  derivedStatus: ReceivableTitleStatus;
} {
  const isCanceled = Boolean(title.canceledAt) || title.status === 'cancelada';
  const paidCents = title.installments.reduce((acc, i) => acc + i.paidAmountCents, 0);
  const pendingCents = isCanceled
    ? 0
    : title.installments.reduce(
        (acc, i) => acc + Math.max(0, i.amountCents - i.paidAmountCents),
        0
      );
  const overdueCents = isCanceled
    ? 0
    : title.installments.reduce((acc, i) => {
        if (i.paidAmountCents < i.amountCents && i.dueDate < referenceDateIso) {
          return acc + (i.amountCents - i.paidAmountCents);
        }
        return acc;
      }, 0);

  return {
    paidCents,
    pendingCents,
    overdueCents,
    derivedStatus: deriveReceivableTitleStatus(title.installments, isCanceled, referenceDateIso),
  };
}

export function computeDelinquencyAging(
  titles: ReceivableTitle[],
  referenceDateIso: string
): {
  buckets: DelinquencyBucketSummary[];
  totalOverdueCents: MoneyCents;
  overdueTitlesCount: number;
  overdueByPatient: Array<{
    patientId: EntityId;
    overdueCents: MoneyCents;
    overdueInstallments: number;
    maxDaysOverdue: number;
  }>;
} {
  const bucketsMap: Record<DelinquencyBucketKey, DelinquencyBucketSummary> = {
    '1_30': { key: '1_30', label: 'Até 30 dias', installmentsCount: 0, pendingCents: 0 },
    '31_60': { key: '31_60', label: '31 a 60 dias', installmentsCount: 0, pendingCents: 0 },
    '61_90': { key: '61_90', label: '61 a 90 dias', installmentsCount: 0, pendingCents: 0 },
    over_90: { key: 'over_90', label: 'Acima de 90 dias', installmentsCount: 0, pendingCents: 0 },
  };

  let totalOverdueCents = 0;
  let overdueTitlesCount = 0;
  const patientMap = new Map<
    EntityId,
    { overdueCents: MoneyCents; overdueInstallments: number; maxDaysOverdue: number }
  >();

  for (const title of titles) {
    if (title.canceledAt || title.status === 'cancelada') continue;
    let titleHasOverdue = false;

    for (const inst of title.installments) {
      const pending = Math.max(0, inst.amountCents - inst.paidAmountCents);
      if (pending <= 0 || inst.dueDate >= referenceDateIso) continue;

      titleHasOverdue = true;
      const days = diffIsoDays(inst.dueDate, referenceDateIso);
      totalOverdueCents += pending;

      let key: DelinquencyBucketKey = '1_30';
      if (days > 90) key = 'over_90';
      else if (days > 60) key = '61_90';
      else if (days > 30) key = '31_60';

      bucketsMap[key].installmentsCount += 1;
      bucketsMap[key].pendingCents += pending;

      if (title.patientId) {
        const prev = patientMap.get(title.patientId) ?? {
          overdueCents: 0,
          overdueInstallments: 0,
          maxDaysOverdue: 0,
        };
        patientMap.set(title.patientId, {
          overdueCents: prev.overdueCents + pending,
          overdueInstallments: prev.overdueInstallments + 1,
          maxDaysOverdue: Math.max(prev.maxDaysOverdue, days),
        });
      }
    }

    if (titleHasOverdue) overdueTitlesCount += 1;
  }

  return {
    buckets: [bucketsMap['1_30'], bucketsMap['31_60'], bucketsMap['61_90'], bucketsMap.over_90],
    totalOverdueCents,
    overdueTitlesCount,
    overdueByPatient: Array.from(patientMap.entries())
      .map(([patientId, info]) => ({ patientId, ...info }))
      .sort((a, b) => b.overdueCents - a.overdueCents),
  };
}

export function getPendingCardSettlementsTotalCents(
  settlements: CardSettlementRecord[]
): MoneyCents {
  return settlements
    .filter((s) => s.status === 'pendente')
    .reduce((acc, s) => acc + s.expectedNetAmountCents, 0);
}
