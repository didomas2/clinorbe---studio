import { EntityId } from '@/src/types/models';

export interface VitalSignsInput {
  patientId: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  measuredAt: string;
  systolicMmHg?: number;
  diastolicMmHg?: number;
  heartRateBpm?: number;
  respiratoryRateIrpm?: number;
  temperatureC?: number;
  oxygenSaturationPct?: number;
  weightKg?: number;
  heightCm?: number;
  headCircumferenceCm?: number;
  outOfRangeConfirmed?: boolean;
  outOfRangeNotes?: string;
  notes?: string;
}

export function computeBmi(weightKg?: number, heightCm?: number): number | undefined {
  if (
    weightKg === undefined ||
    heightCm === undefined ||
    !Number.isFinite(weightKg) ||
    !Number.isFinite(heightCm) ||
    weightKg <= 0 ||
    heightCm <= 0
  ) {
    return undefined;
  }
  const heightMeters = heightCm / 100;
  const raw = weightKg / (heightMeters * heightMeters);
  if (!Number.isFinite(raw)) return undefined;
  return Math.round(raw * 10) / 10;
}

export interface VitalSignsValidationResult {
  errors: Record<string, string>;
  unusualValues: string[];
  requiresOutOfRangeConfirmation: boolean;
  bmiKgM2?: number;
}

/**
 * Validates mathematical consistency and flags unusual values for explicit confirmation.
 * Never auto-adjusts user values and never generates clinical diagnoses or alerts.
 */
export function validateVitalSignsInput(input: VitalSignsInput): VitalSignsValidationResult {
  const errors: Record<string, string> = {};
  const unusualValues: string[] = [];

  if (!input.patientId) {
    errors.patientId = 'Paciente não identificado.';
  }
  if (!input.professionalId) {
    errors.professionalId = 'Selecione o profissional responsável.';
  }
  if (!input.measuredAt) {
    errors.measuredAt = 'Informe a data e horário da aferição.';
  }

  const numericEntries: Array<{ key: keyof VitalSignsInput; val: number | undefined }> = [
    { key: 'systolicMmHg', val: input.systolicMmHg },
    { key: 'diastolicMmHg', val: input.diastolicMmHg },
    { key: 'heartRateBpm', val: input.heartRateBpm },
    { key: 'respiratoryRateIrpm', val: input.respiratoryRateIrpm },
    { key: 'temperatureC', val: input.temperatureC },
    { key: 'oxygenSaturationPct', val: input.oxygenSaturationPct },
    { key: 'weightKg', val: input.weightKg },
    { key: 'heightCm', val: input.heightCm },
    { key: 'headCircumferenceCm', val: input.headCircumferenceCm },
  ];

  const hasAnyMeasurement = numericEntries.some((entry) => entry.val !== undefined);
  if (!hasAnyMeasurement) {
    errors.general = 'Informe ao menos um sinal vital ou medida antropométrica para registrar.';
  }

  // Hard mathematical checks
  for (const { key, val } of numericEntries) {
    if (val === undefined) continue;
    if (!Number.isFinite(val)) {
      errors[key] = 'Valor numérico inválido.';
      continue;
    }
    if (val < 0) {
      errors[key] = 'Valores negativos não são permitidos.';
    }
  }

  if (input.weightKg !== undefined && input.weightKg <= 0) {
    errors.weightKg = 'Peso deve ser maior que zero (kg).';
  }
  if (input.heightCm !== undefined && input.heightCm <= 0) {
    errors.heightCm = 'Altura deve ser maior que zero (cm).';
  }
  if (input.headCircumferenceCm !== undefined && input.headCircumferenceCm <= 0) {
    errors.headCircumferenceCm = 'Perímetro cefálico deve ser maior que zero (cm).';
  }
  if (
    input.oxygenSaturationPct !== undefined &&
    (input.oxygenSaturationPct < 0 || input.oxygenSaturationPct > 100)
  ) {
    errors.oxygenSaturationPct = 'Saturação de O₂ deve estar entre 0% e 100%.';
  }
  if (
    input.systolicMmHg !== undefined &&
    input.diastolicMmHg !== undefined &&
    input.systolicMmHg <= input.diastolicMmHg
  ) {
    errors.systolicMmHg = 'Pressão sistólica deve ser maior que a pressão diastólica.';
  }

  const bmiKgM2 = computeBmi(input.weightKg, input.heightCm);

  if (Object.keys(errors).length === 0) {
    if (input.systolicMmHg !== undefined && (input.systolicMmHg < 50 || input.systolicMmHg > 250)) {
      unusualValues.push(`PA sistólica (${input.systolicMmHg} mmHg)`);
    }
    if (
      input.diastolicMmHg !== undefined &&
      (input.diastolicMmHg < 25 || input.diastolicMmHg > 150)
    ) {
      unusualValues.push(`PA diastólica (${input.diastolicMmHg} mmHg)`);
    }
    if (input.heartRateBpm !== undefined && (input.heartRateBpm < 35 || input.heartRateBpm > 210)) {
      unusualValues.push(`Frequência cardíaca (${input.heartRateBpm} bpm)`);
    }
    if (
      input.respiratoryRateIrpm !== undefined &&
      (input.respiratoryRateIrpm < 8 || input.respiratoryRateIrpm > 75)
    ) {
      unusualValues.push(`Frequência respiratória (${input.respiratoryRateIrpm} irpm)`);
    }
    if (input.temperatureC !== undefined && (input.temperatureC < 34 || input.temperatureC > 41.5)) {
      unusualValues.push(`Temperatura (${input.temperatureC} °C)`);
    }
    if (input.oxygenSaturationPct !== undefined && input.oxygenSaturationPct < 80) {
      unusualValues.push(`Saturação de O₂ (${input.oxygenSaturationPct}%)`);
    }
    if (
      input.headCircumferenceCm !== undefined &&
      (input.headCircumferenceCm < 20 || input.headCircumferenceCm > 68)
    ) {
      unusualValues.push(`Perímetro cefálico (${input.headCircumferenceCm} cm)`);
    }
    if (bmiKgM2 !== undefined && (bmiKgM2 < 10 || bmiKgM2 > 60)) {
      unusualValues.push(`IMC calculado (${bmiKgM2} kg/m²)`);
    }
  }

  const requiresOutOfRangeConfirmation =
    unusualValues.length > 0 && !input.outOfRangeConfirmed;

  return {
    errors,
    unusualValues,
    requiresOutOfRangeConfirmation,
    bmiKgM2,
  };
}
