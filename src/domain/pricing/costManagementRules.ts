import { isSafeMoneyCents } from '@/src/domain/financialMath';
import { isValidCivilDate } from '@/src/lib/date';
import {
  AllocationTargetType,
  BasisPoints,
  CareStructureProfile,
  CostPeriodicity,
  EntityId,
  FinancialCategory,
  FixedCostCategory,
  MoneyCents,
  PayableTitle,
  PricingCostItem,
  PricingCostNature,
  ProfessionalRemunerationKind,
  SharedCostAllocationMethod,
  SharedCostAllocationSlice,
} from '@/src/types/models';
import { isExpenseBorneByProfile } from './careStructureRules';

export const COST_NATURE_LABELS: Record<PricingCostNature, string> = {
  custo_fixo: 'Custo fixo',
  custo_variavel: 'Custo variável',
  custo_direto: 'Custo direto',
  custo_indireto: 'Custo indireto',
  custo_compartilhado: 'Custo compartilhado',
  despesa_proporcional_receita: 'Despesa proporcional à receita',
  investimento: 'Investimento (não operacional mensal)',
  depreciacao_economica: 'Depreciação econômica estimada',
};

export const FIXED_COST_CATEGORY_LABELS: Record<FixedCostCategory, string> = {
  aluguel: 'Aluguel',
  condominio: 'Condomínio',
  energia: 'Energia elétrica',
  agua: 'Água e saneamento',
  internet: 'Internet',
  telefonia: 'Telefonia',
  equipe_administrativa: 'Equipe administrativa',
  equipe_auxiliar: 'Equipe auxiliar',
  servicos_contabeis: 'Serviços contábeis',
  marketing_recorrente: 'Marketing recorrente',
  softwares: 'Softwares e sistemas',
  manutencao: 'Manutenção preventiva/corretiva',
  limpeza: 'Limpeza e higienização',
  seguros: 'Seguros',
  depreciacao_estimada: 'Depreciação estimada',
  remuneracao_fixa_profissional: 'Remuneração fixa do profissional',
  outros: 'Outros custos fixos',
};

export const COST_PERIODICITY_LABELS: Record<CostPeriodicity, string> = {
  mensal: 'Mensal (÷ 1)',
  trimestral: 'Trimestral (÷ 3)',
  semestral: 'Semestral (÷ 6)',
  anual: 'Anual (÷ 12)',
};

export const COST_PERIODICITY_MONTHS: Record<CostPeriodicity, number> = {
  mensal: 1,
  trimestral: 3,
  semestral: 6,
  anual: 12,
};

export const ALLOCATION_METHOD_LABELS: Record<SharedCostAllocationMethod, string> = {
  manual_percentual: 'Percentual definido manualmente',
  horas_produtivas: 'Proporcional às horas produtivas',
  divisao_igualitaria: 'Divisão igualitária',
  criterio_personalizado: 'Critério personalizado explícito',
};

export const ALLOCATION_TARGET_LABELS: Record<AllocationTargetType, string> = {
  profile: 'Estrutura de atendimento',
  professional: 'Profissional',
  specialty: 'Especialidade',
  unit: 'Unidade/Clínica',
  cost_center: 'Centro de custo',
};

export const REMUNERATION_KIND_LABELS: Record<ProfessionalRemunerationKind, string> = {
  nenhuma: 'Não se aplica',
  pro_labore_fixo: 'Pró-labore / remuneração fixa',
  honorario_hora: 'Honorário por hora',
  honorario_procedimento: 'Honorário por procedimento',
  comissao_receita: 'Comissão proporcional à receita',
  repasse_contratual: 'Repasse contratual',
};

/**
 * Converte um valor em periodicidade (mensal/trimestral/semestral/anual)
 * para equivalência mensal de planejamento econômico.
 * Arredondamento: Math.round para o centavo mais próximo (documentado).
 * Não representa pagamento efetivo no fluxo de caixa.
 */
export function computeMonthlyEquivalentCents(
  amountCents: MoneyCents,
  periodicity: CostPeriodicity
): MoneyCents {
  if (!isSafeMoneyCents(amountCents) || amountCents < 0) return 0;
  const divisor = COST_PERIODICITY_MONTHS[periodicity] ?? 1;
  return Math.round(amountCents / divisor);
}

export interface AllocationValidationSummary {
  valid: boolean;
  totalAllocatedBp: BasisPoints;
  unallocatedBp: BasisPoints;
  allocatedTotalCents: MoneyCents;
  unallocatedCents: MoneyCents;
  sliceAmounts: Array<{
    slice: SharedCostAllocationSlice;
    allocatedMonthlyCents: MoneyCents;
  }>;
  error?: string;
}

/**
 * Valida e calcula o rateio de um custo compartilhado (Teste 7).
 * - Nunca permite total > 100% (10.000 bp).
 * - Identifica explicitamente percentual e valor ainda não distribuídos.
 * - Garante que o custo original não seja somado novamente aos custos já rateados.
 */
export function evaluateSharedCostAllocation(
  monthlyEquivalentCents: MoneyCents,
  slices: SharedCostAllocationSlice[]
): AllocationValidationSummary {
  const safeMonthly = Math.max(0, Math.round(monthlyEquivalentCents));
  let totalBp = 0;

  for (const s of slices) {
    if (!Number.isFinite(s.percentageBp) || s.percentageBp < 0) {
      return {
        valid: false,
        totalAllocatedBp: totalBp,
        unallocatedBp: Math.max(0, 10000 - totalBp),
        allocatedTotalCents: 0,
        unallocatedCents: safeMonthly,
        sliceAmounts: [],
        error: `Percentual inválido na parcela "${s.targetLabel}".`,
      };
    }
    totalBp += Math.round(s.percentageBp);
  }

  if (totalBp > 10000) {
    return {
      valid: false,
      totalAllocatedBp: totalBp,
      unallocatedBp: 0,
      allocatedTotalCents: 0,
      unallocatedCents: 0,
      sliceAmounts: [],
      error: `A distribuição total do rateio (${(totalBp / 100).toFixed(2)}%) ultrapassa 100,00%.`,
    };
  }

  // Exact allocation using largest-remainder only when summing to 100%,
  // or exact rounded proportional slice when partial (< 100%).
  const rawSlices = slices.map((slice) => {
    const exact = (safeMonthly * slice.percentageBp) / 10000;
    const floored = Math.floor(exact);
    return {
      slice,
      floored,
      fraction: exact - floored,
    };
  });

  const targetAllocatedTotal = Math.round((safeMonthly * totalBp) / 10000);
  let remainder = targetAllocatedTotal - rawSlices.reduce((acc, r) => acc + r.floored, 0);

  const sortedByFraction = [...rawSlices]
    .map((item, idx) => ({ ...item, idx }))
    .sort((a, b) => b.fraction - a.fraction);

  const finalAmounts = rawSlices.map((r) => r.floored);
  for (let i = 0; i < sortedByFraction.length && remainder > 0; i += 1) {
    finalAmounts[sortedByFraction[i].idx] += 1;
    remainder -= 1;
  }

  const sliceAmounts = rawSlices.map((r, idx) => ({
    slice: r.slice,
    allocatedMonthlyCents: finalAmounts[idx],
  }));

  const allocatedTotalCents = finalAmounts.reduce((a, b) => a + b, 0);
  const unallocatedBp = Math.max(0, 10000 - totalBp);
  const unallocatedCents = Math.max(0, safeMonthly - allocatedTotalCents);

  return {
    valid: true,
    totalAllocatedBp: totalBp,
    unallocatedBp,
    allocatedTotalCents,
    unallocatedCents,
    sliceAmounts,
  };
}

/**
 * Gera percentuais de rateio automaticamente para divisão igualitária ou horas produtivas.
 */
export function buildAutoAllocationSlices(
  method: 'divisao_igualitaria' | 'horas_produtivas',
  targets: Array<{
    targetType: AllocationTargetType;
    targetId: EntityId;
    targetLabel: string;
    productiveHours?: number;
  }>
): SharedCostAllocationSlice[] {
  if (targets.length === 0) return [];

  if (method === 'divisao_igualitaria') {
    const base = Math.floor(10000 / targets.length);
    let rem = 10000 - base * targets.length;
    return targets.map((t, idx) => {
      const bp = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
      return {
        id: `slice-${t.targetId}-${idx}`,
        targetType: t.targetType,
        targetId: t.targetId,
        targetLabel: t.targetLabel,
        percentageBp: bp,
      };
    });
  }

  // horas_produtivas
  const totalHours = targets.reduce((sum, t) => sum + Math.max(0, t.productiveHours ?? 0), 0);
  if (totalHours <= 0) {
    return buildAutoAllocationSlices('divisao_igualitaria', targets);
  }
  const raw = targets.map((t) => {
    const exact = (Math.max(0, t.productiveHours ?? 0) / totalHours) * 10000;
    return { t, floored: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let rem = 10000 - raw.reduce((s, r) => s + r.floored, 0);
  const order = raw
    .map((r, idx) => ({ idx, frac: r.frac }))
    .sort((a, b) => b.frac - a.frac);
  const bps = raw.map((r) => r.floored);
  for (let i = 0; i < order.length && rem > 0; i += 1) {
    bps[order[i].idx] += 1;
    rem -= 1;
  }

  return targets.map((t, idx) => ({
    id: `slice-${t.targetId}-${idx}`,
    targetType: t.targetType,
    targetId: t.targetId,
    targetLabel: t.targetLabel,
    percentageBp: bps[idx],
  }));
}

export interface ProfileMonthlyFixedCostBreakdown {
  profileId: EntityId;
  directFixedMonthlyCents: MoneyCents;
  sharedAllocatedMonthlyCents: MoneyCents;
  professionalFixedRemunerationMonthlyCents: MoneyCents;
  totalAllocatedFixedMonthlyCents: MoneyCents;
  excludedNonOperationalCents: MoneyCents;
  excludedThirdPartyCents: MoneyCents;
  unallocatedSharedWarningCents: MoneyCents;
  contributingItems: Array<{
    item: PricingCostItem;
    allocatedMonthlyCents: MoneyCents;
    shareBp: BasisPoints;
    sourceNote: string;
  }>;
  duplicateAlerts: string[];
}

/**
 * Calcula o custo fixo mensal efetivamente alocado a um perfil econômico específico.
 * Regras rigorosas de integridade:
 * - Exclui investimentos / itens com includeInOperationalCost === false.
 * - Exclui custos integralmente suportados por terceiros (isExpenseBorneByProfile === false).
 * - Para custos compartilhados, contabiliza SOMENTE a fatia rateada ao perfil (nunca soma o valor integral novamente).
 * - Detecta possíveis duplicidades (ex.: custo manual e importado na mesma categoria/perfil, ou remuneração fixa duplicada).
 */
export function computeProfileAllocatedFixedCosts(
  profile: CareStructureProfile,
  allCostItems: PricingCostItem[]
): ProfileMonthlyFixedCostBreakdown {
  let directFixedMonthlyCents = 0;
  let sharedAllocatedMonthlyCents = 0;
  let professionalFixedRemunerationMonthlyCents = 0;
  let excludedNonOperationalCents = 0;
  let excludedThirdPartyCents = 0;
  let unallocatedSharedWarningCents = 0;

  const contributingItems: ProfileMonthlyFixedCostBreakdown['contributingItems'] = [];
  const duplicateAlerts: string[] = [];

  const manualCategoriesSeen = new Set<FixedCostCategory>();
  const importedCategoriesSeen = new Set<FixedCostCategory>();
  const fixedRemunProfIds = new Set<EntityId>();

  const activeItems = allCostItems.filter((item) => item.active);

  for (const item of activeItems) {
    // Only operational fixed/indirect/shared/depreciation items belong in monthly fixed pool
    const isFixedPoolNature =
      item.nature === 'custo_fixo' ||
      item.nature === 'custo_indireto' ||
      item.nature === 'custo_compartilhado' ||
      item.nature === 'depreciacao_economica';

    if (!item.includeInOperationalCost || item.nature === 'investimento' || !isFixedPoolNature) {
      if (item.profileId === profile.id) {
        excludedNonOperationalCents += item.monthlyEquivalentCents;
      }
      continue;
    }

    if (!isExpenseBorneByProfile(profile, item.responsibility)) {
      if (item.profileId === profile.id) {
        excludedThirdPartyCents += item.monthlyEquivalentCents;
      }
      continue;
    }

    let allocatedForThisProfile = 0;
    let shareBp = 0;
    let sourceNote = '';

    if (item.isSharedCost) {
      const evalRes = evaluateSharedCostAllocation(
        item.monthlyEquivalentCents,
        item.allocations ?? []
      );
      if (!evalRes.valid) continue;
      if (evalRes.unallocatedCents > 0) {
        unallocatedSharedWarningCents += evalRes.unallocatedCents;
      }
      // Match slices pointing directly to this profile (or to its clinic/professional if explicitly targeted without duplicate)
      const matchingSlices = evalRes.sliceAmounts.filter(
        (s) =>
          (s.slice.targetType === 'profile' && s.slice.targetId === profile.id) ||
          (s.slice.targetType === 'unit' &&
            profile.clinicId &&
            s.slice.targetId === profile.clinicId &&
            !evalRes.sliceAmounts.some(
              (other) => other.slice.targetType === 'profile' && other.slice.targetId === profile.id
            ))
      );
      for (const m of matchingSlices) {
        allocatedForThisProfile += m.allocatedMonthlyCents;
        shareBp += m.slice.percentageBp;
      }
      if (allocatedForThisProfile > 0) {
        sharedAllocatedMonthlyCents += allocatedForThisProfile;
        sourceNote = `Rateio (${(shareBp / 100).toFixed(1)}%) — ${ALLOCATION_METHOD_LABELS[item.allocationMethod ?? 'manual_percentual']}`;
      }
    } else if (item.profileId === profile.id) {
      allocatedForThisProfile = item.monthlyEquivalentCents;
      shareBp = 10000;
      directFixedMonthlyCents += allocatedForThisProfile;
      sourceNote =
        item.origin === 'financeiro_importado'
          ? 'Importado do Financeiro (média histórica)'
          : 'Planejamento manual';
    }

    if (allocatedForThisProfile <= 0) continue;

    if (
      item.category === 'remuneracao_fixa_profissional' ||
      item.remunerationKind === 'pro_labore_fixo'
    ) {
      professionalFixedRemunerationMonthlyCents += allocatedForThisProfile;
      if (item.professionalId) {
        if (fixedRemunProfIds.has(item.professionalId)) {
          duplicateAlerts.push(
            `Possível duplicidade de pró-labore/remuneração fixa para o mesmo profissional no perfil "${profile.name}".`
          );
        }
        fixedRemunProfIds.add(item.professionalId);
      }
    }

    if (item.origin === 'manual') manualCategoriesSeen.add(item.category);
    if (item.origin === 'financeiro_importado') importedCategoriesSeen.add(item.category);

    contributingItems.push({
      item,
      allocatedMonthlyCents: allocatedForThisProfile,
      shareBp,
      sourceNote,
    });
  }

  for (const cat of manualCategoriesSeen) {
    if (importedCategoriesSeen.has(cat)) {
      duplicateAlerts.push(
        `Atenção: a categoria "${FIXED_COST_CATEGORY_LABELS[cat]}" possui lançamento manual e despesa importada do financeiro no perfil "${profile.name}". Verifique para evitar contagem duplicada.`
      );
    }
  }

  const totalAllocatedFixedMonthlyCents = directFixedMonthlyCents + sharedAllocatedMonthlyCents;

  return {
    profileId: profile.id,
    directFixedMonthlyCents,
    sharedAllocatedMonthlyCents,
    professionalFixedRemunerationMonthlyCents,
    totalAllocatedFixedMonthlyCents,
    excludedNonOperationalCents,
    excludedThirdPartyCents,
    unallocatedSharedWarningCents,
    contributingItems,
    duplicateAlerts,
  };
}

/**
 * Detecta alertas globais de possível duplicidade de custos manuais vs importados
 * e custos compartilhados com parcelas não distribuídas.
 */
export function detectGlobalCostAlerts(
  allCostItems: PricingCostItem[],
  profiles: CareStructureProfile[]
): string[] {
  const alerts: string[] = [];
  const active = allCostItems.filter((c) => c.active);

  for (const item of active) {
    if (item.isSharedCost) {
      const evalRes = evaluateSharedCostAllocation(
        item.monthlyEquivalentCents,
        item.allocations ?? []
      );
      if (!evalRes.valid && evalRes.error) {
        alerts.push(`"${item.description}": ${evalRes.error}`);
      } else if (evalRes.unallocatedBp > 0) {
        alerts.push(
          `Custo compartilhado "${item.description}" possui ${(evalRes.unallocatedBp / 100).toFixed(2)}% ainda não distribuído.`
        );
      }
    }
  }

  for (const prof of profiles.filter((p) => p.active)) {
    const breakdown = computeProfileAllocatedFixedCosts(prof, active);
    alerts.push(...breakdown.duplicateAlerts);
  }

  return Array.from(new Set(alerts));
}

export interface FinancialImportCandidate {
  financialCategoryId: EntityId;
  financialCategoryName: string;
  suggestedFixedCategory: FixedCostCategory;
  payablesCount: number;
  payableIds: EntityId[];
  periodTotalCents: MoneyCents;
  monthsInPeriod: number;
  monthlyAverageCents: MoneyCents;
  potentialDuplicateWithManual: boolean;
  alreadyImportedForPeriod: boolean;
}

const FINANCIAL_CATEGORY_HEURISTIC: Array<{ keyword: string; target: FixedCostCategory }> = [
  { keyword: 'aluguel', target: 'aluguel' },
  { keyword: 'condom', target: 'condominio' },
  { keyword: 'energia', target: 'energia' },
  { keyword: 'água', target: 'agua' },
  { keyword: 'agua', target: 'agua' },
  { keyword: 'internet', target: 'internet' },
  { keyword: 'telefon', target: 'telefonia' },
  { keyword: 'folha', target: 'equipe_administrativa' },
  { keyword: 'salário', target: 'equipe_administrativa' },
  { keyword: 'salario', target: 'equipe_administrativa' },
  { keyword: 'contab', target: 'servicos_contabeis' },
  { keyword: 'marketing', target: 'marketing_recorrente' },
  { keyword: 'software', target: 'softwares' },
  { keyword: 'sistema', target: 'softwares' },
  { keyword: 'manuten', target: 'manutencao' },
  { keyword: 'limpez', target: 'limpeza' },
  { keyword: 'seguro', target: 'seguros' },
];

export function suggestFixedCategoryFromFinancialName(name: string): FixedCostCategory {
  const lower = name.toLowerCase();
  for (const rule of FINANCIAL_CATEGORY_HEURISTIC) {
    if (lower.includes(rule.keyword)) return rule.target;
  }
  return 'outros';
}

/**
 * Calcula candidatos de importação seletiva a partir de contas a pagar do módulo financeiro,
 * sem alterar nenhum registro financeiro e alertando duplicidades com custos manuais.
 */
export function buildFinancialExpenseImportCandidates(params: {
  payableTitles: PayableTitle[];
  financialCategories: FinancialCategory[];
  existingCostItems: PricingCostItem[];
  targetProfileId: EntityId;
  periodStart: string;
  periodEnd: string;
}): FinancialImportCandidate[] {
  const {
    payableTitles,
    financialCategories,
    existingCostItems,
    targetProfileId,
    periodStart,
    periodEnd,
  } = params;

  if (!isValidCivilDate(periodStart) || !isValidCivilDate(periodEnd) || periodStart > periodEnd) {
    return [];
  }

  const [sy, sm] = periodStart.split('-').map(Number);
  const [ey, em] = periodEnd.split('-').map(Number);
  const monthsInPeriod = Math.max(1, (ey - sy) * 12 + (em - sm) + 1);

  const categoryMap = new Map(financialCategories.map((c) => [c.id, c]));
  const grouped = new Map<EntityId, { totalCents: MoneyCents; ids: EntityId[] }>();

  for (const p of payableTitles) {
    if (p.status === 'cancelada') continue;
    if (!isValidCivilDate(p.competenceDate)) continue;
    if (p.competenceDate < periodStart || p.competenceDate > periodEnd) continue;

    const current = grouped.get(p.categoryId) ?? { totalCents: 0, ids: [] };
    current.totalCents += p.amountCents;
    current.ids.push(p.id);
    grouped.set(p.categoryId, current);
  }

  const candidates: FinancialImportCandidate[] = [];

  for (const [catId, data] of grouped.entries()) {
    const cat = categoryMap.get(catId);
    const catName = cat?.name ?? 'Categoria financeira';
    const suggested = suggestFixedCategoryFromFinancialName(catName);
    const monthlyAverageCents = Math.round(data.totalCents / monthsInPeriod);

    const potentialDuplicateWithManual = existingCostItems.some(
      (c) =>
        c.active &&
        c.origin === 'manual' &&
        c.category === suggested &&
        (c.profileId === targetProfileId || c.isSharedCost)
    );

    const alreadyImportedForPeriod = existingCostItems.some(
      (c) =>
        c.active &&
        c.origin === 'financeiro_importado' &&
        c.importedCategoryId === catId &&
        c.profileId === targetProfileId &&
        c.importedPeriodStart === periodStart &&
        c.importedPeriodEnd === periodEnd
    );

    candidates.push({
      financialCategoryId: catId,
      financialCategoryName: catName,
      suggestedFixedCategory: suggested,
      payablesCount: data.ids.length,
      payableIds: data.ids,
      periodTotalCents: data.totalCents,
      monthsInPeriod,
      monthlyAverageCents,
      potentialDuplicateWithManual,
      alreadyImportedForPeriod,
    });
  }

  return candidates.sort((a, b) => b.monthlyAverageCents - a.monthlyAverageCents);
}

export interface ValidatePricingCostInput {
  description: string;
  amountCents: MoneyCents;
  periodicity: CostPeriodicity;
  effectiveDate: string;
  isSharedCost: boolean;
  profileId?: EntityId;
  allocations?: SharedCostAllocationSlice[];
}

export function validatePricingCostInput(
  input: ValidatePricingCostInput
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!input.description.trim()) {
    errors.description = 'Informe a descrição do custo.';
  }
  if (!isSafeMoneyCents(input.amountCents) || input.amountCents < 0) {
    errors.amountCents = 'Informe um valor monetário válido não negativo.';
  }
  if (!isValidCivilDate(input.effectiveDate)) {
    errors.effectiveDate = 'Informe uma data civil válida de vigência (AAAA-MM-DD).';
  }
  if (!input.isSharedCost && !input.profileId) {
    errors.profileId = 'Selecione a estrutura de atendimento ou marque o item como custo compartilhado.';
  }
  if (input.isSharedCost) {
    const monthly = computeMonthlyEquivalentCents(input.amountCents, input.periodicity);
    const evalRes = evaluateSharedCostAllocation(monthly, input.allocations ?? []);
    if (!evalRes.valid) {
      errors.allocations = evalRes.error ?? 'Rateio inválido.';
    }
  }

  return errors;
}
