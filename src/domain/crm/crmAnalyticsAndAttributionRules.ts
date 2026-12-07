function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value >= 0 ? Math.floor(value + 0.5) : Math.ceil(value - 0.5);
}

import type {
  CrmAcquisitionChannel,
  CrmAttributionModel,
  CrmCampaign,
  CrmCampaignInvestment,
  CrmContactLog,
  CrmLead,
  CrmModuleSettings,
  CrmNonConversionReason,
  CrmOpportunity,
  CrmPipelineStage,
  CrmTask,
} from '@/src/types/crm';
import type {
  Appointment,
  Budget,
  EntityId,
  MoneyCents,
  Patient,
  ProcedureTechnicalSheet,
  Professional,
  ReceivableTitle,
  ReceiptRecord,
} from '@/src/types/models';
import {
  CRM_NON_CONVERSION_REASON_LABELS,
  CRM_STAGE_SEMANTIC_LABELS,
} from './crmLabelsAndDefaults';

export interface RatioMetric {
  numerator: number;
  denominator: number;
  /** Percentual de 0 a 100 com 2 casas decimais, ou null quando denominador === 0. */
  ratePercent: number | null;
  available: boolean;
  methodologyNote: string;
}

export interface CostMetric {
  numeratorCents: MoneyCents;
  denominator: number;
  /** Valor em centavos inteiros, ou null quando denominador === 0. */
  costCents: MoneyCents | null;
  available: boolean;
  methodologyNote: string;
}

export interface RoasMetric {
  attributedRevenueCents: MoneyCents;
  mediaInvestmentCents: MoneyCents;
  revenueBasis: 'reconhecida' | 'contratada' | 'recebida';
  /** Múltiplo (ex.: 6.00 = 6x), ou null quando mediaInvestmentCents <= 0. */
  multiple: number | null;
  available: boolean;
  methodologyNote: string;
}

export interface MarketingRoiMetric {
  attributedContributionMarginBeforeAcquisitionCents: MoneyCents | null;
  totalAcquisitionInvestmentCents: MoneyCents;
  /** Percentual (ex.: 150 = 150%), ou null quando indisponível ou investimento <= 0. */
  roiPercent: number | null;
  available: boolean;
  isEstimated: boolean;
  methodologyNote: string;
}

export interface ConversionTimeStat {
  sampleSize: number;
  incompleteExcludedCount: number;
  meanDays: number | null;
  medianDays: number | null;
}

// ============================================================================
// Pure Mathematical Formulas (Sections 32–37 & Mandatory Tests 1–8)
// ============================================================================

export function computeRatioMetric(
  numerator: number,
  denominator: number,
  methodologyNote: string
): RatioMetric {
  if (!Number.isFinite(denominator) || denominator <= 0) {
    return {
      numerator: Math.max(0, numerator),
      denominator: 0,
      ratePercent: null,
      available: false,
      methodologyNote: `${methodologyNote} (Indisponível: denominador igual a zero.)`,
    };
  }
  const safeNum = Math.max(0, numerator);
  const pct = Math.round((safeNum / denominator) * 10000) / 100;
  return {
    numerator: safeNum,
    denominator,
    ratePercent: pct,
    available: true,
    methodologyNote,
  };
}

/**
 * CPL = investimento atribuível em aquisição ÷ quantidade de leads atribuídos.
 * Teste 1: R$ 1.000,00 / 50 leads = R$ 20,00 (2000 centavos).
 * Teste 8: investimento > 0 e 0 leads => indisponível (null, sem Infinity ou NaN).
 */
export function computeCplCents(
  investmentCents: MoneyCents,
  attributedLeadsCount: number,
  label = 'Investimento em mídia ÷ leads atribuídos'
): CostMetric {
  if (!Number.isFinite(attributedLeadsCount) || attributedLeadsCount <= 0) {
    return {
      numeratorCents: Math.max(0, investmentCents),
      denominator: 0,
      costCents: null,
      available: false,
      methodologyNote: `${label} (Indisponível: nenhum lead atribuído.)`,
    };
  }
  const costCents = roundHalfUp(Math.max(0, investmentCents) / attributedLeadsCount);
  return {
    numeratorCents: Math.max(0, investmentCents),
    denominator: attributedLeadsCount,
    costCents,
    available: true,
    methodologyNote: label,
  };
}

/**
 * CAC = custos de aquisição considerados ÷ quantidade de novos pacientes efetivamente adquiridos.
 * Teste 2: R$ 1.500,00 / 10 novos pacientes = R$ 150,00 (15000 centavos).
 * Teste 9: pacientes recorrentes NÃO entram no denominador.
 */
export function computeCacCents(
  acquisitionCostCents: MoneyCents,
  newlyAcquiredPatientsCount: number,
  label = 'Custos de aquisição ÷ novos pacientes adquiridos'
): CostMetric {
  if (!Number.isFinite(newlyAcquiredPatientsCount) || newlyAcquiredPatientsCount <= 0) {
    return {
      numeratorCents: Math.max(0, acquisitionCostCents),
      denominator: 0,
      costCents: null,
      available: false,
      methodologyNote: `${label} (Indisponível: nenhum novo paciente adquirido no critério.)`,
    };
  }
  const costCents = roundHalfUp(Math.max(0, acquisitionCostCents) / newlyAcquiredPatientsCount);
  return {
    numeratorCents: Math.max(0, acquisitionCostCents),
    denominator: newlyAcquiredPatientsCount,
    costCents,
    available: true,
    methodologyNote: label,
  };
}

/**
 * ROAS = receita atribuída à mídia ÷ investimento em mídia.
 * Teste 6: R$ 12.000,00 / R$ 2.000,00 = 6x.
 * Nunca apresentado como lucro.
 */
export function computeRoas(
  attributedRevenueCents: MoneyCents,
  mediaInvestmentCents: MoneyCents,
  revenueBasis: 'reconhecida' | 'contratada' | 'recebida'
): RoasMetric {
  if (!Number.isFinite(mediaInvestmentCents) || mediaInvestmentCents <= 0) {
    return {
      attributedRevenueCents: Math.max(0, attributedRevenueCents),
      mediaInvestmentCents: 0,
      revenueBasis,
      multiple: null,
      available: false,
      methodologyNote:
        'ROAS indisponível (investimento em mídia igual a zero). ROAS mede múltiplo de receita sobre mídia, NÃO lucro.',
    };
  }
  const multiple = Math.round((Math.max(0, attributedRevenueCents) / mediaInvestmentCents) * 100) / 100;
  return {
    attributedRevenueCents: Math.max(0, attributedRevenueCents),
    mediaInvestmentCents,
    revenueBasis,
    multiple,
    available: true,
    methodologyNote: `Receita ${revenueBasis} atribuída à mídia ÷ investimento em mídia. ROAS não representa lucro líquido.`,
  };
}

/**
 * ROI gerencial de marketing = (margem de contribuição atribuível antes dos custos de aquisição − investimento total de aquisição) ÷ investimento total de aquisição.
 * Teste 7: (R$ 5.000,00 - R$ 2.000,00) / R$ 2.000,00 = 150%.
 * Nunca usa faturamento bruto como lucro e nunca deduz o investimento duas vezes.
 */
export function computeMarketingRoi(params: {
  attributedContributionMarginBeforeAcquisitionCents: MoneyCents | null;
  totalAcquisitionInvestmentCents: MoneyCents;
  isEstimated: boolean;
  insufficientDataReason?: string;
}): MarketingRoiMetric {
  const {
    attributedContributionMarginBeforeAcquisitionCents,
    totalAcquisitionInvestmentCents,
    isEstimated,
    insufficientDataReason,
  } = params;

  if (
    attributedContributionMarginBeforeAcquisitionCents === null ||
    !Number.isFinite(attributedContributionMarginBeforeAcquisitionCents)
  ) {
    return {
      attributedContributionMarginBeforeAcquisitionCents: null,
      totalAcquisitionInvestmentCents: Math.max(0, totalAcquisitionInvestmentCents),
      roiPercent: null,
      available: false,
      isEstimated,
      methodologyNote:
        insufficientDataReason ??
        'Dados insuficientes de custos variáveis/margem de contribuição para apuração confiável do ROI gerencial (faturamento bruto não é usado como lucro).',
    };
  }

  if (!Number.isFinite(totalAcquisitionInvestmentCents) || totalAcquisitionInvestmentCents <= 0) {
    return {
      attributedContributionMarginBeforeAcquisitionCents,
      totalAcquisitionInvestmentCents: 0,
      roiPercent: null,
      available: false,
      isEstimated,
      methodologyNote: 'ROI indisponível: investimento total de aquisição igual a zero.',
    };
  }

  const netGain =
    attributedContributionMarginBeforeAcquisitionCents - totalAcquisitionInvestmentCents;
  const roiPercent = Math.round((netGain / totalAcquisitionInvestmentCents) * 10000) / 100;

  return {
    attributedContributionMarginBeforeAcquisitionCents,
    totalAcquisitionInvestmentCents,
    roiPercent,
    available: true,
    isEstimated,
    methodologyNote: isEstimated
      ? 'ROI gerencial estimado com base em margem de contribuição configurada/fichas técnicas. Retorno atribuído não comprova causalidade isolada.'
      : 'ROI gerencial apurado: (Margem de contribuição atribuível antes de aquisição − Investimento total de aquisição) ÷ Investimento total de aquisição. Retorno atribuído não comprova causalidade isolada.',
  };
}

export function computeDaysBetweenIso(startIso: string, endIso: string): number | null {
  if (!startIso || !endIso) return null;
  const s = Date.parse(`${startIso.slice(0, 10)}T00:00:00Z`);
  const e = Date.parse(`${endIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return null;
  return Math.round((e - s) / 86_400_000);
}

export function computeMeanAndMedianDays(
  samples: number[],
  incompleteExcludedCount: number
): ConversionTimeStat {
  if (samples.length === 0) {
    return {
      sampleSize: 0,
      incompleteExcludedCount,
      meanDays: null,
      medianDays: null,
    };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const meanDays = Math.round((sum / sorted.length) * 10) / 10;
  const mid = Math.floor(sorted.length / 2);
  const medianRaw =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const medianDays = Math.round(medianRaw * 10) / 10;
  return {
    sampleSize: sorted.length,
    incompleteExcludedCount,
    meanDays,
    medianDays,
  };
}

// ============================================================================
// Attribution Resolution & Anti-Duplication Engine (Tests 9, 10, 11, 12)
// ============================================================================

export function resolveLeadAttributionChannelId(
  lead: CrmLead | undefined,
  opportunity: CrmOpportunity | undefined,
  model: CrmAttributionModel
): EntityId | undefined {
  if (lead) {
    if (model === 'origem_recente') {
      return (
        lead.attribution.latestOriginChannelId ??
        lead.attribution.firstOriginChannelId ??
        lead.acquisitionChannelId ??
        opportunity?.acquisitionChannelId
      );
    }
    return (
      lead.attribution.firstOriginChannelId ??
      lead.acquisitionChannelId ??
      opportunity?.acquisitionChannelId
    );
  }
  return opportunity?.acquisitionChannelId;
}

export interface CrmAnalyticsFilters {
  periodStart?: string; // YYYY-MM-DD
  periodEnd?: string; // YYYY-MM-DD
  professionalId?: EntityId;
  channelId?: EntityId; // '__unattributed__' for unknown origin
  campaignId?: EntityId;
  specialty?: string;
  attributionModel?: CrmAttributionModel;
}

function isInDateRange(dateIso: string | undefined, start?: string, end?: string): boolean {
  if (!dateIso) return false;
  const d = dateIso.slice(0, 10);
  if (start && d < start) return false;
  if (end && d > end) return false;
  return true;
}

export interface CrmCommercialDashboardMetrics {
  // Volume & Funnel Counts (Cohort of eligible leads)
  newLeadsCount: number;
  contactedLeadsCount: number;
  scheduledEvaluationsCount: number;
  completedEvaluationsCount: number;
  presentedBudgetsCount: number;
  acceptedBudgetsCount: number;
  convertedOpportunitiesCount: number;
  lostOpportunitiesCount: number;
  newlyAcquiredPatientsCount: number;
  recurringPatientConversionsCount: number;

  // Explicitly separated monetary values (no double counting)
  estimatedPipelineValueCents: MoneyCents;
  presentedProposalsValueCents: MoneyCents;
  contractedValueCents: MoneyCents;
  attributedRecognizedRevenueCents: MoneyCents;
  attributedReceiptsCents: MoneyCents;

  // Marketing Investments (realized)
  mediaInvestmentCents: MoneyCents;
  nonMediaAcquisitionInvestmentCents: MoneyCents;
  totalAcquisitionInvestmentCents: MoneyCents;

  // Conversion Rates (with explicit numerator & denominator)
  schedulingRate: RatioMetric;
  attendanceRate: RatioMetric;
  budgetAcceptanceRate: RatioMetric;
  commercialConversionRate: RatioMetric;

  // Unit Economics
  cplMedia: CostMetric;
  cplTotal: CostMetric;
  cacMedia: CostMetric;
  cacExpanded: CostMetric;
  roas: RoasMetric;
  marketingRoi: MarketingRoiMetric;

  // Conversion Times
  timeFirstContactToEvaluation: ConversionTimeStat;
  timeEvaluationToConversion: ConversionTimeStat;
  timeFirstContactToConversion: ConversionTimeStat;

  // Compact flags for Dashboard Geral (Section 40)
  pendingCommercialTasksCount: number;
  overdueCommercialTasksCount: number;
  budgetsAwaitingFollowUpCount: number;

  // I010: Aceite parcial, recusas e indicadores de follow-up
  partialAcceptedBudgetsCount: number;
  refusedBudgetsCount: number;
  budgetRejectionRate: RatioMetric;
  followUpCompletionRate: RatioMetric;
  postOpPendingReviewCount: number;
}

export interface CrmAnalyticsInput {
  leads: CrmLead[];
  opportunities: CrmOpportunity[];
  stages: CrmPipelineStage[];
  channels: CrmAcquisitionChannel[];
  contactLogs: CrmContactLog[];
  tasks: CrmTask[];
  campaigns: CrmCampaign[];
  campaignInvestments: CrmCampaignInvestment[];
  patients: Patient[];
  professionals: Professional[];
  appointments: Appointment[];
  budgets: Budget[];
  receivableTitles: ReceivableTitle[];
  receiptRecords: ReceiptRecord[];
  technicalSheets?: ProcedureTechnicalSheet[];
  settings?: CrmModuleSettings;
  todayIso: string;
  filters?: CrmAnalyticsFilters;
}

/**
 * Calcula todos os indicadores comerciais da Seção 31–37 garantindo:
 * 1) Separação estrita entre valor estimado, contratado, reconhecido e recebido.
 * 2) Anti-duplicação de orçamentos convertidos em Contas a Receber (Teste 11).
 * 3) Atribuição única de receita sob primeira origem sem multiplicar receita em múltiplos contatos (Teste 12).
 * 4) Exclusão de pacientes recorrentes do denominador de novos pacientes do CAC (Teste 9).
 * 5) Coorte de leads elegíveis com numerador/denominador explícitos e null quando denominador = 0.
 */
export function computeCrmCommercialMetrics(
  input: CrmAnalyticsInput
): CrmCommercialDashboardMetrics {
  const {
    leads,
    opportunities,
    channels,
    contactLogs,
    tasks,
    campaigns,
    campaignInvestments,
    appointments,
    budgets,
    receivableTitles,
    receiptRecords,
    technicalSheets = [],
    settings,
    todayIso,
    filters = {},
  } = input;

  const model: CrmAttributionModel =
    filters.attributionModel ?? settings?.defaultAttributionModel ?? 'primeira_origem';

  const channelMap = new Map(channels.map((c) => [c.id, c]));
  const leadMap = new Map(leads.map((l) => [l.id, l]));
  const apptMap = new Map(appointments.map((a) => [a.id, a]));
  const budgetMap = new Map(budgets.map((b) => [b.id, b]));
  const receivableMap = new Map(receivableTitles.map((r) => [r.id, r]));

  // 1. Filter Cohort of Eligible Leads
  const eligibleLeads = leads.filter((l) => {
    if (filters.periodStart || filters.periodEnd) {
      if (!isInDateRange(l.firstContactDate, filters.periodStart, filters.periodEnd)) {
        return false;
      }
    }
    if (filters.professionalId && l.interestProfessionalId !== filters.professionalId) {
      return false;
    }
    if (filters.specialty && l.interestSpecialty !== filters.specialty) {
      return false;
    }
    if (filters.campaignId && l.campaignId !== filters.campaignId) {
      return false;
    }
    if (filters.channelId) {
      const resolvedCh = resolveLeadAttributionChannelId(l, undefined, model);
      if (filters.channelId === '__unattributed__') {
        if (resolvedCh) return false;
      } else if (resolvedCh !== filters.channelId) {
        return false;
      }
    }
    return true;
  });

  const eligibleLeadIds = new Set(eligibleLeads.map((l) => l.id));

  // 2. Filter Opportunities linked to the cohort (or direct patient opportunities matching filters)
  const eligibleOpportunities = opportunities.filter((opp) => {
    if (opp.leadId) {
      return eligibleLeadIds.has(opp.leadId);
    }
    if (filters.periodStart || filters.periodEnd) {
      if (!isInDateRange(opp.createdAt.slice(0, 10), filters.periodStart, filters.periodEnd)) {
        return false;
      }
    }
    if (filters.professionalId && opp.professionalId !== filters.professionalId) return false;
    if (filters.specialty && opp.specialty !== filters.specialty) return false;
    if (filters.campaignId && opp.campaignId !== filters.campaignId) return false;
    if (filters.channelId) {
      const resolvedCh = resolveLeadAttributionChannelId(undefined, opp, model);
      if (filters.channelId === '__unattributed__') {
        if (resolvedCh) return false;
      } else if (resolvedCh !== filters.channelId) {
        return false;
      }
    }
    return true;
  });

  // 3. Contacted Leads (cohort leads with at least one contact log or beyond 'novo')
  const contactedLeadIdSet = new Set<EntityId>();
  for (const log of contactLogs) {
    if (log.leadId && eligibleLeadIds.has(log.leadId)) {
      contactedLeadIdSet.add(log.leadId);
    }
  }
  for (const l of eligibleLeads) {
    if (l.status !== 'novo') contactedLeadIdSet.add(l.id);
  }

  // 4. Evaluations scheduled & completed (strictly derived from real Agenda appointments, NEVER from Kanban card movement)
  const scheduledEvalLeadIds = new Set<EntityId>();
  const eligibleEvalAppointmentIds = new Set<EntityId>();
  const completedEvalAppointmentIds = new Set<EntityId>();

  for (const opp of eligibleOpportunities) {
    if (opp.linkedAppointmentId) {
      const appt = apptMap.get(opp.linkedAppointmentId);
      if (appt && appt.status !== 'cancelado') {
        eligibleEvalAppointmentIds.add(appt.id);
        if (opp.leadId) scheduledEvalLeadIds.add(opp.leadId);
        if (appt.status === 'concluido') {
          completedEvalAppointmentIds.add(appt.id);
        }
      }
    }
  }

  // Also include non-canceled evaluation appointments of linked cohort patients
  for (const lead of eligibleLeads) {
    if (!lead.linkedPatientId) continue;
    const patEvalAppts = appointments.filter(
      (a) =>
        a.patientId === lead.linkedPatientId &&
        a.type === 'avaliacao' &&
        a.status !== 'cancelado' &&
        a.date >= lead.firstContactDate
    );
    for (const appt of patEvalAppts) {
      eligibleEvalAppointmentIds.add(appt.id);
      scheduledEvalLeadIds.add(lead.id);
      if (appt.status === 'concluido') {
        completedEvalAppointmentIds.add(appt.id);
      }
    }
  }

  // 5. Budgets (deduplicated by quotation family & excluding superseded revisions — I010 / Test 11)
  const linkedBudgetIds = new Set<EntityId>();
  for (const opp of eligibleOpportunities) {
    if (opp.linkedBudgetId && budgetMap.has(opp.linkedBudgetId)) {
      linkedBudgetIds.add(opp.linkedBudgetId);
    }
  }

  const getEffectiveAcceptedBudgetCents = (b: Budget): MoneyCents =>
    b.partialAcceptance && b.acceptedTotalCents !== undefined
      ? Math.max(0, b.acceptedTotalCents)
      : b.netTotalCents;

  // Agrupa por família de orçamento (`budgetFamilyId ?? id`) para impedir contagem duplicada de revisões v1 + v2
  const representativeByFamily = new Map<string, Budget>();
  for (const bId of linkedBudgetIds) {
    const b = budgetMap.get(bId)!;
    if (b.status === 'rascunho' || b.status === 'cancelado') continue;
    if (b.supersededByBudgetId && linkedBudgetIds.has(b.supersededByBudgetId)) continue;
    const familyKey = b.budgetFamilyId ?? b.id;
    const prev = representativeByFamily.get(familyKey);
    if (!prev) {
      representativeByFamily.set(familyKey, b);
    } else if (b.status === 'aceito' && prev.status !== 'aceito') {
      representativeByFamily.set(familyKey, b);
    } else if (
      prev.status !== 'aceito' &&
      !b.supersededByBudgetId &&
      ((prev.supersededByBudgetId ? true : false) || (b.versionNumber ?? 1) > (prev.versionNumber ?? 1))
    ) {
      representativeByFamily.set(familyKey, b);
    }
  }

  const presentedBudgets: Budget[] = [];
  const acceptedBudgets: Budget[] = [];
  const refusedBudgets: Budget[] = [];
  const partialAcceptedBudgets: Budget[] = [];

  for (const b of representativeByFamily.values()) {
    if (b.supersededByBudgetId && b.status !== 'aceito') continue;
    presentedBudgets.push(b);
    if (b.status === 'aceito') {
      acceptedBudgets.push(b);
      if (b.partialAcceptance) partialAcceptedBudgets.push(b);
    } else if (b.status === 'recusado') {
      refusedBudgets.push(b);
    }
  }

  const presentedProposalsValueCents = presentedBudgets.reduce(
    (sum, b) => sum + b.netTotalCents,
    0
  );

  // 6. Conversions, Contracted Value, Recognized Revenue & Receipts (strict anti-duplication — Tests 11 & 12 & I010)
  const convertedOpps = eligibleOpportunities.filter((o) => {
    if (o.status === 'convertida') return true;
    if (o.linkedBudgetId) {
      const b = budgetMap.get(o.linkedBudgetId);
      if (b?.status === 'aceito') return true;
    }
    return false;
  });
  const lostOpps = eligibleOpportunities.filter((o) => o.status === 'nao_convertida');

  const estimatedPipelineValueCents = eligibleOpportunities
    .filter((o) => o.status === 'aberta')
    .reduce((sum, o) => sum + (o.estimatedValueCents ?? 0), 0);

  // Deduplicate contracted & recognized value across budget families and receivable titles (Tests 11 & 12 & I010)
  const countedBudgetIdsForContracted = new Set<EntityId>();
  const countedBudgetFamiliesForContracted = new Set<string>();
  const countedReceivableIdsForRecognized = new Set<EntityId>();
  const countedReceiptIds = new Set<EntityId>();
  const countedManualOppConversionIds = new Set<EntityId>();

  let contractedValueCents = 0;
  let attributedRecognizedRevenueCents = 0;
  let attributedReceiptsCents = 0;
  let mediaAttributedRecognizedRevenueCents = 0;
  let mediaAttributedContractedValueCents = 0;

  // Map receipts by receivableTitleId
  const receiptsByReceivable = new Map<EntityId, ReceiptRecord[]>();
  for (const rec of receiptRecords) {
    const arr = receiptsByReceivable.get(rec.receivableTitleId) ?? [];
    arr.push(rec);
    receiptsByReceivable.set(rec.receivableTitleId, arr);
  }

  const convertedLeadIds = new Set<EntityId>();
  const newlyAcquiredPatientKeys = new Set<string>();
  const recurringConversionOppIds = new Set<EntityId>();

  for (const opp of convertedOpps) {
    const lead = opp.leadId ? leadMap.get(opp.leadId) : undefined;
    if (lead) convertedLeadIds.add(lead.id);

    const isRecurring =
      Boolean(opp.isRecurringPatientConversion) || Boolean(lead?.isExistingPatientLead);
    if (isRecurring) {
      recurringConversionOppIds.add(opp.id);
    } else {
      const uniqueNewPatientKey = opp.patientId ?? lead?.linkedPatientId ?? lead?.id ?? opp.id;
      newlyAcquiredPatientKeys.add(uniqueNewPatientKey);
    }

    const chId = resolveLeadAttributionChannelId(lead, opp, model);
    const channel = chId ? channelMap.get(chId) : undefined;
    const isPaidMedia = Boolean(channel?.isPaidMedia);

    const budget = opp.linkedBudgetId ? budgetMap.get(opp.linkedBudgetId) : undefined;
    const budgetFamilyKey = budget ? (budget.budgetFamilyId ?? budget.id) : undefined;

    if (budget && budget.status === 'aceito') {
      if (budgetFamilyKey && !countedBudgetFamiliesForContracted.has(budgetFamilyKey)) {
        countedBudgetFamiliesForContracted.add(budgetFamilyKey);
        countedBudgetIdsForContracted.add(budget.id);
        const effectiveAcceptedCents = getEffectiveAcceptedBudgetCents(budget);
        contractedValueCents += effectiveAcceptedCents;
        if (isPaidMedia) mediaAttributedContractedValueCents += effectiveAcceptedCents;
      }

      // If budget was converted to a ReceivableTitle, count recognized revenue ONCE from the title
      // (NEVER summing budget + receivable as double contracted value — Test 11)
      if (budget.convertedReceivableTitleId) {
        const recTitle = receivableMap.get(budget.convertedReceivableTitleId);
        if (
          recTitle &&
          recTitle.status !== 'cancelada' &&
          !countedReceivableIdsForRecognized.has(recTitle.id)
        ) {
          countedReceivableIdsForRecognized.add(recTitle.id);
          attributedRecognizedRevenueCents += recTitle.netAmountCents;
          if (isPaidMedia) mediaAttributedRecognizedRevenueCents += recTitle.netAmountCents;

          for (const rec of receiptsByReceivable.get(recTitle.id) ?? []) {
            if (!countedReceiptIds.has(rec.id)) {
              countedReceiptIds.add(rec.id);
              const effective = Math.max(0, rec.grossAmountCents - rec.reversedAmountCents);
              attributedReceiptsCents += effective;
            }
          }
        }
      }
    } else if (
      (!budget ||
        (!budget.supersededByBudgetId &&
          (!budgetFamilyKey || !countedBudgetFamiliesForContracted.has(budgetFamilyKey)))) &&
      opp.convertedValueCents &&
      opp.convertedValueCents > 0
    ) {
      if (!countedManualOppConversionIds.has(opp.id)) {
        countedManualOppConversionIds.add(opp.id);
        contractedValueCents += opp.convertedValueCents;
        if (isPaidMedia) mediaAttributedContractedValueCents += opp.convertedValueCents;
      }
    }
  }

  // 7. Campaign Investments (Realized only for actual CPL/CAC/ROAS/ROI)
  const matchingCampaignIds = new Set(
    campaigns
      .filter((c) => {
        if (filters.campaignId && c.id !== filters.campaignId) return false;
        if (filters.channelId && c.channelId !== filters.channelId) return false;
        if (filters.professionalId && c.professionalId !== filters.professionalId) return false;
        if (filters.specialty && c.specialty !== filters.specialty) return false;
        return true;
      })
      .map((c) => c.id)
  );

  let mediaInvestmentCents = 0;
  let nonMediaAcquisitionInvestmentCents = 0;

  for (const inv of campaignInvestments) {
    if (inv.kind !== 'realizado') continue;
    if (!matchingCampaignIds.has(inv.campaignId)) continue;
    if (filters.periodStart || filters.periodEnd) {
      if (!isInDateRange(inv.occurredDate, filters.periodStart, filters.periodEnd)) continue;
    }
    if (inv.category === 'midia') {
      mediaInvestmentCents += inv.amountCents;
    } else {
      nonMediaAcquisitionInvestmentCents += inv.amountCents;
    }
  }
  const totalAcquisitionInvestmentCents =
    mediaInvestmentCents + nonMediaAcquisitionInvestmentCents;

  // Leads attributed to campaigns/paid media for media CPL
  const paidMediaLeadsCount = eligibleLeads.filter((l) => {
    const chId = resolveLeadAttributionChannelId(l, undefined, model);
    return chId ? Boolean(channelMap.get(chId)?.isPaidMedia) : false;
  }).length;
  const leadsWithKnownOriginCount = eligibleLeads.filter((l) =>
    Boolean(resolveLeadAttributionChannelId(l, undefined, model))
  ).length;

  // 8. Conversion Rates (Section 32)
  const schedulingRate = computeRatioMetric(
    scheduledEvalLeadIds.size,
    eligibleLeads.length,
    'Leads elegíveis da coorte com avaliação agendada ÷ total de leads elegíveis'
  );
  const attendanceRate = computeRatioMetric(
    completedEvalAppointmentIds.size,
    eligibleEvalAppointmentIds.size,
    'Avaliações concluídas na Agenda ÷ avaliações programadas elegíveis'
  );
  const budgetAcceptanceRate = computeRatioMetric(
    acceptedBudgets.length,
    presentedBudgets.length,
    'Orçamentos aceitos ÷ orçamentos apresentados elegíveis'
  );
  const commercialConversionRate = computeRatioMetric(
    convertedLeadIds.size,
    eligibleLeads.length,
    'Leads convertidos da coorte ÷ total de leads elegíveis'
  );

  // 9. Unit Economics (CPL, CAC, ROAS, ROI — Sections 33–36)
  const cplMedia = computeCplCents(
    mediaInvestmentCents,
    filters.campaignId ? eligibleLeads.length : paidMediaLeadsCount,
    'Investimento realizado em mídia ÷ leads atribuídos à mídia'
  );
  const cplTotal = computeCplCents(
    totalAcquisitionInvestmentCents,
    leadsWithKnownOriginCount,
    'Investimento total de aquisição ÷ leads com origem atribuída'
  );

  const newlyAcquiredPatientsCount = newlyAcquiredPatientKeys.size;
  const cacMedia = computeCacCents(
    mediaInvestmentCents,
    newlyAcquiredPatientsCount,
    'Investimento em mídia ÷ novos pacientes adquiridos (exclui recorrentes)'
  );
  const cacExpanded = computeCacCents(
    totalAcquisitionInvestmentCents,
    newlyAcquiredPatientsCount,
    'Investimento total de aquisição ÷ novos pacientes adquiridos (exclui recorrentes)'
  );

  // ROAS: use recognized revenue attributed to media as primary when available, else contracted
  const roasRevenueBasis: 'reconhecida' | 'contratada' =
    mediaAttributedRecognizedRevenueCents > 0 ? 'reconhecida' : 'contratada';
  const roasRevenueCents =
    roasRevenueBasis === 'reconhecida'
      ? mediaAttributedRecognizedRevenueCents
      : mediaAttributedContractedValueCents;
  const roas = computeRoas(roasRevenueCents, mediaInvestmentCents, roasRevenueBasis);

  // Managerial Marketing ROI (Section 36): requires variable cost/contribution margin data
  // Compute attributed variable costs from linked accepted budgets' technical sheets if available
  let marginAvailableFromSheets = false;
  let totalDirectMaterialCostCents = 0;
  let itemsWithSheetCount = 0;
  let totalBudgetItemsCount = 0;

  const sheetByProcedureId = new Map<EntityId, ProcedureTechnicalSheet>();
  for (const sheet of technicalSheets) {
    if (sheet.active) {
      const prev = sheetByProcedureId.get(sheet.procedureId);
      if (!prev || sheet.versionNumber > prev.versionNumber) {
        sheetByProcedureId.set(sheet.procedureId, sheet);
      }
    }
  }

  for (const bId of countedBudgetIdsForContracted) {
    const b = budgetMap.get(bId);
    if (!b) continue;
    const acceptedItemIdSet =
      b.partialAcceptance && b.acceptedItemIds?.length
        ? new Set(b.acceptedItemIds)
        : null;
    for (const item of b.items) {
      if (acceptedItemIdSet && !acceptedItemIdSet.has(item.id)) continue;
      totalBudgetItemsCount += 1;
      if (item.procedureId && sheetByProcedureId.has(item.procedureId)) {
        const sheet = sheetByProcedureId.get(item.procedureId)!;
        const unitDirectCost = sheet.items.reduce(
          (acc, si) =>
            acc + (si.paidDirectlyByPatientToThirdParty ? 0 : Math.max(0, si.computedCostCents)),
          0
        );
        totalDirectMaterialCostCents += unitDirectCost * item.quantity;
        itemsWithSheetCount += 1;
      }
    }
  }

  const baseRevenueForRoi =
    attributedRecognizedRevenueCents > 0
      ? attributedRecognizedRevenueCents
      : contractedValueCents;

  let roiContributionMarginCents: MoneyCents | null = null;
  let roiIsEstimated = false;
  let roiInsufficientReason: string | undefined;

  if (totalBudgetItemsCount > 0 && itemsWithSheetCount === totalBudgetItemsCount) {
    marginAvailableFromSheets = true;
    roiContributionMarginCents = Math.max(0, baseRevenueForRoi - totalDirectMaterialCostCents);
    roiIsEstimated = false;
  } else if (
    settings?.fallbackContributionMarginBp &&
    settings.fallbackContributionMarginBp > 0 &&
    baseRevenueForRoi > 0
  ) {
    roiContributionMarginCents = roundHalfUp(
      (baseRevenueForRoi * settings.fallbackContributionMarginBp) / 10_000
    );
    roiIsEstimated = true;
  } else if (!marginAvailableFromSheets) {
    roiInsufficientReason =
      'Custos variáveis completos não disponíveis para todos os procedimentos contratados. Cadastre fichas técnicas ativas ou configure uma margem de contribuição estimada nas Configurações do CRM (faturamento bruto nunca é usado como lucro).';
  }

  const marketingRoi = computeMarketingRoi({
    attributedContributionMarginBeforeAcquisitionCents: roiContributionMarginCents,
    totalAcquisitionInvestmentCents,
    isEstimated: roiIsEstimated,
    insufficientDataReason: roiInsufficientReason,
  });

  // 10. Conversion Times (Section 37: never assign 0 to incomplete records)
  const samplesContactToEval: number[] = [];
  let incompleteContactToEval = 0;
  const samplesEvalToConv: number[] = [];
  let incompleteEvalToConv = 0;
  const samplesContactToConv: number[] = [];
  let incompleteContactToConv = 0;

  for (const opp of eligibleOpportunities) {
    const lead = opp.leadId ? leadMap.get(opp.leadId) : undefined;
    const firstContact = lead?.firstContactDate;
    const appt = opp.linkedAppointmentId ? apptMap.get(opp.linkedAppointmentId) : undefined;
    const evalDate = appt && appt.status !== 'cancelado' ? appt.date : undefined;
    const budget = opp.linkedBudgetId ? budgetMap.get(opp.linkedBudgetId) : undefined;
    const convDate =
      opp.convertedAt ??
      (budget?.status === 'aceito' ? budget.acceptedAt?.slice(0, 10) : undefined);

    if (firstContact && evalDate) {
      const d = computeDaysBetweenIso(firstContact, evalDate);
      if (d !== null) samplesContactToEval.push(d);
      else incompleteContactToEval += 1;
    } else {
      incompleteContactToEval += 1;
    }

    if (evalDate && convDate) {
      const d = computeDaysBetweenIso(evalDate, convDate);
      if (d !== null) samplesEvalToConv.push(d);
      else incompleteEvalToConv += 1;
    } else {
      incompleteEvalToConv += 1;
    }

    if (firstContact && convDate) {
      const d = computeDaysBetweenIso(firstContact, convDate);
      if (d !== null) samplesContactToConv.push(d);
      else incompleteContactToConv += 1;
    } else {
      incompleteContactToConv += 1;
    }
  }

  // 11. Compact Task / Budget counts for Dashboard Geral (Section 40) & I010 Follow-up / Rejection
  const activeTasksNonCanceled = tasks.filter((t) => t.status !== 'cancelada');
  const completedTasksCount = activeTasksNonCanceled.filter((t) => t.status === 'concluida').length;
  const openTasks = activeTasksNonCanceled.filter(
    (t) => t.status === 'pendente' || t.status === 'em_andamento'
  );
  const overdueTasksCount = openTasks.filter((t) => t.dueDate < todayIso).length;
  const budgetsAwaitingFollowUpCount = budgets.filter(
    (b) => !b.supersededByBudgetId && (b.status === 'apresentado' || b.status === 'em_negociacao')
  ).length;
  const postOpPendingReviewCount = activeTasksNonCanceled.filter(
    (t) =>
      (t.isClinicalFollowUp || t.type === 'acompanhamento_pos_operatorio') &&
      t.professionalReviewStatus === 'pending_review'
  ).length;
  const budgetRejectionRate = computeRatioMetric(
    refusedBudgets.length,
    presentedBudgets.length,
    'Orçamentos recusados (por família) ÷ orçamentos apresentados elegíveis'
  );
  const followUpCompletionRate = computeRatioMetric(
    completedTasksCount,
    activeTasksNonCanceled.length,
    'Tarefas de follow-up concluídas ÷ tarefas ativas não canceladas'
  );

  return {
    newLeadsCount: eligibleLeads.length,
    contactedLeadsCount: contactedLeadIdSet.size,
    scheduledEvaluationsCount: eligibleEvalAppointmentIds.size,
    completedEvaluationsCount: completedEvalAppointmentIds.size,
    presentedBudgetsCount: presentedBudgets.length,
    acceptedBudgetsCount: acceptedBudgets.length,
    convertedOpportunitiesCount: convertedOpps.length,
    lostOpportunitiesCount: lostOpps.length,
    newlyAcquiredPatientsCount,
    recurringPatientConversionsCount: recurringConversionOppIds.size,
    estimatedPipelineValueCents,
    presentedProposalsValueCents,
    contractedValueCents,
    attributedRecognizedRevenueCents,
    attributedReceiptsCents,
    mediaInvestmentCents,
    nonMediaAcquisitionInvestmentCents,
    totalAcquisitionInvestmentCents,
    schedulingRate,
    attendanceRate,
    budgetAcceptanceRate,
    commercialConversionRate,
    cplMedia,
    cplTotal,
    cacMedia,
    cacExpanded,
    roas,
    marketingRoi,
    timeFirstContactToEvaluation: computeMeanAndMedianDays(
      samplesContactToEval,
      incompleteContactToEval
    ),
    timeEvaluationToConversion: computeMeanAndMedianDays(
      samplesEvalToConv,
      incompleteEvalToConv
    ),
    timeFirstContactToConversion: computeMeanAndMedianDays(
      samplesContactToConv,
      incompleteContactToConv
    ),
    pendingCommercialTasksCount: openTasks.length,
    overdueCommercialTasksCount: overdueTasksCount,
    budgetsAwaitingFollowUpCount,
    partialAcceptedBudgetsCount: partialAcceptedBudgets.length,
    refusedBudgetsCount: refusedBudgets.length,
    budgetRejectionRate,
    followUpCompletionRate,
    postOpPendingReviewCount,
  };
}

// ============================================================================
// Structured Report Builders (Section 38 — 14 Reports)
// ============================================================================

export type CrmReportKey =
  | 'leads_por_origem'
  | 'leads_por_campanha'
  | 'conversao_por_canal'
  | 'conversao_por_profissional'
  | 'oportunidades_por_etapa'
  | 'motivos_nao_conversao'
  | 'orcamentos_pendentes'
  | 'investimento_por_campanha'
  | 'cpl'
  | 'cac'
  | 'roas'
  | 'roi_gerencial'
  | 'tempo_conversao'
  | 'tarefas_comerciais';

export interface CrmReportTable {
  key: CrmReportKey;
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

function fmtMoney(cents: MoneyCents | null): string {
  if (cents === null) return 'Indisponível';
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function fmtPct(pct: number | null): string {
  if (pct === null) return 'Indisponível';
  return `${pct.toFixed(1).replace('.', ',')}%`;
}

export function buildCrmReportTable(
  reportKey: CrmReportKey,
  input: CrmAnalyticsInput
): CrmReportTable {
  const {
    leads,
    opportunities,
    stages,
    channels,
    tasks,
    campaigns,
    campaignInvestments,
    professionals,
    budgets,
    todayIso,
    filters = {},
  } = input;

  const model: CrmAttributionModel =
    filters.attributionModel ?? input.settings?.defaultAttributionModel ?? 'primeira_origem';

  const channelMap = new Map(channels.map((c) => [c.id, c]));
  const profMap = new Map(professionals.map((p) => [p.id, p]));
  const campMap = new Map(campaigns.map((c) => [c.id, c]));
  const stageMap = new Map(stages.map((s) => [s.id, s]));

  const filteredLeads = leads.filter((l) => {
    if (filters.periodStart || filters.periodEnd) {
      if (!isInDateRange(l.firstContactDate, filters.periodStart, filters.periodEnd)) return false;
    }
    if (filters.professionalId && l.interestProfessionalId !== filters.professionalId) return false;
    if (filters.specialty && l.interestSpecialty !== filters.specialty) return false;
    if (filters.campaignId && l.campaignId !== filters.campaignId) return false;
    if (filters.channelId) {
      const ch = resolveLeadAttributionChannelId(l, undefined, model);
      if (filters.channelId === '__unattributed__' ? Boolean(ch) : ch !== filters.channelId) {
        return false;
      }
    }
    return true;
  });

  const filteredLeadIds = new Set(filteredLeads.map((l) => l.id));
  const filteredOpps = opportunities.filter((o) =>
    o.leadId
      ? filteredLeadIds.has(o.leadId)
      : (!filters.professionalId || o.professionalId === filters.professionalId) &&
        (!filters.specialty || o.specialty === filters.specialty) &&
        (!filters.campaignId || o.campaignId === filters.campaignId)
  );

  switch (reportKey) {
    case 'leads_por_origem': {
      const counts = new Map<string, { label: string; count: number; converted: number }>();
      for (const l of filteredLeads) {
        const chId = resolveLeadAttributionChannelId(l, undefined, model);
        const key = chId ?? '__unattributed__';
        const label = chId ? (channelMap.get(chId)?.name ?? 'Canal removido') : 'Não atribuída';
        const prev = counts.get(key) ?? { label, count: 0, converted: 0 };
        prev.count += 1;
        if (l.status === 'convertido') prev.converted += 1;
        counts.set(key, prev);
      }
      return {
        key: reportKey,
        title: 'Leads por Origem de Aquisição',
        subtitle: `Modelo de atribuição: ${model === 'primeira_origem' ? 'Primeira origem' : 'Origem mais recente'}`,
        headers: ['Origem', 'Leads', 'Convertidos', 'Taxa de conversão'],
        rows: Array.from(counts.values())
          .sort((a, b) => b.count - a.count)
          .map((r) => [
            r.label,
            r.count,
            r.converted,
            fmtPct(computeRatioMetric(r.converted, r.count, '').ratePercent),
          ]),
      };
    }

    case 'leads_por_campanha': {
      const counts = new Map<string, { name: string; channel: string; count: number }>();
      for (const l of filteredLeads) {
        const key = l.campaignId ?? '__none__';
        const camp = l.campaignId ? campMap.get(l.campaignId) : undefined;
        const chName = camp ? (channelMap.get(camp.channelId)?.name ?? '—') : 'Sem campanha';
        const prev = counts.get(key) ?? {
          name: camp?.name ?? 'Sem campanha vinculada',
          channel: chName,
          count: 0,
        };
        prev.count += 1;
        counts.set(key, prev);
      }
      return {
        key: reportKey,
        title: 'Leads por Campanha',
        subtitle: 'Distribuição de leads atribuídos por campanha registrada',
        headers: ['Campanha', 'Canal', 'Leads atribuídos'],
        rows: Array.from(counts.values())
          .sort((a, b) => b.count - a.count)
          .map((r) => [r.name, r.channel, r.count]),
      };
    }

    case 'conversao_por_canal': {
      const channelKeys = new Set<string>([
        ...channels.map((c) => c.id),
        '__unattributed__',
      ]);
      const rows: Array<Array<string | number>> = [];
      for (const chKey of channelKeys) {
        const subMetrics = computeCrmCommercialMetrics({
          ...input,
          filters: { ...filters, channelId: chKey },
        });
        if (subMetrics.newLeadsCount === 0 && subMetrics.convertedOpportunitiesCount === 0) continue;
        const label =
          chKey === '__unattributed__'
            ? 'Não atribuída'
            : (channelMap.get(chKey)?.name ?? 'Canal');
        rows.push([
          label,
          subMetrics.newLeadsCount,
          subMetrics.scheduledEvaluationsCount,
          subMetrics.convertedOpportunitiesCount,
          fmtPct(subMetrics.commercialConversionRate.ratePercent),
          fmtMoney(subMetrics.contractedValueCents),
        ]);
      }
      return {
        key: reportKey,
        title: 'Conversão por Canal',
        subtitle: 'Coorte por canal com valores contratados sem dupla contagem',
        headers: [
          'Canal',
          'Leads',
          'Avaliações agendadas',
          'Convertidos',
          'Taxa conversão',
          'Valor contratado',
        ],
        rows,
      };
    }

    case 'conversao_por_profissional': {
      const rows = professionals.map((prof) => {
        const m = computeCrmCommercialMetrics({
          ...input,
          filters: { ...filters, professionalId: prof.id },
        });
        return [
          prof.name,
          prof.specialty,
          m.newLeadsCount,
          m.scheduledEvaluationsCount,
          m.convertedOpportunitiesCount,
          fmtPct(m.commercialConversionRate.ratePercent),
          fmtMoney(m.contractedValueCents),
        ];
      });
      return {
        key: reportKey,
        title: 'Conversão por Profissional',
        subtitle: 'Desempenho comercial segmentado por profissional de interesse',
        headers: [
          'Profissional',
          'Especialidade',
          'Leads',
          'Avaliações',
          'Convertidos',
          'Taxa conversão',
          'Valor contratado',
        ],
        rows,
      };
    }

    case 'oportunidades_por_etapa': {
      const sortedStages = [...stages].sort((a, b) => a.order - b.order);
      return {
        key: reportKey,
        title: 'Oportunidades por Etapa do Funil',
        subtitle: 'Valores estimados são comerciais e não representam receita reconhecida',
        headers: ['Etapa', 'Categoria semântica', 'Oportunidades', 'Valor estimado (comercial)'],
        rows: sortedStages.map((st) => {
          const list = filteredOpps.filter((o) => o.stageId === st.id);
          const est = list.reduce((acc, o) => acc + (o.estimatedValueCents ?? 0), 0);
          return [st.name, CRM_STAGE_SEMANTIC_LABELS[st.semanticCategory], list.length, fmtMoney(est)];
        }),
      };
    }

    case 'motivos_nao_conversao': {
      const lost = filteredOpps.filter((o) => o.status === 'nao_convertida');
      const counts = new Map<CrmNonConversionReason, number>();
      for (const o of lost) {
        const r = o.nonConversionReason ?? 'nao_informado';
        counts.set(r, (counts.get(r) ?? 0) + 1);
      }
      return {
        key: reportKey,
        title: 'Motivos de Não Conversão',
        subtitle: 'Motivos administrativos declarados sem presunções automáticas',
        headers: ['Motivo administrativo', 'Quantidade', 'Participação'],
        rows: Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([reason, count]) => [
            CRM_NON_CONVERSION_REASON_LABELS[reason],
            count,
            fmtPct(computeRatioMetric(count, lost.length, '').ratePercent),
          ]),
      };
    }

    case 'orcamentos_pendentes': {
      const pending = budgets.filter(
        (b) => b.status === 'apresentado' || b.status === 'em_negociacao' || b.status === 'expirado'
      );
      const patientMap = new Map(input.patients.map((p) => [p.id, p]));
      return {
        key: reportKey,
        title: 'Orçamentos Pendentes e em Recuperação',
        subtitle: 'Fonte única sincronizada com o módulo de Orçamentos/Financeiro',
        headers: ['Código', 'Paciente', 'Profissional', 'Situação', 'Validade', 'Valor líquido'],
        rows: pending.map((b) => [
          b.code,
          patientMap.get(b.patientId)?.fullName ?? 'Paciente',
          profMap.get(b.professionalId)?.name ?? 'Profissional',
          b.status,
          b.validUntil ?? 'Sem validade',
          fmtMoney(b.netTotalCents),
        ]),
      };
    }

    case 'investimento_por_campanha': {
      return {
        key: reportKey,
        title: 'Investimento por Campanha',
        subtitle: 'Diferenciação entre orçamento previsto, mídia realizada e custos ampliados',
        headers: [
          'Campanha',
          'Plataforma',
          'Previsto',
          'Mídia realizada',
          'Outros custos realizados',
          'Total realizado',
        ],
        rows: campaigns.map((c) => {
          const invs = campaignInvestments.filter((i) => i.campaignId === c.id && i.kind === 'realizado');
          const media = invs
            .filter((i) => i.category === 'midia')
            .reduce((s, i) => s + i.amountCents, 0);
          const other = invs
            .filter((i) => i.category !== 'midia')
            .reduce((s, i) => s + i.amountCents, 0);
          return [
            c.name,
            c.platform,
            fmtMoney(c.plannedBudgetCents),
            fmtMoney(media),
            fmtMoney(other),
            fmtMoney(media + other),
          ];
        }),
      };
    }

    case 'cpl': {
      return {
        key: reportKey,
        title: 'CPL — Custo por Lead por Campanha',
        subtitle: 'Quando não há leads atribuídos, apresenta Indisponível (nunca zero artificial)',
        headers: ['Campanha', 'Leads atribuídos', 'Mídia realizada', 'CPL Mídia', 'Total aquisição', 'CPL Total'],
        rows: campaigns.map((c) => {
          const m = computeCrmCommercialMetrics({
            ...input,
            filters: { ...filters, campaignId: c.id },
          });
          return [
            c.name,
            m.newLeadsCount,
            fmtMoney(m.mediaInvestmentCents),
            fmtMoney(m.cplMedia.costCents),
            fmtMoney(m.totalAcquisitionInvestmentCents),
            fmtMoney(m.cplTotal.costCents),
          ];
        }),
      };
    }

    case 'cac': {
      const m = computeCrmCommercialMetrics(input);
      return {
        key: reportKey,
        title: 'CAC — Custo de Aquisição de Clientes',
        subtitle: 'Considera exclusivamente novos pacientes adquiridos (exclui pacientes recorrentes)',
        headers: ['Indicador', 'Investimento considerado', 'Novos pacientes', 'CAC', 'Recorrentes excluídos'],
        rows: [
          [
            'CAC de Mídia',
            fmtMoney(m.cacMedia.numeratorCents),
            m.cacMedia.denominator,
            fmtMoney(m.cacMedia.costCents),
            m.recurringPatientConversionsCount,
          ],
          [
            'CAC Ampliado (Mídia + Conteúdo + Agência + Outros)',
            fmtMoney(m.cacExpanded.numeratorCents),
            m.cacExpanded.denominator,
            fmtMoney(m.cacExpanded.costCents),
            m.recurringPatientConversionsCount,
          ],
        ],
      };
    }

    case 'roas': {
      return {
        key: reportKey,
        title: 'ROAS por Campanha',
        subtitle: 'Múltiplo de receita atribuída sobre mídia (NÃO representa lucro)',
        headers: ['Campanha', 'Base de receita', 'Receita atribuída', 'Mídia realizada', 'ROAS'],
        rows: campaigns.map((c) => {
          const m = computeCrmCommercialMetrics({
            ...input,
            filters: { ...filters, campaignId: c.id },
          });
          return [
            c.name,
            m.roas.revenueBasis,
            fmtMoney(m.roas.attributedRevenueCents),
            fmtMoney(m.roas.mediaInvestmentCents),
            m.roas.multiple !== null ? `${m.roas.multiple.toFixed(2).replace('.', ',')}x` : 'Indisponível',
          ];
        }),
      };
    }

    case 'roi_gerencial': {
      const m = computeCrmCommercialMetrics(input);
      return {
        key: reportKey,
        title: 'ROI Gerencial de Marketing',
        subtitle: m.marketingRoi.methodologyNote,
        headers: [
          'Escopo',
          'Margem contribuição (antes aquisição)',
          'Investimento total aquisição',
          'ROI Gerencial',
          'Tipo de apuração',
        ],
        rows: [
          [
            'Consolidado filtrado',
            fmtMoney(m.marketingRoi.attributedContributionMarginBeforeAcquisitionCents),
            fmtMoney(m.marketingRoi.totalAcquisitionInvestmentCents),
            fmtPct(m.marketingRoi.roiPercent),
            !m.marketingRoi.available
              ? 'Dados insuficientes'
              : m.marketingRoi.isEstimated
                ? 'Estimado'
                : 'Apurado (fichas técnicas)',
          ],
        ],
      };
    }

    case 'tempo_conversao': {
      const m = computeCrmCommercialMetrics(input);
      const fmtDays = (v: number | null) => (v === null ? 'Indisponível' : `${v} dias`);
      return {
        key: reportKey,
        title: 'Tempo de Conversão Comercial',
        subtitle: 'Registros incompletos são excluídos (nunca recebem tempo zero artificial)',
        headers: ['Etapa do ciclo', 'Amostra válida', 'Incompletos excluídos', 'Média', 'Mediana'],
        rows: [
          [
            '1º contato → 1ª avaliação',
            m.timeFirstContactToEvaluation.sampleSize,
            m.timeFirstContactToEvaluation.incompleteExcludedCount,
            fmtDays(m.timeFirstContactToEvaluation.meanDays),
            fmtDays(m.timeFirstContactToEvaluation.medianDays),
          ],
          [
            'Avaliação → Contratação',
            m.timeEvaluationToConversion.sampleSize,
            m.timeEvaluationToConversion.incompleteExcludedCount,
            fmtDays(m.timeEvaluationToConversion.meanDays),
            fmtDays(m.timeEvaluationToConversion.medianDays),
          ],
          [
            '1º contato → Conversão',
            m.timeFirstContactToConversion.sampleSize,
            m.timeFirstContactToConversion.incompleteExcludedCount,
            fmtDays(m.timeFirstContactToConversion.meanDays),
            fmtDays(m.timeFirstContactToConversion.medianDays),
          ],
        ],
      };
    }

    case 'tarefas_comerciais': {
      return {
        key: reportKey,
        title: 'Tarefas Comerciais e Follow-up',
        subtitle: 'Prioridade estritamente administrativa (não equivale a classificação clínica)',
        headers: ['Descrição', 'Tipo', 'Responsável', 'Prazo', 'Situação', 'Em atraso'],
        rows: tasks.map((t) => [
          t.description,
          t.type,
          t.responsibleName,
          t.dueDate,
          t.status,
          (t.status === 'pendente' || t.status === 'em_andamento') && t.dueDate < todayIso
            ? 'Sim'
            : 'Não',
        ]),
      };
    }
  }

  // Exhaustiveness safety
  return {
    key: reportKey,
    title: 'Relatório',
    subtitle: '',
    headers: [],
    rows: [],
  };
}

export function getStageSemanticSummary(
  stages: CrmPipelineStage[],
  stageId: EntityId
): string {
  const stage = stages.find((s) => s.id === stageId);
  return stage ? stage.name : 'Etapa';
}
