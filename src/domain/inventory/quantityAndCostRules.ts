import type {
  CostAllocationCriterion,
  InventoryProduct,
  PurchaseOrderItem,
} from '@/src/types/inventory';
import type { EntityId, MoneyCents } from '@/src/types/models';

/**
 * Estratégia de precisão e arredondamento (documentada em docs/INVENTORY_METHODOLOGY.md):
 * - Valores monetários são sempre armazenados em centavos inteiros (MoneyCents).
 * - Quantidades utilizam precisão fixa controlada de 4 casas decimais (QTY_SCALE = 10_000),
 *   evitando erros de ponto flutuante IEEE-754 em frações (ex.: 0,25 mL, 0,5 g, 1,25 cx),
 *   sem jamais arredondar silenciosamente quantidades consumidas para inteiros.
 * - Divisões de custo médio ponderado e rateios utilizam aritmética escalada (BigInt / half-up)
 *   com redistribuição determinística de centavos residuais para garantir soma exata.
 */
export const QTY_PRECISION_DECIMALS = 4;
export const QTY_SCALE = 10_000;
const QTY_SCALE_BIGINT = BigInt(QTY_SCALE);

export function roundQty4(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * QTY_SCALE) / QTY_SCALE;
}

export function toScaledQtyBigInt(qty: number): bigint {
  return BigInt(Math.round(roundQty4(qty) * QTY_SCALE));
}

export function isValidPositiveQty(qty: number): boolean {
  return Number.isFinite(qty) && roundQty4(qty) > 0;
}

export function isValidNonNegativeQty(qty: number): boolean {
  return Number.isFinite(qty) && roundQty4(qty) >= 0;
}

export function formatQtyPtBr(qty: number): string {
  const normalized = roundQty4(qty);
  return normalized.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: QTY_PRECISION_DECIMALS,
  });
}

/**
 * Divide `numerator / denominator` de inteiros BigInt com arredondamento half-up para number inteiro.
 */
export function divRoundHalfUpBigInt(numerator: bigint, denominator: bigint): number {
  if (denominator === 0n) return 0;
  const isNegative = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const quotient = (absNum + absDen / 2n) / absDen;
  const result = Number(quotient);
  return isNegative ? -result : result;
}

/**
 * Valida fatores de conversão entre unidade de compra -> armazenamento -> consumo.
 */
export function validateConversionFactors(
  purchaseToStorageFactor: number,
  storageToConsumptionFactor: number
): { ok: true; totalFactor: number } | { ok: false; error: string } {
  if (!isValidPositiveQty(purchaseToStorageFactor)) {
    return {
      ok: false,
      error: 'O fator de conversão entre unidade de compra e armazenamento deve ser maior que zero.',
    };
  }
  if (!isValidPositiveQty(storageToConsumptionFactor)) {
    return {
      ok: false,
      error: 'O fator de conversão entre unidade de armazenamento e consumo deve ser maior que zero.',
    };
  }
  const totalFactor = roundQty4(purchaseToStorageFactor * storageToConsumptionFactor);
  if (totalFactor <= 0) {
    return { ok: false, error: 'Fator de conversão composto inválido.' };
  }
  return { ok: true, totalFactor };
}

export function getPurchaseToConsumptionFactor(
  product: Pick<InventoryProduct, 'purchaseToStorageFactor' | 'storageToConsumptionFactor'>
): number {
  return roundQty4(product.purchaseToStorageFactor * product.storageToConsumptionFactor);
}

/**
 * Converte quantidade na unidade de compra (ou armazenamento ou consumo) para unidade de consumo.
 * Rejeita unidades incompatíveis com o cadastro do produto e fatores <= 0.
 */
export function convertProductUnitToConsumptionQty(params: {
  product: Pick<
    InventoryProduct,
    | 'purchaseUnit'
    | 'storageUnit'
    | 'consumptionUnit'
    | 'purchaseToStorageFactor'
    | 'storageToConsumptionFactor'
  >;
  inputQty: number;
  inputUnit: string;
  explicitFactorToConsumption?: number;
}): { ok: true; consumptionQty: number; factorUsed: number } | { ok: false; error: string } {
  const { product, inputQty, inputUnit, explicitFactorToConsumption } = params;
  if (!isValidPositiveQty(inputQty)) {
    return { ok: false, error: 'A quantidade informada deve ser maior que zero.' };
  }

  let factor = 0;
  if (explicitFactorToConsumption !== undefined) {
    if (!isValidPositiveQty(explicitFactorToConsumption)) {
      return { ok: false, error: 'O fator de conversão informado deve ser maior que zero.' };
    }
    factor = roundQty4(explicitFactorToConsumption);
  } else if (inputUnit === product.consumptionUnit) {
    factor = 1;
  } else if (inputUnit === product.storageUnit) {
    if (!isValidPositiveQty(product.storageToConsumptionFactor)) {
      return { ok: false, error: 'Fator de conversão de armazenamento para consumo inválido.' };
    }
    factor = roundQty4(product.storageToConsumptionFactor);
  } else if (inputUnit === product.purchaseUnit) {
    const check = validateConversionFactors(
      product.purchaseToStorageFactor,
      product.storageToConsumptionFactor
    );
    if (!check.ok) return check;
    factor = check.totalFactor;
  } else {
    return {
      ok: false,
      error: `Unidade "${inputUnit}" incompatível com o produto (compra: "${product.purchaseUnit}", armazenamento: "${product.storageUnit}", consumo: "${product.consumptionUnit}").`,
    };
  }

  const consumptionQty = roundQty4(inputQty * factor);
  if (consumptionQty <= 0) {
    return { ok: false, error: 'Quantidade convertida resultou em valor inválido.' };
  }
  return { ok: true, consumptionQty, factorUsed: factor };
}

/**
 * Calcula custo unitário médio ponderado móvel após nova entrada de estoque próprio.
 * Fórmula: round((valorAtualEmCentavos + custoEntradaEmCentavos) / (qtdAtual + qtdEntrada))
 */
export function computeMovingWeightedAverageUnitCostCents(params: {
  currentQty: number;
  currentTotalValueCents: MoneyCents;
  incomingQty: number;
  incomingTotalCostCents: MoneyCents;
}): {
  newQty: number;
  newTotalValueCents: MoneyCents;
  newAverageUnitCostCents: MoneyCents;
} {
  const safeCurrentQty = Math.max(0, roundQty4(params.currentQty));
  const safeIncomingQty = Math.max(0, roundQty4(params.incomingQty));
  const newQty = roundQty4(safeCurrentQty + safeIncomingQty);
  const newTotalValueCents = Math.max(
    0,
    Math.round(params.currentTotalValueCents) + Math.round(params.incomingTotalCostCents)
  );

  if (newQty <= 0) {
    return { newQty: 0, newTotalValueCents: 0, newAverageUnitCostCents: 0 };
  }

  const numerator = BigInt(newTotalValueCents) * QTY_SCALE_BIGINT;
  const denominator = toScaledQtyBigInt(newQty);
  const newAverageUnitCostCents = divRoundHalfUpBigInt(numerator, denominator);

  return {
    newQty,
    newTotalValueCents,
    newAverageUnitCostCents,
  };
}

/**
 * Calcula custo total em centavos para consumo de uma quantidade (inteira ou fracionária)
 * dado um custo unitário em centavos por unidade de consumo.
 */
export function computeConsumptionCostCents(
  quantity: number,
  unitCostCents: MoneyCents
): MoneyCents {
  if (!isValidPositiveQty(quantity) || unitCostCents <= 0) return 0;
  const scaledQty = toScaledQtyBigInt(quantity);
  return divRoundHalfUpBigInt(scaledQty * BigInt(Math.round(unitCostCents)), QTY_SCALE_BIGINT);
}

/**
 * Converte preço na unidade comercial para custo unitário na unidade de consumo.
 */
export function computeUnitConsumptionCostFromPurchasePrice(
  unitPurchasePriceCents: MoneyCents,
  conversionToConsumptionFactor: number
): MoneyCents {
  if (unitPurchasePriceCents <= 0 || !isValidPositiveQty(conversionToConsumptionFactor)) {
    return 0;
  }
  const numerator = BigInt(Math.round(unitPurchasePriceCents)) * QTY_SCALE_BIGINT;
  const denominator = toScaledQtyBigInt(conversionToConsumptionFactor);
  return divRoundHalfUpBigInt(numerator, denominator);
}

export interface PurchaseOrderAllocationInputItem {
  id: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  orderedPurchaseQty: number;
  purchaseUnit: string;
  conversionToConsumptionFactor: number;
  unitPurchasePriceCents: MoneyCents;
  discountCents: MoneyCents;
  directExpenseCents: MoneyCents;
  nonRecoverableTaxesCents: MoneyCents;
  receivedConsumptionQty?: number;
  notes?: string;
}

export interface PurchaseOrderAllocationResult {
  items: PurchaseOrderItem[];
  productsGrossCents: MoneyCents;
  orderDiscountCents: MoneyCents;
  freightCents: MoneyCents;
  otherExpensesCents: MoneyCents;
  nonRecoverableTaxesCents: MoneyCents;
  totalOrderCents: MoneyCents;
  sumCheckMatches: boolean;
}

/**
 * Calcula custo total de aquisição por item de um pedido de compra, rateando frete,
 * outras despesas compartilhadas e desconto global pelo critério explícito escolhido,
 * validando rigorosamente que a soma dos custos distribuídos equivale ao total do pedido.
 */
export function allocatePurchaseOrderCosts(params: {
  items: PurchaseOrderAllocationInputItem[];
  orderDiscountCents: MoneyCents;
  freightCents: MoneyCents;
  otherExpensesCents: MoneyCents;
  orderNonRecoverableTaxesCents?: MoneyCents;
  criterion: CostAllocationCriterion;
}): { ok: true; result: PurchaseOrderAllocationResult } | { ok: false; error: string } {
  const { items, orderDiscountCents, freightCents, otherExpensesCents, criterion } = params;
  const orderNonRecoverableTaxesCents = Math.round(params.orderNonRecoverableTaxesCents ?? 0);

  if (items.length === 0) {
    return { ok: false, error: 'O pedido de compra precisa conter ao menos um item.' };
  }
  if (orderDiscountCents < 0 || freightCents < 0 || otherExpensesCents < 0 || orderNonRecoverableTaxesCents < 0) {
    return { ok: false, error: 'Descontos, frete, despesas e tributos não podem ser negativos.' };
  }

  let productsGrossCents = 0;
  let itemDiscountsSum = 0;
  let itemDirectExpensesSum = 0;
  let itemTaxesSum = 0;

  const baseRows = items.map((item) => {
    const orderedConsumptionQty = roundQty4(
      item.orderedPurchaseQty * item.conversionToConsumptionFactor
    );
    const grossCents = computeConsumptionCostCents(
      item.orderedPurchaseQty,
      item.unitPurchasePriceCents
    );
    const itemDiscount = Math.max(0, Math.round(item.discountCents));
    const netSubtotal = Math.max(0, grossCents - itemDiscount);
    const directExpense = Math.max(0, Math.round(item.directExpenseCents));
    const itemTax = Math.max(0, Math.round(item.nonRecoverableTaxesCents));

    productsGrossCents += grossCents;
    itemDiscountsSum += itemDiscount;
    itemDirectExpensesSum += directExpense;
    itemTaxesSum += itemTax;

    return {
      item,
      orderedConsumptionQty,
      grossCents,
      itemDiscount,
      netSubtotal,
      directExpense,
      itemTax,
    };
  });

  for (const row of baseRows) {
    if (!isValidPositiveQty(row.item.orderedPurchaseQty)) {
      return { ok: false, error: 'Todas as quantidades do pedido devem ser maiores que zero.' };
    }
    if (!isValidPositiveQty(row.item.conversionToConsumptionFactor)) {
      return { ok: false, error: 'Todos os fatores de conversão devem ser maiores que zero.' };
    }
    if (row.item.unitPurchasePriceCents < 0) {
      return { ok: false, error: 'O preço unitário não pode ser negativo.' };
    }
  }

  const netProductsBeforeOrderDiscount = productsGrossCents - itemDiscountsSum;
  if (orderDiscountCents > netProductsBeforeOrderDiscount) {
    return {
      ok: false,
      error: 'O desconto geral do pedido não pode ultrapassar o valor líquido dos produtos.',
    };
  }

  // Valor compartilhado líquido a ratear entre os itens: frete + outras despesas + tributos gerais - desconto global
  const sharedNetDeltaCents =
    Math.round(freightCents) +
    Math.round(otherExpensesCents) +
    orderNonRecoverableTaxesCents -
    Math.round(orderDiscountCents);

  const weights = baseRows.map((row) =>
    criterion === 'proporcional_quantidade'
      ? Math.max(1, Math.round(row.orderedConsumptionQty * QTY_SCALE))
      : Math.max(1, row.netSubtotal)
  );
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  // Distribuição com método dos maiores restos para soma exata ao centavo
  const rawShares = weights.map((w) => (sharedNetDeltaCents * w) / totalWeight);
  const flooredShares = rawShares.map((s) => (s >= 0 ? Math.floor(s) : Math.ceil(s)));
  let remainder = sharedNetDeltaCents - flooredShares.reduce((acc, v) => acc + v, 0);

  const remaindersIdx = rawShares
    .map((s, idx) => ({ idx, frac: Math.abs(s - flooredShares[idx]) }))
    .sort((a, b) => b.frac - a.frac);

  const step = remainder >= 0 ? 1 : -1;
  let cursor = 0;
  while (remainder !== 0 && remaindersIdx.length > 0) {
    const target = remaindersIdx[cursor % remaindersIdx.length].idx;
    flooredShares[target] += step;
    remainder -= step;
    cursor += 1;
  }

  const allocatedItems: PurchaseOrderItem[] = baseRows.map((row, idx) => {
    const allocatedSharedExpenseCents = flooredShares[idx];
    const totalAcquisitionCostCents = Math.max(
      0,
      row.netSubtotal + row.directExpense + row.itemTax + allocatedSharedExpenseCents
    );
    const unitConsumptionCostCents =
      row.orderedConsumptionQty > 0
        ? divRoundHalfUpBigInt(
            BigInt(totalAcquisitionCostCents) * QTY_SCALE_BIGINT,
            toScaledQtyBigInt(row.orderedConsumptionQty)
          )
        : 0;

    return {
      id: row.item.id,
      productId: row.item.productId,
      variantId: row.item.variantId,
      orderedPurchaseQty: roundQty4(row.item.orderedPurchaseQty),
      purchaseUnit: row.item.purchaseUnit,
      conversionToConsumptionFactor: roundQty4(row.item.conversionToConsumptionFactor),
      orderedConsumptionQty: row.orderedConsumptionQty,
      unitPurchasePriceCents: Math.round(row.item.unitPurchasePriceCents),
      discountCents: row.itemDiscount,
      directExpenseCents: row.directExpense,
      nonRecoverableTaxesCents: row.itemTax,
      netProductSubtotalCents: row.netSubtotal,
      allocatedSharedExpenseCents,
      totalAcquisitionCostCents,
      unitConsumptionCostCents,
      receivedConsumptionQty: roundQty4(row.item.receivedConsumptionQty ?? 0),
      notes: row.item.notes,
    };
  });

  const totalOrderCents =
    netProductsBeforeOrderDiscount -
    Math.round(orderDiscountCents) +
    itemDirectExpensesSum +
    itemTaxesSum +
    Math.round(freightCents) +
    Math.round(otherExpensesCents) +
    orderNonRecoverableTaxesCents;

  const allocatedSum = allocatedItems.reduce((acc, it) => acc + it.totalAcquisitionCostCents, 0);

  return {
    ok: true,
    result: {
      items: allocatedItems,
      productsGrossCents,
      orderDiscountCents: Math.round(orderDiscountCents) + itemDiscountsSum,
      freightCents: Math.round(freightCents),
      otherExpensesCents: Math.round(otherExpensesCents) + itemDirectExpensesSum,
      nonRecoverableTaxesCents: itemTaxesSum + orderNonRecoverableTaxesCents,
      totalOrderCents,
      sumCheckMatches: allocatedSum === totalOrderCents,
    },
  };
}
