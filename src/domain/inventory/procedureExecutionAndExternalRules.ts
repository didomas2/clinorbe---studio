import { isValidCivilDate } from '@/src/lib/date';
import type {
  Appointment,
  EntityId,
  ExternalMaterialWithdrawal,
  InventoryLot,
  InventoryMovement,
  InventoryProduct,
  InventoryReservation,
  InventoryUnit,
  MaterialOwnershipType,
  MoneyCents,
  PricingMaterialItem,
  ProcedureCatalogItem,
  ProcedureTechnicalSheet,
  SurgicalCase,
  TreatmentPlan,
} from '@/src/types/models';
import { isValidNonNegativeQty, roundQty4 } from './quantityAndCostRules';
import {
  derivePhysicalBalanceQty,
  deriveReservedQty,
  isOwnStockOwnership,
} from './stockLedgerRules';

export interface EstimatedProcedureMaterialDraft {
  sourceLineItemId: EntityId;
  productId?: EntityId;
  variantId?: EntityId;
  description: string;
  estimatedQty: number;
  unit: InventoryUnit;
  defaultOwnership: MaterialOwnershipType;
  estimatedUnitCostCents: MoneyCents;
  estimatedTotalCostCents: MoneyCents;
  isLinkedToInventory: boolean;
  paidDirectlyByPatientToThirdParty: boolean;
}

/**
 * Resolve os materiais estimados a partir de uma ficha técnica de procedimento,
 * vinculando automaticamente aos produtos do catálogo de estoque quando mapeados
 * e distinguindo materiais próprios de materiais fornecidos por parceiro/terceiro.
 */
export function buildEstimatedMaterialsFromTechnicalSheet(params: {
  technicalSheet?: ProcedureTechnicalSheet;
  products: InventoryProduct[];
  pricingMaterials?: PricingMaterialItem[];
}): EstimatedProcedureMaterialDraft[] {
  const { technicalSheet, products, pricingMaterials = [] } = params;
  if (!technicalSheet) return [];

  const productMap = new Map(products.map((p) => [p.id, p]));
  const pricingMatMap = new Map(pricingMaterials.map((m) => [m.id, m]));
  const drafts: EstimatedProcedureMaterialDraft[] = [];

  for (const item of technicalSheet.items) {
    if (item.kind !== 'material') continue;
    const pricingMat = item.materialId ? pricingMatMap.get(item.materialId) : undefined;
    const resolvedProductId = item.inventoryProductId ?? pricingMat?.inventoryProductId;
    const product = resolvedProductId ? productMap.get(resolvedProductId) : undefined;

    const isPartnerOrThirdParty =
      item.paidDirectlyByPatientToThirdParty ||
      item.responsibility === 'hospital' ||
      item.responsibility === 'terceiros';

    const defaultOwnership: MaterialOwnershipType = isPartnerOrThirdParty
      ? item.responsibility === 'hospital'
        ? 'hospital'
        : 'terceiros'
      : 'clinica';

    drafts.push({
      sourceLineItemId: item.id,
      productId: product?.id,
      variantId: item.inventoryVariantId,
      description: product?.name ?? item.description,
      estimatedQty: roundQty4(Math.max(0, item.quantity)),
      unit: product?.consumptionUnit ?? ((item.unitLabel as InventoryUnit) || 'unidade'),
      defaultOwnership,
      estimatedUnitCostCents: item.unitCostCents,
      estimatedTotalCostCents: item.computedCostCents,
      isLinkedToInventory: Boolean(product),
      paidDirectlyByPatientToThirdParty: item.paidDirectlyByPatientToThirdParty,
    });
  }

  return drafts;
}

/**
 * Gera chave de idempotência determinística para impedir duplicação acidental de
 * execução de procedimento e baixa de estoque associada.
 */
export function deriveExecutionIdempotencyKey(params: {
  explicitExecutionKey?: string;
  treatmentPlanStageId?: EntityId;
  appointmentId?: EntityId;
  surgicalCaseId?: EntityId;
  patientId: EntityId;
  procedureId: EntityId;
  executedAt: string;
}): string {
  if (params.explicitExecutionKey && params.explicitExecutionKey.trim().length > 0) {
    return params.explicitExecutionKey.trim();
  }
  if (params.treatmentPlanStageId) {
    return `stage:${params.treatmentPlanStageId}:proc:${params.procedureId}`;
  }
  if (params.surgicalCaseId) {
    return `surgery:${params.surgicalCaseId}:proc:${params.procedureId}`;
  }
  if (params.appointmentId) {
    return `appt:${params.appointmentId}:proc:${params.procedureId}`;
  }
  return `direct:${params.patientId}:${params.procedureId}:${params.executedAt}`;
}

export interface ExternalWithdrawalReconciliationItemInput {
  withdrawalItemId: EntityId;
  consumedQty: number;
  returnedQty: number;
  patientId?: EntityId;
  procedureId?: EntityId;
  appointmentId?: EntityId;
  surgicalCaseId?: EntityId;
  notes?: string;
}

export interface ExternalWithdrawalReconciliationValidation {
  ok: boolean;
  error?: string;
  normalizedItems?: Array<
    ExternalWithdrawalReconciliationItemInput & {
      remainingBefore: number;
      remainingAfter: number;
    }
  >;
}

/**
 * Valida conciliação de retirada externa (maleta/parceiro), assegurando que
 * (consumido + devolvido) nunca ultrapasse o saldo restante retirado e
 * evitando qualquer dedução dupla ou saldo negativo na maleta.
 */
export function validateExternalWithdrawalReconciliation(
  withdrawal: ExternalMaterialWithdrawal,
  items: ExternalWithdrawalReconciliationItemInput[]
): ExternalWithdrawalReconciliationValidation {
  if (withdrawal.status === 'cancelado') {
    return { ok: false, error: 'Retirada externa cancelada não pode ser conciliada.' };
  }
  if (withdrawal.status === 'conciliado') {
    return { ok: false, error: 'Retirada externa já está totalmente conciliada.' };
  }
  if (!items || items.length === 0) {
    return {
      ok: false,
      error: 'Informe ao menos um item com quantidade consumida ou devolvida para conciliar.',
    };
  }

  const itemMap = new Map(withdrawal.items.map((i) => [i.id, i]));
  const seenIds = new Set<EntityId>();
  const normalized: Array<
    ExternalWithdrawalReconciliationItemInput & {
      remainingBefore: number;
      remainingAfter: number;
    }
  > = [];

  for (const input of items) {
    if (seenIds.has(input.withdrawalItemId)) {
      return {
        ok: false,
        error: 'Item duplicado informado na mesma conciliação de retirada externa.',
      };
    }
    seenIds.add(input.withdrawalItemId);

    const target = itemMap.get(input.withdrawalItemId);
    if (!target) {
      return {
        ok: false,
        error: 'Item informado não pertence à retirada externa selecionada.',
      };
    }

    if (!isValidNonNegativeQty(input.consumedQty) || !isValidNonNegativeQty(input.returnedQty)) {
      return {
        ok: false,
        error: 'As quantidades consumidas e devolvidas devem ser números válidos não negativos.',
      };
    }

    const consumed = roundQty4(input.consumedQty);
    const returned = roundQty4(input.returnedQty);
    if (consumed + returned <= 0) {
      return {
        ok: false,
        error: 'Informe uma quantidade positiva consumida e/ou devolvida para cada item selecionado.',
      };
    }

    const remainingBefore = roundQty4(target.withdrawnQty - target.consumedQty - target.returnedQty);
    if (consumed + returned > remainingBefore + 0.0001) {
      return {
        ok: false,
        error: `A soma consumida + devolvida (${roundQty4(consumed + returned)}) excede o saldo restante retirado (${remainingBefore}).`,
      };
    }

    normalized.push({
      ...input,
      consumedQty: consumed,
      returnedQty: returned,
      remainingBefore,
      remainingAfter: Math.max(0, roundQty4(remainingBefore - consumed - returned)),
    });
  }

  return { ok: true, normalizedItems: normalized };
}

export interface UpcomingProcedureAffectedRef {
  sourceType: 'agendamento' | 'cirurgia' | 'plano_tratamento';
  sourceId: EntityId;
  scheduledDate?: string;
  patientId: EntityId;
  procedureId: EntityId;
  procedureName: string;
  requiredQty: number;
}

export interface UpcomingProcedureAvailabilityAlert {
  productId: EntityId;
  variantId?: EntityId;
  internalCode: string;
  productName: string;
  unit: InventoryUnit;
  requiredQty: number;
  availableQty: number;
  shortfallQty: number;
  expiredOrBlockedLotCount: number;
  affectedProcedures: UpcomingProcedureAffectedRef[];
}

/**
 * Cruza agendamentos futuros, casos cirúrgicos previstos e etapas agendadas de planos
 * de tratamento com as fichas técnicas vigentes para alertar indisponibilidade de
 * materiais próprios ANTES da execução — sem realizar qualquer baixa automática.
 */
export function buildUpcomingProcedureAvailabilityAlerts(params: {
  organizationId: EntityId;
  referenceIsoDate: string;
  horizonDays?: number;
  appointments: Appointment[];
  treatmentPlans?: TreatmentPlan[];
  surgicalCases?: SurgicalCase[];
  procedures: ProcedureCatalogItem[];
  technicalSheets: ProcedureTechnicalSheet[];
  pricingMaterials?: PricingMaterialItem[];
  products: InventoryProduct[];
  lots: InventoryLot[];
  movements: InventoryMovement[];
  reservations: InventoryReservation[];
}): UpcomingProcedureAvailabilityAlert[] {
  const {
    organizationId,
    referenceIsoDate,
    horizonDays = 14,
    appointments,
    treatmentPlans = [],
    surgicalCases = [],
    procedures,
    technicalSheets,
    pricingMaterials = [],
    products,
    lots,
    movements,
    reservations,
  } = params;

  if (!isValidCivilDate(referenceIsoDate)) return [];

  // Compute horizon ISO date safely in UTC
  const [y, m, d] = referenceIsoDate.split('-').map(Number);
  const horizonDateObj = new Date(Date.UTC(y, m - 1, d + Math.max(1, horizonDays)));
  const horizonIso = horizonDateObj.toISOString().slice(0, 10);

  const procMap = new Map(procedures.map((p) => [p.id, p]));
  const productMap = new Map(products.map((p) => [p.id, p]));

  // Map procedureId -> current active technical sheet
  const sheetByProcedureId = new Map<EntityId, ProcedureTechnicalSheet>();
  for (const s of technicalSheets) {
    if (s.organizationId !== organizationId || !s.active || !s.isCurrentVersion) continue;
    if (!sheetByProcedureId.has(s.procedureId)) {
      sheetByProcedureId.set(s.procedureId, s);
    }
  }

  const demandByKey = new Map<
    string,
    {
      productId: EntityId;
      variantId?: EntityId;
      requiredQty: number;
      affected: UpcomingProcedureAffectedRef[];
    }
  >();

  const registerProcedureDemand = (
    ref: Omit<UpcomingProcedureAffectedRef, 'requiredQty'>
  ) => {
    const sheet = sheetByProcedureId.get(ref.procedureId);
    if (!sheet) return;
    const drafts = buildEstimatedMaterialsFromTechnicalSheet({
      technicalSheet: sheet,
      products,
      pricingMaterials,
    });
    for (const draft of drafts) {
      if (!draft.isLinkedToInventory || !draft.productId) continue;
      if (!isOwnStockOwnership(draft.defaultOwnership)) continue;
      if (draft.estimatedQty <= 0) continue;

      const key = `${draft.productId}::${draft.variantId ?? 'base'}`;
      const existing = demandByKey.get(key) ?? {
        productId: draft.productId,
        variantId: draft.variantId,
        requiredQty: 0,
        affected: [],
      };
      existing.requiredQty = roundQty4(existing.requiredQty + draft.estimatedQty);
      existing.affected.push({ ...ref, requiredQty: draft.estimatedQty });
      demandByKey.set(key, existing);
    }
  };

  // 1. Próximos agendamentos confirmados ou agendados vinculados a procedimentos
  const accountedAppointmentIds = new Set<EntityId>();
  for (const appt of appointments) {
    if (appt.organizationId !== organizationId) continue;
    if (appt.status !== 'agendado' && appt.status !== 'confirmado') continue;
    if (!appt.procedureId) continue;
    if (!isValidCivilDate(appt.date) || appt.date < referenceIsoDate || appt.date > horizonIso) {
      continue;
    }
    accountedAppointmentIds.add(appt.id);
    const proc = procMap.get(appt.procedureId);
    registerProcedureDemand({
      sourceType: 'agendamento',
      sourceId: appt.id,
      scheduledDate: appt.date,
      patientId: appt.patientId,
      procedureId: appt.procedureId,
      procedureName: proc?.name ?? 'Procedimento agendado',
    });
  }

  // 2. Casos cirúrgicos futuros previstos ainda não concluídos/cancelados
  for (const sc of surgicalCases) {
    if (sc.organizationId !== organizationId) continue;
    if (sc.status === 'realizada' || sc.status === 'encerrada' || sc.status === 'cancelada') continue;
    if (!sc.primaryProcedureId) continue;
    if (sc.linkedAppointmentId && accountedAppointmentIds.has(sc.linkedAppointmentId)) continue;
    if (
      sc.plannedDate &&
      isValidCivilDate(sc.plannedDate) &&
      (sc.plannedDate < referenceIsoDate || sc.plannedDate > horizonIso)
    ) {
      continue;
    }
    registerProcedureDemand({
      sourceType: 'cirurgia',
      sourceId: sc.id,
      scheduledDate: sc.plannedDate,
      patientId: sc.patientId,
      procedureId: sc.primaryProcedureId,
      procedureName: sc.primaryProcedureNameSnapshot,
    });
  }

  // 3. Etapas agendadas de planos de tratamento ainda não contabilizadas via agendamento
  for (const plan of treatmentPlans) {
    if (plan.organizationId !== organizationId) continue;
    if (plan.status === 'cancelado' || plan.status === 'concluido') continue;
    for (const stage of plan.stages) {
      if (stage.status !== 'agendada') continue;
      if (!stage.procedureId) continue;
      if (stage.linkedAppointmentId && accountedAppointmentIds.has(stage.linkedAppointmentId)) {
        continue;
      }
      registerProcedureDemand({
        sourceType: 'plano_tratamento',
        sourceId: stage.id,
        patientId: plan.patientId,
        procedureId: stage.procedureId,
        procedureName: stage.procedureNameSnapshot,
      });
    }
  }

  const alerts: UpcomingProcedureAvailabilityAlert[] = [];
  for (const demand of demandByKey.values()) {
    const product = productMap.get(demand.productId);
    if (!product || !product.active) continue;

    const physicalOwn = derivePhysicalBalanceQty(movements, {
      organizationId,
      productId: demand.productId,
      variantId: demand.variantId ?? undefined,
      ownOnly: true,
    });
    const reservedOwn = deriveReservedQty(reservations, {
      organizationId,
      productId: demand.productId,
      variantId: demand.variantId ?? undefined,
      ownOnly: true,
    });
    const availableQty = Math.max(0, roundQty4(physicalOwn - reservedOwn));

    if (availableQty + 0.0001 < demand.requiredQty) {
      const expiredOrBlockedLotCount = lots.filter(
        (l) =>
          l.organizationId === organizationId &&
          l.productId === demand.productId &&
          (l.status === 'quarentena' ||
            l.status === 'interditado' ||
            l.status === 'em_recolhimento' ||
            (Boolean(l.expirationDate) && l.expirationDate! < referenceIsoDate))
      ).length;

      alerts.push({
        productId: product.id,
        variantId: demand.variantId,
        internalCode: product.internalCode,
        productName: product.name,
        unit: product.consumptionUnit,
        requiredQty: demand.requiredQty,
        availableQty,
        shortfallQty: roundQty4(demand.requiredQty - availableQty),
        expiredOrBlockedLotCount,
        affectedProcedures: demand.affected,
      });
    }
  }

  return alerts.sort((a, b) => b.shortfallQty - a.shortfallQty);
}
