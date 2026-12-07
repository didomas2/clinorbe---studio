import { isSafeMoneyCents } from '@/src/domain/financialMath';
import {
  BasisPoints,
  CareStructureDefaultDeductions,
  MoneyCents,
  PricingCalculationMemory,
  ProportionalDeductionBase,
  ProportionalDeductionKind,
  ProportionalDeductionRule,
} from '@/src/types/models';
import { VALID_PROPORTIONAL_DEDUCTION_BASES } from './careStructureRules';

const RATIO_SCALE = 1_000_000_000_000n; // 10^12 exact rational precision for chained bases
const BP_TO_SCALE = 100_000_000n; // 1 bp (1/10000) = 10^8 / 10^12

function bpToScaled(bp: BasisPoints): bigint {
  return BigInt(Math.max(0, Math.round(bp))) * BP_TO_SCALE;
}

function mulScaled(a: bigint, b: bigint): bigint {
  return (a * b + RATIO_SCALE / 2n) / RATIO_SCALE;
}

function ceilDivBigInt(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  if (numerator <= 0n) return 0n;
  return (numerator + denominator - 1n) / denominator;
}

function roundDivBigInt(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  if (numerator >= 0n) {
    return (numerator + denominator / 2n) / denominator;
  }
  return -((-numerator + denominator / 2n) / denominator);
}

/**
 * Converte as deduções padrão de um perfil econômico em regras explícitas com base configurada.
 */
export function buildDeductionRulesFromDefaults(
  defaults: CareStructureDefaultDeductions
): ProportionalDeductionRule[] {
  const rules: ProportionalDeductionRule[] = [];
  if (defaults.taxRateBp > 0) {
    rules.push({
      id: 'ded-tax',
      label: 'Tributos proporcionais (parâmetro gerencial)',
      kind: 'tributo',
      rateBp: defaults.taxRateBp,
      base: defaults.taxBase,
      active: true,
    });
  }
  if (defaults.cardFeeRateBp > 0) {
    rules.push({
      id: 'ded-card',
      label: 'Taxa de processamento / cartão',
      kind: 'taxa_cartao',
      rateBp: defaults.cardFeeRateBp,
      base: defaults.cardFeeBase,
      active: true,
    });
  }
  if (defaults.clinicRepasseRateBp > 0) {
    rules.push({
      id: 'ded-clinic-share',
      label: 'Repasse contratual à clínica',
      kind: 'repasse_clinica',
      rateBp: defaults.clinicRepasseRateBp,
      base: defaults.clinicRepasseBase,
      active: true,
    });
  }
  if (defaults.commissionRateBp > 0) {
    rules.push({
      id: 'ded-commission',
      label: 'Comissão proporcional',
      kind: 'comissao',
      rateBp: defaults.commissionRateBp,
      base: defaults.commissionBase,
      active: true,
    });
  }
  if ((defaults.defaultRiskRateBp ?? 0) > 0) {
    rules.push({
      id: 'ded-default-risk',
      label: 'Provisão gerencial de risco de inadimplência',
      kind: 'inadimplencia',
      rateBp: defaults.defaultRiskRateBp ?? 0,
      base: defaults.defaultRiskBase ?? 'gross_revenue',
      active: true,
    });
  }
  if (defaults.otherProportionalRateBp > 0) {
    rules.push({
      id: 'ded-other',
      label: 'Outras despesas proporcionais',
      kind: 'outro',
      rateBp: defaults.otherProportionalRateBp,
      base: defaults.otherProportionalBase,
      active: true,
    });
  }
  return rules;
}

/**
 * Valida regras de deduções proporcionais antes do cálculo de preço:
 * rejeita alíquotas negativas, >= 100%, NaN/Infinity, bases desconhecidas,
 * dependências circulares de base e identificadores ativos duplicados.
 */
export function validateProportionalDeductionRules(
  rules: ProportionalDeductionRule[]
): string | null {
  const seenActiveIds = new Set<string>();
  for (const r of rules) {
    if (!r.active) continue;
    if (r.id) {
      if (seenActiveIds.has(r.id)) {
        return `Regra de dedução duplicada detectada ("${r.label || r.id}"). Remova a duplicidade para evitar dupla contagem.`;
      }
      seenActiveIds.add(r.id);
    }
    if (!Number.isFinite(r.rateBp) || r.rateBp < 0 || r.rateBp >= 10000) {
      return `Alíquota inválida em "${r.label || r.kind}": informe um percentual entre 0% e 99,99%.`;
    }
    if (!VALID_PROPORTIONAL_DEDUCTION_BASES.includes(r.base)) {
      return `Base de cálculo inválida em "${r.label || r.kind}".`;
    }
    if (
      (r.kind === 'taxa_cartao' || r.kind === 'antecipacao') &&
      (r.base === 'net_after_card_fees' || r.base === 'net_after_clinic_share')
    ) {
      return `Base de cálculo circular em "${r.label || r.kind}": taxas de cartão/antecipação não podem incidir sobre receita líquida após cartão ou após repasse à clínica.`;
    }
    if (r.kind === 'repasse_clinica' && r.base === 'net_after_clinic_share') {
      return `Base de cálculo circular em "${r.label || r.kind}": o repasse à clínica não pode incidir sobre a própria receita líquida após repasse.`;
    }
  }
  return null;
}

export interface EffectiveDeductionBreakdownItem {
  rule: ProportionalDeductionRule;
  /** Fator da base em relação à receita bruta (escala 10^12). */
  baseFactorScaled: bigint;
  /** Taxa efetiva equivalente sobre a receita bruta (escala 10^12). */
  effectiveRateScaled: bigint;
}

export interface EffectiveDeductionsSolution {
  items: EffectiveDeductionBreakdownItem[];
  totalEffectiveRateScaled: bigint;
  totalEffectiveRateBp: BasisPoints;
  hasMixedBases: boolean;
}

/**
 * Resolve matematicamente a taxa efetiva de múltiplas deduções proporcionais
 * respeitando a base de cálculo explícita de cada regra (Teste 15).
 *
 * Ordem hierárquica das bases:
 * 1. gross_revenue / net_after_discount -> fator 1,00 sobre a receita efetiva do preço
 * 2. net_after_card_fees -> fator (1 - soma das taxas de cartão/antecipação sobre bruta)
 * 3. net_after_clinic_share -> fator (1 - taxas de cartão - repasse à clínica efetivo)
 *
 * Exemplo (Teste 15):
 * - Taxa de cartão: 4% sobre bruta => efetivo = 4,00%
 * - Repasse à clínica: 30% sobre líquida após cartão => 30% * (1 - 4%) = 28,80%
 * - Total efetivo = 32,80% (NÃO a soma ingênua de 34,00%).
 */
export function resolveEffectiveDeductionRates(
  rules: ProportionalDeductionRule[]
): EffectiveDeductionsSolution {
  const activeRules = rules.filter((r) => r.active && r.rateBp > 0);
  const distinctBases = new Set(activeRules.map((r) => r.base));

  // Pass 1: card / anticipation fees on gross (needed for net_after_card_fees base)
  let cardFeeOnGrossScaled = 0n;
  for (const r of activeRules) {
    if (
      (r.kind === 'taxa_cartao' || r.kind === 'antecipacao') &&
      (r.base === 'gross_revenue' || r.base === 'net_after_discount')
    ) {
      cardFeeOnGrossScaled += bpToScaled(r.rateBp);
    }
  }
  const afterCardFactorScaled =
    cardFeeOnGrossScaled < RATIO_SCALE ? RATIO_SCALE - cardFeeOnGrossScaled : 0n;

  // Pass 2: clinic share effective rate (needed for net_after_clinic_share base)
  let clinicShareEffectiveScaled = 0n;
  for (const r of activeRules) {
    if (r.kind === 'repasse_clinica') {
      const baseFactor =
        r.base === 'net_after_card_fees' ? afterCardFactorScaled : RATIO_SCALE;
      clinicShareEffectiveScaled += mulScaled(bpToScaled(r.rateBp), baseFactor);
    }
  }
  const afterClinicFactorScaled =
    cardFeeOnGrossScaled + clinicShareEffectiveScaled < RATIO_SCALE
      ? RATIO_SCALE - cardFeeOnGrossScaled - clinicShareEffectiveScaled
      : 0n;

  // Pass 3: compute effective rate for every rule
  const items: EffectiveDeductionBreakdownItem[] = [];
  let totalEffectiveRateScaled = 0n;

  for (const r of activeRules) {
    let baseFactorScaled = RATIO_SCALE;
    if (r.base === 'net_after_card_fees') {
      baseFactorScaled = afterCardFactorScaled;
    } else if (r.base === 'net_after_clinic_share') {
      baseFactorScaled = afterClinicFactorScaled;
    }

    const effectiveRateScaled = mulScaled(bpToScaled(r.rateBp), baseFactorScaled);
    totalEffectiveRateScaled += effectiveRateScaled;
    items.push({
      rule: r,
      baseFactorScaled,
      effectiveRateScaled,
    });
  }

  const totalEffectiveRateBp = Number(
    roundDivBigInt(totalEffectiveRateScaled * 10000n, RATIO_SCALE)
  );

  return {
    items,
    totalEffectiveRateScaled,
    totalEffectiveRateBp,
    hasMixedBases: distinctBases.size > 1,
  };
}

export interface AppliedDeductionResult {
  id: string;
  label: string;
  kind: ProportionalDeductionKind;
  base: ProportionalDeductionBase;
  rateBp: BasisPoints;
  baseAmountCents: MoneyCents;
  amountCents: MoneyCents;
}

/**
 * Aplica as deduções proporcionais sobre um preço bruto (ou líquido após desconto),
 * calculando cada parcela sobre sua respectiva base configurada (Teste 15).
 */
export function evaluateDeductionsAtPrice(
  priceCents: MoneyCents,
  rules: ProportionalDeductionRule[]
): {
  breakdown: AppliedDeductionResult[];
  totalDeductionsCents: MoneyCents;
} {
  const safePrice = BigInt(Math.max(0, Math.round(priceCents)));
  const activeRules = rules.filter((r) => r.active && r.rateBp > 0);

  let cardFeesCents = 0n;
  for (const r of activeRules) {
    if (
      (r.kind === 'taxa_cartao' || r.kind === 'antecipacao') &&
      (r.base === 'gross_revenue' || r.base === 'net_after_discount')
    ) {
      cardFeesCents += roundDivBigInt(safePrice * BigInt(Math.round(r.rateBp)), 10000n);
    }
  }
  const netAfterCardCents = safePrice > cardFeesCents ? safePrice - cardFeesCents : 0n;

  let clinicShareCents = 0n;
  for (const r of activeRules) {
    if (r.kind === 'repasse_clinica') {
      const baseAmt = r.base === 'net_after_card_fees' ? netAfterCardCents : safePrice;
      clinicShareCents += roundDivBigInt(baseAmt * BigInt(Math.round(r.rateBp)), 10000n);
    }
  }
  const netAfterClinicCents =
    safePrice > cardFeesCents + clinicShareCents
      ? safePrice - cardFeesCents - clinicShareCents
      : 0n;

  const breakdown: AppliedDeductionResult[] = [];
  let totalDeductionsCents = 0;

  for (const r of activeRules) {
    let baseAmt = safePrice;
    if (r.base === 'net_after_card_fees') {
      baseAmt = netAfterCardCents;
    } else if (r.base === 'net_after_clinic_share') {
      baseAmt = netAfterClinicCents;
    }
    const amt = Number(roundDivBigInt(baseAmt * BigInt(Math.round(r.rateBp)), 10000n));
    totalDeductionsCents += amt;
    breakdown.push({
      id: r.id,
      label: r.label,
      kind: r.kind,
      base: r.base,
      rateBp: r.rateBp,
      baseAmountCents: Number(baseAmt),
      amountCents: amt,
    });
  }

  return { breakdown, totalDeductionsCents };
}

/**
 * Calcula margem de contribuição, resultado após custos fixos alocados,
 * acréscimo sobre custo e margem sobre receita (Testes 5 e 13).
 *
 * Regras rigorosas:
 * - Margem de contribuição (valor) = Receita líquida das deduções proporcionais − custos variáveis diretos.
 *   (NÃO deduz custos fixos alocados!)
 * - Margem de contribuição (%) = Margem de contribuição ÷ receita bruta.
 * - Resultado estimado = Margem de contribuição − custos fixos alocados − custos fixos diretos/remuneração fixa.
 * - Diferencia explicitamente markup multiplicador, acréscimo % sobre custo e margem % sobre receita.
 */
export interface PriceEvaluationMetrics {
  grossRevenueCents: MoneyCents;
  deductions: AppliedDeductionResult[];
  totalDeductionsCents: MoneyCents;
  netRevenueAfterDeductionsCents: MoneyCents;
  directVariableCostCents: MoneyCents;
  allocatedFixedAndNonVariableCostCents: MoneyCents;
  totalEstimatedCostCents: MoneyCents;
  contributionMarginCents: MoneyCents;
  contributionMarginOnGrossBp: BasisPoints;
  operatingResultCents: MoneyCents;
  operatingMarginOnGrossBp: BasisPoints;
  markupMultiplier: number;
  costMarkupPercentBp: BasisPoints;
  grossMarginBeforeDeductionsBp: BasisPoints;
}

export function evaluateMetricsForPrice(params: {
  grossRevenueCents: MoneyCents;
  deductionRules: ProportionalDeductionRule[];
  directVariableCostCents: MoneyCents;
  allocatedFixedCostCents: MoneyCents;
  directNonVariableCostCents?: MoneyCents;
  additionalRemunerationCents?: MoneyCents;
}): PriceEvaluationMetrics {
  const gross = Math.max(0, Math.round(params.grossRevenueCents));
  const variableCost = Math.max(0, Math.round(params.directVariableCostCents));
  const fixedAlloc = Math.max(0, Math.round(params.allocatedFixedCostCents));
  const directNonVar = Math.max(0, Math.round(params.directNonVariableCostCents ?? 0));
  const addRemun = Math.max(0, Math.round(params.additionalRemunerationCents ?? 0));

  const { breakdown, totalDeductionsCents } = evaluateDeductionsAtPrice(gross, params.deductionRules);
  const netRevenueAfterDeductionsCents = gross - totalDeductionsCents;

  // Contribution Margin NEVER deducts allocated fixed costs
  const contributionMarginCents = netRevenueAfterDeductionsCents - variableCost;
  const contributionMarginOnGrossBp =
    gross > 0 ? Math.round((contributionMarginCents * 10000) / gross) : 0;

  const allocatedFixedAndNonVariableCostCents = fixedAlloc + directNonVar + addRemun;
  const totalEstimatedCostCents = variableCost + allocatedFixedAndNonVariableCostCents;

  const operatingResultCents =
    contributionMarginCents - allocatedFixedAndNonVariableCostCents;
  const operatingMarginOnGrossBp =
    gross > 0 ? Math.round((operatingResultCents * 10000) / gross) : 0;

  // Markup vs Margin distinction (Section 23)
  const markupMultiplier =
    totalEstimatedCostCents > 0
      ? Math.round((gross / totalEstimatedCostCents) * 10000) / 10000
      : 0;
  const costMarkupPercentBp =
    totalEstimatedCostCents > 0
      ? Math.round(((gross - totalEstimatedCostCents) * 10000) / totalEstimatedCostCents)
      : 0;
  const grossMarginBeforeDeductionsBp =
    gross > 0 ? Math.round(((gross - totalEstimatedCostCents) * 10000) / gross) : 0;

  return {
    grossRevenueCents: gross,
    deductions: breakdown,
    totalDeductionsCents,
    netRevenueAfterDeductionsCents,
    directVariableCostCents: variableCost,
    allocatedFixedAndNonVariableCostCents,
    totalEstimatedCostCents,
    contributionMarginCents,
    contributionMarginOnGrossBp,
    operatingResultCents,
    operatingMarginOnGrossBp,
    markupMultiplier,
    costMarkupPercentBp,
    grossMarginBeforeDeductionsBp,
  };
}

export interface ProcedurePricingInput {
  hourlyFixedCostCents: MoneyCents;
  durationMinutes: number;
  directVariableCostCents: MoneyCents;
  directStructureRentalCents?: MoneyCents;
  /** Quando true, indica que o aluguel da sala já compõe o custo fixo da hora clínica e não será somado novamente. */
  structureRentalAlreadyInFixedPool?: boolean;
  additionalProfessionalRemunerationCents?: MoneyCents;
  /**
   * Quando true, indica que a remuneração fixa do profissional já está incluída no custo fixo
   * (Teste 12): o motor não soma automaticamente a remuneração adicional para evitar duplicidade.
   */
  remunerationAlreadyInFixedPool?: boolean;
  thirdPartyPatientCostCents?: MoneyCents;
  deductionRules: ProportionalDeductionRule[];
  targetMarginBp: BasisPoints;
  /** Preço de trabalho opcional (working price) para comparar contra preço de equilíbrio e preço-alvo. */
  workingPriceCents?: MoneyCents;
  /** Permite informar se a hora clínica ainda não está válida (horas produtivas = 0). */
  capacityValid?: boolean;
  capacityErrorMessage?: string;
}

export interface ProcedurePricingResult {
  ok: boolean;
  error?: string;
  memory?: PricingCalculationMemory;
}

/**
 * Motor central de precificação de procedimentos (Testes 2, 3, 4, 8, 9, 12, 15).
 *
 * - Custo fixo alocado = round(hourlyFixedCostCents * (durationMinutes / 60))
 * - Preço de cobertura = ceil(CustoTotal / (1 - TaxaEfetivaDeduções))
 * - Preço-alvo = ceil(CustoTotal / (1 - TaxaEfetivaDeduções - MargemDesejadaSobreReceita))
 * - Usa aritmética exata em BigInt (escala 10^12) para evitar desvios de ponto flutuante
 *   e arredonda para cima ao centavo quando há resto não nulo.
 */
export function calculateProcedurePricing(
  input: ProcedurePricingInput
): ProcedurePricingResult {
  if (input.capacityValid === false) {
    return {
      ok: false,
      error:
        input.capacityErrorMessage ??
        'Configuração de capacidade produtiva incompleta ou inválida (horas produtivas iguais a zero).',
    };
  }

  if (!isSafeMoneyCents(input.hourlyFixedCostCents) || input.hourlyFixedCostCents < 0) {
    return { ok: false, error: 'Custo fixo por hora produtiva inválido ou negativo.' };
  }
  if (!Number.isFinite(input.durationMinutes) || input.durationMinutes <= 0) {
    return { ok: false, error: 'Duração do procedimento deve ser maior que zero.' };
  }
  if (!isSafeMoneyCents(input.directVariableCostCents) || input.directVariableCostCents < 0) {
    return { ok: false, error: 'Custos diretos variáveis inválidos ou negativos.' };
  }
  if (!Number.isFinite(input.targetMarginBp) || input.targetMarginBp < 0 || input.targetMarginBp >= 10000) {
    return { ok: false, error: 'Margem desejada sobre a receita deve estar entre 0% e 99,99%.' };
  }
  if (
    input.workingPriceCents !== undefined &&
    (!isSafeMoneyCents(input.workingPriceCents) || input.workingPriceCents < 0)
  ) {
    return { ok: false, error: 'Preço de trabalho inválido ou negativo.' };
  }
  const deductionValidationError = validateProportionalDeductionRules(input.deductionRules);
  if (deductionValidationError) {
    return { ok: false, error: deductionValidationError };
  }

  const warnings: string[] = [];
  const assumptions: string[] = [
    'Cálculo gerencial estimado com base em custos alocados, ocupação configurada e percentuais informados pelo usuário.',
    'Preços sugeridos são arredondados para cima ao centavo (ceil) para assegurar cobertura matemática das deduções.',
    'Os percentuais de tributos, taxas e risco de inadimplência são parâmetros gerenciais e não constituem cálculo fiscal oficial.',
  ];

  // Exact allocated fixed cost for procedure duration
  const allocatedFixedCostCents = Number(
    roundDivBigInt(
      BigInt(Math.round(input.hourlyFixedCostCents)) *
        BigInt(Math.round(input.durationMinutes * 100)),
      6000n
    )
  );

  let effectiveDirectRental = Math.max(0, Math.round(input.directStructureRentalCents ?? 0));
  if (input.structureRentalAlreadyInFixedPool && effectiveDirectRental > 0) {
    warnings.push(
      'Aluguel de sala/turno já incluído nos custos fixos mensais do perfil: o valor adicional de aluguel direto não foi somado novamente para evitar duplicidade.'
    );
    effectiveDirectRental = 0;
  }

  let effectiveAddRemuneration = Math.max(
    0,
    Math.round(input.additionalProfessionalRemunerationCents ?? 0)
  );
  if (input.remunerationAlreadyInFixedPool && effectiveAddRemuneration > 0) {
    warnings.push(
      'Remuneração fixa do profissional já incluída no custo fixo do perfil: a parcela adicional não foi somada novamente ao custo direto para evitar contagem duplicada.'
    );
    effectiveAddRemuneration = 0;
  }

  // Warn if both percentage commission AND fixed additional remuneration are configured
  const hasActiveCommissionRule = input.deductionRules.some(
    (r) => r.active && r.kind === 'comissao' && r.rateBp > 0
  );
  if (hasActiveCommissionRule && effectiveAddRemuneration > 0) {
    warnings.push(
      'Atenção: há remuneração fixa adicional por procedimento e comissão percentual sobre a receita ativas simultaneamente. Confirme se ambas compõem o acordo real.'
    );
  }

  const directVariableCostCents = Math.max(0, Math.round(input.directVariableCostCents));
  const totalEstimatedCostCents =
    allocatedFixedCostCents +
    directVariableCostCents +
    effectiveDirectRental +
    effectiveAddRemuneration;

  const thirdPartyPatientCostCents = Math.max(0, Math.round(input.thirdPartyPatientCostCents ?? 0));

  const solved = resolveEffectiveDeductionRates(input.deductionRules);
  if (solved.hasMixedBases) {
    assumptions.push(
      'As despesas proporcionais possuem bases de cálculo distintas; utilizou-se resolução encadeada por base em vez de soma percentual simples.'
    );
  }

  const targetMarginScaled = bpToScaled(input.targetMarginBp);

  const coverageDenominator = RATIO_SCALE - solved.totalEffectiveRateScaled;
  if (coverageDenominator <= 0n) {
    return {
      ok: false,
      error: `A soma efetiva das despesas proporcionais (${(solved.totalEffectiveRateBp / 100).toFixed(2)}%) é igual ou superior a 100%. Não é possível calcular o preço de cobertura.`,
    };
  }

  const targetDenominator = RATIO_SCALE - solved.totalEffectiveRateScaled - targetMarginScaled;
  if (targetDenominator <= 0n) {
    const sumPercent = ((solved.totalEffectiveRateBp + input.targetMarginBp) / 100).toFixed(2);
    return {
      ok: false,
      error: `A soma efetiva das deduções proporcionais com a margem desejada (${sumPercent}%) é igual ou superior a 100%. Reduza a margem ou revise as deduções.`,
    };
  }

  const costBig = BigInt(totalEstimatedCostCents);
  const coveragePriceCents = Number(ceilDivBigInt(costBig * RATIO_SCALE, coverageDenominator));
  const targetPriceCents = Number(ceilDivBigInt(costBig * RATIO_SCALE, targetDenominator));

  const targetMetrics = evaluateMetricsForPrice({
    grossRevenueCents: targetPriceCents,
    deductionRules: input.deductionRules,
    directVariableCostCents,
    allocatedFixedCostCents,
    directNonVariableCostCents: effectiveDirectRental,
    additionalRemunerationCents: effectiveAddRemuneration,
  });

  const fixedCostComponentCents = allocatedFixedCostCents + effectiveDirectRental;
  const variableCostComponentCents = directVariableCostCents;
  const commissionAtTargetCents = targetMetrics.deductions
    .filter((d) => d.kind === 'comissao')
    .reduce((sum, d) => sum + d.amountCents, 0);
  const defaultRiskAtTargetCents = targetMetrics.deductions
    .filter((d) => d.kind === 'inadimplencia')
    .reduce((sum, d) => sum + d.amountCents, 0);
  const professionalIncomeAtTargetCents = effectiveAddRemuneration + commissionAtTargetCents;
  const businessProfitAtTargetCents = targetMetrics.operatingResultCents;

  // Working price comparison (optional explicit price being charged or tested)
  const resolvedWorkingPriceCents =
    input.workingPriceCents !== undefined && input.workingPriceCents > 0
      ? Math.round(input.workingPriceCents)
      : undefined;

  let workingEval:
    | {
        workingPriceCents: MoneyCents;
        workingPriceDeductionsCents: MoneyCents;
        workingPriceContributionMarginCents: MoneyCents;
        workingPriceContributionMarginBp: BasisPoints;
        workingPriceOperatingResultCents: MoneyCents;
        workingPriceOperatingMarginBp: BasisPoints;
        professionalIncomeAtWorkingCents: MoneyCents;
        businessProfitAtWorkingCents: MoneyCents;
        defaultRiskAtWorkingCents: MoneyCents;
      }
    | undefined;

  if (resolvedWorkingPriceCents !== undefined) {
    const workingMetrics = evaluateMetricsForPrice({
      grossRevenueCents: resolvedWorkingPriceCents,
      deductionRules: input.deductionRules,
      directVariableCostCents,
      allocatedFixedCostCents,
      directNonVariableCostCents: effectiveDirectRental,
      additionalRemunerationCents: effectiveAddRemuneration,
    });
    const commissionAtWorking = workingMetrics.deductions
      .filter((d) => d.kind === 'comissao')
      .reduce((sum, d) => sum + d.amountCents, 0);
    const defaultRiskAtWorking = workingMetrics.deductions
      .filter((d) => d.kind === 'inadimplencia')
      .reduce((sum, d) => sum + d.amountCents, 0);

    workingEval = {
      workingPriceCents: resolvedWorkingPriceCents,
      workingPriceDeductionsCents: workingMetrics.totalDeductionsCents,
      workingPriceContributionMarginCents: workingMetrics.contributionMarginCents,
      workingPriceContributionMarginBp: workingMetrics.contributionMarginOnGrossBp,
      workingPriceOperatingResultCents: workingMetrics.operatingResultCents,
      workingPriceOperatingMarginBp: workingMetrics.operatingMarginOnGrossBp,
      professionalIncomeAtWorkingCents: effectiveAddRemuneration + commissionAtWorking,
      businessProfitAtWorkingCents: workingMetrics.operatingResultCents,
      defaultRiskAtWorkingCents: defaultRiskAtWorking,
    };

    if (resolvedWorkingPriceCents < coveragePriceCents) {
      warnings.push(
        `Preço de trabalho abaixo do preço de equilíbrio (cobertura): gera resultado estimado negativo no negócio.`
      );
    } else if (resolvedWorkingPriceCents < targetPriceCents) {
      warnings.push(
        `Preço de trabalho cobre os custos, porém está abaixo do preço-alvo configurado para a margem desejada.`
      );
    }
  }

  return {
    ok: true,
    memory: {
      hourlyFixedCostCents: Math.round(input.hourlyFixedCostCents),
      durationMinutes: input.durationMinutes,
      allocatedFixedCostCents,
      directVariableCostCents,
      directStructureRentalCents: effectiveDirectRental,
      additionalRemunerationCents: effectiveAddRemuneration,
      totalEstimatedCostCents,
      thirdPartyPatientCostCents,
      effectiveDeductionRateBp: solved.totalEffectiveRateBp,
      targetMarginBp: input.targetMarginBp,
      coveragePriceCents,
      targetPriceCents,
      deductionsAtTargetCents: targetMetrics.deductions,
      totalDeductionsAtTargetCents: targetMetrics.totalDeductionsCents,
      contributionMarginAtTargetCents: targetMetrics.contributionMarginCents,
      contributionMarginOnGrossBp: targetMetrics.contributionMarginOnGrossBp,
      operatingResultAtTargetCents: targetMetrics.operatingResultCents,
      operatingMarginOnGrossBp: targetMetrics.operatingMarginOnGrossBp,
      markupMultiplier: targetMetrics.markupMultiplier,
      costMarkupPercentBp: targetMetrics.costMarkupPercentBp,
      fixedCostComponentCents,
      variableCostComponentCents,
      professionalIncomeAtTargetCents,
      businessProfitAtTargetCents,
      defaultRiskAtTargetCents,
      ...(workingEval ?? {}),
      warnings,
      assumptions,
    },
  };
}
