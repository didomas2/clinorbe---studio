import {
  computeProjectedCashFlow,
  computeRealizedCashFlow,
  ProjectedCashFlowSummary,
  RealizedCashFlowSummary,
} from '@/src/domain/cashFlowRules';
import {
  computeFinancialOverviewMetrics,
  FinancialOverviewMetrics,
} from '@/src/domain/financialReportingRules';
import {
  calculateSimpleBreakEvenRevenue,
  computePricingProfitabilityOverview,
  PricingDashboardOverview,
  ProcedureProfitabilityRow,
  ProfileProfitabilityComparisonRow,
} from '@/src/domain/pricing/profitabilityRules';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import type { AnalyticsGlobalFilters, KpiDataBasis } from '@/src/types/analytics';
import type { MoneyCents } from '@/src/types/models';

export interface CashVsAccrualComparison {
  periodStart: string;
  periodEnd: string;
  /** Faturamento reconhecido por competência (títulos não cancelados). */
  recognizedBillingCents: MoneyCents;
  /** Recebimentos efetivos no caixa (exclui transferências internas). */
  effectiveReceiptsCents: MoneyCents;
  /** Diferença competência - caixa (valores faturados ainda em carteira ou recebidos fora do período). */
  billingMinusReceiptsGapCents: MoneyCents;
  /** Despesas reconhecidas por competência (contas a pagar + comissões + taxas de cartão). */
  recognizedExpensesTotalCents: MoneyCents;
  /** Pagamentos efetivos no caixa (exclui transferências internas). */
  effectivePaymentsCents: MoneyCents;
  /** Resultado de caixa operacional = recebimentos efetivos - pagamentos efetivos (exclui transferências). */
  cashResultCents: MoneyCents;
  /** Resultado gerencial por competência (não é DRE contábil oficial). */
  managerialAccrualResultCents: MoneyCents;
  /** Transferências internas do período exibidas em separado (NUNCA somam receita nem despesa). */
  internalTransfersInCents: MoneyCents;
  internalTransfersOutCents: MoneyCents;
  openReceivablesCents: MoneyCents;
  overdueReceivablesCents: MoneyCents;
  openPayablesCents: MoneyCents;
  overduePayablesCents: MoneyCents;
  availableCashBalanceCents: MoneyCents;
  averageTicketCents: MoneyCents | null;
  billedTitlesCount: number;
  dataBasis: KpiDataBasis;
}

export interface OwnVsThirdPartyRevenueSummary {
  totalOrganizationGrossReferenceCents: MoneyCents;
  totalProfileOwnRevenueCents: MoneyCents;
  totalThirdPartyRetainedCents: MoneyCents;
  ownRevenueProfilesCount: number;
  thirdPartyOrPartnerProfilesCount: number;
  dataBasis: KpiDataBasis;
  methodologyNote: string;
}

export interface FinancialIntelligenceSummary {
  periodStart: string;
  periodEnd: string;
  financialOverview: FinancialOverviewMetrics;
  realizedCashFlow: RealizedCashFlowSummary;
  projectedCashFlow: ProjectedCashFlowSummary;
  pricingOverview: PricingDashboardOverview;
  cashVsAccrual: CashVsAccrualComparison;
  breakEven: {
    reachable: boolean;
    monthlyFixedCostCents: MoneyCents;
    weightedContributionMarginPercent: number | null;
    breakEvenRevenueCents: MoneyCents | null;
    recognizedCoveragePercent: number | null;
    reason?: string;
    dataBasis: KpiDataBasis;
  };
  ownVsThirdParty: OwnVsThirdPartyRevenueSummary;
  topProfitableProcedures: ProcedureProfitabilityRow[];
  lowMarginProcedures: ProcedureProfitabilityRow[];
  profileComparisons: ProfileProfitabilityComparisonRow[];
  methodologyDisclaimers: string[];
}

/**
 * Reutiliza integralmente os motores de domínio de Finanças (`financialReportingRules`, `cashFlowRules`)
 * e Precificação (`profitabilityRules`) sem fórmulas concorrentes.
 * Separa explicitamente:
 * - Competência (apurado) vs Caixa (apurado) vs Projeção (previsto) vs Rentabilidade/PE (estimado)
 * - Receita própria vs Receita bruta de terceiros / clínicas parceiras
 * - Transferências internas excluídas de receitas, despesas e resultado de caixa (Testes 8 e 9).
 */
export function computeFinancialIntelligenceSummary(
  snapshot: ClinicDataSnapshot,
  filters: AnalyticsGlobalFilters,
  todayIso: string
): FinancialIntelligenceSummary {
  const { periodStart, periodEnd, professionalId, careStructureProfileId, specialty } = filters;

  const financialOverview = computeFinancialOverviewMetrics(
    snapshot,
    periodStart,
    periodEnd,
    todayIso
  );

  const realizedCashFlow = computeRealizedCashFlow(
    snapshot.financialAccounts ?? [],
    snapshot.financialMovements ?? [],
    {
      startDate: periodStart,
      endDate: periodEnd,
    }
  );

  const projectedCashFlow = computeProjectedCashFlow({
    receivableTitles: snapshot.receivableTitles ?? [],
    cardSettlements: snapshot.cardSettlements ?? [],
    payableTitles: snapshot.payableTitles ?? [],
    patients: snapshot.patients ?? [],
    suppliers: snapshot.suppliers ?? [],
    startDate: periodStart,
    endDate: periodEnd,
    referenceDateIso: todayIso,
  });

  const pricingOverview = computePricingProfitabilityOverview({
    profiles: snapshot.careStructureProfiles ?? [],
    costItems: snapshot.pricingCostItems ?? [],
    capacityConfigs: snapshot.productiveCapacityConfigs ?? [],
    technicalSheets: snapshot.procedureTechnicalSheets ?? [],
    snapshots: snapshot.pricingSnapshots ?? [],
    procedures: snapshot.procedures ?? [],
    professionals: snapshot.professionals ?? [],
    budgets: snapshot.budgets ?? [],
    receivableTitles: snapshot.receivableTitles ?? [],
    receiptRecords: snapshot.receiptRecords ?? [],
    commissionEntries: snapshot.commissionEntries ?? [],
    settings: snapshot.pricingSettings,
    periodStart,
    periodEnd,
    profileFilterId: careStructureProfileId ?? 'all',
    professionalFilterId: professionalId ?? 'all',
    specialtyFilter: specialty ?? 'all',
  });

  const hasFinancialRecords =
    (snapshot.receivableTitles ?? []).length > 0 ||
    (snapshot.payableTitles ?? []).length > 0 ||
    (snapshot.financialMovements ?? []).length > 0;

  const cashVsAccrual: CashVsAccrualComparison = {
    periodStart,
    periodEnd,
    recognizedBillingCents: financialOverview.recognizedBillingCents,
    effectiveReceiptsCents: financialOverview.effectiveReceiptsCents,
    billingMinusReceiptsGapCents:
      financialOverview.recognizedBillingCents - financialOverview.effectiveReceiptsCents,
    recognizedExpensesTotalCents: financialOverview.recognizedExpensesTotalCents,
    effectivePaymentsCents: financialOverview.effectivePaymentsCents,
    cashResultCents: financialOverview.cashResultCents,
    managerialAccrualResultCents: financialOverview.managerialResultCents,
    internalTransfersInCents: realizedCashFlow.transfersInCents,
    internalTransfersOutCents: realizedCashFlow.transfersOutCents,
    openReceivablesCents: financialOverview.openReceivablesCents,
    overdueReceivablesCents: financialOverview.overdueReceivablesCents,
    openPayablesCents: financialOverview.openPayablesCents,
    overduePayablesCents: financialOverview.overduePayablesCents,
    availableCashBalanceCents: financialOverview.availableAccountsBalanceCents,
    averageTicketCents:
      financialOverview.billedTitlesCount > 0 ? financialOverview.averageTicketCents : null,
    billedTitlesCount: financialOverview.billedTitlesCount,
    dataBasis: hasFinancialRecords ? 'apurado' : 'indisponivel',
  };

  // Break-even strictly via pricing engine (`calculateSimpleBreakEvenRevenue`)
  const hasBreakEvenInputs =
    pricingOverview.profileComparisons.length > 0 &&
    (pricingOverview.monthlyFixedCostCents > 0 || pricingOverview.averageContributionMarginBp > 0);

  const simpleBe = calculateSimpleBreakEvenRevenue({
    monthlyFixedCostCents: pricingOverview.monthlyFixedCostCents,
    contributionMarginBp: pricingOverview.averageContributionMarginBp,
  });

  const weightedCmPercent =
    pricingOverview.averageContributionMarginBp > 0
      ? Math.round(pricingOverview.averageContributionMarginBp) / 100
      : null;

  const breakEvenRevenueCents =
    hasBreakEvenInputs && simpleBe.reachable ? simpleBe.breakEvenRevenueCents : null;

  const recognizedCoveragePercent =
    breakEvenRevenueCents !== null && breakEvenRevenueCents > 0
      ? Math.round((financialOverview.recognizedBillingCents / breakEvenRevenueCents) * 10000) / 100
      : null;

  // Separate own revenue vs third-party / partner gross revenue explicitly
  let totalOrganizationGrossReferenceCents = 0;
  let totalProfileOwnRevenueCents = 0;
  let ownRevenueProfilesCount = 0;
  let thirdPartyOrPartnerProfilesCount = 0;

  for (const profComp of pricingOverview.profileComparisons) {
    totalOrganizationGrossReferenceCents += profComp.organizationGrossRevenueCents;
    totalProfileOwnRevenueCents += profComp.profileOwnRevenueCents;
    if (profComp.isOwnRevenueModel) {
      ownRevenueProfilesCount += 1;
    } else {
      thirdPartyOrPartnerProfilesCount += 1;
    }
  }

  const totalThirdPartyRetainedCents = Math.max(
    0,
    totalOrganizationGrossReferenceCents - totalProfileOwnRevenueCents
  );

  const ownVsThirdParty: OwnVsThirdPartyRevenueSummary = {
    totalOrganizationGrossReferenceCents,
    totalProfileOwnRevenueCents,
    totalThirdPartyRetainedCents,
    ownRevenueProfilesCount,
    thirdPartyOrPartnerProfilesCount,
    dataBasis: pricingOverview.profileComparisons.length > 0 ? 'estimado' : 'indisponivel',
    methodologyNote:
      'Estruturas de clínica de terceiros, repasse percentual ou honorário hospitalar mantêm a receita bruta cobrada do paciente separada da receita própria efetivamente retida pelo profissional/perfil.',
  };

  const sortedByMargin = [...pricingOverview.procedureRows].sort(
    (a, b) => b.estimatedContributionMarginCents - a.estimatedContributionMarginCents
  );

  return {
    periodStart,
    periodEnd,
    financialOverview,
    realizedCashFlow,
    projectedCashFlow,
    pricingOverview,
    cashVsAccrual,
    breakEven: {
      reachable: hasBreakEvenInputs && simpleBe.reachable,
      monthlyFixedCostCents: pricingOverview.monthlyFixedCostCents,
      weightedContributionMarginPercent: weightedCmPercent,
      breakEvenRevenueCents,
      recognizedCoveragePercent,
      reason: hasBreakEvenInputs
        ? simpleBe.reason
        : 'Configure custos fixos e fichas técnicas no módulo de Precificação para estimar o ponto de equilíbrio.',
      dataBasis: hasBreakEvenInputs && simpleBe.reachable ? 'estimado' : 'indisponivel',
    },
    ownVsThirdParty,
    topProfitableProcedures: sortedByMargin.slice(0, 8),
    lowMarginProcedures: pricingOverview.procedureRows.filter((r) => r.lowMarginAlert),
    profileComparisons: pricingOverview.profileComparisons,
    methodologyDisclaimers: [
      'Faturamento reconhecido (competência) e recebimentos efetivos (caixa) são apresentados separadamente e nunca somados.',
      'Transferências entre contas próprias não entram em receitas, despesas nem no resultado operacional de caixa.',
      'Resultado de caixa operacional não representa lucro líquido contábil nem substitui DRE fiscal oficial.',
      'Margem de contribuição, ponto de equilíbrio e rentabilidade por procedimento são marcados explicitamente como ESTIMADOS quando apoiados em fichas técnicas e custos alocados do módulo de Precificação.',
    ],
  };
}
