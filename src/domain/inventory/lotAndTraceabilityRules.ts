import { isValidCivilDate as isValidCivilIsoDate } from '@/src/lib/date';
import type {
  InventoryLot,
  InventoryModuleSettings,
  InventoryMovement,
  InventoryReservation,
  InventorySerialItem,
} from '@/src/types/inventory';
import type { EntityId, Patient, SurgicalCase, SurgicalMaterialItem } from '@/src/types/models';
import { derivePhysicalBalanceQty, deriveReservedQty } from './stockLedgerRules';
import { roundQty4 } from './quantityAndCostRules';

export type LotExpirationCategory =
  | 'vencido'
  | 'critico' // <= criticalDays (30d padrão)
  | 'alerta' // <= warningDays (60d padrão)
  | 'aviso' // <= noticeDays (90d padrão)
  | 'valido'
  | 'nao_aplicavel'
  | 'nao_informada';

export interface LotExpirationEvaluation {
  category: LotExpirationCategory;
  daysUntilExpiration: number | null;
  label: string;
}

export function diffCalendarDays(fromIsoDate: string, toIsoDate: string): number {
  const [y1, m1, d1] = fromIsoDate.split('-').map(Number);
  const [y2, m2, d2] = toIsoDate.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

/**
 * Classifica a situação de validade de um lote.
 * Diferencia explicitamente:
 * - validade não aplicável (expirationNotApplicable === true)
 * - validade não informada (expirationDate ausente quando aplicável) -> NUNCA tratada como válida
 * - vencido (expirationDate < referenceDate)
 * - alertas configuráveis (30/60/90 dias por padrão)
 */
export function classifyLotExpiration(
  lot: Pick<InventoryLot, 'expirationDate' | 'expirationNotApplicable'>,
  referenceIsoDate: string,
  thresholds?: InventoryModuleSettings['expiryAlertDays']
): LotExpirationEvaluation {
  if (lot.expirationNotApplicable) {
    return {
      category: 'nao_aplicavel',
      daysUntilExpiration: null,
      label: 'Validade não aplicável',
    };
  }

  if (!lot.expirationDate || !isValidCivilIsoDate(lot.expirationDate)) {
    return {
      category: 'nao_informada',
      daysUntilExpiration: null,
      label: 'Validade não informada (requer conferência)',
    };
  }

  const criticalDays = thresholds?.criticalDays ?? 30;
  const warningDays = thresholds?.warningDays ?? 60;
  const noticeDays = thresholds?.noticeDays ?? 90;
  const days = diffCalendarDays(referenceIsoDate, lot.expirationDate);

  if (days < 0) {
    return {
      category: 'vencido',
      daysUntilExpiration: days,
      label: `Vencido há ${Math.abs(days)} dia(s)`,
    };
  }
  if (days <= criticalDays) {
    return {
      category: 'critico',
      daysUntilExpiration: days,
      label: days === 0 ? 'Vence hoje' : `Vence em ${days} dia(s)`,
    };
  }
  if (days <= warningDays) {
    return {
      category: 'alerta',
      daysUntilExpiration: days,
      label: `Vence em ${days} dia(s)`,
    };
  }
  if (days <= noticeDays) {
    return {
      category: 'aviso',
      daysUntilExpiration: days,
      label: `Vence em ${days} dia(s)`,
    };
  }
  return {
    category: 'valido',
    daysUntilExpiration: days,
    label: `Válido (${days} dias)`,
  };
}

/**
 * Verifica se um lote está apto para baixa operacional normal.
 * Bloqueia lotes vencidos, em quarentena, interditados, em recolhimento ou esgotados.
 */
export function validateLotOperationalUse(
  lot: InventoryLot,
  referenceIsoDate: string
): { ok: true } | { ok: false; code: 'lote_vencido' | 'lote_indisponivel'; error: string } {
  if (lot.status === 'quarentena') {
    return {
      ok: false,
      code: 'lote_indisponivel',
      error: `Lote ${lot.lotNumber} está em quarentena e não pode sofrer baixa operacional normal.`,
    };
  }
  if (lot.status === 'interditado') {
    return {
      ok: false,
      code: 'lote_indisponivel',
      error: `Lote ${lot.lotNumber} está interditado e não pode sofrer baixa operacional normal.`,
    };
  }
  if (lot.status === 'em_recolhimento') {
    return {
      ok: false,
      code: 'lote_indisponivel',
      error: `Lote ${lot.lotNumber} está em recolhimento e não pode sofrer baixa operacional normal.`,
    };
  }
  if (lot.status === 'esgotado') {
    return {
      ok: false,
      code: 'lote_indisponivel',
      error: `Lote ${lot.lotNumber} encontra-se marcado como esgotado.`,
    };
  }

  const evalExp = classifyLotExpiration(lot, referenceIsoDate);
  if (evalExp.category === 'vencido') {
    return {
      ok: false,
      code: 'lote_vencido',
      error: `Lote ${lot.lotNumber} está vencido (${lot.expirationDate}). Baixa operacional normal bloqueada; caso já tenha sido utilizado em procedimento histórico, registre a divergência clínica para revisão.`,
    };
  }

  return { ok: true };
}

export interface FefoSuggestedLot {
  lot: InventoryLot;
  physicalQty: number;
  reservedQty: number;
  availableQty: number;
  expirationEvaluation: LotExpirationEvaluation;
  isRecommendedFirst: boolean;
}

/**
 * Sugere lotes elegíveis para consumo segundo estratégia física FEFO
 * (First Expired, First Out — organização operacional de estoque, distinta do custeio econômico).
 * Permite ao usuário escolher livremente outro lote elegível.
 */
export function suggestLotsFEFO(params: {
  lots: InventoryLot[];
  movements: InventoryMovement[];
  reservations: InventoryReservation[];
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId | null;
  locationId: EntityId;
  referenceIsoDate: string;
  thresholds?: InventoryModuleSettings['expiryAlertDays'];
}): FefoSuggestedLot[] {
  const candidates: FefoSuggestedLot[] = [];

  for (const lot of params.lots) {
    if (lot.organizationId !== params.organizationId) continue;
    if (lot.productId !== params.productId) continue;
    if (params.variantId !== undefined) {
      if (params.variantId === null ? Boolean(lot.variantId) : lot.variantId !== params.variantId) {
        continue;
      }
    }

    const opCheck = validateLotOperationalUse(lot, params.referenceIsoDate);
    if (!opCheck.ok) continue;

    const physicalQty = derivePhysicalBalanceQty(params.movements, {
      organizationId: params.organizationId,
      productId: lot.productId,
      variantId: lot.variantId ?? null,
      locationId: params.locationId,
      lotId: lot.id,
    });
    if (physicalQty <= 0) continue;

    const reservedQty = deriveReservedQty(params.reservations, {
      organizationId: params.organizationId,
      productId: lot.productId,
      variantId: lot.variantId ?? null,
      locationId: params.locationId,
      lotId: lot.id,
    });
    const availableQty = roundQty4(Math.max(0, physicalQty - reservedQty));
    if (availableQty <= 0) continue;

    candidates.push({
      lot,
      physicalQty,
      reservedQty,
      availableQty,
      expirationEvaluation: classifyLotExpiration(lot, params.referenceIsoDate, params.thresholds),
      isRecommendedFirst: false,
    });
  }

  candidates.sort((a, b) => {
    const aHasDate = Boolean(a.lot.expirationDate && !a.lot.expirationNotApplicable);
    const bHasDate = Boolean(b.lot.expirationDate && !b.lot.expirationNotApplicable);
    if (aHasDate && bHasDate) {
      return (a.lot.expirationDate as string).localeCompare(b.lot.expirationDate as string);
    }
    if (aHasDate && !bHasDate) return -1;
    if (!aHasDate && bHasDate) return 1;
    return a.lot.acquisitionDate.localeCompare(b.lot.acquisitionDate);
  });

  if (candidates.length > 0) {
    candidates[0].isRecommendedFirst = true;
  }
  return candidates;
}

/**
 * Impede duplicidade incompatível de números de série dentro da mesma organização e produto.
 */
export function validateSerialUniqueness(params: {
  existingSerials: InventorySerialItem[];
  organizationId: EntityId;
  productId: EntityId;
  serialNumber: string;
  excludeId?: EntityId;
}): { ok: true } | { ok: false; error: string } {
  const normalized = params.serialNumber.trim().toUpperCase();
  if (!normalized) {
    return { ok: false, error: 'Informe um número de série válido.' };
  }
  const dup = params.existingSerials.find(
    (s) =>
      s.organizationId === params.organizationId &&
      s.productId === params.productId &&
      s.id !== params.excludeId &&
      s.serialNumber.trim().toUpperCase() === normalized
  );
  if (dup) {
    return {
      ok: false,
      error: `O número de série "${params.serialNumber.trim()}" já está cadastrado para este produto na organização.`,
    };
  }
  return { ok: true };
}

export interface LotTraceabilityHit {
  source: 'cirurgia_material' | 'movimentacao_estoque';
  patientId: EntityId;
  patientName: string;
  surgicalCaseId?: EntityId;
  surgicalCaseCode?: string;
  productName: string;
  lotId?: EntityId;
  lotNumber: string;
  serialNumber?: string;
  quantity: number;
  unit: string;
  usageDate?: string;
  anatomicalRegion?: string;
  isExternalThirdParty: boolean;
  pendingReconciliation: boolean;
}

/**
 * Rastreamento no sentido Lote / Material -> Casos cirúrgicos e Pacientes relacionados.
 * Nunca inclui pacientes incompatíveis.
 */
export function traceLotToPatientsAndSurgeries(params: {
  lotId?: EntityId;
  lotNumberQuery?: string;
  productId?: EntityId;
  organizationId: EntityId;
  lots: InventoryLot[];
  surgicalMaterials: SurgicalMaterialItem[];
  surgicalCases: SurgicalCase[];
  movements: InventoryMovement[];
  patients: Patient[];
}): LotTraceabilityHit[] {
  const hits: LotTraceabilityHit[] = [];
  const seenKeys = new Set<string>();
  const targetLot = params.lotId ? params.lots.find((l) => l.id === params.lotId) : undefined;
  const normalizedLotQuery = params.lotNumberQuery?.trim().toLowerCase();

  const patientMap = new Map(params.patients.map((p) => [p.id, p]));
  const caseMap = new Map(params.surgicalCases.map((c) => [c.id, c]));

  for (const item of params.surgicalMaterials) {
    if (item.organizationId !== params.organizationId) continue;

    let matches = false;
    if (params.lotId) {
      if (item.inventoryLotId === params.lotId) {
        matches = true;
      } else if (
        targetLot &&
        item.lotNumber &&
        item.lotNumber.trim().toLowerCase() === targetLot.lotNumber.trim().toLowerCase() &&
        (!item.inventoryProductId || item.inventoryProductId === targetLot.productId)
      ) {
        matches = true;
      }
    } else if (normalizedLotQuery) {
      if (item.lotNumber && item.lotNumber.trim().toLowerCase().includes(normalizedLotQuery)) {
        matches = true;
      }
    } else if (params.productId && item.inventoryProductId === params.productId) {
      matches = true;
    }

    if (!matches) continue;

    const patient = patientMap.get(item.patientId);
    const sc = caseMap.get(item.surgicalCaseId);
    const key = `mat:${item.id}`;
    seenKeys.add(key);

    hits.push({
      source: 'cirurgia_material',
      patientId: item.patientId,
      patientName: patient?.fullName ?? 'Paciente não localizado',
      surgicalCaseId: item.surgicalCaseId,
      surgicalCaseCode: sc?.code,
      productName: item.productName,
      lotId: item.inventoryLotId ?? targetLot?.id,
      lotNumber: item.lotNumber ?? targetLot?.lotNumber ?? 'Não informado',
      serialNumber: item.serialNumber,
      quantity: item.quantity,
      unit: item.unit,
      usageDate: item.usageDate ?? sc?.plannedDate,
      anatomicalRegion: item.anatomicalRegion,
      isExternalThirdParty: Boolean(
        item.isExternalThirdPartyMaterial || item.paidDirectlyByPatientToThirdParty
      ),
      pendingReconciliation: Boolean(item.inventoryPendingReconciliation),
    });
  }

  for (const mov of params.movements) {
    if (mov.organizationId !== params.organizationId) continue;
    if (mov.movementType !== 'saida_consumo' || !mov.patientId) continue;
    if (mov.surgicalMaterialItemId && seenKeys.has(`mat:${mov.surgicalMaterialItemId}`)) continue;

    const movLot = mov.lotId ? params.lots.find((l) => l.id === mov.lotId) : undefined;
    let matches = false;
    if (params.lotId) {
      matches = mov.lotId === params.lotId;
    } else if (normalizedLotQuery) {
      matches = Boolean(
        movLot && movLot.lotNumber.trim().toLowerCase().includes(normalizedLotQuery)
      );
    } else if (params.productId) {
      matches = mov.productId === params.productId;
    }
    if (!matches) continue;

    const patient = patientMap.get(mov.patientId);
    const sc = mov.surgicalCaseId ? caseMap.get(mov.surgicalCaseId) : undefined;

    hits.push({
      source: 'movimentacao_estoque',
      patientId: mov.patientId,
      patientName: patient?.fullName ?? 'Paciente não localizado',
      surgicalCaseId: mov.surgicalCaseId,
      surgicalCaseCode: sc?.code,
      productName: mov.justification,
      lotId: mov.lotId,
      lotNumber: movLot?.lotNumber ?? 'Sem lote',
      quantity: mov.quantity,
      unit: mov.unit,
      usageDate: mov.movementDate,
      isExternalThirdParty:
        mov.ownership === 'consignado' ||
        mov.ownership === 'hospital' ||
        mov.ownership === 'terceiros',
      pendingReconciliation: false,
    });
  }

  return hits.sort((a, b) => (b.usageDate ?? '').localeCompare(a.usageDate ?? ''));
}

/**
 * Rastreamento no sentido Paciente -> Todos os materiais e lotes utilizados.
 */
export function tracePatientToInventoryMaterials(params: {
  patientId: EntityId;
  organizationId: EntityId;
  lots: InventoryLot[];
  surgicalMaterials: SurgicalMaterialItem[];
  surgicalCases: SurgicalCase[];
  movements: InventoryMovement[];
  patients: Patient[];
}): LotTraceabilityHit[] {
  const patient = params.patients.find((p) => p.id === params.patientId);
  const caseMap = new Map(params.surgicalCases.map((c) => [c.id, c]));
  const lotMap = new Map(params.lots.map((l) => [l.id, l]));
  const hits: LotTraceabilityHit[] = [];
  const seenMatIds = new Set<string>();

  for (const item of params.surgicalMaterials) {
    if (item.organizationId !== params.organizationId) continue;
    if (item.patientId !== params.patientId) continue;
    seenMatIds.add(item.id);
    const sc = caseMap.get(item.surgicalCaseId);
    const lot = item.inventoryLotId ? lotMap.get(item.inventoryLotId) : undefined;

    hits.push({
      source: 'cirurgia_material',
      patientId: item.patientId,
      patientName: patient?.fullName ?? 'Paciente',
      surgicalCaseId: item.surgicalCaseId,
      surgicalCaseCode: sc?.code,
      productName: item.productName,
      lotId: item.inventoryLotId,
      lotNumber: item.lotNumber ?? lot?.lotNumber ?? 'Não informado',
      serialNumber: item.serialNumber,
      quantity: item.quantity,
      unit: item.unit,
      usageDate: item.usageDate ?? sc?.plannedDate,
      anatomicalRegion: item.anatomicalRegion,
      isExternalThirdParty: Boolean(
        item.isExternalThirdPartyMaterial || item.paidDirectlyByPatientToThirdParty
      ),
      pendingReconciliation: Boolean(item.inventoryPendingReconciliation),
    });
  }

  for (const mov of params.movements) {
    if (mov.organizationId !== params.organizationId) continue;
    if (mov.patientId !== params.patientId || mov.movementType !== 'saida_consumo') continue;
    if (mov.surgicalMaterialItemId && seenMatIds.has(mov.surgicalMaterialItemId)) continue;
    const lot = mov.lotId ? lotMap.get(mov.lotId) : undefined;
    const sc = mov.surgicalCaseId ? caseMap.get(mov.surgicalCaseId) : undefined;

    hits.push({
      source: 'movimentacao_estoque',
      patientId: params.patientId,
      patientName: patient?.fullName ?? 'Paciente',
      surgicalCaseId: mov.surgicalCaseId,
      surgicalCaseCode: sc?.code,
      productName: mov.justification,
      lotId: mov.lotId,
      lotNumber: lot?.lotNumber ?? 'Sem lote',
      quantity: mov.quantity,
      unit: mov.unit,
      usageDate: mov.movementDate,
      isExternalThirdParty:
        mov.ownership === 'consignado' ||
        mov.ownership === 'hospital' ||
        mov.ownership === 'terceiros',
      pendingReconciliation: false,
    });
  }

  return hits.sort((a, b) => (b.usageDate ?? '').localeCompare(a.usageDate ?? ''));
}
