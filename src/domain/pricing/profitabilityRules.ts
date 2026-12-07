import { isValidCivilDate } from '@/src/lib/date';
import {
  BasisPoints,
  Budget,
  CareStructureProfile,
  CommissionEntry,
  EntityId,
  InventoryMovement,
  MoneyCents,
  Patient,
  PatientInsurance,
  PricingCalculationSnapshot,
  PricingCostItem,
  PricingModuleSettings,
  ProcedureCatalogItem,
  ProcedureTechnicalSheet,
  ProductiveCapacityConfig,
  Professional,
  ReceiptRecord,
  ReceivableTitle,
  ServiceLocation,
} from '@/src/types/models';
import { isOwnStockOwnership } from '@/src/domain/inventory/stockLedgerRules';
import { resolveProfileOwnRevenue } from './careStructureRules';
import { evaluateCapacityConfig } from './capacityRules';
import { computeProfileAllocatedFixedCosts } from './costManagementRules';
import { buildDeductionRulesFromDefaults, calculateProcedurePricing, evaluateMetricsForPrice } from './pricingEngine';
import { summarizeTechnicalSheetCosts } from './technicalSheetRules';

// ============================================================================
// PONTO DE EQUILÍBRIO E CAPACIDADE NECESSÁRIA (Testes 6 e 9)
// ============================================================================

export interface BreakEvenMixItemInput {
  procedureId: EntityId;
  procedureName: string;
  /** Peso relativo no mix de receitas (ou receita estimada/real do procedimento). */
  revenueWeightCents: MoneyCents;
  unitPriceCents: MoneyCents;
  durationMinutes: number;
  contributionMarginOnGrossBp: BasisPoints;
}

export interface BreakEvenAnalysisResult {
  reachable: boolean;
  reason?: string;
  monthlyFixedCostCents: MoneyCents;
  weightedContributionMarginBp: BasisPoints;
  breakEvenRevenueCents: MoneyCents;
  targetRevenueForDesiredProfitCents: MoneyCents;
  desiredProfitCents: MoneyCents;
  availableCapacityHours: number;
  estimatedRequiredHours: number;
  requiredOccupancyBp: BasisPoints;
  exceedsAvailableCapacity: boolean;
  capacityWarning?: string;
  estimatedProcedureMixBreakdown: Array<{
    procedureId: EntityId;
    procedureName: string;
    mixShareBp: BasisPoints;
    breakEvenRevenueShareCents: MoneyCents;
    estimatedUnitsNeeded: number;
    estimatedHoursNeeded: number;
  }>;
  methodologyNote: string;
}

/**
 * Calcula ponto de equilíbrio em receita para um único valor de margem de contribuição
 * representativa usando divisão exata em BigInt arredondada para cima ao centavo (Teste 6).
 */
export function calculateSimpleBreakEvenRevenue(params: {
  monthlyFixedCostCents: MoneyCents;
  contributionMarginBp: BasisPoints;
}): { reachable: boolean; breakEvenRevenueCents: MoneyCents; reason?: string } {
  const fixed = Math.max(0, Math.round(params.monthlyFixedCostCents));
  const cmBp = Math.round(params.contributionMarginBp);

  if (cmBp <= 0) {
    return {
      reachable: false,
      breakEvenRevenueCents: 0,
      reason:
        'Ponto de equilíbrio não alcançável sob as hipóteses utilizadas: a margem de contribuição é igual ou inferior a zero.',
    };
  }

  if (fixed === 0) {
    return { reachable: true, breakEvenRevenueCents: 0 };
  }

  const num = BigInt(fixed) * 10000n;
  const den = BigInt(cmBp);
  const ceilVal = (num + den - 1n) / den;
  return {
    reachable: true,
    breakEvenRevenueCents: Number(ceilVal),
  };
}

/**
 * Calcula ponto de equilíbrio multi-procedimento usando margem de contribuição PONDERADA
 * pelo mix de receitas (NUNCA média aritmética simples) e avalia capacidade necessária.
 */
export function calculateWeightedBreakEven(params: {
  monthlyFixedCostCents: MoneyCents;
  availableNetHours: number;
  mixItems: BreakEvenMixItemInput[];
  desiredMonthlyProfitCents?: MoneyCents;
}): BreakEvenAnalysisResult {
  const fixed = Math.max(0, Math.round(params.monthlyFixedCostCents));
  const desiredProfit = Math.max(0, Math.round(params.desiredMonthlyProfitCents ?? 0));
  const validItems = params.mixItems.filter(
    (item) => item.revenueWeightCents > 0 && item.unitPriceCents > 0
  );

  if (validItems.length === 0) {
    return {
      reachable: false,
      reason:
        'Cadastre ou selecione ao menos um procedimento com receita e ficha técnica válida para compor o mix de ponto de equilíbrio.',
      monthlyFixedCostCents: fixed,
      weightedContributionMarginBp: 0,
      breakEvenRevenueCents: 0,
      targetRevenueForDesiredProfitCents: 0,
      desiredProfitCents: desiredProfit,
      availableCapacityHours: params.availableNetHours,
      estimatedRequiredHours: 0,
      requiredOccupancyBp: 0,
      exceedsAvailableCapacity: false,
      estimatedProcedureMixBreakdown: [],
      methodologyNote: 'Mix de receitas vazio.',
    };
  }

  const totalWeight = validItems.reduce((s, i) => s + i.revenueWeightCents, 0);
  // Weighted CM% = sum(weight_i * cmBp_i) / sum(weight_i)
  const weightedNumerator = validItems.reduce(
    (s, i) => s + BigInt(Math.round(i.revenueWeightCents)) * BigInt(Math.round(i.contributionMarginOnGrossBp)),
    0n
  );
  const weightedContributionMarginBp = Number(
    weightedNumerator >= 0n
      ? (weightedNumerator + BigInt(totalWeight) / 2n) / BigInt(totalWeight)
      : -((-weightedNumerator + BigInt(totalWeight) / 2n) / BigInt(totalWeight))
  );

  const simple = calculateSimpleBreakEvenRevenue({
    monthlyFixedCostCents: fixed,
    contributionMarginBp: weightedContributionMarginBp,
  });

  if (!simple.reachable) {
    return {
      reachable: false,
      reason: simple.reason,
      monthlyFixedCostCents: fixed,
      weightedContributionMarginBp,
      breakEvenRevenueCents: 0,
      targetRevenueForDesiredProfitCents: 0,
      desiredProfitCents: desiredProfit,
      availableCapacityHours: params.availableNetHours,
      estimatedRequiredHours: 0,
      requiredOccupancyBp: 0,
      exceedsAvailableCapacity: false,
      estimatedProcedureMixBreakdown: [],
      methodologyNote:
        'Margem de contribuição ponderada pelo mix de receitas é menor ou igual a zero.',
    };
  }

  const targetSimple = calculateSimpleBreakEvenRevenue({
    monthlyFixedCostCents: fixed + desiredProfit,
    contributionMarginBp: weightedContributionMarginBp,
  });

  let estimatedRequiredHours = 0;
  const estimatedProcedureMixBreakdown = validItems.map((item) => {
    const shareRatio = item.revenueWeightCents / totalWeight;
    const mixShareBp = Math.round(shareRatio * 10000);
    const breakEvenRevenueShareCents = Math.round(simple.breakEvenRevenueCents * shareRatio);
    const estimatedUnitsNeeded =
      item.unitPriceCents > 0
        ? Math.ceil(breakEvenRevenueShareCents / item.unitPriceCents)
        : 0;
    const estimatedHoursNeeded =
      Math.round(((estimatedUnitsNeeded * item.durationMinutes) / 60) * 100) / 100;
    estimatedRequiredHours += estimatedHoursNeeded;

    return {
      procedureId: item.procedureId,
      procedureName: item.procedureName,
      mixShareBp,
      breakEvenRevenueShareCents,
      estimatedUnitsNeeded,
      estimatedHoursNeeded,
    };
  });

  estimatedRequiredHours = Math.round(estimatedRequiredHours * 100) / 100;
  const available = Math.max(0, params.availableNetHours);
  const requiredOccupancyBp =
    available > 0 ? Math.round((estimatedRequiredHours / available) * 10000) : 0;
  const exceedsAvailableCapacity = available > 0 ? estimatedRequiredHours > available : estimatedRequiredHours > 0;

  const capacityWarning = exceedsAvailableCapacity
    ? `Cenário economicamente inviável na estrutura atual: o ponto de equilíbrio exige ${estimatedRequiredHours.toFixed(1)}h produtivas, superando a capacidade líquida disponível de ${available.toFixed(1)}h (${(requiredOccupancyBp / 100).toFixed(1)}% de ocupação necessária).`
    : undefined;

  return {
    reachable: true,
    monthlyFixedCostCents: fixed,
    weightedContributionMarginBp,
    breakEvenRevenueCents: simple.breakEvenRevenueCents,
    targetRevenueForDesiredProfitCents: targetSimple.breakEvenRevenueCents,
    desiredProfitCents: desiredProfit,
    availableCapacityHours: available,
    estimatedRequiredHours,
    requiredOccupancyBp,
    exceedsAvailableCapacity,
    capacityWarning,
    estimatedProcedureMixBreakdown,
    methodologyNote:
      'Margem de contribuição ponderada pela participação de cada procedimento na receita do mix informado (não utiliza média aritmética simples). Quantidades são estimativas dependentes da manutenção do mix.',
  };
}

// ============================================================================
// RENTABILIDADE POR PROCEDIMENTO, LOCAL E PROFISSIONAL (Incremento 010-G)
// ============================================================================

export interface ProcedureProfitabilityRow {
  procedureId: EntityId;
  procedureCode: string;
  procedureName: string;
  specialty: string;
  profileId?: EntityId;
  profileName: string;
  quotedTotalCents: MoneyCents;
  contractedTotalCents: MoneyCents;
  recognizedRevenueCents: MoneyCents;
  realizedReceiptsCents: MoneyCents;
  estimatedUnitCostCents: MoneyCents;
  estimatedTotalCostCents: MoneyCents;
  recordedDirectCostCents: MoneyCents;
  /** Custo real confirmado de materiais próprios consumidos no período (Estoque). */
  confirmedMaterialCostCents: MoneyCents;
  /** Comissões efetivamente registradas/apuradas no período. */
  confirmedCommissionCostCents: MoneyCents;
  /** Diferença entre custo direto confirmado e custo estimado (null quando não há custo real confirmado). */
  costVarianceVsEstimatedCents: MoneyCents | null;
  /** Garante semanticamente que custos estimados de ficha técnica nunca são apresentados como despesas confirmadas. */
  estimatedCostIsConfirmedExpense: false;
  estimatedContributionMarginCents: MoneyCents;
  estimatedContributionMarginBp: BasisPoints;
  estimatedOperatingResultCents: MoneyCents;
  estimatedOperatingMarginBp: BasisPoints;
  hasActualCostData: boolean;
  dataBasisLabel:
    | 'Estimada (ficha técnica)'
    | 'Mista (receita apurada + custo estimado)'
    | 'Comparativa (estimado × custo direto confirmado)';
  lowMarginAlert: boolean;
}

export type ProfitabilityPayerType = 'particular' | 'convenio' | 'responsavel_financeiro';

export interface ProfessionalProfitabilityRow {
  professionalId: EntityId;
  professionalName: string;
  contractedCents: MoneyCents;
  recognizedRevenueCents: MoneyCents;
  realizedReceiptsCents: MoneyCents;
  /** Remuneração/comissão do profissional (mantida separada do lucro do negócio). */
  professionalRemunerationCents: MoneyCents;
  confirmedMaterialCostCents: MoneyCents;
  estimatedCostCents: MoneyCents;
  /** Resultado gerencial da clínica após remuneração profissional e custos diretos confirmados. */
  clinicNetAfterRemunerationAndConfirmedCostsCents: MoneyCents;
}

export interface LocationProfitabilityRow {
  locationKey: string;
  locationName: string;
  modelType: CareStructureProfile['modelType'];
  isPartnerOrThirdPartyVenue: boolean;
  /** Faturamento bruto cobrado pelo estabelecimento (clínica parceira / hospital / clínica própria). */
  establishmentGrossRevenueCents: MoneyCents;
  /** Receita própria / honorário líquido atribuível ao perfil profissional ou clínica. */
  ownRevenueOrHonorariumCents: MoneyCents;
  /** Parcela retida pela clínica parceira / hospital (separada da remuneração profissional). */
  partnerRetainedRevenueCents: MoneyCents;
  recognizedRevenueCents: MoneyCents;
  realizedReceiptsCents: MoneyCents;
  confirmedMaterialCostCents: MoneyCents;
  estimatedMonthlyResultCents: MoneyCents;
}

export interface PayerProfitabilityRow {
  payerType: ProfitabilityPayerType;
  payerLabel: string;
  titlesCount: number;
  recognizedRevenueCents: MoneyCents;
  realizedReceiptsCents: MoneyCents;
  outstandingCents: MoneyCents;
  refundedOrReversedCents: MoneyCents;
  confirmedDirectCostCents: MoneyCents;
  estimatedCostCents: MoneyCents;
}

export interface ProfileProfitabilityComparisonRow {
  profileId: EntityId;
  profileName: string;
  locationName: string;
  modelType: CareStructureProfile['modelType'];
  professionalName?: string;
  isOwnRevenueModel: boolean;
  monthlyFixedCostCents: MoneyCents;
  productiveHours: number;
  hourlyFixedCostCents: MoneyCents;
  capacityValid: boolean;
  /** Receita bruta da clínica/estabelecimento no período (ou simulada). */
  organizationGrossRevenueCents: MoneyCents;
  /** Receita econômica própria do perfil (ex.: honorário contratado quando não é dono da receita bruta). */
  profileOwnRevenueCents: MoneyCents;
  estimatedContributionMarginBp: BasisPoints;
  breakEvenRevenueCents: MoneyCents;
  breakEvenReachable: boolean;
  estimatedMonthlyResultCents: MoneyCents;
}

export interface PricingDashboardOverview {
  periodStart: string;
  periodEnd: string;
  selectedProfileId: EntityId | 'all';
  monthlyFixedCostCents: MoneyCents;
  estimatedProductiveHours: number;
  clinicalHourCostCents: MoneyCents;
  averageContributionMarginBp: BasisPoints;
  breakEvenRevenueCents: MoneyCents;
  breakEvenReachable: boolean;
  recognizedRevenueInPeriodCents: MoneyCents;
  realizedReceiptsInPeriodCents: MoneyCents;
  confirmedMaterialCostInPeriodCents: MoneyCents;
  estimatedOperatingResultCents: MoneyCents;
  lowMarginProceduresCount: number;
  procedureRows: ProcedureProfitabilityRow[];
  profileComparisons: ProfileProfitabilityComparisonRow[];
  byProfessional: ProfessionalProfitabilityRow[];
  byLocation: LocationProfitabilityRow[];
  byPayer: PayerProfitabilityRow[];
  methodologyDisclaimers: string[];
}

export function computePricingProfitabilityOverview(params: {
  profiles: CareStructureProfile[];
  costItems: PricingCostItem[];
  capacityConfigs: ProductiveCapacityConfig[];
  technicalSheets: ProcedureTechnicalSheet[];
  snapshots: PricingCalculationSnapshot[];
  procedures: ProcedureCatalogItem[];
  professionals: Professional[];
  budgets: Budget[];
  receivableTitles: ReceivableTitle[];
  receiptRecords: ReceiptRecord[];
  commissionEntries: CommissionEntry[];
  /** Movimentações confirmadas de estoque para comparação custo estimado × custo real (opcional). */
  inventoryMovements?: InventoryMovement[];
  /** Pacientes e vínculos de convênio para classificação de rentabilidade por pagador (opcional). */
  patients?: Patient[];
  patientInsurances?: PatientInsurance[];
  serviceLocations?: ServiceLocation[];
  settings?: PricingModuleSettings;
  periodStart: string;
  periodEnd: string;
  profileFilterId?: EntityId | 'all';
  professionalFilterId?: EntityId | 'all';
  specialtyFilter?: string | 'all';
  payerFilter?: ProfitabilityPayerType | 'all';
}): PricingDashboardOverview {
  const {
    profiles,
    costItems,
    capacityConfigs,
    technicalSheets,
    snapshots,
    procedures,
    professionals,
    budgets,
    receivableTitles,
    receiptRecords,
    commissionEntries,
    inventoryMovements = [],
    patientInsurances = [],
    settings,
    periodStart,
    periodEnd,
    profileFilterId = 'all',
    professionalFilterId = 'all',
    specialtyFilter = 'all',
    payerFilter = 'all',
  } = params;

  const lowMarginThresholdBp = settings?.lowMarginAlertThresholdBp ?? 1000;
  const activeProfiles = profiles.filter((p) => p.active);
  const profMap = new Map(professionals.map((p) => [p.id, p]));
  const capacityByProfile = new Map(capacityConfigs.map((c) => [c.profileId, c]));

  const relevantProfiles =
    profileFilterId === 'all'
      ? activeProfiles
      : activeProfiles.filter((p) => p.id === profileFilterId);

  const filteredProfiles =
    professionalFilterId === 'all'
      ? relevantProfiles
      : relevantProfiles.filter(
          (p) => !p.professionalId || p.professionalId === professionalFilterId
        );

  // Filter period budgets and receivables safely using civil dates
  const inPeriod = (dateStr?: string) =>
    Boolean(dateStr && isValidCivilDate(dateStr) && dateStr >= periodStart && dateStr <= periodEnd);

  const periodBudgets = budgets.filter(
    (b) =>
      b.status !== 'cancelado' &&
      inPeriod(b.issueDate) &&
      (professionalFilterId === 'all' || b.professionalId === professionalFilterId)
  );

  const activeInsurancePatientIds = new Set(
    patientInsurances.filter((pi) => pi.status === 'ativo').map((pi) => pi.patientId)
  );

  const resolveReceivablePayerType = (r: ReceivableTitle): ProfitabilityPayerType => {
    if (
      r.origin === 'convenio_guia' ||
      r.origin === 'convenio_lote' ||
      r.origin === 'convenio_coparticipacao' ||
      (r.patientId &&
        activeInsurancePatientIds.has(r.patientId) &&
        r.description.toLowerCase().includes('convênio'))
    ) {
      return 'convenio';
    }
    if (r.financialResponsibleName && r.financialResponsibleName.trim().length > 0) {
      return 'responsavel_financeiro';
    }
    return 'particular';
  };

  const periodReceivables = receivableTitles.filter(
    (r) =>
      r.status !== 'cancelada' &&
      inPeriod(r.competenceDate) &&
      (professionalFilterId === 'all' || r.professionalId === professionalFilterId) &&
      (payerFilter === 'all' || resolveReceivablePayerType(r) === payerFilter)
  );

  const periodReceipts = receiptRecords.filter((rec) => inPeriod(rec.receivedAt));
  const receiptsByReceivableId = new Map<EntityId, MoneyCents>();
  const reversedReceiptsByReceivableId = new Map<EntityId, MoneyCents>();
  for (const r of periodReceipts) {
    const effectiveReceived = Math.max(0, r.grossAmountCents - r.reversedAmountCents);
    receiptsByReceivableId.set(
      r.receivableTitleId,
      (receiptsByReceivableId.get(r.receivableTitleId) ?? 0) + effectiveReceived
    );
    if (r.reversedAmountCents > 0) {
      reversedReceiptsByReceivableId.set(
        r.receivableTitleId,
        (reversedReceiptsByReceivableId.get(r.receivableTitleId) ?? 0) + r.reversedAmountCents
      );
    }
  }

  const periodCommissionsByProcedure = new Map<EntityId, MoneyCents>();
  const periodCommissionsByProfessional = new Map<EntityId, MoneyCents>();
  for (const ce of commissionEntries) {
    if (ce.status === 'reversed') continue;
    if (!inPeriod(ce.referenceDate)) continue;
    if (professionalFilterId !== 'all' && ce.professionalId !== professionalFilterId) continue;
    periodCommissionsByProfessional.set(
      ce.professionalId,
      (periodCommissionsByProfessional.get(ce.professionalId) ?? 0) + ce.commissionAmountCents
    );
    if (ce.procedureId) {
      periodCommissionsByProcedure.set(
        ce.procedureId,
        (periodCommissionsByProcedure.get(ce.procedureId) ?? 0) + ce.commissionAmountCents
      );
    }
  }

  // Confirmed own-stock material consumption in period (excluding reversed & third-party/partner stock)
  const reversedMovementIds = new Set(
    inventoryMovements.filter((m) => m.reversedMovementId).map((m) => m.reversedMovementId!)
  );
  const periodMaterialCostByProcedure = new Map<EntityId, MoneyCents>();
  const periodMaterialCostByProfessional = new Map<EntityId, MoneyCents>();
  let confirmedMaterialCostInPeriodCents = 0;

  for (const m of inventoryMovements) {
    if (m.movementType !== 'saida_consumo') continue;
    if (m.isReversed || reversedMovementIds.has(m.id)) continue;
    if (!isOwnStockOwnership(m.ownership)) continue;
    if (!inPeriod(m.movementDate)) continue;
    if (
      professionalFilterId !== 'all' &&
      m.responsibleProfessionalId &&
      m.responsibleProfessionalId !== professionalFilterId
    ) {
      continue;
    }
    const cost = Math.max(0, m.totalCostCentsSnapshot);
    confirmedMaterialCostInPeriodCents += cost;
    if (m.procedureId) {
      periodMaterialCostByProcedure.set(
        m.procedureId,
        (periodMaterialCostByProcedure.get(m.procedureId) ?? 0) + cost
      );
    }
    if (m.responsibleProfessionalId) {
      periodMaterialCostByProfessional.set(
        m.responsibleProfessionalId,
        (periodMaterialCostByProfessional.get(m.responsibleProfessionalId) ?? 0) + cost
      );
    }
  }

  // Build procedure-level profitability
  const primaryProfile = filteredProfiles[0] ?? activeProfiles[0];
  const procedureRows: ProcedureProfitabilityRow[] = [];

  for (const proc of procedures.filter((p) => p.active)) {
    if (specialtyFilter !== 'all' && proc.specialty !== specialtyFilter) continue;

    // Pick technical sheet matching selected profile (or first current sheet)
    const sheet =
      technicalSheets.find(
        (s) =>
          s.active &&
          s.isCurrentVersion &&
          s.procedureId === proc.id &&
          (primaryProfile ? s.profileId === primaryProfile.id : true)
      ) ??
      technicalSheets.find((s) => s.active && s.isCurrentVersion && s.procedureId === proc.id);

    const sheetProfile =
      (sheet ? activeProfiles.find((p) => p.id === sheet.profileId) : undefined) ?? primaryProfile;

    const latestApprovedSnapshot = snapshots
      .filter(
        (sn) =>
          sn.procedureId === proc.id &&
          sn.status === 'aprovada' &&
          (!sheetProfile || sn.profileId === sheetProfile.id)
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

    // Financial aggregates from budgets & receivables for this procedure
    let quotedTotalCents = 0;
    let contractedTotalCents = 0;
    let contractedUnits = 0;

    for (const b of periodBudgets) {
      for (const item of b.items) {
        if (item.procedureId === proc.id) {
          quotedTotalCents += item.totalCents;
          if (b.status === 'aceito') {
            contractedTotalCents += item.totalCents;
            contractedUnits += Math.max(1, item.quantity);
          }
        }
      }
    }

    let recognizedRevenueCents = 0;
    let realizedReceiptsCents = 0;
    let recognizedUnits = 0;

    for (const r of periodReceivables) {
      if (r.procedureId === proc.id) {
        recognizedRevenueCents += r.netAmountCents;
        realizedReceiptsCents += receiptsByReceivableId.get(r.id) ?? 0;
        recognizedUnits += 1;
      }
    }

    // Estimate unit pricing metrics for this procedure under its profile
    let estimatedUnitCostCents = 0;
    let estimatedUnitVarCostCents = 0;
    let estimatedUnitFixedAllocCents = 0;
    let estimatedUnitPriceRefCents =
      latestApprovedSnapshot?.approvedPriceCents ??
      proc.financialPrep?.referenceFeeCents ??
      0;

    const deductionRules = sheetProfile
      ? buildDeductionRulesFromDefaults(sheetProfile.defaultDeductions)
      : [];

    if (sheet && sheetProfile) {
      const fixedPool = computeProfileAllocatedFixedCosts(sheetProfile, costItems);
      const capEval = evaluateCapacityConfig(
        capacityByProfile.get(sheetProfile.id),
        fixedPool.totalAllocatedFixedMonthlyCents
      );
      const sheetSummary = summarizeTechnicalSheetCosts(sheet, sheetProfile);
      const pricingRes = calculateProcedurePricing({
        hourlyFixedCostCents: capEval.valid ? capEval.hourlyFixedCostCents : 0,
        durationMinutes: sheet.estimatedDurationMinutes,
        directVariableCostCents: sheetSummary.profileDirectVariableCostCents,
        directStructureRentalCents: sheetSummary.directStructureRentalCents,
        additionalProfessionalRemunerationCents:
          sheetSummary.additionalProfessionalRemunerationCents,
        remunerationAlreadyInFixedPool: fixedPool.professionalFixedRemunerationMonthlyCents > 0,
        thirdPartyPatientCostCents: sheetSummary.paidDirectlyByPatientToThirdPartyCents,
        deductionRules,
        targetMarginBp: sheetProfile.defaultDeductions.targetMarginBp,
        capacityValid: capEval.valid,
      });
      if (pricingRes.ok && pricingRes.memory) {
        estimatedUnitCostCents = pricingRes.memory.totalEstimatedCostCents;
        estimatedUnitVarCostCents = pricingRes.memory.directVariableCostCents;
        estimatedUnitFixedAllocCents =
          pricingRes.memory.allocatedFixedCostCents +
          pricingRes.memory.directStructureRentalCents +
          pricingRes.memory.additionalRemunerationCents;
        if (estimatedUnitPriceRefCents === 0) {
          estimatedUnitPriceRefCents = pricingRes.memory.targetPriceCents;
        }
      }
    }

    const unitsForCalc = Math.max(1, recognizedUnits || contractedUnits);
    const effectiveRevenueForMargin =
      recognizedRevenueCents > 0
        ? recognizedRevenueCents
        : contractedTotalCents > 0
          ? contractedTotalCents
          : estimatedUnitPriceRefCents;

    const metrics = evaluateMetricsForPrice({
      grossRevenueCents: effectiveRevenueForMargin,
      deductionRules,
      directVariableCostCents: estimatedUnitVarCostCents * unitsForCalc,
      allocatedFixedCostCents: estimatedUnitFixedAllocCents * unitsForCalc,
    });

    const confirmedCommissionCostCents = periodCommissionsByProcedure.get(proc.id) ?? 0;
    const confirmedMaterialCostCents = periodMaterialCostByProcedure.get(proc.id) ?? 0;
    const recordedDirectCostCents = confirmedCommissionCostCents + confirmedMaterialCostCents;
    const hasActualRevenue = recognizedRevenueCents > 0 || realizedReceiptsCents > 0;
    const hasActualCostData = recordedDirectCostCents > 0;
    const estimatedTotalCostCents = estimatedUnitCostCents * unitsForCalc;
    const costVarianceVsEstimatedCents = hasActualCostData
      ? recordedDirectCostCents - estimatedTotalCostCents
      : null;

    if (!sheet && !hasActualRevenue && quotedTotalCents === 0 && !hasActualCostData) {
      continue;
    }

    procedureRows.push({
      procedureId: proc.id,
      procedureCode: proc.code ?? '',
      procedureName: proc.name,
      specialty: proc.specialty,
      profileId: sheetProfile?.id,
      profileName: sheetProfile?.name ?? 'Sem estrutura vinculada',
      quotedTotalCents,
      contractedTotalCents,
      recognizedRevenueCents,
      realizedReceiptsCents,
      estimatedUnitCostCents,
      estimatedTotalCostCents,
      recordedDirectCostCents,
      confirmedMaterialCostCents,
      confirmedCommissionCostCents,
      costVarianceVsEstimatedCents,
      estimatedCostIsConfirmedExpense: false,
      estimatedContributionMarginCents: metrics.contributionMarginCents,
      estimatedContributionMarginBp: metrics.contributionMarginOnGrossBp,
      estimatedOperatingResultCents: metrics.operatingResultCents,
      estimatedOperatingMarginBp: metrics.operatingMarginOnGrossBp,
      hasActualCostData,
      dataBasisLabel: hasActualCostData
        ? 'Comparativa (estimado × custo direto confirmado)'
        : hasActualRevenue
          ? 'Mista (receita apurada + custo estimado)'
          : 'Estimada (ficha técnica)',
      lowMarginAlert:
        effectiveRevenueForMargin > 0 &&
        metrics.operatingMarginOnGrossBp < lowMarginThresholdBp,
    });
  }

  // Profile-level comparisons (explicitly differentiating organization gross vs professional own revenue)
  const totalRecognizedPeriodRevenue = periodReceivables.reduce(
    (s, r) => s + r.netAmountCents,
    0
  );
  const totalRealizedPeriodReceipts = periodReceipts.reduce(
    (s, r) => s + Math.max(0, r.grossAmountCents - r.reversedAmountCents),
    0
  );

  const profileComparisons: ProfileProfitabilityComparisonRow[] = filteredProfiles.map((profile) => {
    const fixedPool = computeProfileAllocatedFixedCosts(profile, costItems);
    const capConfig = capacityByProfile.get(profile.id);
    const capEval = evaluateCapacityConfig(capConfig, fixedPool.totalAllocatedFixedMonthlyCents);
    const profName = profile.professionalId
      ? profMap.get(profile.professionalId)?.name
      : undefined;

    // Build mix from sheets linked to this profile
    const profileSheets = technicalSheets.filter(
      (s) => s.active && s.isCurrentVersion && s.profileId === profile.id
    );
    const deductionRules = buildDeductionRulesFromDefaults(profile.defaultDeductions);

    const mixItems: BreakEvenMixItemInput[] = profileSheets
      .map((sheet) => {
        const proc = procedures.find((p) => p.id === sheet.procedureId);
        const sheetSum = summarizeTechnicalSheetCosts(sheet, profile);
        const snap = snapshots.find(
          (sn) =>
            sn.procedureId === sheet.procedureId &&
            sn.profileId === profile.id &&
            sn.status === 'aprovada'
        );
        const pricing = calculateProcedurePricing({
          hourlyFixedCostCents: capEval.valid ? capEval.hourlyFixedCostCents : 0,
          durationMinutes: sheet.estimatedDurationMinutes,
          directVariableCostCents: sheetSum.profileDirectVariableCostCents,
          directStructureRentalCents: sheetSum.directStructureRentalCents,
          additionalProfessionalRemunerationCents:
            sheetSum.additionalProfessionalRemunerationCents,
          remunerationAlreadyInFixedPool: fixedPool.professionalFixedRemunerationMonthlyCents > 0,
          deductionRules,
          targetMarginBp: profile.defaultDeductions.targetMarginBp,
          capacityValid: capEval.valid,
        });
        const unitPrice =
          snap?.approvedPriceCents ??
          pricing.memory?.targetPriceCents ??
          proc?.financialPrep?.referenceFeeCents ??
          0;
        const unitMetrics = evaluateMetricsForPrice({
          grossRevenueCents: unitPrice,
          deductionRules,
          directVariableCostCents: sheetSum.profileDirectVariableCostCents,
          allocatedFixedCostCents: pricing.memory?.allocatedFixedCostCents ?? 0,
        });

        return {
          procedureId: sheet.procedureId,
          procedureName: proc?.name ?? 'Procedimento',
          revenueWeightCents: Math.max(10000, unitPrice),
          unitPriceCents: unitPrice,
          durationMinutes: sheet.estimatedDurationMinutes,
          contributionMarginOnGrossBp: unitMetrics.contributionMarginOnGrossBp,
        };
      })
      .filter((m) => m.unitPriceCents > 0);

    const be = calculateWeightedBreakEven({
      monthlyFixedCostCents: fixedPool.totalAllocatedFixedMonthlyCents,
      availableNetHours: capEval.netAvailableHours,
      mixItems,
    });

    // Separate organization gross vs profile own revenue (Test 14!)
    const profileGrossRef =
      profile.clinicId
        ? totalRecognizedPeriodRevenue
        : mixItems.reduce((s, m) => s + m.unitPriceCents * 4, 0);

    const revResolution = resolveProfileOwnRevenue(profile, profileGrossRef);
    const estResult =
      be.weightedContributionMarginBp > 0
        ? Math.round((revResolution.profileOwnRevenueCents * be.weightedContributionMarginBp) / 10000) -
          fixedPool.totalAllocatedFixedMonthlyCents
        : -fixedPool.totalAllocatedFixedMonthlyCents;

    return {
      profileId: profile.id,
      profileName: profile.name,
      locationName: profile.locationName,
      modelType: profile.modelType,
      professionalName: profName,
      isOwnRevenueModel: revResolution.isOwnRevenueModel,
      monthlyFixedCostCents: fixedPool.totalAllocatedFixedMonthlyCents,
      productiveHours: capEval.productiveHours,
      hourlyFixedCostCents: capEval.hourlyFixedCostCents,
      capacityValid: capEval.valid,
      organizationGrossRevenueCents: revResolution.grossChargedToPatientCents,
      profileOwnRevenueCents: revResolution.profileOwnRevenueCents,
      estimatedContributionMarginBp: be.weightedContributionMarginBp,
      breakEvenRevenueCents: be.breakEvenRevenueCents,
      breakEvenReachable: be.reachable,
      estimatedMonthlyResultCents: estResult,
    };
  });

  // Aggregate KPIs for Dashboard
  const totalFixedMonthly = profileComparisons.reduce((s, p) => s + p.monthlyFixedCostCents, 0);
  const totalProductiveHours =
    Math.round(profileComparisons.reduce((s, p) => s + p.productiveHours, 0) * 100) / 100;
  const clinicalHourCostCents =
    totalProductiveHours > 0 ? Math.round(totalFixedMonthly / totalProductiveHours) : 0;

  const totalMixRev = procedureRows.reduce(
    (s, r) => s + (r.recognizedRevenueCents > 0 ? r.recognizedRevenueCents : r.estimatedTotalCostCents),
    0
  );
  const weightedCmBp =
    totalMixRev > 0
      ? Math.round(
          procedureRows.reduce(
            (s, r) =>
              s +
              r.estimatedContributionMarginBp *
                (r.recognizedRevenueCents > 0 ? r.recognizedRevenueCents : r.estimatedTotalCostCents),
            0
          ) / totalMixRev
        )
      : profileComparisons[0]?.estimatedContributionMarginBp ?? 0;

  const overallBe = calculateSimpleBreakEvenRevenue({
    monthlyFixedCostCents: totalFixedMonthly,
    contributionMarginBp: weightedCmBp,
  });

  const estimatedOperatingResultCents =
    weightedCmBp > 0
      ? Math.round((totalRecognizedPeriodRevenue * weightedCmBp) / 10000) - totalFixedMonthly
      : -totalFixedMonthly;

  // Profitability by Professional (explicitly separating professional remuneration from clinic business result)
  const estCostByProcedureId = new Map(procedureRows.map((r) => [r.procedureId, r.estimatedUnitCostCents]));
  const byProfessional: ProfessionalProfitabilityRow[] = professionals
    .filter((p) => professionalFilterId === 'all' || p.id === professionalFilterId)
    .map((prof) => {
      const contractedCents = periodBudgets
        .filter((b) => b.status === 'aceito' && !b.supersededByBudgetId && b.professionalId === prof.id)
        .reduce(
          (sum, b) =>
            sum +
            (b.partialAcceptance && b.acceptedTotalCents !== undefined
              ? b.acceptedTotalCents
              : b.netTotalCents),
          0
        );
      const profReceivables = periodReceivables.filter((r) => r.professionalId === prof.id);
      const recognizedRevenueCents = profReceivables.reduce((sum, r) => sum + r.netAmountCents, 0);
      const realizedReceiptsCents = profReceivables.reduce(
        (sum, r) => sum + (receiptsByReceivableId.get(r.id) ?? 0),
        0
      );
      const professionalRemunerationCents = periodCommissionsByProfessional.get(prof.id) ?? 0;
      const confirmedMaterialCostCents = periodMaterialCostByProfessional.get(prof.id) ?? 0;
      const estimatedCostCents = profReceivables.reduce(
        (sum, r) => sum + (r.procedureId ? (estCostByProcedureId.get(r.procedureId) ?? 0) : 0),
        0
      );
      return {
        professionalId: prof.id,
        professionalName: prof.name,
        contractedCents,
        recognizedRevenueCents,
        realizedReceiptsCents,
        professionalRemunerationCents,
        confirmedMaterialCostCents,
        estimatedCostCents,
        clinicNetAfterRemunerationAndConfirmedCostsCents:
          recognizedRevenueCents - professionalRemunerationCents - confirmedMaterialCostCents,
      };
    })
    .filter(
      (r) =>
        r.contractedCents > 0 ||
        r.recognizedRevenueCents > 0 ||
        r.professionalRemunerationCents > 0 ||
        r.confirmedMaterialCostCents > 0
    );

  // Profitability by Location (separating partner/hospital gross revenue from professional honorarium/own revenue)
  const byLocation: LocationProfitabilityRow[] = profileComparisons.map((c) => {
    const isPartnerOrThirdPartyVenue =
      c.modelType === 'clinica_parceira' || c.modelType === 'hospital' || !c.isOwnRevenueModel;
    const partnerRetainedRevenueCents = isPartnerOrThirdPartyVenue
      ? Math.max(0, c.organizationGrossRevenueCents - c.profileOwnRevenueCents)
      : 0;
    return {
      locationKey: c.profileId,
      locationName: c.locationName,
      modelType: c.modelType,
      isPartnerOrThirdPartyVenue,
      establishmentGrossRevenueCents: c.organizationGrossRevenueCents,
      ownRevenueOrHonorariumCents: c.profileOwnRevenueCents,
      partnerRetainedRevenueCents,
      recognizedRevenueCents: c.isOwnRevenueModel ? c.organizationGrossRevenueCents : c.profileOwnRevenueCents,
      realizedReceiptsCents: c.isOwnRevenueModel ? totalRealizedPeriodReceipts : 0,
      confirmedMaterialCostCents: confirmedMaterialCostInPeriodCents,
      estimatedMonthlyResultCents: c.estimatedMonthlyResultCents,
    };
  });

  // Profitability by Payer (particular × convênio × responsável financeiro)
  const PAYER_LABELS: Record<ProfitabilityPayerType, string> = {
    particular: 'Particular (Paciente)',
    convenio: 'Convênio / Operadora',
    responsavel_financeiro: 'Responsável Financeiro / Terceiro',
  };
  const payerAccumulator = new Map<ProfitabilityPayerType, PayerProfitabilityRow>();
  for (const r of periodReceivables) {
    const pt = resolveReceivablePayerType(r);
    const prev = payerAccumulator.get(pt) ?? {
      payerType: pt,
      payerLabel: PAYER_LABELS[pt],
      titlesCount: 0,
      recognizedRevenueCents: 0,
      realizedReceiptsCents: 0,
      outstandingCents: 0,
      refundedOrReversedCents: 0,
      confirmedDirectCostCents: 0,
      estimatedCostCents: 0,
    };
    const titleOutstanding = r.installments.reduce(
      (s, inst) => s + Math.max(0, inst.amountCents - inst.paidAmountCents),
      0
    );
    prev.titlesCount += 1;
    prev.recognizedRevenueCents += r.netAmountCents;
    prev.realizedReceiptsCents += receiptsByReceivableId.get(r.id) ?? 0;
    prev.outstandingCents += titleOutstanding;
    prev.refundedOrReversedCents += reversedReceiptsByReceivableId.get(r.id) ?? 0;
    prev.estimatedCostCents += r.procedureId ? (estCostByProcedureId.get(r.procedureId) ?? 0) : 0;
    if (r.procedureId) {
      prev.confirmedDirectCostCents += periodMaterialCostByProcedure.get(r.procedureId) ?? 0;
    }
    payerAccumulator.set(pt, prev);
  }
  const byPayer = Array.from(payerAccumulator.values()).sort(
    (a, b) => b.recognizedRevenueCents - a.recognizedRevenueCents
  );

  return {
    periodStart,
    periodEnd,
    selectedProfileId: profileFilterId,
    monthlyFixedCostCents: totalFixedMonthly,
    estimatedProductiveHours: totalProductiveHours,
    clinicalHourCostCents,
    averageContributionMarginBp: weightedCmBp,
    breakEvenRevenueCents: overallBe.breakEvenRevenueCents,
    breakEvenReachable: overallBe.reachable,
    recognizedRevenueInPeriodCents: totalRecognizedPeriodRevenue,
    realizedReceiptsInPeriodCents: totalRealizedPeriodReceipts,
    confirmedMaterialCostInPeriodCents,
    estimatedOperatingResultCents,
    lowMarginProceduresCount: procedureRows.filter((r) => r.lowMarginAlert).length,
    procedureRows,
    profileComparisons,
    byProfessional,
    byLocation,
    byPayer,
    methodologyDisclaimers: [
      'Indicadores estimados (custos de ficha técnica, hora clínica e ponto de equilíbrio) são explicitamente diferenciados de receitas reconhecidas, recebimentos efetivos e custos confirmados de consumo de estoque.',
      'Custos estimados nunca são apresentados como despesas efetivamente incorridas; o comparativo Estimado × Real utiliza exclusivamente movimentações próprias confirmadas (não estornadas) e comissões registradas.',
      'Perfis de honorário por procedimento ou fixo em clínicas parceiras/hospitais não somam o faturamento bruto da instituição à receita própria ou remuneração do profissional.',
      'Estimativas gerenciais em ambiente demonstrativo — não substituem contabilidade oficial, apuração tributária ou consultoria fiscal.',
    ],
  };
}
