import {
  isSafeMoneyCents,
  parseCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { isValidCivilDate, timeToMinutes } from '@/src/lib/date';
import type {
  AppointmentStatus,
  BasisPoints,
  BudgetStatus,
  EntityId,
  MoneyCents,
  PayableTitleStatus,
  ReceivableTitleStatus,
} from '@/src/types/models';

// ============================================================================
// HEALTHTECH — VALIDAÇÕES CENTRALIZADAS DE DOMÍNIO (INCREMENTO 014-A.2, V0.7.9)
// Regras puras reutilizáveis independentes de componentes de interface.
// Preserva interpretação monetária pt-BR e armazenamento em centavos inteiros.
// ============================================================================

export interface ValidationOutcome<T = void> {
  valid: boolean;
  value?: T;
  error?: string;
}

const UUID_V4_LIKE_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_ENTITY_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,127}$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

// ----------------------------------------------------------------------------
// 1. IDENTIFICADORES
// ----------------------------------------------------------------------------

export function isUuidFormat(id: unknown): id is string {
  return typeof id === 'string' && UUID_V4_LIKE_RE.test(id.trim());
}

/**
 * Valida identificadores persistentes (UUID v4 ou códigos determinísticos de seed como "org-demo-001").
 * Rejeita strings vazias, espaços, caracteres de controle ou comprimentos inseguros.
 */
export function isValidEntityId(id: unknown): id is EntityId {
  if (typeof id !== 'string') return false;
  const trimmed = id.trim();
  if (!trimmed || trimmed !== id) return false;
  return UUID_V4_LIKE_RE.test(trimmed) || SAFE_ENTITY_ID_RE.test(trimmed);
}

export function validateEntityIdField(
  id: unknown,
  fieldLabel: string
): ValidationOutcome<EntityId> {
  if (!isValidEntityId(id)) {
    return { valid: false, error: `${fieldLabel}: identificador inválido ou ausente.` };
  }
  return { valid: true, value: id };
}

// ----------------------------------------------------------------------------
// 2. DATAS CIVIS E INTERVALOS TEMPORAIS
// ----------------------------------------------------------------------------

export function validateCivilDateField(
  value: unknown,
  fieldLabel: string,
  options?: { required?: boolean; maxDateIso?: string; minDateIso?: string }
): ValidationOutcome<string | undefined> {
  const required = options?.required ?? true;
  if (value === undefined || value === null || value === '') {
    if (required) {
      return { valid: false, error: `${fieldLabel}: informe uma data válida (AAAA-MM-DD).` };
    }
    return { valid: true, value: undefined };
  }
  if (typeof value !== 'string' || !isValidCivilDate(value)) {
    return { valid: false, error: `${fieldLabel}: data civil inexistente ou malformada (${String(value)}).` };
  }
  if (options?.minDateIso && isValidCivilDate(options.minDateIso) && value < options.minDateIso) {
    return { valid: false, error: `${fieldLabel}: data anterior ao limite permitido (${options.minDateIso}).` };
  }
  if (options?.maxDateIso && isValidCivilDate(options.maxDateIso) && value > options.maxDateIso) {
    return { valid: false, error: `${fieldLabel}: data posterior ao limite permitido (${options.maxDateIso}).` };
  }
  return { valid: true, value };
}

export function validateCivilDateRange(
  startDate: string,
  endDate: string,
  label = 'Período'
): ValidationOutcome<{ startDate: string; endDate: string }> {
  const startRes = validateCivilDateField(startDate, `${label} (início)`);
  if (!startRes.valid) return { valid: false, error: startRes.error };
  const endRes = validateCivilDateField(endDate, `${label} (fim)`);
  if (!endRes.valid) return { valid: false, error: endRes.error };
  if (startDate > endDate) {
    return { valid: false, error: `${label}: a data inicial não pode ser posterior à data final.` };
  }
  return { valid: true, value: { startDate, endDate } };
}

export function isValidTimeHHMM(value: unknown): value is string {
  return typeof value === 'string' && TIME_HHMM_RE.test(value);
}

export function validateTimeInterval(
  startTime: string,
  endTime: string,
  options?: { allowOvernight?: boolean; label?: string }
): ValidationOutcome<{ durationMinutes: number }> {
  const label = options?.label ?? 'Horário';
  if (!isValidTimeHHMM(startTime) || !isValidTimeHHMM(endTime)) {
    return { valid: false, error: `${label}: informe horários válidos no formato HH:MM.` };
  }
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);

  if (endMin > startMin) {
    return { valid: true, value: { durationMinutes: endMin - startMin } };
  }
  if (options?.allowOvernight && endMin < startMin) {
    return { valid: true, value: { durationMinutes: 24 * 60 - startMin + endMin } };
  }
  return {
    valid: false,
    error: `${label}: o horário final deve ser posterior ao horário inicial.`,
  };
}

// ----------------------------------------------------------------------------
// 3. VALORES MONETÁRIOS (CENTAVOS INTEIROS + ENTRADA PT-BR)
// ----------------------------------------------------------------------------

export function validateMoneyCentsField(
  cents: unknown,
  fieldLabel: string,
  options?: { allowZero?: boolean; allowNegative?: boolean }
): ValidationOutcome<MoneyCents> {
  if (typeof cents !== 'number' || !isSafeMoneyCents(cents)) {
    return {
      valid: false,
      error: `${fieldLabel}: valor monetário fora do padrão seguro de centavos inteiros.`,
    };
  }
  const allowNegative = options?.allowNegative ?? false;
  const allowZero = options?.allowZero ?? true;

  if (!allowNegative && cents < 0) {
    return { valid: false, error: `${fieldLabel}: o valor não pode ser negativo.` };
  }
  if (!allowZero && cents === 0) {
    return { valid: false, error: `${fieldLabel}: o valor deve ser maior que zero.` };
  }
  return { valid: true, value: cents };
}

export function parseAndValidatePtBrMoneyInput(
  rawInput: string,
  fieldLabel: string,
  options?: { allowZero?: boolean; allowNegative?: boolean }
): ValidationOutcome<MoneyCents> {
  const parsed = parseCurrencyInputToCents(rawInput, {
    allowNegative: options?.allowNegative ?? false,
    allowZero: options?.allowZero ?? true,
  });
  if (parsed === null) {
    return {
      valid: false,
      error: `${fieldLabel}: valor monetário inválido (use formato pt-BR, ex.: 1.250,50).`,
    };
  }
  return validateMoneyCentsField(parsed, fieldLabel, options);
}

// ----------------------------------------------------------------------------
// 4. QUANTIDADES E PERCENTUAIS
// ----------------------------------------------------------------------------

export function validatePositiveQuantity(
  qty: unknown,
  fieldLabel: string,
  options?: { integerOnly?: boolean; max?: number }
): ValidationOutcome<number> {
  if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) {
    return { valid: false, error: `${fieldLabel}: informe uma quantidade maior que zero.` };
  }
  if (options?.integerOnly && !Number.isInteger(qty)) {
    return { valid: false, error: `${fieldLabel}: a quantidade deve ser um número inteiro.` };
  }
  if (options?.max !== undefined && qty > options.max) {
    return { valid: false, error: `${fieldLabel}: quantidade excede o limite permitido (${options.max}).` };
  }
  return { valid: true, value: qty };
}

export function validateNonNegativeQuantity(
  qty: unknown,
  fieldLabel: string,
  options?: { integerOnly?: boolean }
): ValidationOutcome<number> {
  if (typeof qty !== 'number' || !Number.isFinite(qty) || qty < 0) {
    return { valid: false, error: `${fieldLabel}: a quantidade não pode ser negativa.` };
  }
  if (options?.integerOnly && !Number.isInteger(qty)) {
    return { valid: false, error: `${fieldLabel}: a quantidade deve ser um número inteiro.` };
  }
  return { valid: true, value: qty };
}

export function validatePercent0To100(
  percent: unknown,
  fieldLabel: string,
  options?: { allowAbove100?: boolean }
): ValidationOutcome<number> {
  if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0) {
    return { valid: false, error: `${fieldLabel}: informe um percentual numérico não negativo.` };
  }
  if (!options?.allowAbove100 && percent > 100) {
    return { valid: false, error: `${fieldLabel}: o percentual não pode exceder 100%.` };
  }
  return { valid: true, value: percent };
}

export function validateBasisPoints(
  bp: unknown,
  fieldLabel: string,
  options?: { maxBp?: number }
): ValidationOutcome<BasisPoints> {
  const maxBp = options?.maxBp ?? 10000;
  if (typeof bp !== 'number' || !Number.isInteger(bp) || bp < 0 || bp > maxBp) {
    return {
      valid: false,
      error: `${fieldLabel}: percentual em basis points inválido (esperado inteiro entre 0 e ${maxBp}).`,
    };
  }
  return { valid: true, value: bp };
}

// ----------------------------------------------------------------------------
// 5. RELACIONAMENTOS ENTRE ENTIDADES
// ----------------------------------------------------------------------------

export function validateEntityReference(
  id: EntityId | undefined | null,
  validIds: ReadonlySet<string>,
  label: string,
  required = true
): ValidationOutcome<EntityId | undefined> {
  if (!id) {
    if (required) {
      return { valid: false, error: `${label}: referência obrigatória não informada.` };
    }
    return { valid: true, value: undefined };
  }
  if (!validIds.has(id)) {
    return { valid: false, error: `${label}: registro referenciado (${id}) não encontrado.` };
  }
  return { valid: true, value: id };
}

export function validatePatientOwnershipMatch(
  expectedPatientId: EntityId,
  linkedPatientId: EntityId | undefined,
  linkedEntityLabel: string
): ValidationOutcome<void> {
  if (linkedPatientId && linkedPatientId !== expectedPatientId) {
    return {
      valid: false,
      error: `${linkedEntityLabel} pertence a outro paciente e não pode ser associado a este registro.`,
    };
  }
  return { valid: true };
}

// ----------------------------------------------------------------------------
// 6. SITUAÇÕES E TRANSIÇÕES DE ESTADO CONTROLADAS
// ----------------------------------------------------------------------------

export function validateAllowedStatus<T extends string>(
  status: unknown,
  allowed: readonly T[],
  fieldLabel: string
): ValidationOutcome<T> {
  if (typeof status !== 'string' || !allowed.includes(status as T)) {
    return {
      valid: false,
      error: `${fieldLabel}: situação "${String(status)}" não é válida.`,
    };
  }
  return { valid: true, value: status as T };
}

export function validateStateTransition<T extends string>(
  currentStatus: T,
  nextStatus: T,
  allowedTransitions: Readonly<Record<T, readonly T[]>>,
  entityLabel: string
): ValidationOutcome<T> {
  if (currentStatus === nextStatus) {
    return { valid: true, value: nextStatus };
  }
  const allowedNext = allowedTransitions[currentStatus] ?? [];
  if (!allowedNext.includes(nextStatus)) {
    return {
      valid: false,
      error: `${entityLabel}: transição de "${currentStatus}" para "${nextStatus}" não é permitida.`,
    };
  }
  return { valid: true, value: nextStatus };
}

export const BUDGET_STATUS_TRANSITIONS: Readonly<Record<BudgetStatus, readonly BudgetStatus[]>> = {
  rascunho: ['apresentado', 'em_negociacao', 'aceito', 'recusado', 'cancelado', 'expirado'],
  apresentado: ['em_negociacao', 'aceito', 'recusado', 'cancelado', 'expirado'],
  em_negociacao: ['apresentado', 'aceito', 'recusado', 'cancelado', 'expirado'],
  aceito: ['cancelado'],
  recusado: ['em_negociacao', 'cancelado'],
  expirado: ['em_negociacao', 'cancelado'],
  cancelado: [],
};

export const APPOINTMENT_STATUS_TRANSITIONS: Readonly<
  Record<AppointmentStatus, readonly AppointmentStatus[]>
> = {
  agendado: ['confirmado', 'em_atendimento', 'concluido', 'cancelado', 'nao_compareceu'],
  confirmado: ['agendado', 'em_atendimento', 'concluido', 'cancelado', 'nao_compareceu'],
  em_atendimento: ['concluido', 'cancelado'],
  concluido: [],
  cancelado: ['agendado'],
  nao_compareceu: ['agendado'],
};

export const RECEIVABLE_STATUS_TRANSITIONS: Readonly<
  Record<ReceivableTitleStatus, readonly ReceivableTitleStatus[]>
> = {
  aberto: ['parcial', 'recebida', 'vencida', 'cancelada'],
  vencida: ['parcial', 'recebida', 'cancelada'],
  parcial: ['recebida', 'vencida', 'cancelada'],
  recebida: ['parcial', 'aberto'], // apenas via estorno explícito
  cancelada: [],
};

export const PAYABLE_STATUS_TRANSITIONS: Readonly<
  Record<PayableTitleStatus, readonly PayableTitleStatus[]>
> = {
  aberto: ['parcial', 'paga', 'vencida', 'cancelada'],
  vencida: ['parcial', 'paga', 'cancelada'],
  parcial: ['paga', 'vencida', 'cancelada'],
  paga: ['parcial', 'aberto'], // apenas via estorno explícito
  cancelada: [],
};
