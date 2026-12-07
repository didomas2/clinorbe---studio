import type {
  InventoryMovement,
  InventoryMovementType,
  InventoryReservation,
  MaterialOwnershipType,
  PurchaseOrder,
} from '@/src/types/inventory';
import type { EntityId, MoneyCents } from '@/src/types/models';
import {
  computeConsumptionCostCents,
  computeMovingWeightedAverageUnitCostCents,
  roundQty4,
} from './quantityAndCostRules';

/**
 * Materiais pertencentes a terceiros (consignados, fornecidos pelo hospital ou terceiros)
 * NÃO são contabilizados como ativo próprio nem geram custo próprio automaticamente.
 */
export function isOwnStockOwnership(ownership: MaterialOwnershipType): boolean {
  return ownership === 'proprio_profissional' || ownership === 'clinica';
}

/**
 * Sinal algébrico padrão por tipo de movimentação.
 * Para 'estorno', o sinal é o oposto da movimentação original (passado explicitamente).
 */
export function getStandardMovementSign(movementType: InventoryMovementType): 1 | -1 {
  switch (movementType) {
    case 'entrada_compra':
    case 'entrada_inicial':
    case 'entrada_devolucao':
    case 'transferencia_entrada':
    case 'ajuste_positivo':
      return 1;
    case 'saida_consumo':
    case 'saida_perda':
    case 'saida_vencimento':
    case 'devolucao_fornecedor':
    case 'transferencia_saida':
    case 'ajuste_negativo':
      return -1;
    case 'estorno':
      return 1;
  }
}

export interface StockBalanceFilter {
  organizationId?: EntityId;
  productId?: EntityId;
  variantId?: EntityId | null; // null = exigir sem variante; undefined = qualquer variante
  locationId?: EntityId;
  lotId?: EntityId | null;
  ownership?: MaterialOwnershipType;
  ownOnly?: boolean;
  upToRecordedAt?: string;
}

function matchesFilter(m: InventoryMovement, filter: StockBalanceFilter): boolean {
  if (filter.organizationId && m.organizationId !== filter.organizationId) return false;
  if (filter.productId && m.productId !== filter.productId) return false;
  if (filter.variantId !== undefined) {
    if (filter.variantId === null ? Boolean(m.variantId) : m.variantId !== filter.variantId) {
      return false;
    }
  }
  if (filter.locationId && m.locationId !== filter.locationId) return false;
  if (filter.lotId !== undefined) {
    if (filter.lotId === null ? Boolean(m.lotId) : m.lotId !== filter.lotId) {
      return false;
    }
  }
  if (filter.ownership && m.ownership !== filter.ownership) return false;
  if (filter.ownOnly && !isOwnStockOwnership(m.ownership)) return false;
  if (filter.upToRecordedAt && m.recordedAt > filter.upToRecordedAt) return false;
  return true;
}

/**
 * Deriva o saldo físico exclusivamente a partir das movimentações registradas.
 * Nunca edite saldos diretamente.
 */
export function derivePhysicalBalanceQty(
  movements: InventoryMovement[],
  filter: StockBalanceFilter
): number {
  let total = 0;
  for (const m of movements) {
    if (!matchesFilter(m, filter)) continue;
    total += m.signedDeltaQty;
  }
  return roundQty4(total);
}

/**
 * Calcula a quantidade ativamente reservada (reservas com status === 'ativa').
 */
export function deriveReservedQty(
  reservations: InventoryReservation[],
  filter: Omit<StockBalanceFilter, 'upToRecordedAt'>
): number {
  let total = 0;
  for (const r of reservations) {
    if (r.status !== 'ativa') continue;
    if (filter.organizationId && r.organizationId !== filter.organizationId) continue;
    if (filter.productId && r.productId !== filter.productId) continue;
    if (filter.variantId !== undefined) {
      if (filter.variantId === null ? Boolean(r.variantId) : r.variantId !== filter.variantId) {
        continue;
      }
    }
    if (filter.locationId && r.locationId !== filter.locationId) continue;
    if (filter.lotId !== undefined) {
      if (filter.lotId === null ? Boolean(r.lotId) : r.lotId !== filter.lotId) {
        continue;
      }
    }
    if (filter.ownership && r.ownership !== filter.ownership) continue;
    if (filter.ownOnly && !isOwnStockOwnership(r.ownership)) continue;
    total += r.quantity;
  }
  return roundQty4(total);
}

/**
 * Calcula a quantidade pendente em pedidos de compra confirmados/aguardando/parciais.
 */
export function deriveOnOrderQty(
  purchaseOrders: PurchaseOrder[],
  filter: {
    organizationId?: EntityId;
    productId: EntityId;
    variantId?: EntityId | null;
    locationId?: EntityId;
  }
): number {
  let total = 0;
  for (const po of purchaseOrders) {
    if (
      po.status !== 'confirmado' &&
      po.status !== 'aguardando_entrega' &&
      po.status !== 'parcialmente_recebido'
    ) {
      continue;
    }
    if (filter.organizationId && po.organizationId !== filter.organizationId) continue;
    if (filter.locationId && po.destinationLocationId !== filter.locationId) continue;
    for (const item of po.items) {
      if (item.productId !== filter.productId) continue;
      if (filter.variantId !== undefined) {
        if (
          filter.variantId === null ? Boolean(item.variantId) : item.variantId !== filter.variantId
        ) {
          continue;
        }
      }
      const pending = Math.max(0, roundQty4(item.orderedConsumptionQty - item.receivedConsumptionQty));
      total += pending;
    }
  }
  return roundQty4(total);
}

export interface ProductAvailabilitySummary {
  physicalQty: number;
  reservedQty: number;
  availableQty: number;
  onOrderQty: number;
}

export function deriveAvailabilitySummary(params: {
  movements: InventoryMovement[];
  reservations: InventoryReservation[];
  purchaseOrders: PurchaseOrder[];
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId | null;
  locationId?: EntityId;
  lotId?: EntityId | null;
  ownership?: MaterialOwnershipType;
}): ProductAvailabilitySummary {
  const physicalQty = derivePhysicalBalanceQty(params.movements, {
    organizationId: params.organizationId,
    productId: params.productId,
    variantId: params.variantId,
    locationId: params.locationId,
    lotId: params.lotId,
    ownership: params.ownership,
  });

  const reservedQty = deriveReservedQty(params.reservations, {
    organizationId: params.organizationId,
    productId: params.productId,
    variantId: params.variantId,
    locationId: params.locationId,
    lotId: params.lotId,
    ownership: params.ownership,
  });

  const availableQty = roundQty4(Math.max(0, physicalQty - reservedQty));

  const onOrderQty = deriveOnOrderQty(params.purchaseOrders, {
    organizationId: params.organizationId,
    productId: params.productId,
    variantId: params.variantId,
    locationId: params.locationId,
  });

  return { physicalQty, reservedQty, availableQty, onOrderQty };
}

/**
 * Calcula o custo médio ponderado móvel atual de um produto/variante em estoque próprio
 * reproduzindo cronologicamente as movimentações de estoque próprio (sem transferências).
 */
export function deriveMovingWeightedAverageState(params: {
  movements: InventoryMovement[];
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId | null;
  upToRecordedAt?: string;
}): {
  ownQty: number;
  ownTotalValueCents: MoneyCents;
  averageUnitCostCents: MoneyCents;
} {
  const relevant = params.movements
    .filter((m) => {
      if (m.organizationId !== params.organizationId) return false;
      if (m.productId !== params.productId) return false;
      if (params.variantId !== undefined) {
        if (params.variantId === null ? Boolean(m.variantId) : m.variantId !== params.variantId) {
          return false;
        }
      }
      if (!isOwnStockOwnership(m.ownership)) return false;
      if (params.upToRecordedAt && m.recordedAt > params.upToRecordedAt) return false;
      // Transferências entre locais da mesma organização preservam o saldo e custo global
      if (m.movementType === 'transferencia_saida' || m.movementType === 'transferencia_entrada') {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));

  let qty = 0;
  let totalValueCents = 0;
  let averageUnitCostCents = 0;

  for (const m of relevant) {
    if (m.signedDeltaQty > 0) {
      const incomingCost =
        m.totalCostCentsSnapshot > 0
          ? m.totalCostCentsSnapshot
          : computeConsumptionCostCents(m.signedDeltaQty, m.unitCostCentsSnapshot);
      const next = computeMovingWeightedAverageUnitCostCents({
        currentQty: qty,
        currentTotalValueCents: totalValueCents,
        incomingQty: m.signedDeltaQty,
        incomingTotalCostCents: incomingCost,
      });
      qty = next.newQty;
      totalValueCents = next.newTotalValueCents;
      averageUnitCostCents = next.newAverageUnitCostCents;
    } else if (m.signedDeltaQty < 0) {
      const outQty = Math.abs(m.signedDeltaQty);
      const outCost =
        m.totalCostCentsSnapshot > 0
          ? m.totalCostCentsSnapshot
          : computeConsumptionCostCents(outQty, averageUnitCostCents || m.unitCostCentsSnapshot);
      qty = Math.max(0, roundQty4(qty - outQty));
      totalValueCents = qty <= 0 ? 0 : Math.max(0, totalValueCents - outCost);
      if (qty > 0) {
        averageUnitCostCents = computeMovingWeightedAverageUnitCostCents({
          currentQty: qty,
          currentTotalValueCents: totalValueCents,
          incomingQty: 0,
          incomingTotalCostCents: 0,
        }).newAverageUnitCostCents;
      }
    }
  }

  return {
    ownQty: roundQty4(qty),
    ownTotalValueCents: Math.max(0, Math.round(totalValueCents)),
    averageUnitCostCents: Math.max(0, Math.round(averageUnitCostCents)),
  };
}

/**
 * Valida se há saldo disponível suficiente para saída (ou físico se estiver consumindo uma reserva ativa).
 */
export function validateSufficientStock(params: {
  movements: InventoryMovement[];
  reservations: InventoryReservation[];
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId | null;
  locationId: EntityId;
  lotId?: EntityId | null;
  ownership?: MaterialOwnershipType;
  requestedQty: number;
  consumingReservationId?: EntityId;
}):
  | { ok: true; physicalQty: number; availableQty: number }
  | { ok: false; error: string; physicalQty: number; availableQty: number; requestedQty: number } {
  const requestedQty = roundQty4(params.requestedQty);
  const physicalQty = derivePhysicalBalanceQty(params.movements, {
    organizationId: params.organizationId,
    productId: params.productId,
    variantId: params.variantId,
    locationId: params.locationId,
    lotId: params.lotId,
    ownership: params.ownership,
  });

  // Desconta reservas de outros casos (não a própria reserva que está sendo consumida)
  const otherReservations = params.consumingReservationId
    ? params.reservations.filter((r) => r.id !== params.consumingReservationId)
    : params.reservations;

  const reservedByOthers = deriveReservedQty(otherReservations, {
    organizationId: params.organizationId,
    productId: params.productId,
    variantId: params.variantId,
    locationId: params.locationId,
    lotId: params.lotId,
    ownership: params.ownership,
  });

  const availableQty = roundQty4(Math.max(0, physicalQty - reservedByOthers));

  if (requestedQty > availableQty) {
    return {
      ok: false,
      error: `Saldo disponível insuficiente. Disponível: ${availableQty}; solicitado: ${requestedQty}. Operação bloqueada para impedir estoque negativo.`,
      physicalQty,
      availableQty,
      requestedQty,
    };
  }

  return { ok: true, physicalQty, availableQty };
}

/**
 * Valida se uma movimentação pode receber estorno compensatório sem comprometer
 * a integridade dos saldos nem duplicar estornos.
 */
export function validateMovementReversal(params: {
  target: InventoryMovement;
  allMovements: InventoryMovement[];
  reservations: InventoryReservation[];
}): { ok: true } | { ok: false; error: string } {
  const { target, allMovements, reservations } = params;

  if (target.movementType === 'estorno') {
    return {
      ok: false,
      error: 'Não é permitido estornar uma movimentação que já é um estorno compensatório.',
    };
  }

  const alreadyReversed =
    target.isReversed || allMovements.some((m) => m.reversedMovementId === target.id);
  if (alreadyReversed) {
    return {
      ok: false,
      error: 'Esta movimentação já foi estornada anteriormente. Estornos duplicados são bloqueados.',
    };
  }

  // Se estornar uma entrada (signedDeltaQty > 0), precisamos garantir que a saída compensatória não deixe o saldo negativo.
  if (target.signedDeltaQty > 0) {
    const check = validateSufficientStock({
      movements: allMovements,
      reservations,
      organizationId: target.organizationId,
      productId: target.productId,
      variantId: target.variantId ?? null,
      locationId: target.locationId,
      lotId: target.lotId ?? null,
      ownership: target.ownership,
      requestedQty: target.quantity,
    });
    if (!check.ok) {
      return {
        ok: false,
        error: `Não é possível estornar esta entrada porque parte ou a totalidade do saldo já foi consumida, transferida ou reservada (disponível atual: ${check.availableQty}, necessário para estorno: ${target.quantity}). Concilie primeiro as movimentações ou reservas posteriores.`,
      };
    }
  }

  // Para transferências, verificar também se o destino ainda possui o saldo caso o alvo seja o par de transferência
  if (target.transferGroupId) {
    const pairEntry = allMovements.find(
      (m) =>
        m.transferGroupId === target.transferGroupId &&
        m.movementType === 'transferencia_entrada'
    );
    if (pairEntry) {
      const destCheck = validateSufficientStock({
        movements: allMovements,
        reservations,
        organizationId: pairEntry.organizationId,
        productId: pairEntry.productId,
        variantId: pairEntry.variantId ?? null,
        locationId: pairEntry.locationId,
        lotId: pairEntry.lotId ?? null,
        ownership: pairEntry.ownership,
        requestedQty: pairEntry.quantity,
      });
      if (!destCheck.ok) {
        return {
          ok: false,
          error: `Não é possível estornar esta transferência porque o local de destino já consumiu ou reservou parte do saldo (disponível no destino: ${destCheck.availableQty}, necessário: ${pairEntry.quantity}).`,
        };
      }
    }
  }

  return { ok: true };
}

export interface StockBalanceBucket {
  key: string;
  productId: EntityId;
  variantId?: EntityId;
  locationId: EntityId;
  lotId?: EntityId;
  ownership: MaterialOwnershipType;
  physicalQty: number;
  reservedQty: number;
  availableQty: number;
}

/**
 * Agrupa todos os saldos físicos e disponíveis derivados das movimentações por
 * (produto, variante, local, lote, propriedade).
 */
export function buildStockBalanceBuckets(params: {
  movements: InventoryMovement[];
  reservations: InventoryReservation[];
  organizationId: EntityId;
  includeZero?: boolean;
}): StockBalanceBucket[] {
  const map = new Map<string, StockBalanceBucket>();

  for (const m of params.movements) {
    if (m.organizationId !== params.organizationId) continue;
    const key = [
      m.productId,
      m.variantId ?? '',
      m.locationId,
      m.lotId ?? '',
      m.ownership,
    ].join('|');
    const existing = map.get(key);
    if (existing) {
      existing.physicalQty = roundQty4(existing.physicalQty + m.signedDeltaQty);
    } else {
      map.set(key, {
        key,
        productId: m.productId,
        variantId: m.variantId,
        locationId: m.locationId,
        lotId: m.lotId,
        ownership: m.ownership,
        physicalQty: roundQty4(m.signedDeltaQty),
        reservedQty: 0,
        availableQty: 0,
      });
    }
  }

  for (const bucket of map.values()) {
    bucket.reservedQty = deriveReservedQty(params.reservations, {
      organizationId: params.organizationId,
      productId: bucket.productId,
      variantId: bucket.variantId ?? null,
      locationId: bucket.locationId,
      lotId: bucket.lotId ?? null,
      ownership: bucket.ownership,
    });
    bucket.availableQty = roundQty4(Math.max(0, bucket.physicalQty - bucket.reservedQty));
  }

  const all = Array.from(map.values());
  return params.includeZero ? all : all.filter((b) => b.physicalQty > 0 || b.reservedQty > 0);
}
