import { addDaysToIsoDate, addMonthsToIsoDate, isValidCivilDate } from '@/src/lib/date';
import {
  EntityId,
  ExpenseBehavior,
  MoneyCents,
  PayableTitle,
  PayableTitleStatus,
  RecurrenceFrequency,
  RecurringExpenseTemplate,
} from '@/src/types/models';

export interface SupplierInput {
  name: string;
  categoryHint?: string;
  documentDemo?: string;
  phone?: string;
  email?: string;
  notes?: string;
  active: boolean;
}

export interface CreatePayableInput {
  supplierId?: EntityId;
  categoryId: EntityId;
  costCenterId?: EntityId;
  expenseBehavior: ExpenseBehavior;
  description: string;
  amountCents: MoneyCents;
  issueDate: string;
  competenceDate: string;
  dueDate: string;
  notes?: string;
}

export interface RegisterPaymentInput {
  payableTitleId: EntityId;
  paymentMethodId: EntityId;
  financialAccountId: EntityId;
  paidAt: string;
  principalPaidCents: MoneyCents;
  interestCents: MoneyCents;
  fineCents: MoneyCents;
  discountCents: MoneyCents;
  notes?: string;
}

export interface RecurringExpenseTemplateInput {
  description: string;
  supplierId?: EntityId;
  categoryId: EntityId;
  costCenterId?: EntityId;
  expenseBehavior: ExpenseBehavior;
  amountCents: MoneyCents;
  frequency: RecurrenceFrequency;
  customIntervalDays?: number;
  startDate: string;
  endDate?: string;
  maxOccurrences?: number;
  active: boolean;
  notes?: string;
}

export interface RecurringOccurrencePreview {
  occurrenceIndex: number;
  occurrenceKey: string;
  dueDate: string;
  amountCents: MoneyCents;
  alreadyExists: boolean;
}

export function derivePayableTitleStatus(
  title: Pick<PayableTitle, 'amountCents' | 'paidAmountCents' | 'dueDate' | 'canceledAt'>,
  referenceDateIso: string
): PayableTitleStatus {
  if (title.canceledAt) return 'cancelada';
  if (title.paidAmountCents >= title.amountCents) return 'paga';
  if (title.dueDate < referenceDateIso) return 'vencida';
  if (title.paidAmountCents > 0) return 'parcial';
  return 'aberto';
}

export function validateSupplierInput(input: SupplierInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.name.trim()) {
    errors.name = 'Informe o nome do fornecedor.';
  }
  return errors;
}

export function validateCreatePayableInput(input: CreatePayableInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.description.trim()) {
    errors.description = 'Informe a descrição da conta a pagar.';
  }
  if (!input.categoryId) {
    errors.categoryId = 'Selecione a categoria de despesa.';
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    errors.amountCents = 'Informe um valor maior que zero.';
  }
  if (!isValidCivilDate(input.issueDate)) {
    errors.issueDate = 'Data de emissão inválida.';
  }
  if (!isValidCivilDate(input.competenceDate)) {
    errors.competenceDate = 'Data de competência inválida.';
  }
  if (!isValidCivilDate(input.dueDate)) {
    errors.dueDate = 'Data de vencimento inválida.';
  }
  return errors;
}

export function computePaymentTotalOutflowCents(input: {
  principalPaidCents: MoneyCents;
  interestCents: MoneyCents;
  fineCents: MoneyCents;
  discountCents: MoneyCents;
}): MoneyCents {
  return (
    Math.round(input.principalPaidCents) +
    Math.round(input.interestCents) +
    Math.round(input.fineCents) -
    Math.round(input.discountCents)
  );
}

export function validateRegisterPaymentInput(
  input: RegisterPaymentInput,
  title: PayableTitle
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (title.canceledAt || title.status === 'cancelada') {
    errors.title = 'Não é possível pagar um título cancelado.';
    return errors;
  }

  const remaining = Math.max(0, title.amountCents - title.paidAmountCents);
  if (remaining <= 0) {
    errors.title = 'Este título já foi integralmente quitado.';
    return errors;
  }

  if (!Number.isInteger(input.principalPaidCents) || input.principalPaidCents <= 0) {
    errors.principalPaidCents = 'Informe o valor principal pago maior que zero.';
  } else if (input.principalPaidCents > remaining) {
    errors.principalPaidCents = 'O principal pago excede o saldo pendente do título.';
  }

  if (!Number.isInteger(input.interestCents) || input.interestCents < 0) {
    errors.interestCents = 'Juros não pode ser negativo.';
  }
  if (!Number.isInteger(input.fineCents) || input.fineCents < 0) {
    errors.fineCents = 'Multa não pode ser negativa.';
  }
  if (!Number.isInteger(input.discountCents) || input.discountCents < 0) {
    errors.discountCents = 'Desconto não pode ser negativo.';
  } else if (input.discountCents >= input.principalPaidCents) {
    errors.discountCents = 'Desconto deve ser menor que o valor principal pago.';
  }

  const totalOut = computePaymentTotalOutflowCents(input);
  if (totalOut <= 0) {
    errors.principalPaidCents = 'O valor total desembolsado deve ser maior que zero.';
  }

  if (!isValidCivilDate(input.paidAt)) {
    errors.paidAt = 'Data de pagamento inválida.';
  }
  if (!input.financialAccountId) {
    errors.financialAccountId = 'Selecione a conta de origem.';
  }
  if (!input.paymentMethodId) {
    errors.paymentMethodId = 'Selecione o meio de pagamento.';
  }

  return errors;
}

export function validateRecurringTemplateInput(
  input: RecurringExpenseTemplateInput
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.description.trim()) {
    errors.description = 'Informe a descrição da despesa recorrente.';
  }
  if (!input.categoryId) {
    errors.categoryId = 'Selecione a categoria de despesa.';
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    errors.amountCents = 'Informe um valor maior que zero.';
  }
  if (!isValidCivilDate(input.startDate)) {
    errors.startDate = 'Informe uma data inicial válida.';
  }
  if (input.frequency === 'custom_days') {
    if (
      !input.customIntervalDays ||
      !Number.isInteger(input.customIntervalDays) ||
      input.customIntervalDays < 1 ||
      input.customIntervalDays > 365
    ) {
      errors.customIntervalDays = 'Informe um intervalo em dias entre 1 e 365.';
    }
  }
  if (!input.endDate && !input.maxOccurrences) {
    errors.maxOccurrences =
      'Informe uma data final ou uma quantidade máxima de ocorrências (recorrência finita).';
  }
  if (input.endDate) {
    if (!isValidCivilDate(input.endDate)) {
      errors.endDate = 'Data final inválida.';
    } else if (isValidCivilDate(input.startDate) && input.endDate < input.startDate) {
      errors.endDate = 'A data final não pode ser anterior à data inicial.';
    }
  }
  if (
    input.maxOccurrences !== undefined &&
    (!Number.isInteger(input.maxOccurrences) ||
      input.maxOccurrences < 1 ||
      input.maxOccurrences > 60)
  ) {
    errors.maxOccurrences = 'Quantidade máxima de ocorrências deve estar entre 1 e 60.';
  }
  return errors;
}

export function previewRecurringOccurrences(
  template: RecurringExpenseTemplate,
  existingPayables: PayableTitle[],
  maxPreviewCount = 60
): RecurringOccurrencePreview[] {
  const existingKeys = new Set(
    existingPayables
      .filter((p) => p.recurringTemplateId === template.id && p.recurringOccurrenceKey)
      .map((p) => p.recurringOccurrenceKey!)
  );

  const limit = Math.min(template.maxOccurrences ?? maxPreviewCount, maxPreviewCount);
  const results: RecurringOccurrencePreview[] = [];

  for (let idx = 0; idx < limit; idx += 1) {
    let dueDate = template.startDate;
    if (idx > 0) {
      if (template.frequency === 'monthly') {
        dueDate = addMonthsToIsoDate(template.startDate, idx);
      } else if (template.frequency === 'annual') {
        dueDate = addMonthsToIsoDate(template.startDate, idx * 12);
      } else if (template.frequency === 'weekly') {
        dueDate = addDaysToIsoDate(template.startDate, idx * 7);
      } else {
        const interval = template.customIntervalDays ?? 30;
        dueDate = addDaysToIsoDate(template.startDate, idx * interval);
      }
    }

    if (template.endDate && dueDate > template.endDate) {
      break;
    }

    const occurrenceKey = `${template.id}:${dueDate}`;
    results.push({
      occurrenceIndex: idx + 1,
      occurrenceKey,
      dueDate,
      amountCents: template.amountCents,
      alreadyExists: existingKeys.has(occurrenceKey),
    });
  }

  return results;
}
