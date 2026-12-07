import { isValidUuid } from '../../../shared/deterministicUuid';
import { isValidIsoDate, isValidTime24h, timeToMinutes } from '../../../src/lib/date';
import { isSafeMoneyCents } from '../../../src/domain/financialMath';
import { AppError } from './errorHandler';

// ============================================================================
// HEALTHTECH — VALIDAÇÃO ESTRITA DE REQUISIÇÕES NO SERVIDOR
// Rejeita campos inesperados em operações sensíveis, valida UUIDs, datas civis,
// intervalos de horário, centavos inteiros e limites numéricos.
// ============================================================================

export function assertPlainObject(value: unknown, label = 'corpo da requisição'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `O ${label} deve ser um objeto JSON válido.`,
    });
  }
  return value as Record<string, unknown>;
}

export function assertAllowedKeys(
  obj: Record<string, unknown>,
  allowedKeys: ReadonlySet<string>
): void {
  const unexpected = Object.keys(obj).filter((key) => !allowedKeys.has(key));
  if (unexpected.length > 0) {
    throw new AppError({
      statusCode: 400,
      code: 'UNEXPECTED_FIELDS',
      message: `Campos não permitidos na requisição: ${unexpected.join(', ')}.`,
      fieldErrors: Object.fromEntries(
        unexpected.map((key) => [key, 'Campo não permitido nesta operação.'])
      ),
    });
  }
}

export function assertUuidParam(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !isValidUuid(value)) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `O campo "${fieldName}" deve ser um UUID válido.`,
      fieldErrors: { [fieldName]: 'UUID inválido.' },
    });
  }
  return value.trim().toLowerCase();
}

export function assertNonEmptyString(
  value: unknown,
  fieldName: string,
  maxLength = 255
): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: `O campo "${fieldName}" é obrigatório.`,
      fieldErrors: { [fieldName]: 'Campo obrigatório.' },
    });
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: `O campo "${fieldName}" excede o limite de ${maxLength} caracteres.`,
      fieldErrors: { [fieldName]: `Máximo de ${maxLength} caracteres.` },
    });
  }
  return trimmed;
}

export function assertOptionalString(
  value: unknown,
  fieldName: string,
  maxLength = 1000
): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: `O campo "${fieldName}" deve ser texto.`,
      fieldErrors: { [fieldName]: 'Valor textual inválido.' },
    });
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: `O campo "${fieldName}" excede o limite de ${maxLength} caracteres.`,
      fieldErrors: { [fieldName]: `Máximo de ${maxLength} caracteres.` },
    });
  }
  return trimmed;
}

export function assertCivilDateField(
  value: unknown,
  fieldName: string,
  options?: { allowFuture?: boolean }
): string {
  if (typeof value !== 'string' || !isValidIsoDate(value.trim())) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: `O campo "${fieldName}" deve conter uma data civil válida (YYYY-MM-DD).`,
      fieldErrors: { [fieldName]: 'Data civil inválida.' },
    });
  }
  const normalized = value.trim();
  if (options?.allowFuture === false) {
    const today = new Date().toISOString().slice(0, 10);
    if (normalized > today) {
      throw new AppError({
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: `O campo "${fieldName}" não pode estar no futuro.`,
        fieldErrors: { [fieldName]: 'Data futura não permitida.' },
      });
    }
  }
  return normalized;
}

export function assertOptionalCivilDateField(
  value: unknown,
  fieldName: string,
  options?: { allowFuture?: boolean }
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || (typeof value === 'string' && value.trim() === '')) return null;
  return assertCivilDateField(value, fieldName, options);
}

export function assertValidPhoneField(value: unknown, fieldName = 'phone'): string {
  const normalized = assertNonEmptyString(value, fieldName, 40);
  const digits = normalized.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: 'Informe um telefone de contato válido (10 a 13 dígitos com DDD).',
      fieldErrors: { [fieldName]: 'Telefone inválido.' },
    });
  }
  return normalized;
}

export function assertTimeInterval(startTime: unknown, endTime: unknown): {
  startTime: string;
  endTime: string;
} {
  if (typeof startTime !== 'string' || !isValidTime24h(startTime.trim())) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: 'Horário inicial inválido (use HH:MM).',
      fieldErrors: { startTime: 'Horário inicial inválido.' },
    });
  }
  if (typeof endTime !== 'string' || !isValidTime24h(endTime.trim())) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: 'Horário final inválido (use HH:MM).',
      fieldErrors: { endTime: 'Horário final inválido.' },
    });
  }
  const s = startTime.trim();
  const e = endTime.trim();
  if (timeToMinutes(e) <= timeToMinutes(s)) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: 'O horário final deve ser posterior ao horário inicial.',
      fieldErrors: { endTime: 'Deve ser posterior ao horário inicial.' },
    });
  }
  return { startTime: s, endTime: e };
}

export function assertPositiveMoneyCents(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !isSafeMoneyCents(value) || value <= 0) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: `O campo "${fieldName}" deve ser um valor monetário inteiro positivo em centavos.`,
      fieldErrors: { [fieldName]: 'Valor em centavos inválido.' },
    });
  }
  return value;
}

export function assertOptionalPositiveInt(value: unknown, fieldName: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: `O campo "${fieldName}" deve ser um número inteiro positivo.`,
      fieldErrors: { [fieldName]: 'Número inteiro positivo esperado.' },
    });
  }
  return value;
}
