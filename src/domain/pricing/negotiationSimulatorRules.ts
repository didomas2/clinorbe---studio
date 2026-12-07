import {
  BasisPoints,
  MoneyCents,
  NegotiationDiscountMode,
  NegotiationMarginZone,
  ProportionalDeductionBase,
  ProportionalDeductionRule,
} from '@/src/types/models';
import {
  AppliedDeductionResult,
  calculateProcedurePricing,
  evaluateMetricsForPrice,
} from './pricingEngine';

export const NEGOTIATION_ZONE_LABELS: Record<NegotiationMarginZone, string> = {
  acima_alvo: 'Acima ou igual ao preço-alvo',
  abaixo_alvo: 'Abaixo do preço-alvo (cobre custos com margem reduzida)',
  abaixo_cobertura: 'Abaixo do preço de cobertura dos custos considerados',
  abaixo_variavel: 'Crítico: abaixo dos custos variáveis atribuíveis',
};

export interface NegotiationSimulationInput {
  hourlyFixedCostCents: MoneyCents;
  durationMinutes: number;
  directVariableCostCents: MoneyCents;
  directStructureRentalCents?: MoneyCents;
  structureRentalAlreadyInFixedPool?: boolean;
  additionalProfessionalRemunerationCents?: MoneyCents;
  remunerationAlreadyInFixedPool?: boolean;
  thirdPartyPatientCostCents?: MoneyCents;
  listPriceCents: MoneyCents;
  discountMode: NegotiationDiscountMode;
  discountValueCents: MoneyCents;
  discountBp: BasisPoints;
  /** Quando definido explicitamente (> 0), prevalece como preço negociado final. */
  explicitNegotiatedPriceCents?: MoneyCents;
  taxRateBp: BasisPoints;
  taxBase?: ProportionalDeductionBase;
  /** Taxa de processamento da operadora/maquininha (não misturada com antecipação). */
  processingFeeBp: BasisPoints;
  /** Taxa adicional de antecipação de recebíveis (separada do processamento, nunca descontada duas vezes). */
  anticipationFeeBp: BasisPoints;
  clinicShareBp: BasisPoints;
  clinicShareBase?: ProportionalDeductionBase;
  commissionBp: BasisPoints;
  commissionBase?: ProportionalDeductionBase;
  targetMarginBp: BasisPoints;
  installmentsCount: number;
  capacityValid?: boolean;
}

export interface NegotiationSimulationResult {
  ok: boolean;
  error?: string;
  listPriceCents: MoneyCents;
  appliedDiscountCents: MoneyCents;
  appliedDiscountBp: BasisPoints;
  negotiatedPriceCents: MoneyCents;
  installmentValueCents: MoneyCents;
  coveragePriceCents: MoneyCents;
  targetPriceCents: MoneyCents;
  totalEstimatedCostCents: MoneyCents;
  allocatedFixedCostCents: MoneyCents;
  directVariableCostCents: MoneyCents;
  deductions: AppliedDeductionResult[];
  totalDeductionsCents: MoneyCents;
  netRevenueAfterDeductionsCents: MoneyCents;
  contributionMarginCents: MoneyCents;
  contributionMarginBp: BasisPoints;
  operatingResultCents: MoneyCents;
  operatingMarginBp: BasisPoints;
  /** Comparativo direto com o preço de tabela (efeito do desconto). */
  discountImpactOnContributionCents: MoneyCents;
  discountImpactOnResultCents: MoneyCents;
  marginZone: NegotiationMarginZone;
  alerts: string[];
  deductionRulesUsed: ProportionalDeductionRule[];
}

export function buildNegotiationDeductionRules(input: {
  taxRateBp: BasisPoints;
  taxBase?: ProportionalDeductionBase;
  processingFeeBp: BasisPoints;
  anticipationFeeBp: BasisPoints;
  clinicShareBp: BasisPoints;
  clinicShareBase?: ProportionalDeductionBase;
  commissionBp: BasisPoints;
  commissionBase?: ProportionalDeductionBase;
}): ProportionalDeductionRule[] {
  const rules: ProportionalDeductionRule[] = [];
  if (input.taxRateBp > 0) {
    rules.push({
      id: 'sim-tax',
      label: 'Tributos proporcionais (gerencial)',
      kind: 'tributo',
      rateBp: input.taxRateBp,
      base: input.taxBase ?? 'gross_revenue',
      active: true,
    });
  }
  if (input.processingFeeBp > 0) {
    rules.push({
      id: 'sim-processing',
      label: 'Taxa de processamento do meio de pagamento',
      kind: 'taxa_cartao',
      rateBp: input.processingFeeBp,
      base: 'gross_revenue',
      active: true,
    });
  }
  if (input.anticipationFeeBp > 0) {
    rules.push({
      id: 'sim-anticipation',
      label: 'Taxa de antecipação de recebíveis',
      kind: 'antecipacao',
      rateBp: input.anticipationFeeBp,
      base: 'gross_revenue',
      active: true,
    });
  }
  if (input.clinicShareBp > 0) {
    rules.push({
      id: 'sim-clinic-share',
      label: 'Repasse contratual à clínica',
      kind: 'repasse_clinica',
      rateBp: input.clinicShareBp,
      base: input.clinicShareBase ?? 'gross_revenue',
      active: true,
    });
  }
  if (input.commissionBp > 0) {
    rules.push({
      id: 'sim-commission',
      label: 'Comissão proporcional',
      kind: 'comissao',
      rateBp: input.commissionBp,
      base: input.commissionBase ?? 'gross_revenue',
      active: true,
    });
  }
  return rules;
}

/**
 * Simula negociação comercial em tempo real sem persistir alterações financeiras ou de catálogo
 * (Incremento 010-F, Teste 13).
 *
 * Classifica explicitamente o preço negociado nas 4 faixas exigidas:
 * - acima_alvo
 * - abaixo_alvo
 * - abaixo_cobertura
 * - abaixo_variavel (margem de contribuição negativa + alerta explícito)
 */
export function simulateNegotiation(
  input: NegotiationSimulationInput
): NegotiationSimulationResult {
  const deductionRules = buildNegotiationDeductionRules(input);
  const pricingRes = calculateProcedurePricing({
    hourlyFixedCostCents: input.hourlyFixedCostCents,
    durationMinutes: input.durationMinutes,
    directVariableCostCents: input.directVariableCostCents,
    directStructureRentalCents: input.directStructureRentalCents,
    structureRentalAlreadyInFixedPool: input.structureRentalAlreadyInFixedPool,
    additionalProfessionalRemunerationCents: input.additionalProfessionalRemunerationCents,
    remunerationAlreadyInFixedPool: input.remunerationAlreadyInFixedPool,
    thirdPartyPatientCostCents: input.thirdPartyPatientCostCents,
    deductionRules,
    targetMarginBp: input.targetMarginBp,
    capacityValid: input.capacityValid,
  });

  if (!pricingRes.ok || !pricingRes.memory) {
    return {
      ok: false,
      error: pricingRes.error ?? 'Não foi possível executar a simulação.',
      listPriceCents: input.listPriceCents,
      appliedDiscountCents: 0,
      appliedDiscountBp: 0,
      negotiatedPriceCents: 0,
      installmentValueCents: 0,
      coveragePriceCents: 0,
      targetPriceCents: 0,
      totalEstimatedCostCents: 0,
      allocatedFixedCostCents: 0,
      directVariableCostCents: 0,
      deductions: [],
      totalDeductionsCents: 0,
      netRevenueAfterDeductionsCents: 0,
      contributionMarginCents: 0,
      contributionMarginBp: 0,
      operatingResultCents: 0,
      operatingMarginBp: 0,
      discountImpactOnContributionCents: 0,
      discountImpactOnResultCents: 0,
      marginZone: 'abaixo_variavel',
      alerts: [],
      deductionRulesUsed: deductionRules,
    };
  }

  const mem = pricingRes.memory;
  const listPrice = Math.max(0, Math.round(input.listPriceCents));

  let negotiatedPriceCents = listPrice;
  let appliedDiscountCents = 0;
  let appliedDiscountBp = 0;

  if (
    input.explicitNegotiatedPriceCents !== undefined &&
    input.explicitNegotiatedPriceCents >= 0
  ) {
    negotiatedPriceCents = Math.round(input.explicitNegotiatedPriceCents);
    appliedDiscountCents = Math.max(0, listPrice - negotiatedPriceCents);
    appliedDiscountBp =
      listPrice > 0 ? Math.round((appliedDiscountCents * 10000) / listPrice) : 0;
  } else if (input.discountMode === 'percent') {
    const safeBp = Math.max(0, Math.min(10000, Math.round(input.discountBp)));
    appliedDiscountCents = Math.round((listPrice * safeBp) / 10000);
    negotiatedPriceCents = Math.max(0, listPrice - appliedDiscountCents);
    appliedDiscountBp = safeBp;
  } else {
    appliedDiscountCents = Math.max(0, Math.min(listPrice, Math.round(input.discountValueCents)));
    negotiatedPriceCents = Math.max(0, listPrice - appliedDiscountCents);
    appliedDiscountBp =
      listPrice > 0 ? Math.round((appliedDiscountCents * 10000) / listPrice) : 0;
  }

  const listMetrics = evaluateMetricsForPrice({
    grossRevenueCents: listPrice,
    deductionRules,
    directVariableCostCents: mem.directVariableCostCents,
    allocatedFixedCostCents: mem.allocatedFixedCostCents,
    directNonVariableCostCents: mem.directStructureRentalCents,
    additionalRemunerationCents: mem.additionalRemunerationCents,
  });

  const negMetrics = evaluateMetricsForPrice({
    grossRevenueCents: negotiatedPriceCents,
    deductionRules,
    directVariableCostCents: mem.directVariableCostCents,
    allocatedFixedCostCents: mem.allocatedFixedCostCents,
    directNonVariableCostCents: mem.directStructureRentalCents,
    additionalRemunerationCents: mem.additionalRemunerationCents,
  });

  const alerts: string[] = [...mem.warnings];
  let marginZone: NegotiationMarginZone;

  if (negMetrics.contributionMarginCents < 0) {
    marginZone = 'abaixo_variavel';
    alerts.push(
      'Alerta crítico: o preço negociado está abaixo dos custos variáveis atribuíveis (margem de contribuição negativa). Cada atendimento nesta condição gera déficit direto.'
    );
  } else if (negotiatedPriceCents < mem.coveragePriceCents) {
    marginZone = 'abaixo_cobertura';
    alerts.push(
      'Alerta: o preço negociado está abaixo do preço estimado de cobertura dos custos considerados (resultado negativo após alocação de custos fixos).'
    );
  } else if (negotiatedPriceCents < mem.targetPriceCents) {
    marginZone = 'abaixo_alvo';
    alerts.push(
      'Aviso informativo: o preço negociado cobre os custos considerados, mas está abaixo do preço-alvo definido para a margem pretendida. Decisão comercial permitida mediante ciência do profissional.'
    );
  } else {
    marginZone = 'acima_alvo';
  }

  const safeInstallments = Math.max(1, Math.round(input.installmentsCount || 1));
  const installmentValueCents = Math.round(negotiatedPriceCents / safeInstallments);

  return {
    ok: true,
    listPriceCents: listPrice,
    appliedDiscountCents,
    appliedDiscountBp,
    negotiatedPriceCents,
    installmentValueCents,
    coveragePriceCents: mem.coveragePriceCents,
    targetPriceCents: mem.targetPriceCents,
    totalEstimatedCostCents: mem.totalEstimatedCostCents,
    allocatedFixedCostCents: mem.allocatedFixedCostCents,
    directVariableCostCents: mem.directVariableCostCents,
    deductions: negMetrics.deductions,
    totalDeductionsCents: negMetrics.totalDeductionsCents,
    netRevenueAfterDeductionsCents: negMetrics.netRevenueAfterDeductionsCents,
    contributionMarginCents: negMetrics.contributionMarginCents,
    contributionMarginBp: negMetrics.contributionMarginOnGrossBp,
    operatingResultCents: negMetrics.operatingResultCents,
    operatingMarginBp: negMetrics.operatingMarginOnGrossBp,
    discountImpactOnContributionCents:
      negMetrics.contributionMarginCents - listMetrics.contributionMarginCents,
    discountImpactOnResultCents:
      negMetrics.operatingResultCents - listMetrics.operatingResultCents,
    marginZone,
    alerts,
    deductionRulesUsed: deductionRules,
  };
}
