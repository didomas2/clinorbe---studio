import type {
  InventoryCount,
  InventoryLocation,
  InventoryLot,
  InventoryModuleSettings,
  InventoryMovement,
  InventoryProduct,
  InventoryProductVariant,
  InventoryReservation,
  ProductSupplierLink,
  PurchaseOrder,
  PurchaseReceipt,
} from '@/src/types/inventory';
import type {
  EntityId,
  MoneyCents,
  ProcedureTechnicalSheet,
  Professional,
  Supplier,
  SurgicalCase,
  SurgicalMaterialItem,
} from '@/src/types/models';
import { getInventoryCategoryLabel, getInventoryUnitShortLabel } from './labelsAndCatalog';
import { classifyLotExpiration } from './lotAndTraceabilityRules';
import { computeConsumptionCostCents, roundQty4 } from './quantityAndCostRules';
import {
  buildStockBalanceBuckets,
  deriveMovingWeightedAverageState,
  derivePhysicalBalanceQty,
  deriveReservedQty,
  isOwnStockOwnership,
} from './stockLedgerRules';

// ----------------------------------------------------------------------------
// INVENTÁRIO E DETECÇÃO DE SALDO DEFASADO (012-F)
// ----------------------------------------------------------------------------

export interface StaleCountItemWarning {
  itemId: EntityId;
  productId: EntityId;
  locationId: EntityId;
  lotId?: EntityId;
  recordedQtyAtSnapshot: number;
  currentDerivedQty: number;
  countedQty: number | null;
}

/**
 * Revalida se ocorreram movimentações entre o momento do snapshot do inventário e sua conclusão.
 */
export function detectStaleInventoryCountItems(
  count: InventoryCount,
  movements: InventoryMovement[]
): StaleCountItemWarning[] {
  const warnings: StaleCountItemWarning[] = [];
  for (const item of count.items) {
    const currentDerivedQty = derivePhysicalBalanceQty(movements, {
      organizationId: count.organizationId,
      productId: item.productId,
      variantId: item.variantId ?? null,
      locationId: item.locationId,
      lotId: item.lotId ?? null,
      ownership: item.ownership,
    });
    if (roundQty4(currentDerivedQty) !== roundQty4(item.recordedQtyAtSnapshot)) {
      warnings.push({
        itemId: item.id,
        productId: item.productId,
        locationId: item.locationId,
        lotId: item.lotId,
        recordedQtyAtSnapshot: item.recordedQtyAtSnapshot,
        currentDerivedQty,
        countedQty: item.countedQty,
      });
    }
  }
  return warnings;
}

// ----------------------------------------------------------------------------
// COMPARAÇÃO DE CUSTOS PREVISTO VS REALIZADO POR PROCEDIMENTO / CIRURGIA (012-G)
// ----------------------------------------------------------------------------

export interface ProcedureMaterialCostVariance {
  plannedMaterialsCostCents: MoneyCents;
  actualMaterialsCostCents: MoneyCents;
  differenceCents: MoneyCents;
  differencePercent: number | null;
  unplannedMaterialsUsed: Array<{ productName: string; quantity: number; unit: string; costCents: MoneyCents }>;
  plannedMaterialsUnused: Array<{ description: string; plannedQty: number; unit: string; plannedCostCents: MoneyCents }>;
}

/**
 * Compara custo de materiais previsto (ficha técnica e/ou materiais planejados da cirurgia)
 * com o custo efetivamente registrado/consumido, sem alterar o preço contratado com o paciente.
 */
export function computeProcedureMaterialCostComparison(params: {
  technicalSheet?: ProcedureTechnicalSheet;
  surgicalMaterials?: SurgicalMaterialItem[];
  consumptionMovements: InventoryMovement[];
  products: InventoryProduct[];
}): ProcedureMaterialCostVariance {
  const productMap = new Map(params.products.map((p) => [p.id, p]));

  // Previsto: soma itens de material da ficha técnica (próprios) OU itens marcados como planejados na cirurgia
  const plannedList: Array<{
    key: string;
    productId?: EntityId;
    description: string;
    plannedQty: number;
    unit: string;
    plannedCostCents: MoneyCents;
  }> = [];

  if (params.technicalSheet) {
    for (const line of params.technicalSheet.items) {
      if (line.kind !== 'material' || line.paidDirectlyByPatientToThirdParty) continue;
      plannedList.push({
        key: line.inventoryProductId ?? line.description.trim().toLowerCase(),
        productId: line.inventoryProductId,
        description: line.description,
        plannedQty: line.quantity,
        unit: line.unitLabel,
        plannedCostCents: line.computedCostCents,
      });
    }
  } else if (params.surgicalMaterials) {
    for (const sm of params.surgicalMaterials) {
      if (sm.usageStage !== 'planejado' || sm.paidDirectlyByPatientToThirdParty || sm.isExternalThirdPartyMaterial) {
        continue;
      }
      plannedList.push({
        key: sm.inventoryProductId ?? sm.productName.trim().toLowerCase(),
        productId: sm.inventoryProductId,
        description: sm.productName,
        plannedQty: sm.quantity,
        unit: sm.unit,
        plannedCostCents: sm.totalCostCents ?? computeConsumptionCostCents(sm.quantity, sm.unitCostCents ?? 0),
      });
    }
  }

  const plannedMaterialsCostCents = plannedList.reduce((acc, p) => acc + p.plannedCostCents, 0);

  // Realizado: movimentações de consumo próprias (excluindo estornadas) + materiais utilizados sem movimentação própria (ex.: pendentes)
  const actualOwnMovements = params.consumptionMovements.filter(
    (m) => m.movementType === 'saida_consumo' && !m.isReversed && isOwnStockOwnership(m.ownership)
  );

  const actualUsedKeys = new Set<string>();
  let actualMaterialsCostCents = 0;
  const unplannedMaterialsUsed: ProcedureMaterialCostVariance['unplannedMaterialsUsed'] = [];

  for (const mov of actualOwnMovements) {
    actualMaterialsCostCents += mov.totalCostCentsSnapshot;
    const prod = productMap.get(mov.productId);
    const key = mov.productId;
    actualUsedKeys.add(key);
    if (prod) actualUsedKeys.add(prod.name.trim().toLowerCase());

    const wasPlanned = plannedList.some(
      (pl) => pl.productId === mov.productId || (prod && pl.description.trim().toLowerCase() === prod.name.trim().toLowerCase())
    );
    if (!wasPlanned) {
      unplannedMaterialsUsed.push({
        productName: prod?.name ?? mov.justification,
        quantity: mov.quantity,
        unit: mov.unit,
        costCents: mov.totalCostCentsSnapshot,
      });
    }
  }

  const plannedMaterialsUnused = plannedList
    .filter((pl) => {
      if (pl.productId && actualUsedKeys.has(pl.productId)) return false;
      if (actualUsedKeys.has(pl.description.trim().toLowerCase())) return false;
      return true;
    })
    .map((pl) => ({
      description: pl.description,
      plannedQty: pl.plannedQty,
      unit: pl.unit,
      plannedCostCents: pl.plannedCostCents,
    }));

  const differenceCents = actualMaterialsCostCents - plannedMaterialsCostCents;
  const differencePercent =
    plannedMaterialsCostCents > 0
      ? Math.round((differenceCents / plannedMaterialsCostCents) * 10000) / 100
      : null;

  return {
    plannedMaterialsCostCents,
    actualMaterialsCostCents,
    differenceCents,
    differencePercent,
    unplannedMaterialsUsed,
    plannedMaterialsUnused,
  };
}

// ----------------------------------------------------------------------------
// DASHBOARD KPIs & ALERTAS DE REPOSIÇÃO (012-H)
// ----------------------------------------------------------------------------

export interface UnitGroupedQuantity {
  unit: string;
  unitShortLabel: string;
  totalAvailableQty: number;
  totalReservedQty: number;
}

export interface ReplenishmentAlert {
  productId: EntityId;
  productName: string;
  internalCode: string;
  locationId?: EntityId;
  locationName: string;
  unit: string;
  availableQty: number;
  minStockQty: number;
  shortfallQty: number;
  onOrderQty: number;
}

export interface InventoryDashboardKpis {
  activeProductsCount: number;
  /** Quantidades agrupadas por unidade (NUNCA soma unidades incompatíveis em um único número). */
  availableByUnit: UnitGroupedQuantity[];
  outOfStockProductsCount: number;
  belowMinProductsCount: number;
  aboveMaxProductsCount: number;
  nearExpirationLotsCount: number;
  expiredLotsCount: number;
  quarantinedOrBlockedLotsCount: number;
  /** Valor gerencial exclusivamente do estoque PRÓPRIO (exclui consignados/hospital/terceiros). */
  ownStockManagerialValueCents: MoneyCents;
  /** Quantidade de itens de estoque pertencentes a terceiros (separada e sem somar ao ativo próprio). */
  thirdPartyBucketsCount: number;
  activeReservationsCount: number;
  pendingPurchaseOrdersCount: number;
  lossesCount: number;
  lossesTotalCostCents: MoneyCents;
  replenishmentAlerts: ReplenishmentAlert[];
}

export function computeInventoryDashboardKpis(params: {
  organizationId: EntityId;
  products: InventoryProduct[];
  locations: InventoryLocation[];
  lots: InventoryLot[];
  movements: InventoryMovement[];
  reservations: InventoryReservation[];
  purchaseOrders: PurchaseOrder[];
  settings?: InventoryModuleSettings;
  referenceIsoDate: string;
}): InventoryDashboardKpis {
  const orgProducts = params.products.filter((p) => p.organizationId === params.organizationId);
  const activeProducts = orgProducts.filter((p) => p.active);
  const locationMap = new Map(params.locations.map((l) => [l.id, l]));

  const buckets = buildStockBalanceBuckets({
    movements: params.movements,
    reservations: params.reservations,
    organizationId: params.organizationId,
  });

  // Quantidades disponíveis agrupadas por unidade de consumo
  const unitMap = new Map<string, UnitGroupedQuantity>();
  const productMap = new Map(orgProducts.map((p) => [p.id, p]));

  let thirdPartyBucketsCount = 0;

  for (const b of buckets) {
    if (!isOwnStockOwnership(b.ownership)) {
      thirdPartyBucketsCount += 1;
    }
    const prod = productMap.get(b.productId);
    if (!prod) continue;
    const key = prod.consumptionUnit;
    const prev = unitMap.get(key);
    if (prev) {
      prev.totalAvailableQty = roundQty4(prev.totalAvailableQty + b.availableQty);
      prev.totalReservedQty = roundQty4(prev.totalReservedQty + b.reservedQty);
    } else {
      unitMap.set(key, {
        unit: key,
        unitShortLabel: getInventoryUnitShortLabel(key, params.settings),
        totalAvailableQty: b.availableQty,
        totalReservedQty: b.reservedQty,
      });
    }
  }

  // Valor gerencial do estoque próprio (usando custo médio ponderado para fungíveis ou custo específico do lote)
  let ownStockManagerialValueCents = 0;
  let outOfStockProductsCount = 0;
  let belowMinProductsCount = 0;
  let aboveMaxProductsCount = 0;
  const replenishmentAlerts: ReplenishmentAlert[] = [];

  for (const prod of activeProducts) {
    const ownBuckets = buckets.filter(
      (b) => b.productId === prod.id && isOwnStockOwnership(b.ownership)
    );
    const totalPhysical = roundQty4(ownBuckets.reduce((acc, b) => acc + b.physicalQty, 0));
    const totalAvailable = roundQty4(ownBuckets.reduce((acc, b) => acc + b.availableQty, 0));

    if (totalPhysical <= 0) {
      outOfStockProductsCount += 1;
    }
    if (prod.minStockQty > 0 && totalAvailable < prod.minStockQty) {
      belowMinProductsCount += 1;
      const onOrderQty = params.purchaseOrders
        .filter(
          (po) =>
            po.organizationId === params.organizationId &&
            (po.status === 'confirmado' ||
              po.status === 'aguardando_entrega' ||
              po.status === 'parcialmente_recebido')
        )
        .reduce(
          (acc, po) =>
            acc +
            po.items
              .filter((it) => it.productId === prod.id)
              .reduce((s, it) => s + Math.max(0, it.orderedConsumptionQty - it.receivedConsumptionQty), 0),
          0
        );
      replenishmentAlerts.push({
        productId: prod.id,
        productName: prod.name,
        internalCode: prod.internalCode,
        locationName: 'Geral da organização',
        unit: prod.consumptionUnit,
        availableQty: totalAvailable,
        minStockQty: prod.minStockQty,
        shortfallQty: roundQty4(prod.minStockQty - totalAvailable),
        onOrderQty: roundQty4(onOrderQty),
      });
    }

    // Estoque mínimo configurado por local específico
    for (const threshold of prod.locationThresholds) {
      if (threshold.minStockQty <= 0) continue;
      const locAvail = roundQty4(
        ownBuckets
          .filter((b) => b.locationId === threshold.locationId)
          .reduce((acc, b) => acc + b.availableQty, 0)
      );
      if (locAvail < threshold.minStockQty) {
        replenishmentAlerts.push({
          productId: prod.id,
          productName: prod.name,
          internalCode: prod.internalCode,
          locationId: threshold.locationId,
          locationName: locationMap.get(threshold.locationId)?.name ?? 'Local',
          unit: prod.consumptionUnit,
          availableQty: locAvail,
          minStockQty: threshold.minStockQty,
          shortfallQty: roundQty4(threshold.minStockQty - locAvail),
          onOrderQty: 0,
        });
      }
    }

    if (prod.maxStockQty && prod.maxStockQty > 0 && totalPhysical > prod.maxStockQty) {
      aboveMaxProductsCount += 1;
    }

    if (totalPhysical > 0) {
      if (prod.costingMethod === 'custo_especifico') {
        const lotMap = new Map(params.lots.map((l) => [l.id, l]));
        for (const b of ownBuckets) {
          const lotCost = b.lotId
            ? lotMap.get(b.lotId)?.unitAcquisitionCostCents ?? prod.referenceCostCents
            : prod.referenceCostCents;
          ownStockManagerialValueCents += computeConsumptionCostCents(b.physicalQty, lotCost);
        }
      } else {
        const avgState = deriveMovingWeightedAverageState({
          movements: params.movements,
          organizationId: params.organizationId,
          productId: prod.id,
        });
        ownStockManagerialValueCents += avgState.ownTotalValueCents;
      }
    }
  }

  // Lotes e validades
  let nearExpirationLotsCount = 0;
  let expiredLotsCount = 0;
  let quarantinedOrBlockedLotsCount = 0;

  for (const lot of params.lots) {
    if (lot.organizationId !== params.organizationId) continue;
    const lotBalance = derivePhysicalBalanceQty(params.movements, {
      organizationId: params.organizationId,
      lotId: lot.id,
    });
    if (lotBalance <= 0 && lot.status === 'esgotado') continue;

    if (
      lot.status === 'quarentena' ||
      lot.status === 'interditado' ||
      lot.status === 'em_recolhimento'
    ) {
      quarantinedOrBlockedLotsCount += 1;
    }

    if (lotBalance > 0) {
      const exp = classifyLotExpiration(
        lot,
        params.referenceIsoDate,
        params.settings?.expiryAlertDays
      );
      if (exp.category === 'vencido') expiredLotsCount += 1;
      else if (exp.category === 'critico' || exp.category === 'alerta' || exp.category === 'aviso') {
        nearExpirationLotsCount += 1;
      }
    }
  }

  const activeReservationsCount = params.reservations.filter(
    (r) => r.organizationId === params.organizationId && r.status === 'ativa'
  ).length;

  const pendingPurchaseOrdersCount = params.purchaseOrders.filter(
    (po) =>
      po.organizationId === params.organizationId &&
      (po.status === 'confirmado' ||
        po.status === 'aguardando_entrega' ||
        po.status === 'parcialmente_recebido')
  ).length;

  const lossMovements = params.movements.filter(
    (m) =>
      m.organizationId === params.organizationId &&
      !m.isReversed &&
      (m.movementType === 'saida_perda' || m.movementType === 'saida_vencimento')
  );
  const lossesTotalCostCents = lossMovements.reduce((acc, m) => acc + m.totalCostCentsSnapshot, 0);

  return {
    activeProductsCount: activeProducts.length,
    availableByUnit: Array.from(unitMap.values()),
    outOfStockProductsCount,
    belowMinProductsCount,
    aboveMaxProductsCount,
    nearExpirationLotsCount,
    expiredLotsCount,
    quarantinedOrBlockedLotsCount,
    ownStockManagerialValueCents,
    thirdPartyBucketsCount,
    activeReservationsCount,
    pendingPurchaseOrdersCount,
    lossesCount: lossMovements.length,
    lossesTotalCostCents,
    replenishmentAlerts,
  };
}

// ----------------------------------------------------------------------------
// ANÁLISE DE CONSUMO MENSAL (012-H — SEM IA, COM HIPÓTESES EXPLÍCITAS)
// ----------------------------------------------------------------------------

export interface MonthlyConsumptionRow {
  monthKey: string; // YYYY-MM
  movementCount: number;
  totalCostCents: MoneyCents;
}

export interface ProductConsumptionAnalysisRow {
  productId: EntityId;
  productName: string;
  internalCode: string;
  unit: string;
  totalConsumedQty: number;
  averageMonthlyConsumptionQty: number;
  currentAvailableOwnQty: number;
  estimatedCoverageMonths: number | null;
  replenishmentEntriesCount: number;
  totalConsumedCostCents: MoneyCents;
}

export interface ConsumptionAnalysisResult {
  monthsAnalyzed: number;
  startDate: string;
  endDate: string;
  hypothesesNote: string;
  monthlySeries: MonthlyConsumptionRow[];
  byProduct: ProductConsumptionAnalysisRow[];
  topByQuantity: ProductConsumptionAnalysisRow[];
  topByEconomicValue: ProductConsumptionAnalysisRow[];
}

export function computeMonthlyConsumptionAnalysis(params: {
  organizationId: EntityId;
  products: InventoryProduct[];
  movements: InventoryMovement[];
  reservations: InventoryReservation[];
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}): ConsumptionAnalysisResult {
  const consumptionMoves = params.movements.filter(
    (m) =>
      m.organizationId === params.organizationId &&
      m.movementType === 'saida_consumo' &&
      !m.isReversed &&
      m.movementDate >= params.startDate &&
      m.movementDate <= params.endDate
  );

  const monthMap = new Map<string, MonthlyConsumptionRow>();
  for (const m of consumptionMoves) {
    const mk = m.movementDate.slice(0, 7);
    const prev = monthMap.get(mk);
    if (prev) {
      prev.movementCount += 1;
      prev.totalCostCents += m.totalCostCentsSnapshot;
    } else {
      monthMap.set(mk, {
        monthKey: mk,
        movementCount: 1,
        totalCostCents: m.totalCostCentsSnapshot,
      });
    }
  }

  const [sy, sm] = params.startDate.split('-').map(Number);
  const [ey, em] = params.endDate.split('-').map(Number);
  const monthsAnalyzed = Math.max(1, (ey - sy) * 12 + (em - sm) + 1);

  const byProduct: ProductConsumptionAnalysisRow[] = [];
  for (const prod of params.products.filter((p) => p.organizationId === params.organizationId)) {
    const prodMoves = consumptionMoves.filter((m) => m.productId === prod.id);
    if (prodMoves.length === 0) continue;

    const totalConsumedQty = roundQty4(prodMoves.reduce((acc, m) => acc + m.quantity, 0));
    const totalConsumedCostCents = prodMoves.reduce((acc, m) => acc + m.totalCostCentsSnapshot, 0);
    const averageMonthlyConsumptionQty = roundQty4(totalConsumedQty / monthsAnalyzed);

    const physicalOwn = derivePhysicalBalanceQty(params.movements, {
      organizationId: params.organizationId,
      productId: prod.id,
      ownOnly: true,
    });
    const reservedOwn = deriveReservedQty(params.reservations, {
      organizationId: params.organizationId,
      productId: prod.id,
      ownOnly: true,
    });
    const currentAvailableOwnQty = roundQty4(Math.max(0, physicalOwn - reservedOwn));

    const estimatedCoverageMonths =
      averageMonthlyConsumptionQty > 0
        ? Math.round((currentAvailableOwnQty / averageMonthlyConsumptionQty) * 10) / 10
        : null;

    const replenishmentEntriesCount = params.movements.filter(
      (m) =>
        m.organizationId === params.organizationId &&
        m.productId === prod.id &&
        m.movementType === 'entrada_compra' &&
        !m.isReversed &&
        m.movementDate >= params.startDate &&
        m.movementDate <= params.endDate
    ).length;

    byProduct.push({
      productId: prod.id,
      productName: prod.name,
      internalCode: prod.internalCode,
      unit: prod.consumptionUnit,
      totalConsumedQty,
      averageMonthlyConsumptionQty,
      currentAvailableOwnQty,
      estimatedCoverageMonths,
      replenishmentEntriesCount,
      totalConsumedCostCents,
    });
  }

  const topByQuantity = [...byProduct]
    .sort((a, b) => b.totalConsumedQty - a.totalConsumedQty)
    .slice(0, 8);
  const topByEconomicValue = [...byProduct]
    .sort((a, b) => b.totalConsumedCostCents - a.totalConsumedCostCents)
    .slice(0, 8);

  return {
    monthsAnalyzed,
    startDate: params.startDate,
    endDate: params.endDate,
    hypothesesNote: `Análise descritiva baseada em ${monthsAnalyzed} mês(es) calendário (${params.startDate} a ${params.endDate}), considerando apenas saídas de consumo não estornadas. Cobertura estimada = saldo próprio disponível / consumo médio mensal do período. Estimativas não constituem previsão garantida de demanda.`,
    monthlySeries: Array.from(monthMap.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey)),
    byProduct,
    topByQuantity,
    topByEconomicValue,
  };
}

// ----------------------------------------------------------------------------
// GERADOR UNIFICADO DOS 15 RELATÓRIOS FILTRÁVEIS + EXPORTAÇÃO CSV (012-H)
// ----------------------------------------------------------------------------

export type InventoryReportId =
  | 'saldo_produto'
  | 'saldo_local'
  | 'movimentacoes'
  | 'lotes_validades'
  | 'consumo_procedimento'
  | 'consumo_profissional'
  | 'consumo_periodo'
  | 'compras_fornecedor'
  | 'historico_precos'
  | 'perdas'
  | 'ajustes_inventario'
  | 'materiais_implantaveis'
  | 'rastreabilidade_lote'
  | 'valor_gerencial'
  | 'abaixo_minimo';

export interface InventoryReportFilters {
  startDate?: string;
  endDate?: string;
  category?: string;
  productId?: EntityId;
  supplierId?: EntityId;
  locationId?: EntityId;
}

export interface InventoryReportTable {
  id: InventoryReportId;
  title: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export function buildInventoryReport(params: {
  reportId: InventoryReportId;
  organizationId: EntityId;
  filters: InventoryReportFilters;
  products: InventoryProduct[];
  variants: InventoryProductVariant[];
  locations: InventoryLocation[];
  lots: InventoryLot[];
  movements: InventoryMovement[];
  reservations: InventoryReservation[];
  suppliers: Supplier[];
  supplierLinks: ProductSupplierLink[];
  purchaseOrders: PurchaseOrder[];
  purchaseReceipts: PurchaseReceipt[];
  professionals: Professional[];
  surgicalCases: SurgicalCase[];
  surgicalMaterials: SurgicalMaterialItem[];
  settings?: InventoryModuleSettings;
  referenceIsoDate: string;
  formatCents: (cents: number) => string;
}): InventoryReportTable {
  const { filters, organizationId, formatCents } = params;
  const productMap = new Map(params.products.map((p) => [p.id, p]));
  const locationMap = new Map(params.locations.map((l) => [l.id, l]));
  const lotMap = new Map(params.lots.map((l) => [l.id, l]));
  const supplierMap = new Map(params.suppliers.map((s) => [s.id, s]));
  const profMap = new Map(params.professionals.map((p) => [p.id, p]));

  const matchProductFilter = (productId: EntityId): boolean => {
    if (filters.productId && productId !== filters.productId) return false;
    if (filters.category) {
      const p = productMap.get(productId);
      if (!p || p.category !== filters.category) return false;
    }
    return true;
  };

  const matchDateFilter = (isoDate?: string): boolean => {
    if (!isoDate) return true;
    if (filters.startDate && isoDate < filters.startDate) return false;
    if (filters.endDate && isoDate > filters.endDate) return false;
    return true;
  };

  const buckets = buildStockBalanceBuckets({
    movements: params.movements,
    reservations: params.reservations,
    organizationId,
  });

  switch (params.reportId) {
    case 'saldo_produto': {
      const rows = params.products
        .filter((p) => p.organizationId === organizationId && matchProductFilter(p.id))
        .map((p) => {
          const pBuckets = buckets.filter(
            (b) => b.productId === p.id && (!filters.locationId || b.locationId === filters.locationId)
          );
          const ownPhys = roundQty4(
            pBuckets.filter((b) => isOwnStockOwnership(b.ownership)).reduce((a, b) => a + b.physicalQty, 0)
          );
          const ownRes = roundQty4(
            pBuckets.filter((b) => isOwnStockOwnership(b.ownership)).reduce((a, b) => a + b.reservedQty, 0)
          );
          const ownAvail = roundQty4(Math.max(0, ownPhys - ownRes));
          const thirdPhys = roundQty4(
            pBuckets.filter((b) => !isOwnStockOwnership(b.ownership)).reduce((a, b) => a + b.physicalQty, 0)
          );
          return [
            p.internalCode,
            p.name,
            getInventoryCategoryLabel(p.category, params.settings),
            p.consumptionUnit,
            ownPhys,
            ownRes,
            ownAvail,
            thirdPhys,
            p.minStockQty,
            p.active ? 'Ativo' : 'Inativo',
          ];
        });
      return {
        id: 'saldo_produto',
        title: 'Saldo por produto',
        headers: [
          'Código',
          'Produto',
          'Categoria',
          'Unidade',
          'Físico próprio',
          'Reservado próprio',
          'Disponível próprio',
          'Terceiros/Consignado',
          'Mínimo',
          'Situação',
        ],
        rows,
      };
    }

    case 'saldo_local': {
      const rows = buckets
        .filter(
          (b) =>
            matchProductFilter(b.productId) &&
            (!filters.locationId || b.locationId === filters.locationId)
        )
        .map((b) => {
          const p = productMap.get(b.productId);
          const l = locationMap.get(b.locationId);
          const lot = b.lotId ? lotMap.get(b.lotId) : undefined;
          return [
            l?.name ?? 'Local',
            p?.internalCode ?? '',
            p?.name ?? 'Produto',
            lot?.lotNumber ?? 'Sem lote',
            b.ownership,
            b.physicalQty,
            b.reservedQty,
            b.availableQty,
            p?.consumptionUnit ?? '',
          ];
        });
      return {
        id: 'saldo_local',
        title: 'Saldo por local',
        headers: [
          'Local',
          'Código',
          'Produto',
          'Lote',
          'Propriedade',
          'Físico',
          'Reservado',
          'Disponível',
          'Unidade',
        ],
        rows,
      };
    }

    case 'movimentacoes': {
      const rows = params.movements
        .filter(
          (m) =>
            m.organizationId === organizationId &&
            matchProductFilter(m.productId) &&
            matchDateFilter(m.movementDate) &&
            (!filters.locationId || m.locationId === filters.locationId)
        )
        .map((m) => {
          const p = productMap.get(m.productId);
          const l = locationMap.get(m.locationId);
          const lot = m.lotId ? lotMap.get(m.lotId) : undefined;
          return [
            m.movementDate,
            m.movementType,
            p?.name ?? 'Produto',
            lot?.lotNumber ?? '-',
            l?.name ?? 'Local',
            m.ownership,
            m.signedDeltaQty,
            m.unit,
            formatCents(m.totalCostCentsSnapshot),
            m.responsibleNameSnapshot,
            m.justification,
          ];
        });
      return {
        id: 'movimentacoes',
        title: 'Movimentações de estoque',
        headers: [
          'Data',
          'Tipo',
          'Produto',
          'Lote',
          'Local',
          'Propriedade',
          'Variação',
          'Unidade',
          'Custo associado',
          'Responsável',
          'Justificativa',
        ],
        rows,
      };
    }

    case 'lotes_validades': {
      const rows = params.lots
        .filter(
          (l) =>
            l.organizationId === organizationId &&
            matchProductFilter(l.productId) &&
            (!filters.supplierId || l.supplierId === filters.supplierId) &&
            (!filters.locationId || l.initialLocationId === filters.locationId)
        )
        .map((l) => {
          const p = productMap.get(l.productId);
          const bal = derivePhysicalBalanceQty(params.movements, {
            organizationId,
            lotId: l.id,
          });
          const exp = classifyLotExpiration(
            l,
            params.referenceIsoDate,
            params.settings?.expiryAlertDays
          );
          return [
            p?.name ?? 'Produto',
            l.lotNumber,
            l.manufacturer ?? '-',
            l.expirationNotApplicable ? 'Não aplicável' : l.expirationDate ?? 'Não informada',
            exp.label,
            l.status,
            bal,
            p?.consumptionUnit ?? '',
            formatCents(l.unitAcquisitionCostCents),
          ];
        });
      return {
        id: 'lotes_validades',
        title: 'Lotes e validades',
        headers: [
          'Produto',
          'Lote',
          'Fabricante',
          'Validade',
          'Classificação',
          'Situação',
          'Saldo atual',
          'Unidade',
          'Custo unit. aquisição',
        ],
        rows,
      };
    }

    case 'consumo_procedimento': {
      const rows = params.movements
        .filter(
          (m) =>
            m.organizationId === organizationId &&
            m.movementType === 'saida_consumo' &&
            !m.isReversed &&
            matchProductFilter(m.productId) &&
            matchDateFilter(m.movementDate) &&
            (!filters.locationId || m.locationId === filters.locationId)
        )
        .map((m) => {
          const p = productMap.get(m.productId);
          const sc = m.surgicalCaseId
            ? params.surgicalCases.find((c) => c.id === m.surgicalCaseId)
            : undefined;
          return [
            m.movementDate,
            sc ? `${sc.code} — ${sc.primaryProcedureNameSnapshot}` : m.procedureId ?? 'Atendimento clínico',
            p?.name ?? 'Produto',
            m.quantity,
            m.unit,
            formatCents(m.unitCostCentsSnapshot),
            formatCents(m.totalCostCentsSnapshot),
            m.ownership,
          ];
        });
      return {
        id: 'consumo_procedimento',
        title: 'Consumo por procedimento',
        headers: [
          'Data',
          'Procedimento / Caso cirúrgico',
          'Produto',
          'Quantidade',
          'Unidade',
          'Custo unitário',
          'Custo total',
          'Propriedade',
        ],
        rows,
      };
    }

    case 'consumo_profissional': {
      const grouped = new Map<string, { name: string; count: number; costCents: number }>();
      for (const m of params.movements) {
        if (
          m.organizationId !== organizationId ||
          m.movementType !== 'saida_consumo' ||
          m.isReversed ||
          !matchProductFilter(m.productId) ||
          !matchDateFilter(m.movementDate)
        ) {
          continue;
        }
        const key = m.responsibleProfessionalId ?? m.responsibleNameSnapshot;
        const name =
          (m.responsibleProfessionalId ? profMap.get(m.responsibleProfessionalId)?.name : undefined) ??
          m.responsibleNameSnapshot;
        const prev = grouped.get(key);
        if (prev) {
          prev.count += 1;
          prev.costCents += m.totalCostCentsSnapshot;
        } else {
          grouped.set(key, { name, count: 1, costCents: m.totalCostCentsSnapshot });
        }
      }
      return {
        id: 'consumo_profissional',
        title: 'Consumo por profissional',
        headers: ['Profissional', 'Registros de consumo', 'Custo total registrado'],
        rows: Array.from(grouped.values()).map((g) => [g.name, g.count, formatCents(g.costCents)]),
      };
    }

    case 'consumo_periodo': {
      const analysis = computeMonthlyConsumptionAnalysis({
        organizationId,
        products: params.products,
        movements: params.movements,
        reservations: params.reservations,
        startDate: filters.startDate ?? '2025-01-01',
        endDate: filters.endDate ?? params.referenceIsoDate,
      });
      return {
        id: 'consumo_periodo',
        title: 'Consumo por período (mensal)',
        headers: ['Mês (YYYY-MM)', 'Registros de consumo', 'Custo econômico total'],
        rows: analysis.monthlySeries.map((r) => [
          r.monthKey,
          r.movementCount,
          formatCents(r.totalCostCents),
        ]),
      };
    }

    case 'compras_fornecedor': {
      const rows = params.purchaseOrders
        .filter(
          (po) =>
            po.organizationId === organizationId &&
            (!filters.supplierId || po.supplierId === filters.supplierId) &&
            (!filters.locationId || po.destinationLocationId === filters.locationId) &&
            matchDateFilter(po.createdAt.slice(0, 10))
        )
        .map((po) => {
          const sup = supplierMap.get(po.supplierId);
          return [
            po.code,
            sup?.tradeName ?? sup?.name ?? 'Fornecedor',
            po.createdAt.slice(0, 10),
            po.status,
            po.items.length,
            formatCents(po.totalOrderCents),
            po.linkedPayableIds.length > 0 ? 'Gerada' : 'Não gerada',
          ];
        });
      return {
        id: 'compras_fornecedor',
        title: 'Compras por fornecedor',
        headers: [
          'Pedido',
          'Fornecedor',
          'Data',
          'Situação',
          'Qtd. itens',
          'Valor total',
          'Conta a pagar',
        ],
        rows,
      };
    }

    case 'historico_precos': {
      const rows: Array<Array<string | number>> = [];
      for (const link of params.supplierLinks) {
        if (link.organizationId !== organizationId) continue;
        if (!matchProductFilter(link.productId)) continue;
        if (filters.supplierId && link.supplierId !== filters.supplierId) continue;
        const p = productMap.get(link.productId);
        const s = supplierMap.get(link.supplierId);
        for (const h of link.priceHistory) {
          if (!matchDateFilter(h.recordedAt.slice(0, 10))) continue;
          rows.push([
            h.recordedAt.slice(0, 10),
            p?.name ?? 'Produto',
            s?.tradeName ?? s?.name ?? 'Fornecedor',
            h.commercialUnit,
            formatCents(h.priceCents),
            h.paymentTerms ?? '-',
            h.leadTimeDays ?? '-',
          ]);
        }
      }
      return {
        id: 'historico_precos',
        title: 'Histórico de preços por fornecedor',
        headers: [
          'Data',
          'Produto',
          'Fornecedor',
          'Unidade comercial',
          'Preço informado',
          'Condições',
          'Prazo (dias)',
        ],
        rows,
      };
    }

    case 'perdas': {
      const rows = params.movements
        .filter(
          (m) =>
            m.organizationId === organizationId &&
            !m.isReversed &&
            (m.movementType === 'saida_perda' || m.movementType === 'saida_vencimento') &&
            matchProductFilter(m.productId) &&
            matchDateFilter(m.movementDate) &&
            (!filters.locationId || m.locationId === filters.locationId)
        )
        .map((m) => {
          const p = productMap.get(m.productId);
          const lot = m.lotId ? lotMap.get(m.lotId) : undefined;
          return [
            m.movementDate,
            p?.name ?? 'Produto',
            lot?.lotNumber ?? '-',
            m.lossReason ?? m.movementType,
            m.quantity,
            m.unit,
            formatCents(m.totalCostCentsSnapshot),
            m.responsibleNameSnapshot,
            m.justification,
          ];
        });
      return {
        id: 'perdas',
        title: 'Perdas e descartes registrados',
        headers: [
          'Data',
          'Produto',
          'Lote',
          'Motivo',
          'Quantidade',
          'Unidade',
          'Custo associado',
          'Responsável',
          'Justificativa',
        ],
        rows,
      };
    }

    case 'ajustes_inventario': {
      const rows = params.movements
        .filter(
          (m) =>
            m.organizationId === organizationId &&
            (m.movementType === 'ajuste_positivo' || m.movementType === 'ajuste_negativo') &&
            matchProductFilter(m.productId) &&
            matchDateFilter(m.movementDate) &&
            (!filters.locationId || m.locationId === filters.locationId)
        )
        .map((m) => {
          const p = productMap.get(m.productId);
          const l = locationMap.get(m.locationId);
          return [
            m.movementDate,
            m.movementType === 'ajuste_positivo' ? 'Ajuste positivo' : 'Ajuste negativo',
            p?.name ?? 'Produto',
            l?.name ?? 'Local',
            m.signedDeltaQty,
            m.unit,
            formatCents(m.totalCostCentsSnapshot),
            m.justification,
          ];
        });
      return {
        id: 'ajustes_inventario',
        title: 'Ajustes de inventário',
        headers: [
          'Data',
          'Tipo',
          'Produto',
          'Local',
          'Diferença',
          'Unidade',
          'Custo estimado',
          'Justificativa',
        ],
        rows,
      };
    }

    case 'materiais_implantaveis': {
      const rows = params.surgicalMaterials
        .filter(
          (sm) =>
            sm.organizationId === organizationId &&
            (!filters.productId || sm.inventoryProductId === filters.productId) &&
            matchDateFilter(sm.usageDate)
        )
        .map((sm) => {
          const sc = params.surgicalCases.find((c) => c.id === sm.surgicalCaseId);
          return [
            sm.usageDate ?? sc?.plannedDate ?? '-',
            sc?.code ?? '-',
            sm.productName,
            sm.manufacturer ?? '-',
            sm.lotNumber ?? '-',
            sm.serialNumber ?? '-',
            sm.anatomicalRegion ?? '-',
            sm.quantity,
            sm.unit,
            sm.isExternalThirdPartyMaterial ? 'Terceiros (externo)' : 'Estoque / Clínica',
          ];
        });
      return {
        id: 'materiais_implantaveis',
        title: 'Materiais implantáveis e cirúrgicos',
        headers: [
          'Data',
          'Caso cirúrgico',
          'Material',
          'Fabricante',
          'Lote',
          'Série',
          'Região anatômica',
          'Qtd.',
          'Unidade',
          'Origem',
        ],
        rows,
      };
    }

    case 'rastreabilidade_lote': {
      const rows = params.surgicalMaterials
        .filter(
          (sm) =>
            sm.organizationId === organizationId &&
            Boolean(sm.lotNumber) &&
            (!filters.productId || sm.inventoryProductId === filters.productId)
        )
        .map((sm) => {
          const sc = params.surgicalCases.find((c) => c.id === sm.surgicalCaseId);
          return [
            sm.lotNumber ?? '-',
            sm.serialNumber ?? '-',
            sm.productName,
            sc?.code ?? '-',
            sm.patientId,
            sm.usageDate ?? '-',
            sm.usageStage,
            sm.inventoryPendingReconciliation ? 'Pendente conciliação' : 'Regular',
          ];
        });
      return {
        id: 'rastreabilidade_lote',
        title: 'Rastreabilidade por lote',
        headers: [
          'Lote',
          'Série',
          'Produto',
          'Caso cirúrgico',
          'ID Paciente',
          'Data uso',
          'Etapa',
          'Conciliação',
        ],
        rows,
      };
    }

    case 'valor_gerencial': {
      const rows = params.products
        .filter((p) => p.organizationId === organizationId && matchProductFilter(p.id))
        .map((p) => {
          const ownPhys = derivePhysicalBalanceQty(params.movements, {
            organizationId,
            productId: p.id,
            locationId: filters.locationId,
            ownOnly: true,
          });
          const avg = deriveMovingWeightedAverageState({
            movements: params.movements,
            organizationId,
            productId: p.id,
          });
          const unitCost = avg.averageUnitCostCents || p.referenceCostCents;
          const valCents = computeConsumptionCostCents(ownPhys, unitCost);
          return [
            p.internalCode,
            p.name,
            p.costingMethod === 'custo_especifico' ? 'Custo específico' : 'Custo médio ponderado',
            ownPhys,
            p.consumptionUnit,
            formatCents(unitCost),
            formatCents(valCents),
          ];
        });
      return {
        id: 'valor_gerencial',
        title: 'Valor gerencial do estoque próprio (exclui terceiros)',
        headers: [
          'Código',
          'Produto',
          'Metodologia',
          'Saldo próprio',
          'Unidade',
          'Custo unitário',
          'Valor gerencial',
        ],
        rows,
      };
    }

    case 'abaixo_minimo': {
      const kpis = computeInventoryDashboardKpis({
        organizationId,
        products: params.products,
        locations: params.locations,
        lots: params.lots,
        movements: params.movements,
        reservations: params.reservations,
        purchaseOrders: params.purchaseOrders,
        settings: params.settings,
        referenceIsoDate: params.referenceIsoDate,
      });
      const rows = kpis.replenishmentAlerts
        .filter(
          (a) =>
            matchProductFilter(a.productId) &&
            (!filters.locationId || !a.locationId || a.locationId === filters.locationId)
        )
        .map((a) => [
          a.internalCode,
          a.productName,
          a.locationName,
          a.availableQty,
          a.minStockQty,
          a.shortfallQty,
          a.onOrderQty,
          a.unit,
        ]);
      return {
        id: 'abaixo_minimo',
        title: 'Produtos abaixo do estoque mínimo',
        headers: [
          'Código',
          'Produto',
          'Escopo/Local',
          'Disponível',
          'Mínimo',
          'Déficit',
          'Em pedido',
          'Unidade',
        ],
        rows,
      };
    }
  }
}
