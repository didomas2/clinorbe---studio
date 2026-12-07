import {
  buildDeductionRulesFromDefaults,
  evaluateMetricsForPrice,
} from '@/src/domain/pricing/pricingEngine';
import { evaluateCapacityConfig } from '@/src/domain/pricing/capacityRules';
import { computeProfileAllocatedFixedCosts } from '@/src/domain/pricing/costManagementRules';
import type {
  Appointment,
  BasisPoints,
  Budget,
  CareStructureProfile,
  EntityId,
  MoneyCents,
  PayableTitle,
  PricingCostItem,
  ProductiveCapacityConfig,
  ReceiptRecord,
  ReceivableTitle,
  SurgicalCase,
  SurgicalLocationType,
  SurgicalMaterialItem,
  SurgicalOperativeRecord,
} from '@/src/types/models';
import { compareSurgeryDurations } from './operativeRecordRules';
import { isPostSurgeryStatus, SURGICAL_LOCATION_TYPE_LABELS } from './surgicalCaseRules';
import { summarizeSurgicalMaterials } from './traceabilityRules';

export interface SurgicalCaseFinancialSummary {
  /** Valores financeiros vinculados (sem criar lançamentos automáticos). */
  budgetTotalCents: MoneyCents;
  contractedReceivablesCents: MoneyCents;
  recognizedReceivablesCents: MoneyCents;
  receivedCents: MoneyCents;
  pendingReceivablesCents: MoneyCents;

  /** Custos de materiais planejados vs efetivamente utilizados. */
  plannedMaterialsOwnCostCents: MoneyCents;
  usedMaterialsOwnCostCents: MoneyCents;
  thirdPartyPatientPaidMaterialsCents: MoneyCents;

  /** Custos extras (sala, hospital, laboratório, honorários de equipe). */
  estimatedExtraOwnCostsCents: MoneyCents;
  recordedExtraOwnCostsCents: MoneyCents;
  /** Custos extras vinculados a PayableTitle já existentes (separados para evitar dupla contagem). */
  linkedPayablesAlreadyAccountedCents: MoneyCents;
  thirdPartyPatientPaidExtraCostsCents: MoneyCents;

  /** Honorários estimados/registrados da equipe (quando informados nos membros). */
  estimatedTeamFeesCents: MoneyCents;
  recordedTeamFeesCents: MoneyCents;

  /** Alocação de custo fixo por hora clínica reaproveitando o motor de Precificação (010). */
  hourlyFixedCostCents: MoneyCents;
  plannedAllocatedFixedCostCents: MoneyCents;
  actualAllocatedFixedCostCents: MoneyCents | null;
  plannedDurationMinutes: number;
  actualDurationMinutes: number | null;

  /** Totais consolidados (reaproveitando evaluateMetricsForPrice). */
  referenceGrossRevenueCents: MoneyCents;
  referenceRevenueSource: 'recebido' | 'contratado' | 'orcado' | 'nao_vinculado';
  totalEstimatedVariableCostCents: MoneyCents;
  totalRecordedVariableCostCents: MoneyCents;
  deductionsCents: MoneyCents;
  contributionMarginCents: MoneyCents;
  contributionMarginBp: BasisPoints;
  estimatedOperatingResultCents: MoneyCents;
  estimatedOperatingMarginBp: BasisPoints;
  basisLabel: string;
  antiDoubleCountingNotes: string[];
}

/**
 * Calcula o resumo de custos e rentabilidade de um caso cirúrgico reutilizando
 * integralmente o motor de precificação (`evaluateMetricsForPrice`, `evaluateCapacityConfig`,
 * `computeProfileAllocatedFixedCosts`) — NUNCA cria fórmulas concorrentes nem soma
 * despesas pagas pelo paciente a terceiros ou custos já lançados em `PayableTitle`.
 */
export function computeSurgicalCaseFinancialSummary(params: {
  surgicalCase: SurgicalCase;
  materials: SurgicalMaterialItem[];
  operativeRecords: SurgicalOperativeRecord[];
  linkedAppointment?: Appointment | null;
  careProfile?: CareStructureProfile | null;
  capacityConfig?: ProductiveCapacityConfig | null;
  pricingCostItems: PricingCostItem[];
  budgets: Budget[];
  receivables: ReceivableTitle[];
  receipts: ReceiptRecord[];
  payables: PayableTitle[];
}): SurgicalCaseFinancialSummary {
  const sCase = params.surgicalCase;
  const antiDoubleCountingNotes: string[] = [];

  // 1. Materiais (planejado vs utilizado, separando terceiros pagos pelo paciente)
  const matSummary = summarizeSurgicalMaterials(params.materials);

  // 2. Custos extras do caso cirúrgico (separando terceiros e títulos já existentes em contas a pagar)
  let estimatedExtraOwnCostsCents = 0;
  let recordedExtraOwnCostsCents = 0;
  let linkedPayablesAlreadyAccountedCents = 0;
  let thirdPartyPatientPaidExtraCostsCents = 0;
  const payableMap = new Map(params.payables.map((p) => [p.id, p]));

  for (const extra of sCase.extraCosts) {
    const recorded = extra.recordedCents ?? extra.estimatedCents;
    if (extra.paidDirectlyByPatientToThirdParty) {
      thirdPartyPatientPaidExtraCostsCents += recorded;
      continue;
    }
    estimatedExtraOwnCostsCents += extra.estimatedCents;
    if (extra.linkedPayableId && payableMap.has(extra.linkedPayableId)) {
      const linkedPayable = payableMap.get(extra.linkedPayableId)!;
      linkedPayablesAlreadyAccountedCents += linkedPayable.amountCents;
      recordedExtraOwnCostsCents += linkedPayable.amountCents;
    } else {
      recordedExtraOwnCostsCents += recorded;
    }
  }

  if (linkedPayablesAlreadyAccountedCents > 0) {
    antiDoubleCountingNotes.push(
      'Custos extras vinculados a Contas a Pagar existentes são consolidados uma única vez pelo valor do título vinculado (sem dupla contagem).'
    );
  }
  if (
    matSummary.usedThirdPartyPatientPaidCents > 0 ||
    matSummary.plannedThirdPartyPatientPaidCents > 0 ||
    thirdPartyPatientPaidExtraCostsCents > 0
  ) {
    antiDoubleCountingNotes.push(
      'Valores pagos diretamente pelo paciente a hospitais/terceiros (ex.: OPME ou diária hospitalar) são exibidos separadamente e excluídos dos custos próprios.'
    );
  }

  // 3. Honorários registrados na equipe (quando informados)
  let estimatedTeamFeesCents = 0;
  let recordedTeamFeesCents = 0;
  for (const member of sCase.team) {
    if (member.estimatedFeeCents && member.estimatedFeeCents > 0) {
      estimatedTeamFeesCents += member.estimatedFeeCents;
    }
    if (member.recordedFeeCents && member.recordedFeeCents > 0) {
      recordedTeamFeesCents += member.recordedFeeCents;
    }
  }

  // 4. Duração planejada vs real + custo fixo por hora clínica do perfil de precificação
  const durations = compareSurgeryDurations({
    surgicalCase: sCase,
    linkedAppointment: params.linkedAppointment,
    operativeRecords: params.operativeRecords,
  });

  let hourlyFixedCostCents = 0;
  if (params.careProfile && params.capacityConfig) {
    const fixedPool = computeProfileAllocatedFixedCosts(
      params.careProfile,
      params.pricingCostItems
    );
    const cap = evaluateCapacityConfig(
      params.capacityConfig,
      fixedPool.totalAllocatedFixedMonthlyCents
    );
    if (cap.valid && cap.productiveHours > 0) {
      hourlyFixedCostCents = cap.hourlyFixedCostCents;
    }
  }

  const plannedAllocatedFixedCostCents = Math.round(
    (hourlyFixedCostCents * durations.plannedMinutes) / 60
  );
  const actualAllocatedFixedCostCents =
    durations.actualMinutes !== null
      ? Math.round((hourlyFixedCostCents * durations.actualMinutes) / 60)
      : null;

  // 5. Receitas vinculadas (orçamento / tratamento / recebíveis / recebimentos)
  const linkedBudget = sCase.linkedBudgetId
    ? params.budgets.find((b) => b.id === sCase.linkedBudgetId)
    : undefined;
  const budgetTotalCents = linkedBudget ? linkedBudget.netTotalCents : 0;

  const relatedReceivables = params.receivables.filter((r) => {
    if (r.status === 'cancelada') return false;
    if (sCase.linkedBudgetId && r.budgetId === sCase.linkedBudgetId) return true;
    if (sCase.treatmentPlanId && r.treatmentPlanId === sCase.treatmentPlanId) return true;
    if (sCase.linkedAppointmentId && r.appointmentId === sCase.linkedAppointmentId) return true;
    return false;
  });

  const contractedReceivablesCents = relatedReceivables.reduce((sum, r) => sum + r.netAmountCents, 0);
  const recognizedReceivablesCents = relatedReceivables
    .filter((r) => r.status !== 'cancelada')
    .reduce((sum, r) => sum + r.netAmountCents, 0);

  const receivableIds = new Set(relatedReceivables.map((r) => r.id));
  const receivedCents = params.receipts
    .filter((rec) => receivableIds.has(rec.receivableTitleId))
    .reduce((sum, rec) => sum + Math.max(0, rec.grossAmountCents - rec.reversedAmountCents), 0);

  const pendingReceivablesCents = Math.max(0, contractedReceivablesCents - receivedCents);

  // Define receita de referência transparente para a simulação/apuração
  let referenceGrossRevenueCents = 0;
  let referenceRevenueSource: SurgicalCaseFinancialSummary['referenceRevenueSource'] =
    'nao_vinculado';
  if (receivedCents > 0) {
    referenceGrossRevenueCents = receivedCents;
    referenceRevenueSource = 'recebido';
  } else if (contractedReceivablesCents > 0) {
    referenceGrossRevenueCents = contractedReceivablesCents;
    referenceRevenueSource = 'contratado';
  } else if (budgetTotalCents > 0) {
    referenceGrossRevenueCents = budgetTotalCents;
    referenceRevenueSource = 'orcado';
  }

  // 6. Consolidar custos variáveis e usar motor oficial evaluateMetricsForPrice
  const totalEstimatedVariableCostCents =
    matSummary.plannedOwnCostCents + estimatedExtraOwnCostsCents + estimatedTeamFeesCents;

  const effectiveMaterialsForActual =
    matSummary.usedCount > 0 ? matSummary.usedOwnCostCents : matSummary.plannedOwnCostCents;
  const effectiveTeamFeesForActual =
    recordedTeamFeesCents > 0 ? recordedTeamFeesCents : estimatedTeamFeesCents;
  const totalRecordedVariableCostCents =
    effectiveMaterialsForActual + recordedExtraOwnCostsCents + effectiveTeamFeesForActual;

  const hasActualData =
    matSummary.usedCount > 0 ||
    durations.actualMinutes !== null ||
    recordedTeamFeesCents > 0 ||
    sCase.extraCosts.some((c) => c.recordedCents !== undefined || Boolean(c.linkedPayableId));

  const deductionRules = params.careProfile
    ? buildDeductionRulesFromDefaults(params.careProfile.defaultDeductions)
    : [];

  const metrics = evaluateMetricsForPrice({
    grossRevenueCents: referenceGrossRevenueCents,
    deductionRules,
    directVariableCostCents: hasActualData
      ? totalRecordedVariableCostCents
      : totalEstimatedVariableCostCents,
    allocatedFixedCostCents:
      actualAllocatedFixedCostCents ?? plannedAllocatedFixedCostCents,
  });

  const basisLabel =
    referenceRevenueSource === 'nao_vinculado'
      ? 'Sem receita financeira vinculada (apenas controle de custos estimados/registrados)'
      : hasActualData
      ? 'Mista / Apurada (receita vinculada + custos/tempo efetivamente registrados)'
      : 'Estimada (planejamento cirúrgico + parâmetros de precificação)';

  return {
    budgetTotalCents,
    contractedReceivablesCents,
    recognizedReceivablesCents,
    receivedCents,
    pendingReceivablesCents,
    plannedMaterialsOwnCostCents: matSummary.plannedOwnCostCents,
    usedMaterialsOwnCostCents: matSummary.usedOwnCostCents,
    thirdPartyPatientPaidMaterialsCents:
      matSummary.usedThirdPartyPatientPaidCents + matSummary.plannedThirdPartyPatientPaidCents,
    estimatedExtraOwnCostsCents,
    recordedExtraOwnCostsCents,
    linkedPayablesAlreadyAccountedCents,
    thirdPartyPatientPaidExtraCostsCents,
    estimatedTeamFeesCents,
    recordedTeamFeesCents,
    hourlyFixedCostCents,
    plannedAllocatedFixedCostCents,
    actualAllocatedFixedCostCents,
    plannedDurationMinutes: durations.plannedMinutes,
    actualDurationMinutes: durations.actualMinutes,
    referenceGrossRevenueCents,
    referenceRevenueSource,
    totalEstimatedVariableCostCents,
    totalRecordedVariableCostCents,
    deductionsCents: metrics.totalDeductionsCents,
    contributionMarginCents: metrics.contributionMarginCents,
    contributionMarginBp: metrics.contributionMarginOnGrossBp,
    estimatedOperatingResultCents: metrics.operatingResultCents,
    estimatedOperatingMarginBp: metrics.operatingMarginOnGrossBp,
    basisLabel,
    antiDoubleCountingNotes,
  };
}

export interface ManagerialSurgicalIndicatorsReport {
  periodLabel: string;
  totalCasesInFilter: number;
  realizedCasesCount: number;
  postponedOrCancelledCount: number;
  postponementOrCancellationRateBp: number | null;
  averagePlannedDurationMinutes: number | null;
  averageActualDurationMinutes: number | null;
  realizedCasesWithOperativeRecordCount: number;
  totalUsedMaterialsOwnCostCents: MoneyCents;
  byLocation: Array<{
    locationType: SurgicalLocationType;
    locationLabel: string;
    totalCases: number;
    realizedCases: number;
  }>;
  byProcedure: Array<{
    procedureName: string;
    totalCases: number;
    realizedCases: number;
    usedMaterialsOwnCostCents: MoneyCents;
  }>;
  methodologyNote: string;
}

/**
 * Indicadores cirúrgicos gerenciais filtráveis (sem rankings clínicos entre profissionais).
 */
export function computeManagerialSurgicalIndicators(params: {
  cases: SurgicalCase[];
  operativeRecords: SurgicalOperativeRecord[];
  materials: SurgicalMaterialItem[];
  professionalId?: EntityId | 'all';
  locationType?: SurgicalLocationType | 'all';
  dateFrom?: string;
  dateTo?: string;
}): ManagerialSurgicalIndicatorsReport {
  const filtered = params.cases.filter((c) => {
    if (c.archived) return false;
    if (
      params.professionalId &&
      params.professionalId !== 'all' &&
      c.responsibleProfessionalId !== params.professionalId
    ) {
      return false;
    }
    if (
      params.locationType &&
      params.locationType !== 'all' &&
      c.locationType !== params.locationType
    ) {
      return false;
    }
    const refDate = c.plannedDate ?? c.createdAt.slice(0, 10);
    if (params.dateFrom && refDate < params.dateFrom) return false;
    if (params.dateTo && refDate > params.dateTo) return false;
    return true;
  });

  const filteredIds = new Set(filtered.map((c) => c.id));
  const realizedCases = filtered.filter((c) => isPostSurgeryStatus(c.status));
  const postponedOrCancelledCount = filtered.filter(
    (c) => c.status === 'adiada' || c.status === 'cancelada'
  ).length;

  const plannedDurations = filtered
    .map((c) => c.plannedDurationMinutes)
    .filter((d) => Number.isFinite(d) && d > 0);
  const averagePlannedDurationMinutes =
    plannedDurations.length > 0
      ? Math.round(plannedDurations.reduce((a, b) => a + b, 0) / plannedDurations.length)
      : null;

  const actualDurations: number[] = [];
  const realizedWithRecord = new Set<EntityId>();
  for (const rec of params.operativeRecords) {
    if (!filteredIds.has(rec.surgicalCaseId)) continue;
    if (rec.actualDurationMinutes > 0) {
      actualDurations.push(rec.actualDurationMinutes);
      realizedWithRecord.add(rec.surgicalCaseId);
    }
  }
  const averageActualDurationMinutes =
    actualDurations.length > 0
      ? Math.round(actualDurations.reduce((a, b) => a + b, 0) / actualDurations.length)
      : null;

  const materialsByCase = new Map<EntityId, SurgicalMaterialItem[]>();
  for (const m of params.materials) {
    if (!filteredIds.has(m.surgicalCaseId)) continue;
    const list = materialsByCase.get(m.surgicalCaseId) ?? [];
    list.push(m);
    materialsByCase.set(m.surgicalCaseId, list);
  }

  let totalUsedMaterialsOwnCostCents = 0;
  const locationMap = new Map<SurgicalLocationType, { total: number; realized: number }>();
  const procMap = new Map<
    string,
    { total: number; realized: number; usedMaterialsOwnCostCents: MoneyCents }
  >();

  for (const c of filtered) {
    const isRealized = isPostSurgeryStatus(c.status);
    const matSum = summarizeSurgicalMaterials(materialsByCase.get(c.id) ?? []);
    totalUsedMaterialsOwnCostCents += matSum.usedOwnCostCents;

    const locEntry = locationMap.get(c.locationType) ?? { total: 0, realized: 0 };
    locEntry.total += 1;
    if (isRealized) locEntry.realized += 1;
    locationMap.set(c.locationType, locEntry);

    const procKey = c.primaryProcedureNameSnapshot || 'Sem procedimento principal';
    const procEntry = procMap.get(procKey) ?? {
      total: 0,
      realized: 0,
      usedMaterialsOwnCostCents: 0,
    };
    procEntry.total += 1;
    if (isRealized) procEntry.realized += 1;
    procEntry.usedMaterialsOwnCostCents += matSum.usedOwnCostCents;
    procMap.set(procKey, procEntry);
  }

  const periodLabel =
    params.dateFrom || params.dateTo
      ? `${params.dateFrom ?? 'início'} até ${params.dateTo ?? 'hoje'}`
      : 'Todos os registros disponíveis';

  return {
    periodLabel,
    totalCasesInFilter: filtered.length,
    realizedCasesCount: realizedCases.length,
    postponedOrCancelledCount,
    postponementOrCancellationRateBp:
      filtered.length > 0
        ? Math.round((postponedOrCancelledCount * 10000) / filtered.length)
        : null,
    averagePlannedDurationMinutes,
    averageActualDurationMinutes,
    realizedCasesWithOperativeRecordCount: realizedWithRecord.size,
    totalUsedMaterialsOwnCostCents,
    byLocation: Array.from(locationMap.entries())
      .map(([locationType, info]) => ({
        locationType,
        locationLabel: SURGICAL_LOCATION_TYPE_LABELS[locationType],
        totalCases: info.total,
        realizedCases: info.realized,
      }))
      .sort((a, b) => b.totalCases - a.totalCases),
    byProcedure: Array.from(procMap.entries())
      .map(([procedureName, info]) => ({
        procedureName,
        totalCases: info.total,
        realizedCases: info.realized,
        usedMaterialsOwnCostCents: info.usedMaterialsOwnCostCents,
      }))
      .sort((a, b) => b.totalCases - a.totalCases),
    methodologyNote:
      'Indicadores operacionais e gerenciais calculados diretamente dos casos cirúrgicos cadastrados no período. Não classifica nem ranqueia profissionais por desempenho clínico.',
  };
}
