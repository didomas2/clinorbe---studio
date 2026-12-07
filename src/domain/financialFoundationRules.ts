import { isSafeMoneyCents } from '@/src/domain/financialMath';
import { isValidCivilDate } from '@/src/lib/date';
import {
  BasisPoints,
  CostCenter,
  ExpenseBehavior,
  FinancialAccount,
  FinancialAccountType,
  FinancialCategory,
  FinancialCategoryKind,
  MoneyCents,
  PaymentMethodConfig,
  PaymentMethodKind,
  StorageSchemaV1,
} from '@/src/types/models';

export interface FinancialAccountInput {
  name: string;
  type: FinancialAccountType;
  institutionDemo?: string;
  initialBalanceCents: MoneyCents;
  initialBalanceDate?: string;
  active: boolean;
  notes?: string;
}

export interface ManualBalanceAdjustmentInput {
  accountId: string;
  direction: 'in' | 'out';
  amountCents: MoneyCents;
  occurredAt: string;
  justification: string;
}

export interface FinancialCategoryInput {
  name: string;
  kind: FinancialCategoryKind;
  expenseBehavior?: ExpenseBehavior;
  active: boolean;
  description?: string;
}

export interface CostCenterInput {
  code?: string;
  name: string;
  description?: string;
  active: boolean;
}

export interface PaymentMethodInput {
  name: string;
  kind: PaymentMethodKind;
  supportsInstallments: boolean;
  requiresCardSettlement: boolean;
  defaultSettlementDays: number;
  defaultFeeBp: BasisPoints;
  defaultAccountId?: string;
  active: boolean;
}

export function validateFinancialAccountInput(
  input: FinancialAccountInput,
  existingAccounts: FinancialAccount[],
  editingId?: string
): Record<string, string> {
  const errors: Record<string, string> = {};
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    errors.name = 'Informe o nome da conta financeira.';
  } else {
    const dup = existingAccounts.some(
      (a) => a.id !== editingId && a.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (dup) {
      errors.name = 'Já existe uma conta financeira com este nome.';
    }
  }

  if (!isSafeMoneyCents(input.initialBalanceCents)) {
    errors.initialBalanceCents = 'Saldo inicial inválido (centavos inteiros dentro dos limites seguros).';
  }

  if (input.initialBalanceDate && !isValidCivilDate(input.initialBalanceDate)) {
    errors.initialBalanceDate = 'Data de referência do saldo inicial inválida (use uma data civil real).';
  }

  return errors;
}

export function validateManualBalanceAdjustmentInput(
  input: ManualBalanceAdjustmentInput
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.accountId) {
    errors.accountId = 'Selecione a conta financeira.';
  }
  if (!isSafeMoneyCents(input.amountCents) || input.amountCents <= 0) {
    errors.amountCents = 'Informe um valor de ajuste maior que zero.';
  }
  if (!isValidCivilDate(input.occurredAt)) {
    errors.occurredAt = 'Informe uma data civil válida (AAAA-MM-DD).';
  }
  if (!input.justification.trim() || input.justification.trim().length < 5) {
    errors.justification =
      'Informe uma justificativa clara (mínimo de 5 caracteres) para o ajuste manual.';
  }
  return errors;
}

export function validateFinancialCategoryInput(
  input: FinancialCategoryInput,
  existingCategories: FinancialCategory[],
  editingId?: string
): Record<string, string> {
  const errors: Record<string, string> = {};
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    errors.name = 'Informe o nome da categoria.';
  } else {
    const dup = existingCategories.some(
      (c) =>
        c.id !== editingId &&
        c.kind === input.kind &&
        c.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (dup) {
      errors.name = 'Já existe uma categoria com este nome para o mesmo tipo.';
    }
  }

  return errors;
}

export function validateCostCenterInput(
  input: CostCenterInput,
  existingCostCenters: CostCenter[],
  editingId?: string
): Record<string, string> {
  const errors: Record<string, string> = {};
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    errors.name = 'Informe o nome do centro de custo.';
  } else {
    const dup = existingCostCenters.some(
      (cc) => cc.id !== editingId && cc.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (dup) {
      errors.name = 'Já existe um centro de custo com este nome.';
    }
  }
  return errors;
}

export function validatePaymentMethodInput(
  input: PaymentMethodInput,
  existingMethods: PaymentMethodConfig[],
  editingId?: string
): Record<string, string> {
  const errors: Record<string, string> = {};
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    errors.name = 'Informe o nome do meio de pagamento.';
  } else {
    const dup = existingMethods.some(
      (pm) => pm.id !== editingId && pm.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (dup) {
      errors.name = 'Já existe um meio de pagamento com este nome.';
    }
  }

  if (!Number.isInteger(input.defaultSettlementDays) || input.defaultSettlementDays < 0 || input.defaultSettlementDays > 365) {
    errors.defaultSettlementDays = 'Prazo de compensação deve estar entre 0 e 365 dias.';
  }

  if (!Number.isInteger(input.defaultFeeBp) || input.defaultFeeBp < 0 || input.defaultFeeBp > 10000) {
    errors.defaultFeeBp = 'Taxa padrão deve estar entre 0,00% e 100,00%.';
  }

  return errors;
}

export function isFinancialAccountReferenced(store: StorageSchemaV1, accountId: string): boolean {
  if ((store.financialMovements ?? []).some((m) => m.accountId === accountId)) return true;
  if ((store.receiptRecords ?? []).some((r) => r.financialAccountId === accountId)) return true;
  if ((store.paymentRecords ?? []).some((p) => p.financialAccountId === accountId)) return true;
  if ((store.cardSettlements ?? []).some((s) => s.destinationAccountId === accountId)) return true;
  if (
    (store.accountTransfers ?? []).some(
      (t) => t.sourceAccountId === accountId || t.destinationAccountId === accountId
    )
  ) {
    return true;
  }
  if ((store.paymentMethods ?? []).some((pm) => pm.defaultAccountId === accountId)) return true;
  if ((store.professionalPayouts ?? []).some((po) => po.financialAccountId === accountId)) return true;
  return false;
}

export function isFinancialCategoryReferenced(store: StorageSchemaV1, categoryId: string): boolean {
  if ((store.receivableTitles ?? []).some((r) => r.categoryId === categoryId)) return true;
  if ((store.payableTitles ?? []).some((p) => p.categoryId === categoryId)) return true;
  if ((store.recurringExpenseTemplates ?? []).some((t) => t.categoryId === categoryId)) return true;
  if ((store.financialMovements ?? []).some((m) => m.categoryId === categoryId)) return true;
  if ((store.procedures ?? []).some((pr) => pr.financialPrep?.financialCategoryId === categoryId)) {
    return true;
  }
  return false;
}

export function isCostCenterReferenced(store: StorageSchemaV1, costCenterId: string): boolean {
  if ((store.receivableTitles ?? []).some((r) => r.costCenterId === costCenterId)) return true;
  if ((store.payableTitles ?? []).some((p) => p.costCenterId === costCenterId)) return true;
  if ((store.recurringExpenseTemplates ?? []).some((t) => t.costCenterId === costCenterId)) {
    return true;
  }
  if ((store.financialMovements ?? []).some((m) => m.costCenterId === costCenterId)) return true;
  if ((store.procedures ?? []).some((pr) => pr.financialPrep?.costCenterId === costCenterId)) {
    return true;
  }
  return false;
}

export function isPaymentMethodReferenced(store: StorageSchemaV1, methodId: string): boolean {
  if ((store.receivableTitles ?? []).some((r) => r.paymentMethodId === methodId)) return true;
  if ((store.receiptRecords ?? []).some((r) => r.paymentMethodId === methodId)) return true;
  if ((store.cardSettlements ?? []).some((s) => s.paymentMethodId === methodId)) return true;
  if ((store.paymentRecords ?? []).some((p) => p.paymentMethodId === methodId)) return true;
  if ((store.financialMovements ?? []).some((m) => m.paymentMethodId === methodId)) return true;
  if ((store.professionalPayouts ?? []).some((po) => po.paymentMethodId === methodId)) return true;
  return false;
}
