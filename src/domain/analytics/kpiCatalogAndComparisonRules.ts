import { computeCrmCommercialMetrics } from '@/src/domain/crm/crmAnalyticsAndAttributionRules';
import { computeInventoryDashboardKpis } from '@/src/domain/inventory/inventoryCountAndReportingRules';
import { computeSurgicalDashboardMetrics } from '@/src/domain/surgery/surgicalCaseRules';
import { addDaysToIsoDate, isValidCivilDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import type {
  AnalyticsGlobalFilters,
  KpiDataBasis,
  KpiDomainCategory,
  KpiFormatKind,
} from '@/src/types/analytics';
import {
  computeFinancialIntelligenceSummary,
  FinancialIntelligenceSummary,
} from './financialIntelligenceRules';
import {
  AgendaProductivityMetrics,
  computeAgendaProductivityMetrics,
} from './productivityAndCapacityRules';

export interface PeriodVariationResult {
  currentValue: number | null;
  previousValue: number | null;
  absoluteChange: number | null;
  /** Variação percentual arredondada em 2 casas decimais, ou null quando base anterior = 0 ou indisponível. */
  percentChange: number | null;
  isAvailable: boolean;
  reason?: string;
}

/**
 * Calcula variação percentual entre período atual e período anterior.
 * - Teste obrigatório 3: 20.000 -> 25.000 = +25%.
 * - Teste obrigatório 4: período anterior === 0 => percentChange = null (NUNCA Infinity ou NaN).
 */
export function computePeriodVariation(
  currentValue: number | null,
  previousValue: number | null
): PeriodVariationResult {
  if (
    currentValue === null ||
    previousValue === null ||
    !Number.isFinite(currentValue) ||
    !Number.isFinite(previousValue)
  ) {
    return {
      currentValue,
      previousValue,
      absoluteChange: null,
      percentChange: null,
      isAvailable: false,
      reason: 'Dados insuficientes em um dos períodos para comparação.',
    };
  }

  const absoluteChange = Math.round((currentValue - previousValue) * 100) / 100;

  if (previousValue === 0) {
    return {
      currentValue,
      previousValue,
      absoluteChange,
      percentChange: null,
      isAvailable: false,
      reason: 'Período anterior zerado: variação percentual matematicamente indisponível.',
    };
  }

  const pct = Math.round(((currentValue - previousValue) / Math.abs(previousValue)) * 10000) / 100;
  return {
    currentValue,
    previousValue,
    absoluteChange,
    percentChange: pct,
    isAvailable: true,
  };
}

function diffDaysInclusive(startIso: string, endIso: string): number {
  if (!isValidCivilDate(startIso) || !isValidCivilDate(endIso) || startIso > endIso) return 1;
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
}

/**
 * Deriva o período imediatamente anterior com a mesma duração em dias civis.
 */
export function computePreviousComparisonPeriod(
  periodStart: string,
  periodEnd: string
): { previousStart: string; previousEnd: string; durationDays: number; isValid: boolean } {
  if (!isValidCivilDate(periodStart) || !isValidCivilDate(periodEnd) || periodStart > periodEnd) {
    return {
      previousStart: '',
      previousEnd: '',
      durationDays: 0,
      isValid: false,
    };
  }
  const durationDays = diffDaysInclusive(periodStart, periodEnd);
  const previousEnd = addDaysToIsoDate(periodStart, -1);
  const previousStart = addDaysToIsoDate(periodStart, -durationDays);
  return { previousStart, previousEnd, durationDays, isValid: true };
}

export interface KpiCatalogDefinition {
  id: string;
  title: string;
  domain: KpiDomainCategory;
  format: KpiFormatKind;
  defaultDataBasis: KpiDataBasis;
  formulaSummary: string;
  sourceModuleLabel: string;
  sourceRoute: string;
  higherIsBetter: boolean | null;
}

export const KPI_CATALOG: readonly KpiCatalogDefinition[] = [
  {
    id: 'fin_recognized_billing',
    title: 'Faturamento reconhecido (competência)',
    domain: 'financeiro',
    format: 'currency_cents',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Soma de netAmountCents dos títulos a receber não cancelados com competência no período.',
    sourceModuleLabel: 'Financeiro',
    sourceRoute: '/financeiro',
    higherIsBetter: true,
  },
  {
    id: 'fin_effective_receipts',
    title: 'Recebimentos efetivos (caixa)',
    domain: 'financeiro',
    format: 'currency_cents',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Entradas operacionais liquidadas no caixa no período (exclui transferências internas).',
    sourceModuleLabel: 'Financeiro',
    sourceRoute: '/financeiro',
    higherIsBetter: true,
  },
  {
    id: 'fin_effective_payments',
    title: 'Pagamentos efetivos (caixa)',
    domain: 'financeiro',
    format: 'currency_cents',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Saídas operacionais liquidadas no caixa no período (exclui transferências internas).',
    sourceModuleLabel: 'Financeiro',
    sourceRoute: '/financeiro',
    higherIsBetter: false,
  },
  {
    id: 'fin_cash_result',
    title: 'Resultado operacional de caixa',
    domain: 'financeiro',
    format: 'currency_cents',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Recebimentos efetivos menos pagamentos efetivos (exclui transferências internas; ≠ lucro contábil).',
    sourceModuleLabel: 'Financeiro',
    sourceRoute: '/financeiro',
    higherIsBetter: true,
  },
  {
    id: 'fin_overdue_receivables',
    title: 'Inadimplência / Recebíveis em atraso',
    domain: 'financeiro',
    format: 'currency_cents',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Saldo aberto de parcelas a receber vencidas antes da data de referência.',
    sourceModuleLabel: 'Financeiro',
    sourceRoute: '/financeiro',
    higherIsBetter: false,
  },
  {
    id: 'fin_average_ticket',
    title: 'Ticket médio por título faturado',
    domain: 'financeiro',
    format: 'currency_cents',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Faturamento reconhecido dividido pela quantidade de títulos faturados no período.',
    sourceModuleLabel: 'Financeiro',
    sourceRoute: '/financeiro',
    higherIsBetter: true,
  },
  {
    id: 'op_agenda_occupancy',
    title: 'Taxa de ocupação da agenda',
    domain: 'operacional',
    format: 'percent',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Horas agendadas (união sem sobreposição) ÷ horas disponíveis líquidas de bloqueios restritivos.',
    sourceModuleLabel: 'Agenda',
    sourceRoute: '/agenda',
    higherIsBetter: true,
  },
  {
    id: 'op_attended_hours',
    title: 'Horas efetivamente atendidas',
    domain: 'operacional',
    format: 'hours',
    defaultDataBasis: 'apurado',
    formulaSummary: 'União de intervalos de agendamentos com status "Concluído" no período.',
    sourceModuleLabel: 'Agenda',
    sourceRoute: '/agenda',
    higherIsBetter: true,
  },
  {
    id: 'op_no_show_rate',
    title: 'Taxa de faltas (no-show)',
    domain: 'operacional',
    format: 'percent',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Atendimentos "Não compareceu" ÷ atendimentos não cancelados no período.',
    sourceModuleLabel: 'Agenda',
    sourceRoute: '/agenda',
    higherIsBetter: false,
  },
  {
    id: 'op_cancellation_rate',
    title: 'Taxa de cancelamento',
    domain: 'operacional',
    format: 'percent',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Atendimentos "Cancelado" ÷ total de agendamentos no período.',
    sourceModuleLabel: 'Agenda',
    sourceRoute: '/agenda',
    higherIsBetter: false,
  },
  {
    id: 'op_new_patients_attended',
    title: 'Novos pacientes atendidos',
    domain: 'operacional',
    format: 'integer',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Pacientes cujo primeiro atendimento "Concluído" ocorreu no período (distinto de cadastro).',
    sourceModuleLabel: 'Pacientes',
    sourceRoute: '/pacientes',
    higherIsBetter: true,
  },
  {
    id: 'eco_contribution_margin',
    title: 'Margem de contribuição ponderada',
    domain: 'economico',
    format: 'percent',
    defaultDataBasis: 'estimado',
    formulaSummary: 'Margem de contribuição média ponderada pelo mix de receitas e fichas técnicas ativas.',
    sourceModuleLabel: 'Precificação',
    sourceRoute: '/precificacao',
    higherIsBetter: true,
  },
  {
    id: 'eco_break_even_revenue',
    title: 'Ponto de equilíbrio mensal estimado',
    domain: 'economico',
    format: 'currency_cents',
    defaultDataBasis: 'estimado',
    formulaSummary: 'Custos fixos mensais alocados ÷ margem de contribuição percentual ponderada.',
    sourceModuleLabel: 'Precificação',
    sourceRoute: '/precificacao',
    higherIsBetter: false,
  },
  {
    id: 'crm_leads_period',
    title: 'Leads captados no período',
    domain: 'comercial',
    format: 'integer',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Contatos comerciais (leads) cuja data de primeiro contato está no período.',
    sourceModuleLabel: 'CRM',
    sourceRoute: '/crm',
    higherIsBetter: true,
  },
  {
    id: 'crm_lead_to_patient_conversion',
    title: 'Conversão lead → paciente',
    domain: 'comercial',
    format: 'percent',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Leads da coorte convertidos em paciente ÷ total de leads elegíveis do período.',
    sourceModuleLabel: 'CRM',
    sourceRoute: '/crm',
    higherIsBetter: true,
  },
  {
    id: 'crm_cac_cents',
    title: 'CAC (Custo de Aquisição de Cliente)',
    domain: 'comercial',
    format: 'currency_cents',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Investimento de aquisição atribuível ÷ novos pacientes efetivamente adquiridos (exclui recorrentes).',
    sourceModuleLabel: 'CRM',
    sourceRoute: '/crm',
    higherIsBetter: false,
  },
  {
    id: 'surg_performed_period',
    title: 'Cirurgias realizadas no período',
    domain: 'cirurgico',
    format: 'integer',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Casos cirúrgicos com confirmação de realização/pós-op/encerramento no período.',
    sourceModuleLabel: 'Cirurgias',
    sourceRoute: '/cirurgias',
    higherIsBetter: true,
  },
  {
    id: 'surg_preop_pendings',
    title: 'Cirurgias com pendência pré-operatória',
    domain: 'cirurgico',
    format: 'integer',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Casos em planejamento/preparação/programados com itens pré-operatórios em aberto.',
    sourceModuleLabel: 'Cirurgias',
    sourceRoute: '/cirurgias',
    higherIsBetter: false,
  },
  {
    id: 'inv_own_stock_value',
    title: 'Valor gerencial do estoque próprio',
    domain: 'estoque',
    format: 'currency_cents',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Valoração dos saldos de propriedade própria (EXCLUI consignados, hospitalares e terceiros).',
    sourceModuleLabel: 'Estoque',
    sourceRoute: '/estoque',
    higherIsBetter: null,
  },
  {
    id: 'inv_below_min_count',
    title: 'Itens abaixo do estoque mínimo',
    domain: 'estoque',
    format: 'integer',
    defaultDataBasis: 'apurado',
    formulaSummary: 'Produtos ativos cujo saldo próprio disponível está abaixo do estoque mínimo definido.',
    sourceModuleLabel: 'Estoque',
    sourceRoute: '/estoque',
    higherIsBetter: false,
  },
];

export interface EvaluatedKpiItem {
  definition: KpiCatalogDefinition;
  value: number | null;
  previousValue: number | null;
  dataBasis: KpiDataBasis;
  variation: PeriodVariationResult;
  availabilityNote?: string;
}

export interface ExecutiveKpiSnapshot {
  periodStart: string;
  periodEnd: string;
  previousPeriodStart: string;
  previousPeriodEnd: string;
  kpis: EvaluatedKpiItem[];
  kpiById: Record<string, EvaluatedKpiItem>;
  productivity: AgendaProductivityMetrics;
  previousProductivity: AgendaProductivityMetrics;
  financialIntelligence: FinancialIntelligenceSummary;
  previousFinancialIntelligence: FinancialIntelligenceSummary;
  surgicalMetrics: ReturnType<typeof computeSurgicalDashboardMetrics>;
  inventoryKpis: ReturnType<typeof computeInventoryDashboardKpis>;
  crmMetrics: ReturnType<typeof computeCrmCommercialMetrics>;
}

export function computeExecutiveKpiSnapshot(
  snapshot: ClinicDataSnapshot,
  filters: AnalyticsGlobalFilters,
  todayIso: string
): ExecutiveKpiSnapshot {
  const { periodStart, periodEnd } = filters;
  const { previousStart, previousEnd } = computePreviousComparisonPeriod(periodStart, periodEnd);
  const prevFilters: AnalyticsGlobalFilters = {
    ...filters,
    periodStart: previousStart,
    periodEnd: previousEnd,
  };

  // Current period engines (100% reusing domain services — zero competing formulas)
  const productivity = computeAgendaProductivityMetrics(snapshot, filters);
  const previousProductivity = computeAgendaProductivityMetrics(snapshot, prevFilters);

  const financialIntelligence = computeFinancialIntelligenceSummary(snapshot, filters, todayIso);
  const previousFinancialIntelligence = computeFinancialIntelligenceSummary(
    snapshot,
    prevFilters,
    todayIso
  );

  const activeProfFilter =
    filters.professionalId && filters.professionalId !== 'all' ? filters.professionalId : undefined;
  const activeSpecialtyFilter =
    filters.specialty && filters.specialty !== 'all' ? filters.specialty : undefined;

  const filteredSurgicalCases = (snapshot.surgicalCases ?? []).filter((c) => {
    if (activeProfFilter && c.responsibleProfessionalId !== activeProfFilter) return false;
    if (activeSpecialtyFilter && c.specialty !== activeSpecialtyFilter) return false;
    return true;
  });

  const surgicalMetrics = computeSurgicalDashboardMetrics({
    cases: filteredSurgicalCases,
    followUpPlans: snapshot.postOpFollowUpPlans ?? [],
    complications: snapshot.postOpComplications ?? [],
    todayIso,
    periodStartIso: periodStart,
    periodEndIso: periodEnd,
  });

  const prevSurgicalMetrics = computeSurgicalDashboardMetrics({
    cases: filteredSurgicalCases,
    followUpPlans: snapshot.postOpFollowUpPlans ?? [],
    complications: snapshot.postOpComplications ?? [],
    todayIso,
    periodStartIso: previousStart,
    periodEndIso: previousEnd,
  });

  const inventoryKpis = computeInventoryDashboardKpis({
    organizationId: snapshot.selectedOrganizationId,
    products: snapshot.inventoryProducts ?? [],
    locations: snapshot.inventoryLocations ?? [],
    lots: snapshot.inventoryLots ?? [],
    movements: snapshot.inventoryMovements ?? [],
    reservations: snapshot.inventoryReservations ?? [],
    purchaseOrders: snapshot.purchaseOrders ?? [],
    settings: snapshot.inventorySettings,
    referenceIsoDate: todayIso,
  });

  const crmMetrics = computeCrmCommercialMetrics({
    leads: snapshot.crmLeads ?? [],
    opportunities: snapshot.crmOpportunities ?? [],
    stages: snapshot.crmPipelineStages ?? [],
    channels: snapshot.crmAcquisitionChannels ?? [],
    contactLogs: snapshot.crmContactLogs ?? [],
    tasks: snapshot.crmTasks ?? [],
    campaigns: snapshot.crmCampaigns ?? [],
    campaignInvestments: snapshot.crmCampaignInvestments ?? [],
    patients: snapshot.patients ?? [],
    professionals: snapshot.professionals ?? [],
    appointments: snapshot.appointments ?? [],
    budgets: snapshot.budgets ?? [],
    receivableTitles: snapshot.receivableTitles ?? [],
    receiptRecords: snapshot.receiptRecords ?? [],
    technicalSheets: snapshot.procedureTechnicalSheets ?? [],
    settings: snapshot.crmSettings,
    todayIso,
    filters: {
      periodStart,
      periodEnd,
      professionalId: activeProfFilter,
      specialty: activeSpecialtyFilter,
    },
  });

  const prevCrmMetrics = computeCrmCommercialMetrics({
    leads: snapshot.crmLeads ?? [],
    opportunities: snapshot.crmOpportunities ?? [],
    stages: snapshot.crmPipelineStages ?? [],
    channels: snapshot.crmAcquisitionChannels ?? [],
    contactLogs: snapshot.crmContactLogs ?? [],
    tasks: snapshot.crmTasks ?? [],
    campaigns: snapshot.crmCampaigns ?? [],
    campaignInvestments: snapshot.crmCampaignInvestments ?? [],
    patients: snapshot.patients ?? [],
    professionals: snapshot.professionals ?? [],
    appointments: snapshot.appointments ?? [],
    budgets: snapshot.budgets ?? [],
    receivableTitles: snapshot.receivableTitles ?? [],
    receiptRecords: snapshot.receiptRecords ?? [],
    technicalSheets: snapshot.procedureTechnicalSheets ?? [],
    settings: snapshot.crmSettings,
    todayIso,
    filters: {
      periodStart: previousStart,
      periodEnd: previousEnd,
      professionalId: activeProfFilter,
      specialty: activeSpecialtyFilter,
    },
  });

  const defById = new Map(KPI_CATALOG.map((d) => [d.id, d]));

  const makeItem = (
    id: string,
    value: number | null,
    previousValue: number | null,
    basisOverride?: KpiDataBasis,
    availabilityNote?: string
  ): EvaluatedKpiItem => {
    const definition = defById.get(id)!;
    const resolvedBasis: KpiDataBasis =
      value === null ? 'indisponivel' : (basisOverride ?? definition.defaultDataBasis);
    return {
      definition,
      value,
      previousValue,
      dataBasis: resolvedBasis,
      variation: computePeriodVariation(value, previousValue),
      availabilityNote,
    };
  };

  const hasInventoryProducts = (snapshot.inventoryProducts ?? []).some(
    (p) => p.organizationId === snapshot.selectedOrganizationId && p.active
  );

  const kpis: EvaluatedKpiItem[] = [
    makeItem(
      'fin_recognized_billing',
      financialIntelligence.cashVsAccrual.dataBasis === 'indisponivel'
        ? null
        : financialIntelligence.financialOverview.recognizedBillingCents,
      previousFinancialIntelligence.cashVsAccrual.dataBasis === 'indisponivel'
        ? null
        : previousFinancialIntelligence.financialOverview.recognizedBillingCents
    ),
    makeItem(
      'fin_effective_receipts',
      financialIntelligence.cashVsAccrual.dataBasis === 'indisponivel'
        ? null
        : financialIntelligence.financialOverview.effectiveReceiptsCents,
      previousFinancialIntelligence.cashVsAccrual.dataBasis === 'indisponivel'
        ? null
        : previousFinancialIntelligence.financialOverview.effectiveReceiptsCents
    ),
    makeItem(
      'fin_effective_payments',
      financialIntelligence.cashVsAccrual.dataBasis === 'indisponivel'
        ? null
        : financialIntelligence.financialOverview.effectivePaymentsCents,
      previousFinancialIntelligence.cashVsAccrual.dataBasis === 'indisponivel'
        ? null
        : previousFinancialIntelligence.financialOverview.effectivePaymentsCents
    ),
    makeItem(
      'fin_cash_result',
      financialIntelligence.cashVsAccrual.dataBasis === 'indisponivel'
        ? null
        : financialIntelligence.financialOverview.cashResultCents,
      previousFinancialIntelligence.cashVsAccrual.dataBasis === 'indisponivel'
        ? null
        : previousFinancialIntelligence.financialOverview.cashResultCents
    ),
    makeItem(
      'fin_overdue_receivables',
      financialIntelligence.cashVsAccrual.dataBasis === 'indisponivel'
        ? null
        : financialIntelligence.financialOverview.overdueReceivablesCents,
      null
    ),
    makeItem(
      'fin_average_ticket',
      financialIntelligence.cashVsAccrual.averageTicketCents,
      previousFinancialIntelligence.cashVsAccrual.averageTicketCents,
      undefined,
      financialIntelligence.cashVsAccrual.averageTicketCents === null
        ? 'Nenhum título faturado no período.'
        : undefined
    ),
    makeItem(
      'op_agenda_occupancy',
      productivity.occupancyRatePercent,
      previousProductivity.occupancyRatePercent,
      productivity.occupancyDataBasis,
      productivity.occupancyRatePercent === null
        ? 'Configure disponibilidades de agenda para calcular ocupação.'
        : undefined
    ),
    makeItem(
      'op_attended_hours',
      productivity.attendedHours,
      previousProductivity.attendedHours
    ),
    makeItem(
      'op_no_show_rate',
      productivity.noShowRatePercent,
      previousProductivity.noShowRatePercent,
      undefined,
      productivity.noShowRatePercent === null
        ? 'Nenhum agendamento elegível no período.'
        : undefined
    ),
    makeItem(
      'op_cancellation_rate',
      productivity.cancellationRatePercent,
      previousProductivity.cancellationRatePercent,
      undefined,
      productivity.cancellationRatePercent === null
        ? 'Nenhum agendamento no período.'
        : undefined
    ),
    makeItem(
      'op_new_patients_attended',
      productivity.newlyAttendedPatientsCount,
      previousProductivity.newlyAttendedPatientsCount
    ),
    makeItem(
      'eco_contribution_margin',
      financialIntelligence.breakEven.weightedContributionMarginPercent,
      null,
      financialIntelligence.breakEven.weightedContributionMarginPercent === null
        ? 'indisponivel'
        : 'estimado',
      financialIntelligence.breakEven.weightedContributionMarginPercent === null
        ? 'Cadastre fichas técnicas em Precificação para estimar a margem.'
        : 'Estimado com base em fichas técnicas e perfil de atendimento.'
    ),
    makeItem(
      'eco_break_even_revenue',
      financialIntelligence.breakEven.breakEvenRevenueCents,
      null,
      financialIntelligence.breakEven.dataBasis,
      financialIntelligence.breakEven.reason
    ),
    makeItem('crm_leads_period', crmMetrics.newLeadsCount, prevCrmMetrics.newLeadsCount),
    makeItem(
      'crm_lead_to_patient_conversion',
      crmMetrics.commercialConversionRate.ratePercent,
      prevCrmMetrics.commercialConversionRate.ratePercent,
      undefined,
      !crmMetrics.commercialConversionRate.available
        ? 'Sem leads elegíveis no período para taxa de conversão.'
        : undefined
    ),
    makeItem(
      'crm_cac_cents',
      crmMetrics.cacExpanded.costCents,
      prevCrmMetrics.cacExpanded.costCents,
      undefined,
      !crmMetrics.cacExpanded.available
        ? 'Sem novos pacientes adquiridos ou investimento atribuível no período.'
        : undefined
    ),
    makeItem(
      'surg_performed_period',
      surgicalMetrics.performedInPeriodCount,
      prevSurgicalMetrics.performedInPeriodCount
    ),
    makeItem('surg_preop_pendings', surgicalMetrics.withPreOpPendingsCount, null),
    makeItem(
      'inv_own_stock_value',
      hasInventoryProducts ? inventoryKpis.ownStockManagerialValueCents : null,
      null,
      hasInventoryProducts ? 'apurado' : 'indisponivel',
      hasInventoryProducts
        ? 'Exclui explicitamente materiais consignados, hospitalares ou de terceiros.'
        : 'Nenhum produto ativo cadastrado no estoque.'
    ),
    makeItem(
      'inv_below_min_count',
      hasInventoryProducts ? inventoryKpis.belowMinProductsCount : null,
      null,
      hasInventoryProducts ? 'apurado' : 'indisponivel'
    ),
  ];

  const kpiById: Record<string, EvaluatedKpiItem> = {};
  for (const item of kpis) {
    kpiById[item.definition.id] = item;
  }

  return {
    periodStart,
    periodEnd,
    previousPeriodStart: previousStart,
    previousPeriodEnd: previousEnd,
    kpis,
    kpiById,
    productivity,
    previousProductivity,
    financialIntelligence,
    previousFinancialIntelligence,
    surgicalMetrics,
    inventoryKpis,
    crmMetrics,
  };
}
