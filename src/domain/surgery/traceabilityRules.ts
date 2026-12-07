import { isSafeMoneyCents } from '@/src/domain/financialMath';
import { isValidCivilDate } from '@/src/lib/date';
import type {
  MoneyCents,
  SurgicalMaterialCategory,
  SurgicalMaterialItem,
  SurgicalMaterialUsageStage,
} from '@/src/types/models';

export const SURGICAL_MATERIAL_CATEGORY_LABELS: Record<SurgicalMaterialCategory, string> = {
  implante_dentario: 'Implante dentário',
  componente_protetico: 'Componente protético',
  biomaterial: 'Biomaterial',
  membrana: 'Membrana',
  placa: 'Placa',
  parafuso: 'Parafuso',
  osteossintese: 'Material de osteossíntese',
  outro_implantavel: 'Outro implantável',
  descartavel: 'Descartável específico',
};

export const SURGICAL_MATERIAL_USAGE_LABELS: Record<SurgicalMaterialUsageStage, string> = {
  planejado: 'Planejado',
  utilizado: 'Utilizado efetivamente',
  nao_utilizado: 'Não utilizado / devolvido',
};

export const IMPLANTABLE_CATEGORIES: ReadonlySet<SurgicalMaterialCategory> = new Set([
  'implante_dentario',
  'componente_protetico',
  'biomaterial',
  'membrana',
  'placa',
  'parafuso',
  'osteossintese',
  'outro_implantavel',
]);

export function computeMaterialLineTotalCents(
  quantity: number,
  unitCostCents?: MoneyCents
): MoneyCents | undefined {
  if (unitCostCents === undefined || !Number.isFinite(unitCostCents)) return undefined;
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  return Math.round(quantity * unitCostCents);
}

export function validateSurgicalMaterialInput(input: {
  productName: string;
  unit: string;
  quantity: number;
  unitCostCents?: MoneyCents;
  totalCostCents?: MoneyCents;
  expirationDate?: string;
  usageDate?: string;
}): { valid: boolean; error?: string } {
  if (!input.productName.trim()) {
    return { valid: false, error: 'Informe o nome do produto, implante ou biomaterial.' };
  }
  if (!input.unit.trim()) {
    return { valid: false, error: 'Informe a unidade de medida (ex.: un, g, ml, kit).' };
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0 || input.quantity > 100000) {
    return {
      valid: false,
      error: 'A quantidade deve ser um número positivo (quantidades fracionárias como 0,5 são aceitas).',
    };
  }
  if (
    input.unitCostCents !== undefined &&
    (!isSafeMoneyCents(input.unitCostCents) || input.unitCostCents < 0)
  ) {
    return { valid: false, error: 'Custo unitário inválido ou negativo.' };
  }
  if (
    input.totalCostCents !== undefined &&
    (!isSafeMoneyCents(input.totalCostCents) || input.totalCostCents < 0)
  ) {
    return { valid: false, error: 'Custo total inválido ou negativo.' };
  }
  if (input.expirationDate && !isValidCivilDate(input.expirationDate)) {
    return { valid: false, error: 'Data de validade inválida.' };
  }
  if (input.usageDate && !isValidCivilDate(input.usageDate)) {
    return { valid: false, error: 'Data de utilização inválida.' };
  }
  return { valid: true };
}

export interface SurgicalMaterialsCostSummary {
  plannedCount: number;
  usedCount: number;
  unusedCount: number;
  /** Custo total estimado dos itens planejados suportados pela clínica/profissional. */
  plannedOwnCostCents: MoneyCents;
  /** Custo total registrado dos itens efetivamente utilizados suportados pela clínica/profissional. */
  usedOwnCostCents: MoneyCents;
  /** Custo total de itens marcados como pagos diretamente pelo paciente a terceiros (separado!). */
  usedThirdPartyPatientPaidCents: MoneyCents;
  plannedThirdPartyPatientPaidCents: MoneyCents;
  /** Diferença (utilizado próprio - planejado próprio). */
  ownCostDeltaCents: MoneyCents;
  usedImplantablesCount: number;
  usedImplantablesMissingLotCount: number;
}

export function resolveMaterialEffectiveTotalCents(item: SurgicalMaterialItem): MoneyCents {
  if (item.totalCostCents !== undefined && isSafeMoneyCents(item.totalCostCents)) {
    return Math.max(0, item.totalCostCents);
  }
  if (item.unitCostCents !== undefined && isSafeMoneyCents(item.unitCostCents)) {
    return Math.max(0, Math.round(item.quantity * item.unitCostCents));
  }
  return 0;
}

export function summarizeSurgicalMaterials(
  items: SurgicalMaterialItem[]
): SurgicalMaterialsCostSummary {
  let plannedCount = 0;
  let usedCount = 0;
  let unusedCount = 0;
  let plannedOwnCostCents = 0;
  let usedOwnCostCents = 0;
  let usedThirdPartyPatientPaidCents = 0;
  let plannedThirdPartyPatientPaidCents = 0;
  let usedImplantablesCount = 0;
  let usedImplantablesMissingLotCount = 0;

  for (const item of items) {
    const lineCents = resolveMaterialEffectiveTotalCents(item);
    const isThirdParty = Boolean(item.paidDirectlyByPatientToThirdParty);

    if (item.usageStage === 'planejado') {
      plannedCount += 1;
      if (isThirdParty) {
        plannedThirdPartyPatientPaidCents += lineCents;
      } else {
        plannedOwnCostCents += lineCents;
      }
    } else if (item.usageStage === 'utilizado') {
      usedCount += 1;
      if (isThirdParty) {
        usedThirdPartyPatientPaidCents += lineCents;
      } else {
        usedOwnCostCents += lineCents;
      }
      if (IMPLANTABLE_CATEGORIES.has(item.category)) {
        usedImplantablesCount += 1;
        if (!item.lotNumber?.trim() && !item.serialNumber?.trim()) {
          usedImplantablesMissingLotCount += 1;
        }
      }
    } else {
      unusedCount += 1;
    }
  }

  return {
    plannedCount,
    usedCount,
    unusedCount,
    plannedOwnCostCents,
    usedOwnCostCents,
    usedThirdPartyPatientPaidCents,
    plannedThirdPartyPatientPaidCents,
    ownCostDeltaCents: usedOwnCostCents - plannedOwnCostCents,
    usedImplantablesCount,
    usedImplantablesMissingLotCount,
  };
}

/**
 * Formata descrição concisa e rastreável para registro opcional no Odontograma
 * quando o usuário confirma explicitamente o vínculo de um implante utilizado.
 */
export function buildOdontogramDescriptionForImplant(item: SurgicalMaterialItem): string {
  const parts: string[] = [item.productName];
  if (item.brandOrSystem) parts.push(`Sistema: ${item.brandOrSystem}`);
  if (item.diameter || item.length) {
    parts.push(`Dimensões: ${item.diameter ?? '—'} x ${item.length ?? '—'}`);
  }
  if (item.lotNumber) parts.push(`Lote: ${item.lotNumber}`);
  if (item.serialNumber) parts.push(`Série: ${item.serialNumber}`);
  if (item.udiCode) parts.push(`UDI: ${item.udiCode}`);
  if (item.sanitaryRegistryUserReported) {
    parts.push(`Reg. sanitário (informado): ${item.sanitaryRegistryUserReported}`);
  }
  return parts.join(' | ');
}
