import { isValidEntityId } from '@/src/domain/validation/centralValidationRules';
import { isValidCivilDate, isValidTime24h } from '@/src/lib/date';
import {
  ClinicalFieldValue,
  ClinicalNote,
  ClinicalNoteFormat,
  ClinicalNoteSoapSections,
} from '@/src/types/models';

export interface MedicalHistoryInput {
  chiefComplaint: ClinicalFieldValue;
  medicalHistory: ClinicalFieldValue;
  preexistingConditions: ClinicalFieldValue;
  allergies: ClinicalFieldValue;
  currentMedications: ClinicalFieldValue;
  surgicalHistory: ClinicalFieldValue;
  clinicalObservations: string;
}

export interface ClinicalNoteInput {
  patientId: string;
  professionalId: string;
  appointmentId?: string;
  dateTime: string;
  reason: string;
  evolutionFormat?: ClinicalNoteFormat;
  soap?: ClinicalNoteSoapSections;
  evolutionDescription: string;
  conduct: string;
  guidance: string;
  complementaryNotes: string;
  templateKey?: string;
}

const VALID_CLINICAL_FIELD_STATUSES = new Set(['unanswered', 'unknown', 'denied', 'informed']);

const CLINICAL_DATETIME_RE =
  /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?(Z|([+-])([01]\d|2[0-3]):([0-5]\d))?$/;

/**
 * Validates a civil clinical date in strict YYYY-MM-DD format
 * (checks calendar month/day existence, leap years, and supported bounds).
 */
export function isValidClinicalDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value !== value.trim()) return false;
  return isValidCivilDate(value);
}

/**
 * Validates an actual clinical date and timestamp:
 * accepts strict YYYY-MM-DDTHH:mm (HTML datetime-local) and ISO-8601 timestamps
 * with optional seconds, milliseconds, and timezone (Z or ±HH:mm within ±14:00).
 * Rejects impossible calendar dates (e.g., Feb 29 on non-leap year, Feb 30, Apr 31),
 * invalid 24h times, whitespace padding, and non-parseable values.
 */
export function isValidClinicalDateTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!value || value !== value.trim()) return false;

  const match = CLINICAL_DATETIME_RE.exec(value);
  if (!match) return false;

  const [, datePart, hourStr, minuteStr, , , tzPart, , tzHourStr, tzMinStr] = match;
  if (!isValidCivilDate(datePart)) return false;
  if (!isValidTime24h(`${hourStr}:${minuteStr}`)) return false;

  if (tzPart && tzPart !== 'Z') {
    const tzHours = Number(tzHourStr);
    const tzMinutes = Number(tzMinStr);
    if (tzHours > 14 || (tzHours === 14 && tzMinutes > 0)) {
      return false;
    }
  }

  const parsedMs = Date.parse(value);
  return Number.isFinite(parsedMs);
}

export function validateClinicalDateTime(value: unknown): {
  valid: boolean;
  error?: string;
} {
  if (typeof value !== 'string' || !value.trim()) {
    return { valid: false, error: 'Informe a data e o horário do registro.' };
  }
  if (!isValidClinicalDateTime(value)) {
    return {
      valid: false,
      error:
        'Data e horário clínicos inválidos. Informe uma data civil existente e um horário válido (AAAA-MM-DDTHH:mm).',
    };
  }
  return { valid: true };
}

export function validateMedicalHistoryInput(
  input: MedicalHistoryInput
): Record<string, string> {
  const errors: Record<string, string> = {};
  const fieldPairs: Array<[keyof MedicalHistoryInput, string]> = [
    ['chiefComplaint', 'Queixa principal'],
    ['medicalHistory', 'História médica'],
    ['preexistingConditions', 'Doenças e condições preexistentes'],
    ['allergies', 'Alergias conhecidas'],
    ['currentMedications', 'Medicamentos em uso'],
    ['surgicalHistory', 'Histórico cirúrgico'],
  ];

  for (const [key, label] of fieldPairs) {
    const val = input[key] as ClinicalFieldValue | undefined;
    if (!val || typeof val !== 'object' || !VALID_CLINICAL_FIELD_STATUSES.has(val.status)) {
      errors[key] = `Situação inválida para "${label}".`;
      continue;
    }
    if (val.status === 'informed' && !(val.details ?? '').trim()) {
      errors[key] = `Descreva os detalhes para "${label}" ou altere a condição para Nega / Não informado.`;
    }
  }

  return errors;
}

export function validateClinicalNoteInput(
  input: ClinicalNoteInput,
  isFinalizing: boolean
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.patientId || !input.patientId.trim()) {
    errors.patientId = 'Selecione o paciente.';
  } else if (!isValidEntityId(input.patientId)) {
    errors.patientId = 'Identificador de paciente inválido.';
  }

  if (!input.professionalId || !input.professionalId.trim()) {
    errors.professionalId = 'Selecione o profissional responsável.';
  } else if (!isValidEntityId(input.professionalId)) {
    errors.professionalId = 'Identificador de profissional responsável inválido.';
  }

  if (
    input.appointmentId !== undefined &&
    input.appointmentId !== '' &&
    !isValidEntityId(input.appointmentId)
  ) {
    errors.appointmentId = 'Identificador de atendimento vinculado inválido.';
  }

  const dateTimeValidation = validateClinicalDateTime(input.dateTime);
  if (!dateTimeValidation.valid && dateTimeValidation.error) {
    errors.dateTime = dateTimeValidation.error;
  }

  if (!input.reason || !input.reason.trim()) {
    errors.reason = 'Informe o motivo do atendimento.';
  }

  if (input.evolutionFormat === 'soap') {
    const s = input.soap?.subjective?.trim() ?? '';
    const o = input.soap?.objective?.trim() ?? '';
    const a = input.soap?.assessment?.trim() ?? '';
    const p = input.soap?.plan?.trim() ?? '';

    if (isFinalizing && !s && !o && !a) {
      errors.soapSubjective =
        'Para finalizar no modelo SOAP, preencha ao menos Subjetivo (S), Objetivo (O) ou Avaliação (A).';
    }
    if (isFinalizing && !p && !(input.conduct ?? '').trim()) {
      errors.soapPlan =
        'Para finalizar no modelo SOAP, preencha o Plano (P) ou a conduta adotada.';
    }
  } else {
    if (isFinalizing && !(input.evolutionDescription ?? '').trim()) {
      errors.evolutionDescription =
        'Para finalizar o registro demonstrativo, preencha a descrição da evolução clínica.';
    }
    if (isFinalizing && !(input.conduct ?? '').trim()) {
      errors.conduct =
        'Para finalizar o registro demonstrativo, preencha a conduta adotada.';
    }
  }

  return errors;
}

export function canEditClinicalNote(note: ClinicalNote): boolean {
  return note.status === 'draft';
}
