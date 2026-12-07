import type {
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseQuote,
  PurchaseReceipt,
} from '@/src/types/inventory';
import type { EntityId, MoneyCents, PayableTitle } from '@/src/types/models';
import {
  computeConsumptionCostCents,
  divRoundHalfUpBigInt,
  isValidPositiveQty,
  QTY_SCALE,
  roundQty4,
  toScaledQtyBigInt,
} from './quantityAndCostRules';

export interface NormalizedQuoteComparisonRow {
  quote: PurchaseQuote;
  totalConsumptionQty: number;
  normalizedUnitConsumptionPriceCents: MoneyCents;
  normalizedLandedUnitCostCents: MoneyCents;
  totalCents: MoneyCents;
}

/**
 * Normaliza cotações de múltiplos fornecedores para a mesma unidade de consumo equivalente.
 * Nunca seleciona automaticamente um vencedor apenas pelo preço — decisão é sempre explícita do usuário.
 */
export function normalizeQuotesForComparison(
  quotes: PurchaseQuote[]
): NormalizedQuoteComparisonRow[] {
  return quotes.map((quote) => {
    const totalConsumptionQty = roundQty4(quote.quantity * quote.conversionToConsumptionFactor);
    const grossProductsCents = computeConsumptionCostCents(quote.quantity, quote.unitPriceCents);
    const netProductsCents = Math.max(0, grossProductsCents - quote.discountCents);
    const landedTotalCents =
      netProductsCents +
      quote.freightCents +
      quote.otherExpensesCents +
      quote.nonRecoverableTaxesCents;

    const scale = BigInt(QTY_SCALE);
    const denom = toScaledQtyBigInt(totalConsumptionQty);

    const normalizedUnitConsumptionPriceCents =
      denom > 0n ? divRoundHalfUpBigInt(BigInt(netProductsCents) * scale, denom) : 0;
    const normalizedLandedUnitCostCents =
      denom > 0n ? divRoundHalfUpBigInt(BigInt(landedTotalCents) * scale, denom) : 0;

    return {
      quote,
      totalConsumptionQty,
      normalizedUnitConsumptionPriceCents,
      normalizedLandedUnitCostCents,
      totalCents: landedTotalCents,
    };
  });
}

export function computeOrderItemPendingConsumptionQty(item: PurchaseOrderItem): number {
  return roundQty4(Math.max(0, item.orderedConsumptionQty - item.receivedConsumptionQty));
}

/**
 * Valida recebimento parcial ou total de um item do pedido.
 * Bloqueia quantidade superior à autorizada sem revisão explícita do pedido.
 */
export function validatePurchaseReceiptItemQty(params: {
  orderItem: PurchaseOrderItem;
  receivedPurchaseQty: number;
}):
  | { ok: true; receivedConsumptionQty: number; pendingAfterQty: number }
  | { ok: false; error: string } {
  const { orderItem, receivedPurchaseQty } = params;
  if (!isValidPositiveQty(receivedPurchaseQty)) {
    return { ok: false, error: 'A quantidade recebida deve ser maior que zero.' };
  }

  const receivedConsumptionQty = roundQty4(
    receivedPurchaseQty * orderItem.conversionToConsumptionFactor
  );
  const pendingBefore = computeOrderItemPendingConsumptionQty(orderItem);

  if (receivedConsumptionQty > pendingBefore) {
    return {
      ok: false,
      error: `Quantidade recebida (${receivedConsumptionQty} un. de consumo) excede o saldo pendente autorizado do pedido (${pendingBefore}). Revise o pedido formalmente antes de receber quantidade superior.`,
    };
  }

  return {
    ok: true,
    receivedConsumptionQty,
    pendingAfterQty: roundQty4(pendingBefore - receivedConsumptionQty),
  };
}

/**
 * Verifica se já existe recebimento registrado com a mesma chave de idempotência.
 */
export function isDuplicateReceiptKey(
  receipts: PurchaseReceipt[],
  organizationId: EntityId,
  purchaseOrderId: EntityId,
  receiptIdempotencyKey: string
): boolean {
  const key = receiptIdempotencyKey.trim();
  if (!key) return false;
  return receipts.some(
    (r) =>
      r.organizationId === organizationId &&
      r.purchaseOrderId === purchaseOrderId &&
      r.receiptIdempotencyKey.trim() === key
  );
}

/**
 * Verifica se um pedido de compra já possui obrigação financeira ativa vinculada
 * (evita duplicidade de Contas a Pagar para a mesma obrigação).
 */
export function hasActivePayableForPurchaseOrder(
  order: PurchaseOrder,
  payableTitles: PayableTitle[]
): boolean {
  if (order.linkedPayableIds.length > 0) {
    const activeLinked = payableTitles.some(
      (p) => order.linkedPayableIds.includes(p.id) && p.status !== 'cancelada'
    );
    if (activeLinked) return true;
  }
  return payableTitles.some(
    (p) => p.purchaseOrderId === order.id && p.status !== 'cancelada'
  );
}

export interface EconomicDoubleCountingCheckResult {
  acquisitionCashOutflowCents: MoneyCents;
  consumedMaterialsEconomicCostCents: MoneyCents;
  economicCostOfProceduresCents: MoneyCents;
  doubleCountingPrevented: boolean;
  methodologyNote: string;
}

/**
 * Garante metodologicamente que a aquisição de estoque (fluxo de caixa / ativo) e o consumo
 * posterior dos mesmos materiais em procedimentos (custo econômico realizado) NÃO sejam
 * somados duas vezes no resultado econômico dos procedimentos.
 */
export function computeSeparatedAcquisitionVsConsumptionSummary(params: {
  inventoryAcquisitionPayablesCents: MoneyCents;
  consumedMaterialsCostCents: MoneyCents;
}): EconomicDoubleCountingCheckResult {
  const acquisitionCashOutflowCents = Math.max(0, Math.round(params.inventoryAcquisitionPayablesCents));
  const consumedMaterialsEconomicCostCents = Math.max(0, Math.round(params.consumedMaterialsCostCents));

  return {
    acquisitionCashOutflowCents,
    consumedMaterialsEconomicCostCents,
    // Custo econômico dos procedimentos considera apenas o consumo efetivo (jamais aquisição + consumo)
    economicCostOfProceduresCents: consumedMaterialsEconomicCostCents,
    doubleCountingPrevented: true,
    methodologyNote:
      'Aquisições de estoque impactam o fluxo de caixa / contas a pagar (ativo em estoque), enquanto o custo econômico de cada procedimento considera exclusivamente o custo dos materiais efetivamente consumidos, evitando dupla contagem.',
  };
}
