import { isSafeMoneyCents } from '@/src/domain/financialMath';
import {
  BasisPoints,
  CareStructureProfile,
  MoneyCents,
  PricingMaterialCategory,
  PricingMaterialItem,
  ProcedureTechnicalSheet,
  TechnicalSheetItemKind,
  TechnicalSheetLineItem,
} from '@/src/types/models';
import { isExpenseBorneByProfile } from './careStructureRules';

export const MATERIAL_CATEGORY_LABELS: Record<PricingMaterialCategory, string> = {
  material_clinico: 'Material clínico',
  insumo: 'Insumo',
  implante: 'Implante',
  componente_protetico: 'Componente protético',
  biomaterial: 'Biomaterial',
  membrana: 'Membrana',
  descartavel: 'Material descartável',
  instrumental: 'Instrumental específico',
  esterilizacao: 'Esterilização',
  outro: 'Outro',
};

export const TECHNICAL_SHEET_ITEM_KIND_LABELS: Record<TechnicalSheetItemKind, string> = {
  material: 'Material / Insumo',
  equipamento: 'Equipamento / Uso específico',
  servico_terceirizado: 'Serviço terceirizado',
  equipe_auxiliar: 'Equipe / Honorário auxiliar',
  taxa_sala: 'Taxa de sala',
  taxa_hospitalar: 'Taxa hospitalar',
  laboratorio: 'Serviço laboratorial',
  aluguel_direto: 'Aluguel diretamente atribuível',
  outro_direto: 'Outro custo direto',
};

export interface MaterialUnitCostResult {
  valid: boolean;
  totalUsageUnits: number;
  unitCostExactCents: number;
  unitCostRoundedCents: MoneyCents;
  error?: string;
}

/**
 * Calcula o custo unitário por unidade de utilização de um material/insumo (Teste 10).
 * Exemplo:
 * - purchaseQuantity = 100, purchaseUnit = 'unidade', conversionFactor = 1, purchaseTotalCents = 8000 (R$ 80,00)
 *   => totalUsageUnits = 100 => unitCost = 80 centavos (R$ 0,80).
 * - OU purchaseQuantity = 1, purchaseUnit = 'caixa', usageUnit = 'unidade', conversionFactor = 100, purchaseTotalCents = 8000
 *   => totalUsageUnits = 100 => unitCost = 80 centavos (R$ 0,80).
 */
export function computeMaterialUnitCost(
  material: Pick<
    PricingMaterialItem,
    'purchaseQuantity' | 'purchaseTotalCents' | 'conversionFactor' | 'purchaseUnit' | 'usageUnit'
  >
): MaterialUnitCostResult {
  if (!Number.isFinite(material.purchaseQuantity) || material.purchaseQuantity <= 0) {
    return {
      valid: false,
      totalUsageUnits: 0,
      unitCostExactCents: 0,
      unitCostRoundedCents: 0,
      error: 'Quantidade adquirida deve ser maior que zero.',
    };
  }
  if (!Number.isFinite(material.conversionFactor) || material.conversionFactor <= 0) {
    return {
      valid: false,
      totalUsageUnits: 0,
      unitCostExactCents: 0,
      unitCostRoundedCents: 0,
      error: 'Fator de conversão entre unidades deve ser maior que zero.',
    };
  }
  if (!isSafeMoneyCents(material.purchaseTotalCents) || material.purchaseTotalCents < 0) {
    return {
      valid: false,
      totalUsageUnits: 0,
      unitCostExactCents: 0,
      unitCostRoundedCents: 0,
      error: 'Valor total adquirido inválido.',
    };
  }

  const totalUsageUnits = material.purchaseQuantity * material.conversionFactor;
  if (!Number.isFinite(totalUsageUnits) || totalUsageUnits <= 0) {
    return {
      valid: false,
      totalUsageUnits: 0,
      unitCostExactCents: 0,
      unitCostRoundedCents: 0,
      error: 'Unidades totais de utilização resultaram em valor inválido.',
    };
  }

  const unitCostExactCents = material.purchaseTotalCents / totalUsageUnits;
  return {
    valid: true,
    totalUsageUnits,
    unitCostExactCents,
    unitCostRoundedCents: Math.round(unitCostExactCents),
  };
}

/**
 * Calcula o custo total de consumo de um material num procedimento, suportando
 * quantidades fracionárias e perda estimada opcional (em basis points).
 * Usa divisão com precisão controlada antes do arredondamento final em centavos.
 */
export function computeMaterialUsageCostCents(params: {
  material: Pick<
    PricingMaterialItem,
    'purchaseQuantity' | 'purchaseTotalCents' | 'conversionFactor' | 'purchaseUnit' | 'usageUnit'
  >;
  consumedQuantity: number;
  lossBp?: BasisPoints;
}): { valid: boolean; costCents: MoneyCents; unitCostExactCents: number; error?: string } {
  const unitInfo = computeMaterialUnitCost(params.material);
  if (!unitInfo.valid) {
    return { valid: false, costCents: 0, unitCostExactCents: 0, error: unitInfo.error };
  }
  if (!Number.isFinite(params.consumedQuantity) || params.consumedQuantity < 0) {
    return {
      valid: false,
      costCents: 0,
      unitCostExactCents: unitInfo.unitCostExactCents,
      error: 'Quantidade utilizada deve ser maior ou igual a zero.',
    };
  }
  const safeLossBp = Math.max(0, Math.min(9999, Math.round(params.lossBp ?? 0)));
  const effectiveQty = params.consumedQuantity * (1 + safeLossBp / 10000);
  const exactTotalCents = unitInfo.unitCostExactCents * effectiveQty;
  return {
    valid: true,
    costCents: Math.round(exactTotalCents),
    unitCostExactCents: unitInfo.unitCostExactCents,
  };
}

export function computeManualLineItemCostCents(
  unitCostCents: MoneyCents,
  quantity: number,
  lossBp = 0
): MoneyCents {
  if (!isSafeMoneyCents(unitCostCents) || unitCostCents < 0) return 0;
  if (!Number.isFinite(quantity) || quantity < 0) return 0;
  const safeLossBp = Math.max(0, Math.min(9999, Math.round(lossBp)));
  return Math.round(unitCostCents * quantity * (1 + safeLossBp / 10000));
}

export interface TechnicalSheetCostSummary {
  profileDirectVariableCostCents: MoneyCents;
  profileDirectNonVariableCostCents: MoneyCents;
  directStructureRentalCents: MoneyCents;
  additionalProfessionalRemunerationCents: MoneyCents;
  totalProfileDirectCostCents: MoneyCents;
  paidDirectlyByPatientToThirdPartyCents: MoneyCents;
  excludedThirdPartyBorneCents: MoneyCents;
  totalTreatmentCostToPatientExtraCents: MoneyCents;
}

/**
 * Resume os custos de uma ficha técnica separando:
 * 1) Custos diretos suportados pelo perfil econômico (variáveis vs não variáveis);
 * 2) Itens pagos diretamente pelo paciente a terceiros (hospital, implante faturado direto etc.),
 *    que NÃO entram como despesa ou receita do profissional, mas compõem a visão total para o paciente;
 * 3) Itens suportados por terceiros sem ônus ao perfil.
 */
export function summarizeTechnicalSheetCosts(
  sheet: Pick<
    ProcedureTechnicalSheet,
    'items' | 'directStructureRentalCents' | 'additionalProfessionalRemunerationCents'
  >,
  profile?: Pick<CareStructureProfile, 'modelType' | 'remuneration'>
): TechnicalSheetCostSummary {
  let profileDirectVariableCostCents = 0;
  let profileDirectNonVariableCostCents = 0;
  let paidDirectlyByPatientToThirdPartyCents = 0;
  let excludedThirdPartyBorneCents = 0;

  for (const item of sheet.items) {
    const cost = Math.max(0, Math.round(item.computedCostCents));
    if (item.paidDirectlyByPatientToThirdParty) {
      paidDirectlyByPatientToThirdPartyCents += cost;
      continue;
    }
    if (profile && !isExpenseBorneByProfile(profile, item.responsibility)) {
      excludedThirdPartyBorneCents += cost;
      continue;
    }
    if (item.isVariableCost) {
      profileDirectVariableCostCents += cost;
    } else {
      profileDirectNonVariableCostCents += cost;
    }
  }

  const directStructureRentalCents = Math.max(0, Math.round(sheet.directStructureRentalCents ?? 0));
  const additionalProfessionalRemunerationCents = Math.max(
    0,
    Math.round(sheet.additionalProfessionalRemunerationCents ?? 0)
  );

  const totalProfileDirectCostCents =
    profileDirectVariableCostCents +
    profileDirectNonVariableCostCents +
    directStructureRentalCents;

  return {
    profileDirectVariableCostCents,
    profileDirectNonVariableCostCents,
    directStructureRentalCents,
    additionalProfessionalRemunerationCents,
    totalProfileDirectCostCents,
    paidDirectlyByPatientToThirdPartyCents,
    excludedThirdPartyBorneCents,
    totalTreatmentCostToPatientExtraCents: paidDirectlyByPatientToThirdPartyCents,
  };
}

/**
 * Recalcula os custos de itens vinculados ao catálogo de materiais para uma NOVA simulação/versão,
 * sem alterar versões históricas ou orçamentos anteriores.
 */
export function recalculateSheetItemsWithLatestMaterials(
  items: TechnicalSheetLineItem[],
  materials: PricingMaterialItem[]
): TechnicalSheetLineItem[] {
  const matMap = new Map(materials.map((m) => [m.id, m]));
  return items.map((item) => {
    if (item.kind !== 'material' || !item.materialId) {
      return {
        ...item,
        computedCostCents: computeManualLineItemCostCents(
          item.unitCostCents,
          item.quantity,
          item.lossBp
        ),
      };
    }
    const mat = matMap.get(item.materialId);
    if (!mat) return item;
    const calc = computeMaterialUsageCostCents({
      material: mat,
      consumedQuantity: item.quantity,
      lossBp: item.lossBp,
    });
    return {
      ...item,
      unitLabel: mat.usageUnit,
      unitCostCents: Math.round(calc.unitCostExactCents),
      computedCostCents: calc.valid ? calc.costCents : item.computedCostCents,
    };
  });
}

export function validateMaterialInput(input: {
  name: string;
  purchaseUnit: string;
  usageUnit: string;
  purchaseQuantity: number;
  purchaseTotalCents: MoneyCents;
  conversionFactor: number;
  defaultLossBp: BasisPoints;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.name.trim()) errors.name = 'Informe o nome do material/insumo.';
  if (!input.purchaseUnit.trim()) errors.purchaseUnit = 'Informe a unidade de compra.';
  if (!input.usageUnit.trim()) errors.usageUnit = 'Informe a unidade de utilização.';
  if (!Number.isFinite(input.purchaseQuantity) || input.purchaseQuantity <= 0) {
    errors.purchaseQuantity = 'Quantidade adquirida deve ser maior que zero.';
  }
  if (!isSafeMoneyCents(input.purchaseTotalCents) || input.purchaseTotalCents < 0) {
    errors.purchaseTotalCents = 'Valor total adquirido inválido.';
  }
  if (!Number.isFinite(input.conversionFactor) || input.conversionFactor <= 0) {
    errors.conversionFactor = 'Fator de conversão deve ser maior que zero.';
  }
  if (
    input.purchaseUnit.trim().toLowerCase() === input.usageUnit.trim().toLowerCase() &&
    input.conversionFactor !== 1
  ) {
    errors.conversionFactor =
      'Quando a unidade de compra e a unidade de utilização são idênticas, o fator de conversão deve ser 1.';
  }
  if (!Number.isFinite(input.defaultLossBp) || input.defaultLossBp < 0 || input.defaultLossBp > 5000) {
    errors.defaultLossBp = 'Perda estimada deve estar entre 0% e 50%.';
  }
  return errors;
}

export function validateTechnicalSheetInput(input: {
  procedureId: string;
  profileId: string;
  techniqueLabel: string;
  estimatedDurationMinutes: number;
  directStructureRentalCents: MoneyCents;
  additionalProfessionalRemunerationCents: MoneyCents;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.procedureId) errors.procedureId = 'Selecione um procedimento do catálogo.';
  if (!input.profileId) errors.profileId = 'Selecione a estrutura de atendimento.';
  if (!input.techniqueLabel.trim()) errors.techniqueLabel = 'Informe a técnica ou modalidade.';
  if (
    !Number.isFinite(input.estimatedDurationMinutes) ||
    input.estimatedDurationMinutes <= 0 ||
    input.estimatedDurationMinutes > 1440
  ) {
    errors.estimatedDurationMinutes = 'Duração estimada deve estar entre 1 e 1440 minutos.';
  }
  if (!isSafeMoneyCents(input.directStructureRentalCents) || input.directStructureRentalCents < 0) {
    errors.directStructureRentalCents = 'Aluguel direto atribuível inválido.';
  }
  if (
    !isSafeMoneyCents(input.additionalProfessionalRemunerationCents) ||
    input.additionalProfessionalRemunerationCents < 0
  ) {
    errors.additionalProfessionalRemunerationCents = 'Remuneração profissional adicional inválida.';
  }
  return errors;
}
