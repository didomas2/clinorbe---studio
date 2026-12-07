import { isSafeMoneyCents } from '@/src/domain/financialMath';
import { isValidCivilDate, timeToMinutes } from '@/src/lib/date';
import {
  Appointment,
  BasisPoints,
  MoneyCents,
  OccupancyScenarioKind,
  ProductiveCapacityConfig,
} from '@/src/types/models';

export const OCCUPANCY_SCENARIO_LABELS: Record<OccupancyScenarioKind, string> = {
  conservador: 'Conservador',
  esperado: 'Esperado',
  otimista: 'Otimista',
  personalizado: 'Personalizado',
};

export interface CapacityEvaluationResult {
  valid: boolean;
  incompleteReason?: string;
  grossAvailableHours: number;
  deductedNonProductiveHours: number;
  deductedAdminHours: number;
  netAvailableHours: number;
  occupancyBp: BasisPoints;
  productiveHours: number;
  monthlyFixedCostCents: MoneyCents;
  hourlyFixedCostCents: MoneyCents;
  minuteFixedCostExactCents: number;
  notes: string[];
}

export function getScenarioOccupancyBp(
  config: ProductiveCapacityConfig,
  scenario?: OccupancyScenarioKind
): BasisPoints {
  const chosen = scenario ?? config.activeScenario;
  switch (chosen) {
    case 'conservador':
      return config.conservativeOccupancyBp;
    case 'otimista':
      return config.optimisticOccupancyBp;
    case 'personalizado':
      return config.customOccupancyBp;
    case 'esperado':
    default:
      return config.expectedOccupancyBp;
  }
}

/**
 * Calcula horas produtivas estimadas e custo fixo da hora clínica (Testes 1 e 9).
 *
 * Fórmulas:
 * - Se hoursAlreadyNetOfBreaks === true:
 *     netAvailableHours = monthlyWorkingDays * dailyAvailableHours (não desconta intervalos novamente)
 * - Caso contrário:
 *     netAvailableHours = (monthlyWorkingDays * dailyAvailableHours) - monthlyNonProductiveHours - monthlyAdminHours
 * - productiveHours = netAvailableHours * (occupancyBp / 10000)
 * - hourlyFixedCostCents = round(monthlyFixedCostCents / productiveHours)
 *
 * Regras de segurança (Teste 9):
 * - Nunca retorna Infinity, NaN ou custo artificial se horas produtivas <= 0 ou ocupação inválida.
 */
export function calculateClinicalHourMetrics(params: {
  monthlyFixedCostCents: MoneyCents;
  monthlyWorkingDays: number;
  dailyAvailableHours: number;
  hoursAlreadyNetOfBreaks: boolean;
  monthlyNonProductiveHours: number;
  monthlyAdminHours: number;
  occupancyBp: BasisPoints;
}): CapacityEvaluationResult {
  const {
    monthlyFixedCostCents,
    monthlyWorkingDays,
    dailyAvailableHours,
    hoursAlreadyNetOfBreaks,
    monthlyNonProductiveHours,
    monthlyAdminHours,
    occupancyBp,
  } = params;

  const notes: string[] = [];

  if (!isSafeMoneyCents(monthlyFixedCostCents) || monthlyFixedCostCents < 0) {
    return {
      valid: false,
      incompleteReason: 'Custos fixos mensais inválidos ou negativos.',
      grossAvailableHours: 0,
      deductedNonProductiveHours: 0,
      deductedAdminHours: 0,
      netAvailableHours: 0,
      occupancyBp,
      productiveHours: 0,
      monthlyFixedCostCents: 0,
      hourlyFixedCostCents: 0,
      minuteFixedCostExactCents: 0,
      notes,
    };
  }

  if (
    !Number.isFinite(monthlyWorkingDays) ||
    monthlyWorkingDays <= 0 ||
    !Number.isFinite(dailyAvailableHours) ||
    dailyAvailableHours <= 0
  ) {
    return {
      valid: false,
      incompleteReason:
        'Configuração incompleta: informe dias mensais de atendimento e horas diárias maiores que zero.',
      grossAvailableHours: 0,
      deductedNonProductiveHours: 0,
      deductedAdminHours: 0,
      netAvailableHours: 0,
      occupancyBp,
      productiveHours: 0,
      monthlyFixedCostCents,
      hourlyFixedCostCents: 0,
      minuteFixedCostExactCents: 0,
      notes,
    };
  }

  if (!Number.isFinite(occupancyBp) || occupancyBp <= 0 || occupancyBp > 10000) {
    return {
      valid: false,
      incompleteReason:
        'Taxa de ocupação inválida: deve ser maior que 0% e menor ou igual a 100%.',
      grossAvailableHours: monthlyWorkingDays * dailyAvailableHours,
      deductedNonProductiveHours: 0,
      deductedAdminHours: 0,
      netAvailableHours: 0,
      occupancyBp,
      productiveHours: 0,
      monthlyFixedCostCents,
      hourlyFixedCostCents: 0,
      minuteFixedCostExactCents: 0,
      notes,
    };
  }

  const grossAvailableHours = roundToTwoDecimals(monthlyWorkingDays * dailyAvailableHours);
  const safeNonProd = Math.max(0, Number.isFinite(monthlyNonProductiveHours) ? monthlyNonProductiveHours : 0);
  const safeAdmin = Math.max(0, Number.isFinite(monthlyAdminHours) ? monthlyAdminHours : 0);

  const deductedNonProductiveHours = hoursAlreadyNetOfBreaks ? 0 : safeNonProd;
  const deductedAdminHours = hoursAlreadyNetOfBreaks ? 0 : safeAdmin;

  if (hoursAlreadyNetOfBreaks && (safeNonProd > 0 || safeAdmin > 0)) {
    notes.push(
      'As horas disponíveis já estão marcadas como líquidas de intervalos/tempo administrativo; nenhuma dedução adicional foi aplicada.'
    );
  }

  const netAvailableHours = roundToTwoDecimals(
    grossAvailableHours - deductedNonProductiveHours - deductedAdminHours
  );

  if (netAvailableHours <= 0) {
    return {
      valid: false,
      incompleteReason:
        'Horas disponíveis líquidas resultaram em zero ou valor negativo após descontar intervalos/tempo administrativo.',
      grossAvailableHours,
      deductedNonProductiveHours,
      deductedAdminHours,
      netAvailableHours: 0,
      occupancyBp,
      productiveHours: 0,
      monthlyFixedCostCents,
      hourlyFixedCostCents: 0,
      minuteFixedCostExactCents: 0,
      notes,
    };
  }

  const productiveHours = roundToTwoDecimals((netAvailableHours * occupancyBp) / 10000);
  if (productiveHours <= 0) {
    return {
      valid: false,
      incompleteReason:
        'Horas produtivas estimadas iguais a zero. Ajuste a disponibilidade ou a taxa de ocupação.',
      grossAvailableHours,
      deductedNonProductiveHours,
      deductedAdminHours,
      netAvailableHours,
      occupancyBp,
      productiveHours: 0,
      monthlyFixedCostCents,
      hourlyFixedCostCents: 0,
      minuteFixedCostExactCents: 0,
      notes,
    };
  }

  // Exact intermediate division; hourly cost rounded to nearest cent
  const exactHourly = monthlyFixedCostCents / productiveHours;
  const hourlyFixedCostCents = Math.round(exactHourly);
  const minuteFixedCostExactCents = exactHourly / 60;

  return {
    valid: true,
    grossAvailableHours,
    deductedNonProductiveHours,
    deductedAdminHours,
    netAvailableHours,
    occupancyBp,
    productiveHours,
    monthlyFixedCostCents,
    hourlyFixedCostCents,
    minuteFixedCostExactCents,
    notes,
  };
}

export function evaluateCapacityConfig(
  config: ProductiveCapacityConfig | undefined,
  monthlyFixedCostCents: MoneyCents,
  scenarioOverride?: OccupancyScenarioKind
): CapacityEvaluationResult {
  if (!config) {
    return {
      valid: false,
      incompleteReason:
        'Configuração de capacidade produtiva ausente para esta estrutura de atendimento.',
      grossAvailableHours: 0,
      deductedNonProductiveHours: 0,
      deductedAdminHours: 0,
      netAvailableHours: 0,
      occupancyBp: 0,
      productiveHours: 0,
      monthlyFixedCostCents,
      hourlyFixedCostCents: 0,
      minuteFixedCostExactCents: 0,
      notes: [],
    };
  }

  return calculateClinicalHourMetrics({
    monthlyFixedCostCents,
    monthlyWorkingDays: config.monthlyWorkingDays,
    dailyAvailableHours: config.dailyAvailableHours,
    hoursAlreadyNetOfBreaks: config.hoursAlreadyNetOfBreaks,
    monthlyNonProductiveHours: config.monthlyNonProductiveHours,
    monthlyAdminHours: config.monthlyAdminHours,
    occupancyBp: getScenarioOccupancyBp(config, scenarioOverride),
  });
}

export interface OccupancyScenarioComparisonRow {
  scenario: OccupancyScenarioKind;
  label: string;
  occupancyBp: BasisPoints;
  evaluation: CapacityEvaluationResult;
}

export function compareOccupancyScenarios(
  config: ProductiveCapacityConfig,
  monthlyFixedCostCents: MoneyCents
): OccupancyScenarioComparisonRow[] {
  const scenarios: OccupancyScenarioKind[] = [
    'conservador',
    'esperado',
    'otimista',
    'personalizado',
  ];
  return scenarios.map((scenario) => ({
    scenario,
    label: OCCUPANCY_SCENARIO_LABELS[scenario],
    occupancyBp: getScenarioOccupancyBp(config, scenario),
    evaluation: evaluateCapacityConfig(config, monthlyFixedCostCents, scenario),
  }));
}

/**
 * Calcula referência real de horas agendadas e horas efetivamente concluídas a partir da agenda,
 * unindo intervalos sobrepostos por profissional + data para NUNCA contar duas vezes encaixes
 * simultâneos no mesmo recurso.
 * Também diferencia agendado (não cancelado) de efetivamente atendido ('concluido').
 */
export interface ScheduleHoursReferenceSummary {
  periodStart: string;
  periodEnd: string;
  scheduledNonOverlappingHours: number;
  completedNonOverlappingHours: number;
  scheduledAppointmentsCount: number;
  completedAppointmentsCount: number;
  mergedOverlapMinutesAvoided: number;
}

function computeMergedMinutes(intervals: Array<[number, number]>): {
  mergedMinutes: number;
  rawMinutes: number;
} {
  if (intervals.length === 0) return { mergedMinutes: 0, rawMinutes: 0 };
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  let rawMinutes = 0;
  for (const [s, e] of sorted) {
    rawMinutes += Math.max(0, e - s);
  }

  const merged: Array<[number, number]> = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const [curStart, curEnd] = sorted[i];
    const last = merged[merged.length - 1];
    if (curStart <= last[1]) {
      last[1] = Math.max(last[1], curEnd);
    } else {
      merged.push([curStart, curEnd]);
    }
  }

  const mergedMinutes = merged.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
  return { mergedMinutes, rawMinutes };
}

export function computeScheduleHoursReference(params: {
  appointments: Appointment[];
  periodStart: string;
  periodEnd: string;
  professionalId?: string;
}): ScheduleHoursReferenceSummary {
  const { appointments, periodStart, periodEnd, professionalId } = params;

  if (!isValidCivilDate(periodStart) || !isValidCivilDate(periodEnd) || periodStart > periodEnd) {
    return {
      periodStart,
      periodEnd,
      scheduledNonOverlappingHours: 0,
      completedNonOverlappingHours: 0,
      scheduledAppointmentsCount: 0,
      completedAppointmentsCount: 0,
      mergedOverlapMinutesAvoided: 0,
    };
  }

  const scheduledBuckets = new Map<string, Array<[number, number]>>();
  const completedBuckets = new Map<string, Array<[number, number]>>();
  let scheduledCount = 0;
  let completedCount = 0;

  for (const appt of appointments) {
    if (appt.status === 'cancelado' || appt.status === 'nao_compareceu') continue;
    if (professionalId && appt.professionalId !== professionalId) continue;
    if (!isValidCivilDate(appt.date) || appt.date < periodStart || appt.date > periodEnd) continue;

    const startMin = timeToMinutes(appt.startTime);
    const endMin = timeToMinutes(appt.endTime);
    if (endMin <= startMin) continue;

    const bucketKey = `${appt.professionalId}::${appt.date}`;
    const schedList = scheduledBuckets.get(bucketKey) ?? [];
    schedList.push([startMin, endMin]);
    scheduledBuckets.set(bucketKey, schedList);
    scheduledCount += 1;

    if (appt.status === 'concluido') {
      const compList = completedBuckets.get(bucketKey) ?? [];
      compList.push([startMin, endMin]);
      completedBuckets.set(bucketKey, compList);
      completedCount += 1;
    }
  }

  let totalScheduledMergedMin = 0;
  let totalScheduledRawMin = 0;
  for (const intervals of scheduledBuckets.values()) {
    const res = computeMergedMinutes(intervals);
    totalScheduledMergedMin += res.mergedMinutes;
    totalScheduledRawMin += res.rawMinutes;
  }

  let totalCompletedMergedMin = 0;
  for (const intervals of completedBuckets.values()) {
    const res = computeMergedMinutes(intervals);
    totalCompletedMergedMin += res.mergedMinutes;
  }

  return {
    periodStart,
    periodEnd,
    scheduledNonOverlappingHours: roundToTwoDecimals(totalScheduledMergedMin / 60),
    completedNonOverlappingHours: roundToTwoDecimals(totalCompletedMergedMin / 60),
    scheduledAppointmentsCount: scheduledCount,
    completedAppointmentsCount: completedCount,
    mergedOverlapMinutesAvoided: Math.max(0, totalScheduledRawMin - totalScheduledMergedMin),
  };
}

export function validateCapacityConfigInput(input: {
  monthlyWorkingDays: number;
  dailyAvailableHours: number;
  monthlyNonProductiveHours: number;
  monthlyAdminHours: number;
  conservativeOccupancyBp: BasisPoints;
  expectedOccupancyBp: BasisPoints;
  optimisticOccupancyBp: BasisPoints;
  customOccupancyBp: BasisPoints;
}): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!Number.isFinite(input.monthlyWorkingDays) || input.monthlyWorkingDays <= 0 || input.monthlyWorkingDays > 31) {
    errors.monthlyWorkingDays = 'Dias mensais devem estar entre 1 e 31.';
  }
  if (!Number.isFinite(input.dailyAvailableHours) || input.dailyAvailableHours <= 0 || input.dailyAvailableHours > 24) {
    errors.dailyAvailableHours = 'Horas diárias devem ser maiores que 0 e até 24.';
  }
  if (!Number.isFinite(input.monthlyNonProductiveHours) || input.monthlyNonProductiveHours < 0) {
    errors.monthlyNonProductiveHours = 'Intervalos não produtivos não podem ser negativos.';
  }
  if (!Number.isFinite(input.monthlyAdminHours) || input.monthlyAdminHours < 0) {
    errors.monthlyAdminHours = 'Tempo administrativo não pode ser negativo.';
  }

  const checkOcc = (bp: number, key: string, label: string) => {
    if (!Number.isFinite(bp) || bp <= 0 || bp > 10000) {
      errors[key] = `${label} deve estar entre 1% e 100%.`;
    }
  };

  checkOcc(input.conservativeOccupancyBp, 'conservativeOccupancyBp', 'Ocupação conservadora');
  checkOcc(input.expectedOccupancyBp, 'expectedOccupancyBp', 'Ocupação esperada');
  checkOcc(input.optimisticOccupancyBp, 'optimisticOccupancyBp', 'Ocupação otimista');
  checkOcc(input.customOccupancyBp, 'customOccupancyBp', 'Ocupação personalizada');

  return errors;
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}
