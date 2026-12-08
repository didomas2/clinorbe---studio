import { isValidCivilDate as isValidCivilIsoDate } from '@/src/lib/date';
import { isSafeMoneyCents } from '@/src/domain/financialMath';
import { detectStaleInventoryCountItems } from '@/src/domain/inventory/inventoryCountAndReportingRules';
import {
  validateLotOperationalUse,
  validateSerialUniqueness,
} from '@/src/domain/inventory/lotAndTraceabilityRules';
import {
  hasActivePayableForPurchaseOrder,
  isDuplicateReceiptKey,
  validatePurchaseReceiptItemQty,
} from '@/src/domain/inventory/procurementRules';
import {
  allocatePurchaseOrderCosts,
  computeConsumptionCostCents,
  convertProductUnitToConsumptionQty,
  isValidNonNegativeQty,
  isValidPositiveQty,
  roundQty4,
  validateConversionFactors,
} from '@/src/domain/inventory/quantityAndCostRules';
import {
  buildStockBalanceBuckets,
  deriveMovingWeightedAverageState,
  derivePhysicalBalanceQty,
  isOwnStockOwnership,
  validateMovementReversal,
  validateSufficientStock,
} from '@/src/domain/inventory/stockLedgerRules';
import { getTodayIsoDate } from '@/src/lib/date';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type { PermissionCode } from '@/shared/authContracts';
import {
  buildEstimatedMaterialsFromTechnicalSheet,
  deriveExecutionIdempotencyKey,
  validateExternalWithdrawalReconciliation,
  type ExternalWithdrawalReconciliationItemInput,
} from '@/src/domain/inventory/procedureExecutionAndExternalRules';
import type {
  CostAllocationCriterion,
  ExternalMaterialWithdrawal,
  ExternalMaterialWithdrawalItem,
  InventoryCategory,
  InventoryConsumptionPendingItem,
  InventoryCount,
  InventoryCountItem,
  InventoryCountScopeType,
  InventoryLocation,
  InventoryLocationType,
  InventoryLossReason,
  InventoryLot,
  InventoryLotStatus,
  InventoryModuleSettings,
  InventoryMovement,
  InventoryProduct,
  InventoryProductVariant,
  InventoryReservation,
  InventorySerialItem,
  InventoryUnit,
  MaterialOwnershipType,
  ProcedureExecutionPartnerMaterial,
  ProcedureExecutionRecord,
  ProductLocationThreshold,
  ProductSupplierLink,
  PurchaseOrder,
  PurchaseOrderStatus,
  PurchasePriority,
  PurchaseQuote,
  PurchaseReceipt,
  PurchaseReceiptItem,
  PurchaseRequisition,
  PurchaseRequisitionStatus,
} from '@/src/types/inventory';
import type {
  EntityId,
  MoneyCents,
  PayableTitle,
  RepositoryResult,
  StorageSchemaV1,
  Supplier,
} from '@/src/types/models';

export interface InventoryActor {
  professionalId?: EntityId;
  name: string;
}

export interface InventoryWriteOptions {
  effectivePermissions?: readonly PermissionCode[];
}

function guardInventoryWrite(options?: InventoryWriteOptions): string | null {
  const modeError = getIncompatibleCrossModuleWriteError('inventory');
  if (modeError) return modeError;
  if (
    options?.effectivePermissions &&
    !options.effectivePermissions.includes('inventory.manage')
  ) {
    return 'Permissão insuficiente para alterar registros de estoque e consumo.';
  }
  return null;
}

function nextSequentialCode(existingCodes: string[], prefix: string): string {
  let maxNum = 0;
  for (const code of existingCodes) {
    const match = code.match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, '0')}`;
}

async function loadStore(): Promise<RepositoryResult<StorageSchemaV1>> {
  const res = await clinicStoreRepository.getStore();
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error ?? 'Erro ao carregar dados do armazenamento local.' };
  }
  return { ok: true, data: res.data };
}

function resolveUnitCostForConsumption(params: {
  store: StorageSchemaV1;
  product: InventoryProduct;
  variantId?: EntityId;
  lot?: InventoryLot;
  serialItem?: InventorySerialItem;
  ownership: MaterialOwnershipType;
}): MoneyCents {
  // Materiais de terceiros / consignados / hospital não geram custo próprio automaticamente
  if (!isOwnStockOwnership(params.ownership)) {
    return 0;
  }
  if (params.serialItem && params.serialItem.unitAcquisitionCostCents > 0) {
    return params.serialItem.unitAcquisitionCostCents;
  }
  if (params.product.costingMethod === 'custo_especifico' && params.lot) {
    return params.lot.unitAcquisitionCostCents;
  }
  const avg = deriveMovingWeightedAverageState({
    movements: params.store.inventoryMovements ?? [],
    organizationId: params.store.selectedOrganizationId,
    productId: params.product.id,
    variantId: params.variantId ?? null,
  });
  if (avg.averageUnitCostCents > 0) {
    return avg.averageUnitCostCents;
  }
  if (params.lot && params.lot.unitAcquisitionCostCents > 0) {
    return params.lot.unitAcquisitionCostCents;
  }
  return params.product.referenceCostCents;
}

export const inventoryService = {
  // =========================================================================
  // 012-A — PRODUTOS E VARIANTES
  // =========================================================================

  async createOrUpdateProduct(
    input: {
      id?: EntityId;
      name: string;
      internalCode?: string;
      category: InventoryCategory;
      manufacturer?: string;
      brand?: string;
      model?: string;
      commercialReference?: string;
      barcode?: string;
      udiCode?: string;
      purchaseUnit: InventoryUnit;
      storageUnit: InventoryUnit;
      consumptionUnit: InventoryUnit;
      purchaseToStorageFactor: number;
      storageToConsumptionFactor: number;
      controlLot: boolean;
      controlExpiration: boolean;
      controlSerial: boolean;
      expirationNotApplicable: boolean;
      minStockQty: number;
      maxStockQty?: number;
      locationThresholds?: ProductLocationThreshold[];
      referenceCostCents: MoneyCents;
      costingMethod: 'custo_medio_ponderado' | 'custo_especifico';
      notes?: string;
    }
  ): Promise<RepositoryResult<InventoryProduct>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!input.name.trim()) return { ok: false, error: 'Informe o nome do produto.' };
    if (!input.purchaseUnit.trim() || !input.storageUnit.trim() || !input.consumptionUnit.trim()) {
      return { ok: false, error: 'Informe as unidades de compra, armazenamento e consumo.' };
    }
    const factorCheck = validateConversionFactors(
      input.purchaseToStorageFactor,
      input.storageToConsumptionFactor
    );
    if (!factorCheck.ok) return { ok: false, error: factorCheck.error };

    if (!isValidNonNegativeQty(input.minStockQty)) {
      return { ok: false, error: 'O estoque mínimo não pode ser negativo.' };
    }
    if (
      input.maxStockQty !== undefined &&
      (!isValidNonNegativeQty(input.maxStockQty) ||
        (input.maxStockQty > 0 && input.maxStockQty < input.minStockQty))
    ) {
      return {
        ok: false,
        error: 'O estoque máximo deve ser maior ou igual ao estoque mínimo.',
      };
    }
    if (!isSafeMoneyCents(input.referenceCostCents) || input.referenceCostCents < 0) {
      return { ok: false, error: 'Custo de referência inválido (utilize centavos inteiros).' };
    }

    const existingList = store.inventoryProducts ?? [];
    const now = new Date().toISOString();
    const existing = input.id ? existingList.find((p) => p.id === input.id) : undefined;

    const code =
      input.internalCode?.trim() ||
      existing?.internalCode ||
      nextSequentialCode(
        existingList.map((p) => p.internalCode),
        'EST'
      );

    const record: InventoryProduct = {
      id: existing?.id ?? generateUuid(),
      organizationId: store.selectedOrganizationId,
      name: input.name.trim(),
      internalCode: code,
      category: input.category,
      manufacturer: input.manufacturer?.trim() || undefined,
      brand: input.brand?.trim() || undefined,
      model: input.model?.trim() || undefined,
      commercialReference: input.commercialReference?.trim() || undefined,
      barcode: input.barcode?.trim() || undefined,
      udiCode: input.udiCode?.trim() || undefined,
      purchaseUnit: input.purchaseUnit.trim(),
      storageUnit: input.storageUnit.trim(),
      consumptionUnit: input.consumptionUnit.trim(),
      purchaseToStorageFactor: roundQty4(input.purchaseToStorageFactor),
      storageToConsumptionFactor: roundQty4(input.storageToConsumptionFactor),
      controlLot: input.controlLot,
      controlExpiration: input.expirationNotApplicable ? false : input.controlExpiration,
      controlSerial: input.controlSerial,
      expirationNotApplicable: input.expirationNotApplicable,
      minStockQty: roundQty4(input.minStockQty),
      maxStockQty: input.maxStockQty !== undefined ? roundQty4(input.maxStockQty) : undefined,
      locationThresholds: (input.locationThresholds ?? []).filter(
        (t) => t.locationId && isValidNonNegativeQty(t.minStockQty)
      ),
      referenceCostCents: Math.round(input.referenceCostCents),
      costingMethod: input.costingMethod,
      legacyPricingMaterialId: existing?.legacyPricingMaterialId,
      active: existing ? existing.active : true,
      notes: input.notes?.trim() || undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const nextList = existing
      ? existingList.map((p) => (p.id === record.id ? record : p))
      : [record, ...existingList];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryProducts: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  async toggleProductActive(
    productId: EntityId,
    active: boolean
  ): Promise<RepositoryResult<InventoryProduct>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const list = store.inventoryProducts ?? [];
    const target = list.find((p) => p.id === productId);
    if (!target) return { ok: false, error: 'Produto não encontrado.' };

    // Nunca exclui produtos — apenas inativa preservando todo o histórico
    const updated: InventoryProduct = {
      ...target,
      active,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryProducts: list.map((p) => (p.id === productId ? updated : p)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createOrUpdateVariant(input: {
    id?: EntityId;
    productId: EntityId;
    label: string;
    skuCode?: string;
    attributes?: InventoryProductVariant['attributes'];
    barcode?: string;
    udiCode?: string;
    referenceCostCents?: MoneyCents;
    minStockQty?: number;
    maxStockQty?: number;
    notes?: string;
  }): Promise<RepositoryResult<InventoryProductVariant>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const product = (store.inventoryProducts ?? []).find((p) => p.id === input.productId);
    if (!product) return { ok: false, error: 'Produto pai não encontrado.' };
    if (!input.label.trim()) return { ok: false, error: 'Informe a identificação da variante.' };

    const list = store.inventoryProductVariants ?? [];
    const existing = input.id ? list.find((v) => v.id === input.id) : undefined;
    const now = new Date().toISOString();

    const variant: InventoryProductVariant = {
      id: existing?.id ?? generateUuid(),
      organizationId: store.selectedOrganizationId,
      productId: input.productId,
      label: input.label.trim(),
      skuCode:
        input.skuCode?.trim() ||
        existing?.skuCode ||
        `${product.internalCode}-V${list.filter((v) => v.productId === product.id).length + 1}`,
      attributes: input.attributes ?? {},
      barcode: input.barcode?.trim() || undefined,
      udiCode: input.udiCode?.trim() || undefined,
      referenceCostCents:
        input.referenceCostCents !== undefined ? Math.round(input.referenceCostCents) : undefined,
      minStockQty: input.minStockQty !== undefined ? roundQty4(input.minStockQty) : undefined,
      maxStockQty: input.maxStockQty !== undefined ? roundQty4(input.maxStockQty) : undefined,
      active: existing ? existing.active : true,
      notes: input.notes?.trim() || undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const nextList = existing
      ? list.map((v) => (v.id === variant.id ? variant : v))
      : [...list, variant];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryProductVariants: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: variant };
  },

  // =========================================================================
  // 012-B — FORNECEDORES (REUTILIZANDO store.suppliers) E VÍNCULO PRODUTO-FORNECEDOR
  // =========================================================================

  async createOrUpdateSupplier(input: {
    id?: EntityId;
    name: string;
    legalName?: string;
    tradeName?: string;
    documentDemo?: string;
    phone?: string;
    email?: string;
    address?: string;
    commercialContact?: string;
    suppliedCategories?: string[];
    commercialTerms?: string;
    averageLeadTimeDays?: number;
    notes?: string;
    active?: boolean;
  }): Promise<RepositoryResult<Supplier>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const displayName = (input.tradeName || input.name || input.legalName || '').trim();
    if (!displayName) return { ok: false, error: 'Informe o nome ou razão social do fornecedor.' };

    const list = store.suppliers ?? [];
    const existing = input.id ? list.find((s) => s.id === input.id) : undefined;
    const now = new Date().toISOString();

    const record: Supplier = {
      id: existing?.id ?? generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      name: displayName,
      legalName: input.legalName?.trim() || existing?.legalName || displayName,
      tradeName: input.tradeName?.trim() || displayName,
      categoryHint: input.suppliedCategories?.[0] ?? existing?.categoryHint,
      suppliedCategories: input.suppliedCategories ?? existing?.suppliedCategories ?? [],
      documentDemo: input.documentDemo?.trim() || undefined,
      phone: input.phone?.trim() || undefined,
      email: input.email?.trim() || undefined,
      address: input.address?.trim() || undefined,
      commercialContact: input.commercialContact?.trim() || undefined,
      commercialTerms: input.commercialTerms?.trim() || undefined,
      averageLeadTimeDays:
        input.averageLeadTimeDays !== undefined && input.averageLeadTimeDays >= 0
          ? Math.round(input.averageLeadTimeDays)
          : undefined,
      notes: input.notes?.trim() || undefined,
      active: input.active ?? existing?.active ?? true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const nextList = existing
      ? list.map((s) => (s.id === record.id ? record : s))
      : [record, ...list];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      suppliers: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  async upsertProductSupplierLink(
    input: {
      id?: EntityId;
      productId: EntityId;
      variantId?: EntityId;
      supplierId: EntityId;
      supplierProductCode?: string;
      quotedPriceCents: MoneyCents;
      commercialUnit: InventoryUnit;
      conversionToConsumptionFactor: number;
      minOrderQty?: number;
      paymentTerms?: string;
      leadTimeDays?: number;
      notes?: string;
    },
    actor: InventoryActor
  ): Promise<RepositoryResult<ProductSupplierLink>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const product = (store.inventoryProducts ?? []).find((p) => p.id === input.productId);
    if (!product) return { ok: false, error: 'Produto não encontrado.' };
    const supplier = (store.suppliers ?? []).find((s) => s.id === input.supplierId);
    if (!supplier) return { ok: false, error: 'Fornecedor não encontrado.' };
    if (!isSafeMoneyCents(input.quotedPriceCents) || input.quotedPriceCents < 0) {
      return { ok: false, error: 'Preço informado inválido.' };
    }
    if (!isValidPositiveQty(input.conversionToConsumptionFactor)) {
      return { ok: false, error: 'O fator de conversão para unidade de consumo deve ser > 0.' };
    }

    const list = store.productSupplierLinks ?? [];
    const existing = input.id
      ? list.find((l) => l.id === input.id)
      : list.find(
          (l) =>
            l.productId === input.productId &&
            (l.variantId ?? '') === (input.variantId ?? '') &&
            l.supplierId === input.supplierId
        );

    const now = new Date().toISOString();
    const newPriceEntry = {
      id: generateUuid(),
      recordedAt: now,
      priceCents: Math.round(input.quotedPriceCents),
      commercialUnit: input.commercialUnit.trim(),
      conversionToConsumptionFactor: roundQty4(input.conversionToConsumptionFactor),
      minOrderQty: input.minOrderQty !== undefined ? roundQty4(input.minOrderQty) : undefined,
      paymentTerms: input.paymentTerms?.trim() || undefined,
      leadTimeDays: input.leadTimeDays,
      recordedByName: actor.name,
      notes: input.notes?.trim() || undefined,
    };

    // Preserva integralmente o histórico de preços e JAMAIS altera custos históricos de movimentações anteriores
    const link: ProductSupplierLink = {
      id: existing?.id ?? generateUuid(),
      organizationId: store.selectedOrganizationId,
      productId: input.productId,
      variantId: input.variantId || undefined,
      supplierId: input.supplierId,
      supplierProductCode: input.supplierProductCode?.trim() || undefined,
      quotedPriceCents: Math.round(input.quotedPriceCents),
      commercialUnit: input.commercialUnit.trim(),
      conversionToConsumptionFactor: roundQty4(input.conversionToConsumptionFactor),
      minOrderQty: input.minOrderQty !== undefined ? roundQty4(input.minOrderQty) : undefined,
      paymentTerms: input.paymentTerms?.trim() || undefined,
      leadTimeDays: input.leadTimeDays,
      lastUpdatedAt: now,
      active: true,
      notes: input.notes?.trim() || undefined,
      priceHistory: existing ? [newPriceEntry, ...existing.priceHistory] : [newPriceEntry],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const nextList = existing
      ? list.map((l) => (l.id === link.id ? link : l))
      : [link, ...list];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      productSupplierLinks: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: link };
  },

  // =========================================================================
  // 012-C — LOCAIS, ENTRADAS, TRANSFERÊNCIAS, PERDAS, ESTORNOS E RESERVAS
  // =========================================================================

  async createOrUpdateLocation(input: {
    id?: EntityId;
    name: string;
    type: InventoryLocationType;
    clinicId?: EntityId;
    careStructureProfileId?: EntityId;
    responsibleProfessionalId?: EntityId;
    addressOrDetail?: string;
    active?: boolean;
    notes?: string;
  }): Promise<RepositoryResult<InventoryLocation>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    if (!input.name.trim()) return { ok: false, error: 'Informe o nome do local de armazenamento.' };

    const list = store.inventoryLocations ?? [];
    const existing = input.id ? list.find((l) => l.id === input.id) : undefined;
    const now = new Date().toISOString();

    const record: InventoryLocation = {
      id: existing?.id ?? generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: input.clinicId || undefined,
      careStructureProfileId: input.careStructureProfileId || undefined,
      responsibleProfessionalId: input.responsibleProfessionalId || undefined,
      name: input.name.trim(),
      type: input.type,
      addressOrDetail: input.addressOrDetail?.trim() || undefined,
      active: input.active ?? existing?.active ?? true,
      notes: input.notes?.trim() || undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const nextList = existing
      ? list.map((l) => (l.id === record.id ? record : l))
      : [...list, record];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryLocations: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  async recordStockEntry(
    input: {
      productId: EntityId;
      variantId?: EntityId;
      locationId: EntityId;
      ownership: MaterialOwnershipType;
      movementType: 'entrada_inicial' | 'entrada_compra' | 'entrada_devolucao';
      inputQty: number;
      inputUnit: InventoryUnit;
      explicitFactorToConsumption?: number;
      /** Custo unitário na unidade de CONSUMO (em centavos) — para terceiros é forçado a 0. */
      unitConsumptionCostCents: MoneyCents;
      movementDate: string;
      lotId?: EntityId;
      newLot?: {
        lotNumber: string;
        manufacturer?: string;
        manufacturingDate?: string;
        expirationDate?: string;
        expirationNotApplicable?: boolean;
        supplierId?: EntityId;
      };
      serialNumbers?: string[];
      justification: string;
      notes?: string;
    },
    actor: InventoryActor,
    options?: InventoryWriteOptions
  ): Promise<RepositoryResult<{ movement: InventoryMovement; lot?: InventoryLot }>> {
    const guardError = guardInventoryWrite(options);
    if (guardError) return { ok: false, error: guardError };

    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const product = (store.inventoryProducts ?? []).find(
      (p) => p.id === input.productId && p.organizationId === store.selectedOrganizationId
    );
    if (!product) return { ok: false, error: 'Produto não encontrado na organização ativa.' };
    const location = (store.inventoryLocations ?? []).find((l) => l.id === input.locationId);
    if (!location || location.organizationId !== store.selectedOrganizationId) {
      return { ok: false, error: 'Local de armazenamento inválido para a organização atual.' };
    }
    if (!isValidCivilIsoDate(input.movementDate)) {
      return { ok: false, error: 'Data da movimentação inválida.' };
    }
    if (!input.justification.trim()) {
      return { ok: false, error: 'Informe uma justificativa para a entrada.' };
    }

    const conv = convertProductUnitToConsumptionQty({
      product,
      inputQty: input.inputQty,
      inputUnit: input.inputUnit,
      explicitFactorToConsumption: input.explicitFactorToConsumption,
    });
    if (!conv.ok) return { ok: false, error: conv.error };

    const effectiveUnitCost = isOwnStockOwnership(input.ownership)
      ? Math.max(0, Math.round(input.unitConsumptionCostCents))
      : 0;
    const totalCostCents = computeConsumptionCostCents(conv.consumptionQty, effectiveUnitCost);

    const now = new Date().toISOString();
    const lots = [...(store.inventoryLots ?? [])];
    const serials = [...(store.inventorySerialItems ?? [])];

    let resolvedLotId = input.lotId;
    let createdOrFoundLot: InventoryLot | undefined;

    if (input.newLot && input.newLot.lotNumber.trim()) {
      if (
        input.newLot.expirationDate &&
        !input.newLot.expirationNotApplicable &&
        !isValidCivilIsoDate(input.newLot.expirationDate)
      ) {
        return { ok: false, error: 'Data de validade do lote inválida.' };
      }
      if (input.newLot.manufacturingDate && !isValidCivilIsoDate(input.newLot.manufacturingDate)) {
        return { ok: false, error: 'Data de fabricação do lote inválida.' };
      }
      const lotObj: InventoryLot = {
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        productId: product.id,
        variantId: input.variantId || undefined,
        lotNumber: input.newLot.lotNumber.trim(),
        manufacturer: input.newLot.manufacturer?.trim() || product.manufacturer,
        manufacturingDate: input.newLot.manufacturingDate || undefined,
        expirationDate: input.newLot.expirationNotApplicable
          ? undefined
          : input.newLot.expirationDate || undefined,
        expirationNotApplicable: Boolean(
          input.newLot.expirationNotApplicable || product.expirationNotApplicable
        ),
        acquisitionDate: input.movementDate,
        supplierId: input.newLot.supplierId || undefined,
        receivedQty: conv.consumptionQty,
        unitAcquisitionCostCents: effectiveUnitCost,
        initialLocationId: location.id,
        ownership: input.ownership,
        status: 'disponivel',
        statusHistory: [],
        createdAt: now,
        updatedAt: now,
      };
      lots.unshift(lotObj);
      resolvedLotId = lotObj.id;
      createdOrFoundLot = lotObj;
    } else if (resolvedLotId) {
      createdOrFoundLot = lots.find((l) => l.id === resolvedLotId);
      if (!createdOrFoundLot || createdOrFoundLot.productId !== product.id) {
        return { ok: false, error: 'Lote informado não pertence ao produto selecionado.' };
      }
    } else if (product.controlLot) {
      return { ok: false, error: 'Este produto exige identificação de lote.' };
    }

    // Registrar números de série, impedindo duplicidade
    for (const rawSn of input.serialNumbers ?? []) {
      const sn = rawSn.trim();
      if (!sn) continue;
      const snCheck = validateSerialUniqueness({
        existingSerials: serials,
        organizationId: store.selectedOrganizationId,
        productId: product.id,
        serialNumber: sn,
      });
      if (!snCheck.ok) return { ok: false, error: snCheck.error };
      serials.unshift({
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        productId: product.id,
        variantId: input.variantId || undefined,
        lotId: resolvedLotId,
        serialNumber: sn,
        udiCode: product.udiCode,
        locationId: location.id,
        ownership: input.ownership,
        unitAcquisitionCostCents: effectiveUnitCost,
        status: 'disponivel',
        createdAt: now,
        updatedAt: now,
      });
    }

    const movement: InventoryMovement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      productId: product.id,
      variantId: input.variantId || undefined,
      lotId: resolvedLotId,
      locationId: location.id,
      destinationLocationId: location.id,
      ownership: input.ownership,
      movementType: input.movementType,
      quantity: conv.consumptionQty,
      signedDeltaQty: conv.consumptionQty,
      unit: product.consumptionUnit,
      originalInputQty: roundQty4(input.inputQty),
      originalInputUnit: input.inputUnit,
      unitCostCentsSnapshot: effectiveUnitCost,
      totalCostCentsSnapshot: totalCostCents,
      movementDate: input.movementDate,
      recordedAt: now,
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      originType: 'manual',
      justification: input.justification.trim(),
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryLots: lots,
      inventorySerialItems: serials,
      inventoryMovements: [movement, ...(store.inventoryMovements ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: { movement, lot: createdOrFoundLot } };
  },

  async recordStockTransfer(
    input: {
      productId: EntityId;
      variantId?: EntityId;
      lotId?: EntityId;
      serialItemId?: EntityId;
      sourceLocationId: EntityId;
      destinationLocationId: EntityId;
      ownership: MaterialOwnershipType;
      quantity: number;
      movementDate: string;
      justification: string;
      notes?: string;
    },
    actor: InventoryActor,
    options?: InventoryWriteOptions
  ): Promise<
    RepositoryResult<{
      transferGroupId: EntityId;
      outMovement: InventoryMovement;
      inMovement: InventoryMovement;
    }>
  > {
    const guardError = guardInventoryWrite(options);
    if (guardError) return { ok: false, error: guardError };

    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (input.sourceLocationId === input.destinationLocationId) {
      return { ok: false, error: 'O local de origem e o local de destino devem ser diferentes.' };
    }
    if (!isValidPositiveQty(input.quantity)) {
      return { ok: false, error: 'A quantidade transferida deve ser maior que zero.' };
    }
    if (!isValidCivilIsoDate(input.movementDate)) {
      return { ok: false, error: 'Data da transferência inválida.' };
    }
    if (!input.justification.trim()) {
      return { ok: false, error: 'Informe a justificativa da transferência.' };
    }

    const product = (store.inventoryProducts ?? []).find((p) => p.id === input.productId);
    if (!product) return { ok: false, error: 'Produto não encontrado.' };

    const src = (store.inventoryLocations ?? []).find((l) => l.id === input.sourceLocationId);
    const dst = (store.inventoryLocations ?? []).find((l) => l.id === input.destinationLocationId);
    if (
      !src ||
      !dst ||
      src.organizationId !== store.selectedOrganizationId ||
      dst.organizationId !== store.selectedOrganizationId
    ) {
      return {
        ok: false,
        error:
          'Transferências só são permitidas entre locais válidos pertencentes à mesma organização.',
      };
    }

    const availCheck = validateSufficientStock({
      movements: store.inventoryMovements ?? [],
      reservations: store.inventoryReservations ?? [],
      organizationId: store.selectedOrganizationId,
      productId: product.id,
      variantId: input.variantId ?? null,
      locationId: src.id,
      lotId: input.lotId ?? null,
      ownership: input.ownership,
      requestedQty: input.quantity,
    });
    if (!availCheck.ok) {
      return { ok: false, error: availCheck.error };
    }

    const lot = input.lotId
      ? (store.inventoryLots ?? []).find((l) => l.id === input.lotId)
      : undefined;
    const serial = input.serialItemId
      ? (store.inventorySerialItems ?? []).find((s) => s.id === input.serialItemId)
      : undefined;

    const unitCostCents = resolveUnitCostForConsumption({
      store,
      product,
      variantId: input.variantId,
      lot,
      serialItem: serial,
      ownership: input.ownership,
    });
    const qty = roundQty4(input.quantity);
    const totalCostCents = computeConsumptionCostCents(qty, unitCostCents);

    const now = new Date().toISOString();
    const transferGroupId = generateUuid();

    // Operação lógica única: par saída + entrada preservando produto, lote, série, custo histórico e propriedade
    const outMovement: InventoryMovement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      productId: product.id,
      variantId: input.variantId || undefined,
      lotId: input.lotId || undefined,
      serialItemId: input.serialItemId || undefined,
      locationId: src.id,
      sourceLocationId: src.id,
      destinationLocationId: dst.id,
      ownership: input.ownership,
      movementType: 'transferencia_saida',
      quantity: qty,
      signedDeltaQty: -qty,
      unit: product.consumptionUnit,
      unitCostCentsSnapshot: unitCostCents,
      totalCostCentsSnapshot: totalCostCents,
      movementDate: input.movementDate,
      recordedAt: now,
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      originType: 'transferencia',
      originId: transferGroupId,
      transferGroupId,
      justification: input.justification.trim(),
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const inMovement: InventoryMovement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      productId: product.id,
      variantId: input.variantId || undefined,
      lotId: input.lotId || undefined,
      serialItemId: input.serialItemId || undefined,
      locationId: dst.id,
      sourceLocationId: src.id,
      destinationLocationId: dst.id,
      ownership: input.ownership,
      movementType: 'transferencia_entrada',
      quantity: qty,
      signedDeltaQty: qty,
      unit: product.consumptionUnit,
      unitCostCentsSnapshot: unitCostCents,
      totalCostCentsSnapshot: totalCostCents,
      movementDate: input.movementDate,
      recordedAt: now,
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      originType: 'transferencia',
      originId: transferGroupId,
      transferGroupId,
      justification: input.justification.trim(),
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    // Atualizar localização do dispositivo serializado se aplicável
    const nextSerials = (store.inventorySerialItems ?? []).map((s) =>
      s.id === input.serialItemId ? { ...s, locationId: dst.id, updatedAt: now } : s
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventorySerialItems: nextSerials,
      inventoryMovements: [inMovement, outMovement, ...(store.inventoryMovements ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: { transferGroupId, outMovement, inMovement } };
  },

  async recordLossOrDiscard(
    input: {
      productId: EntityId;
      variantId?: EntityId;
      lotId?: EntityId;
      serialItemId?: EntityId;
      locationId: EntityId;
      ownership: MaterialOwnershipType;
      quantity: number;
      lossReason: InventoryLossReason;
      movementDate: string;
      justification: string;
      notes?: string;
    },
    actor: InventoryActor
  ): Promise<RepositoryResult<InventoryMovement>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!isValidPositiveQty(input.quantity)) {
      return { ok: false, error: 'A quantidade da perda deve ser maior que zero.' };
    }
    if (!isValidCivilIsoDate(input.movementDate)) {
      return { ok: false, error: 'Data da perda inválida.' };
    }
    if (!input.justification.trim()) {
      return { ok: false, error: 'Informe a justificativa para registrar a perda ou descarte.' };
    }

    const product = (store.inventoryProducts ?? []).find((p) => p.id === input.productId);
    if (!product) return { ok: false, error: 'Produto não encontrado.' };

    const availCheck = validateSufficientStock({
      movements: store.inventoryMovements ?? [],
      reservations: store.inventoryReservations ?? [],
      organizationId: store.selectedOrganizationId,
      productId: product.id,
      variantId: input.variantId ?? null,
      locationId: input.locationId,
      lotId: input.lotId ?? null,
      ownership: input.ownership,
      requestedQty: input.quantity,
    });
    if (!availCheck.ok) return { ok: false, error: availCheck.error };

    const lot = input.lotId
      ? (store.inventoryLots ?? []).find((l) => l.id === input.lotId)
      : undefined;
    const serial = input.serialItemId
      ? (store.inventorySerialItems ?? []).find((s) => s.id === input.serialItemId)
      : undefined;
    const unitCostCents = resolveUnitCostForConsumption({
      store,
      product,
      variantId: input.variantId,
      lot,
      serialItem: serial,
      ownership: input.ownership,
    });
    const qty = roundQty4(input.quantity);
    const now = new Date().toISOString();

    const movement: InventoryMovement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      productId: product.id,
      variantId: input.variantId || undefined,
      lotId: input.lotId || undefined,
      serialItemId: input.serialItemId || undefined,
      locationId: input.locationId,
      sourceLocationId: input.locationId,
      ownership: input.ownership,
      movementType: input.lossReason === 'vencimento' ? 'saida_vencimento' : 'saida_perda',
      quantity: qty,
      signedDeltaQty: -qty,
      unit: product.consumptionUnit,
      unitCostCentsSnapshot: unitCostCents,
      totalCostCentsSnapshot: computeConsumptionCostCents(qty, unitCostCents),
      movementDate: input.movementDate,
      recordedAt: now,
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      originType: 'manual',
      lossReason: input.lossReason,
      justification: input.justification.trim(),
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const nextSerials = (store.inventorySerialItems ?? []).map((s) =>
      s.id === input.serialItemId ? { ...s, status: 'descartado' as const, updatedAt: now } : s
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventorySerialItems: nextSerials,
      inventoryMovements: [movement, ...(store.inventoryMovements ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: movement };
  },

  async reverseMovement(
    movementId: EntityId,
    justification: string,
    actor: InventoryActor
  ): Promise<RepositoryResult<InventoryMovement[]>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!justification.trim()) {
      return { ok: false, error: 'Informe a justificativa obrigatória para o estorno.' };
    }

    const allMovements = store.inventoryMovements ?? [];
    const target = allMovements.find((m) => m.id === movementId);
    if (!target) return { ok: false, error: 'Movimentação não encontrada.' };

    const check = validateMovementReversal({
      target,
      allMovements,
      reservations: store.inventoryReservations ?? [],
    });
    if (!check.ok) return { ok: false, error: check.error };

    const now = new Date().toISOString();
    const todayIso = getTodayIsoDate();

    // Se for parte de uma transferência, estorna atomicamente o par inteiro
    const targetsToReverse = target.transferGroupId
      ? allMovements.filter(
          (m) => m.transferGroupId === target.transferGroupId && !m.isReversed && m.movementType !== 'estorno'
        )
      : [target];

    const compensating: InventoryMovement[] = targetsToReverse.map((orig) => ({
      id: generateUuid(),
      organizationId: orig.organizationId,
      productId: orig.productId,
      variantId: orig.variantId,
      lotId: orig.lotId,
      serialItemId: orig.serialItemId,
      locationId: orig.locationId,
      sourceLocationId: orig.destinationLocationId,
      destinationLocationId: orig.sourceLocationId,
      ownership: orig.ownership,
      movementType: 'estorno',
      quantity: orig.quantity,
      signedDeltaQty: -orig.signedDeltaQty,
      unit: orig.unit,
      unitCostCentsSnapshot: orig.unitCostCentsSnapshot,
      totalCostCentsSnapshot: orig.totalCostCentsSnapshot,
      movementDate: todayIso,
      recordedAt: now,
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      originType: 'estorno',
      originId: orig.id,
      reversedMovementId: orig.id,
      justification: `Estorno de movimentação (${orig.movementType}): ${justification.trim()}`,
      createdAt: now,
      updatedAt: now,
    }));

    const reversedIds = new Set(targetsToReverse.map((t) => t.id));
    const updatedOriginalList = allMovements.map((m) =>
      reversedIds.has(m.id) ? { ...m, isReversed: true, updatedAt: now } : m
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryMovements: [...compensating, ...updatedOriginalList],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: compensating };
  },

  // -------------------------------------------------------------------------
  // RESERVAS DE MATERIAIS
  // -------------------------------------------------------------------------

  async createReservation(
    input: {
      productId: EntityId;
      variantId?: EntityId;
      lotId?: EntityId;
      serialItemId?: EntityId;
      locationId: EntityId;
      ownership: MaterialOwnershipType;
      quantity: number;
      surgicalCaseId?: EntityId;
      procedureId?: EntityId;
      appointmentId?: EntityId;
      patientId?: EntityId;
      notes?: string;
    },
    actor: InventoryActor
  ): Promise<RepositoryResult<InventoryReservation>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!isValidPositiveQty(input.quantity)) {
      return { ok: false, error: 'A quantidade reservada deve ser maior que zero.' };
    }
    const product = (store.inventoryProducts ?? []).find((p) => p.id === input.productId);
    if (!product) return { ok: false, error: 'Produto não encontrado.' };

    const avail = validateSufficientStock({
      movements: store.inventoryMovements ?? [],
      reservations: store.inventoryReservations ?? [],
      organizationId: store.selectedOrganizationId,
      productId: product.id,
      variantId: input.variantId ?? null,
      locationId: input.locationId,
      lotId: input.lotId ?? null,
      ownership: input.ownership,
      requestedQty: input.quantity,
    });
    if (!avail.ok) return { ok: false, error: avail.error };

    const now = new Date().toISOString();
    const reservation: InventoryReservation = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      productId: product.id,
      variantId: input.variantId || undefined,
      lotId: input.lotId || undefined,
      serialItemId: input.serialItemId || undefined,
      locationId: input.locationId,
      ownership: input.ownership,
      quantity: roundQty4(input.quantity),
      unit: product.consumptionUnit,
      surgicalCaseId: input.surgicalCaseId || undefined,
      procedureId: input.procedureId || undefined,
      appointmentId: input.appointmentId || undefined,
      patientId: input.patientId || undefined,
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      status: 'ativa',
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const nextSerials = (store.inventorySerialItems ?? []).map((s) =>
      s.id === input.serialItemId ? { ...s, status: 'reservado' as const, updatedAt: now } : s
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventorySerialItems: nextSerials,
      inventoryReservations: [reservation, ...(store.inventoryReservations ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: reservation };
  },

  async releaseReservation(
    reservationId: EntityId,
    reason: string,
    targetStatus: 'liberada' | 'cancelada' = 'liberada'
  ): Promise<RepositoryResult<InventoryReservation>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const list = store.inventoryReservations ?? [];
    const target = list.find((r) => r.id === reservationId);
    if (!target) return { ok: false, error: 'Reserva não encontrada.' };
    if (target.status !== 'ativa') {
      return { ok: false, error: 'Apenas reservas ativas podem ser liberadas ou canceladas.' };
    }

    const now = new Date().toISOString();
    const updated: InventoryReservation = {
      ...target,
      status: targetStatus,
      releasedAt: now,
      releaseReason: reason.trim() || 'Liberação administrativa da reserva',
      updatedAt: now,
    };

    const nextSerials = (store.inventorySerialItems ?? []).map((s) =>
      s.id === target.serialItemId && s.status === 'reservado'
        ? { ...s, status: 'disponivel' as const, updatedAt: now }
        : s
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventorySerialItems: nextSerials,
      inventoryReservations: list.map((r) => (r.id === reservationId ? updated : r)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async releaseReservationsForSurgicalCase(
    surgicalCaseId: EntityId,
    reason = 'Cancelamento de cirurgia — liberação de materiais reservados sem gerar baixa'
  ): Promise<RepositoryResult<number>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const list = store.inventoryReservations ?? [];
    const now = new Date().toISOString();
    let releasedCount = 0;
    const freedSerialIds = new Set<EntityId>();

    const nextReservations = list.map((r) => {
      if (r.surgicalCaseId === surgicalCaseId && r.status === 'ativa') {
        releasedCount += 1;
        if (r.serialItemId) freedSerialIds.add(r.serialItemId);
        return {
          ...r,
          status: 'liberada' as const,
          releasedAt: now,
          releaseReason: reason,
          updatedAt: now,
        };
      }
      return r;
    });

    const nextSerials = (store.inventorySerialItems ?? []).map((s) =>
      freedSerialIds.has(s.id) && s.status === 'reservado'
        ? { ...s, status: 'disponivel' as const, updatedAt: now }
        : s
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryReservations: nextReservations,
      inventorySerialItems: nextSerials,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: releasedCount };
  },

  // =========================================================================
  // 012-D — QUARENTENA / RECOLHIMENTO DE LOTES E NÚMEROS DE SÉRIE
  // =========================================================================

  async updateLotStatus(
    lotId: EntityId,
    newStatus: InventoryLotStatus,
    reason: string,
    actor: InventoryActor
  ): Promise<RepositoryResult<InventoryLot>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!reason.trim()) {
      return { ok: false, error: 'Informe o motivo para alterar a situação do lote.' };
    }
    const list = store.inventoryLots ?? [];
    const target = list.find((l) => l.id === lotId);
    if (!target) return { ok: false, error: 'Lote não encontrado.' };

    const now = new Date().toISOString();
    const updated: InventoryLot = {
      ...target,
      status: newStatus,
      statusHistory: [
        {
          id: generateUuid(),
          fromStatus: target.status,
          toStatus: newStatus,
          changedAt: now,
          changedByProfessionalId: actor.professionalId,
          changedByName: actor.name,
          reason: reason.trim(),
        },
        ...target.statusHistory,
      ],
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryLots: list.map((l) => (l.id === lotId ? updated : l)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  // =========================================================================
  // 012-E — SOLICITAÇÕES, COTAÇÕES, PEDIDOS, RECEBIMENTOS E CONTAS A PAGAR
  // =========================================================================

  async createPurchaseRequisition(
    input: {
      productId: EntityId;
      variantId?: EntityId;
      quantity: number;
      unit: InventoryUnit;
      destinationLocationId: EntityId;
      justification: string;
      priority: PurchasePriority;
      desiredDate?: string;
      status?: PurchaseRequisitionStatus;
      notes?: string;
    },
    actor: InventoryActor
  ): Promise<RepositoryResult<PurchaseRequisition>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!isValidPositiveQty(input.quantity)) {
      return { ok: false, error: 'A quantidade solicitada deve ser maior que zero.' };
    }
    if (!input.justification.trim()) {
      return { ok: false, error: 'Informe a justificativa da solicitação de compra.' };
    }
    if (input.desiredDate && !isValidCivilIsoDate(input.desiredDate)) {
      return { ok: false, error: 'Data desejada inválida.' };
    }

    const list = store.purchaseRequisitions ?? [];
    const now = new Date().toISOString();
    const record: PurchaseRequisition = {
      id: generateUuid(),
      code: nextSequentialCode(
        list.map((r) => r.code),
        'SOL'
      ),
      organizationId: store.selectedOrganizationId,
      productId: input.productId,
      variantId: input.variantId || undefined,
      quantity: roundQty4(input.quantity),
      unit: input.unit.trim(),
      destinationLocationId: input.destinationLocationId,
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      justification: input.justification.trim(),
      priority: input.priority,
      desiredDate: input.desiredDate || undefined,
      status: input.status ?? 'solicitada',
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      purchaseRequisitions: [record, ...list],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: record };
  },

  async updatePurchaseRequisitionStatus(
    requisitionId: EntityId,
    status: PurchaseRequisitionStatus
  ): Promise<RepositoryResult<PurchaseRequisition>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const list = store.purchaseRequisitions ?? [];
    const target = list.find((r) => r.id === requisitionId);
    if (!target) return { ok: false, error: 'Solicitação não encontrada.' };

    const updated: PurchaseRequisition = {
      ...target,
      status,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      purchaseRequisitions: list.map((r) => (r.id === requisitionId ? updated : r)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createPurchaseQuote(input: {
    requisitionId?: EntityId;
    supplierId: EntityId;
    productId: EntityId;
    variantId?: EntityId;
    quantity: number;
    commercialUnit: InventoryUnit;
    conversionToConsumptionFactor: number;
    unitPriceCents: MoneyCents;
    discountCents: MoneyCents;
    freightCents: MoneyCents;
    otherExpensesCents?: MoneyCents;
    nonRecoverableTaxesCents?: MoneyCents;
    paymentTerms: string;
    leadTimeDays?: number;
    validUntil?: string;
    notes?: string;
  }): Promise<RepositoryResult<PurchaseQuote>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!isValidPositiveQty(input.quantity) || !isValidPositiveQty(input.conversionToConsumptionFactor)) {
      return { ok: false, error: 'Quantidade e fator de conversão devem ser maiores que zero.' };
    }
    if (input.validUntil && !isValidCivilIsoDate(input.validUntil)) {
      return { ok: false, error: 'Data de validade da proposta inválida.' };
    }

    const gross = computeConsumptionCostCents(input.quantity, input.unitPriceCents);
    const totalCents = Math.max(
      0,
      gross -
        Math.round(input.discountCents) +
        Math.round(input.freightCents) +
        Math.round(input.otherExpensesCents ?? 0) +
        Math.round(input.nonRecoverableTaxesCents ?? 0)
    );

    const list = store.purchaseQuotes ?? [];
    const now = new Date().toISOString();
    const quote: PurchaseQuote = {
      id: generateUuid(),
      code: nextSequentialCode(
        list.map((q) => q.code),
        'COT'
      ),
      organizationId: store.selectedOrganizationId,
      requisitionId: input.requisitionId || undefined,
      supplierId: input.supplierId,
      productId: input.productId,
      variantId: input.variantId || undefined,
      quantity: roundQty4(input.quantity),
      commercialUnit: input.commercialUnit.trim(),
      conversionToConsumptionFactor: roundQty4(input.conversionToConsumptionFactor),
      unitPriceCents: Math.round(input.unitPriceCents),
      discountCents: Math.max(0, Math.round(input.discountCents)),
      freightCents: Math.max(0, Math.round(input.freightCents)),
      otherExpensesCents: Math.max(0, Math.round(input.otherExpensesCents ?? 0)),
      nonRecoverableTaxesCents: Math.max(0, Math.round(input.nonRecoverableTaxesCents ?? 0)),
      totalCents,
      paymentTerms: input.paymentTerms.trim() || 'A combinar',
      leadTimeDays: input.leadTimeDays,
      validUntil: input.validUntil || undefined,
      selectedByUser: false,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      purchaseQuotes: [quote, ...list],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: quote };
  },

  async createPurchaseOrder(
    input: {
      supplierId: EntityId;
      destinationLocationId: EntityId;
      ownership: MaterialOwnershipType;
      requisitionId?: EntityId;
      quoteId?: EntityId;
      items: Array<{
        productId: EntityId;
        variantId?: EntityId;
        orderedPurchaseQty: number;
        purchaseUnit: InventoryUnit;
        conversionToConsumptionFactor: number;
        unitPurchasePriceCents: MoneyCents;
        discountCents?: MoneyCents;
        directExpenseCents?: MoneyCents;
        nonRecoverableTaxesCents?: MoneyCents;
        notes?: string;
      }>;
      orderDiscountCents?: MoneyCents;
      freightCents?: MoneyCents;
      otherExpensesCents?: MoneyCents;
      orderNonRecoverableTaxesCents?: MoneyCents;
      costAllocationCriterion?: CostAllocationCriterion;
      paymentTerms: string;
      expectedDeliveryDate?: string;
      status?: PurchaseOrderStatus;
      notes?: string;
    },
    actor: InventoryActor
  ): Promise<RepositoryResult<PurchaseOrder>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (input.expectedDeliveryDate && !isValidCivilIsoDate(input.expectedDeliveryDate)) {
      return { ok: false, error: 'Data prevista de entrega inválida.' };
    }
    const supplier = (store.suppliers ?? []).find((s) => s.id === input.supplierId);
    if (!supplier) return { ok: false, error: 'Fornecedor não encontrado.' };

    const alloc = allocatePurchaseOrderCosts({
      items: input.items.map((it) => ({
        id: generateUuid(),
        productId: it.productId,
        variantId: it.variantId || undefined,
        orderedPurchaseQty: it.orderedPurchaseQty,
        purchaseUnit: it.purchaseUnit,
        conversionToConsumptionFactor: it.conversionToConsumptionFactor,
        unitPurchasePriceCents: it.unitPurchasePriceCents,
        discountCents: it.discountCents ?? 0,
        directExpenseCents: it.directExpenseCents ?? 0,
        nonRecoverableTaxesCents: it.nonRecoverableTaxesCents ?? 0,
        notes: it.notes,
      })),
      orderDiscountCents: input.orderDiscountCents ?? 0,
      freightCents: input.freightCents ?? 0,
      otherExpensesCents: input.otherExpensesCents ?? 0,
      orderNonRecoverableTaxesCents: input.orderNonRecoverableTaxesCents ?? 0,
      criterion: input.costAllocationCriterion ?? 'proporcional_valor',
    });

    if (!alloc.ok) return { ok: false, error: alloc.error };
    if (!alloc.result.sumCheckMatches) {
      return {
        ok: false,
        error: 'Falha na conferência do rateio de custos de aquisição do pedido.',
      };
    }

    const list = store.purchaseOrders ?? [];
    const now = new Date().toISOString();
    const order: PurchaseOrder = {
      id: generateUuid(),
      code: nextSequentialCode(
        list.map((o) => o.code),
        'PED'
      ),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      supplierId: input.supplierId,
      destinationLocationId: input.destinationLocationId,
      ownership: input.ownership,
      requisitionId: input.requisitionId || undefined,
      quoteId: input.quoteId || undefined,
      items: alloc.result.items,
      productsGrossCents: alloc.result.productsGrossCents,
      orderDiscountCents: alloc.result.orderDiscountCents,
      freightCents: alloc.result.freightCents,
      otherExpensesCents: alloc.result.otherExpensesCents,
      nonRecoverableTaxesCents: alloc.result.nonRecoverableTaxesCents,
      totalOrderCents: alloc.result.totalOrderCents,
      costAllocationCriterion: input.costAllocationCriterion ?? 'proporcional_valor',
      paymentTerms: input.paymentTerms.trim() || 'A combinar',
      expectedDeliveryDate: input.expectedDeliveryDate || undefined,
      status: input.status ?? 'confirmado',
      linkedPayableIds: [],
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    // Marcar solicitação/cotação de origem como convertidas (decisão explícita do usuário)
    const nextRequisitions = (store.purchaseRequisitions ?? []).map((r) =>
      r.id === input.requisitionId
        ? {
            ...r,
            status: 'convertida_pedido' as const,
            convertedPurchaseOrderId: order.id,
            updatedAt: now,
          }
        : r
    );
    const nextQuotes = (store.purchaseQuotes ?? []).map((q) =>
      q.id === input.quoteId
        ? {
            ...q,
            selectedByUser: true,
            selectedAt: now,
            selectedByName: actor.name,
            convertedPurchaseOrderId: order.id,
            updatedAt: now,
          }
        : q
    );

    // IMPORTANTE: Confirmar um pedido NÃO gera entrada física de estoque!
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      purchaseOrders: [order, ...list],
      purchaseRequisitions: nextRequisitions,
      purchaseQuotes: nextQuotes,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: order };
  },

  async updatePurchaseOrderStatus(
    orderId: EntityId,
    status: PurchaseOrderStatus
  ): Promise<RepositoryResult<PurchaseOrder>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const list = store.purchaseOrders ?? [];
    const target = list.find((o) => o.id === orderId);
    if (!target) return { ok: false, error: 'Pedido de compra não encontrado.' };

    const updated: PurchaseOrder = {
      ...target,
      status,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      purchaseOrders: list.map((o) => (o.id === orderId ? updated : o)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async registerPurchaseReceipt(
    input: {
      purchaseOrderId: EntityId;
      receiptIdempotencyKey: string;
      receivedDate: string;
      destinationLocationId?: EntityId;
      invoiceReferenceDemo?: string;
      divergenceSummary?: string;
      notes?: string;
      items: Array<{
        purchaseOrderItemId: EntityId;
        receivedPurchaseQty: number;
        lotNumber?: string;
        manufacturingDate?: string;
        expirationDate?: string;
        expirationNotApplicable?: boolean;
        serialNumbers?: string[];
        divergenceNotes?: string;
      }>;
    },
    actor: InventoryActor
  ): Promise<RepositoryResult<{ receipt: PurchaseReceipt; updatedOrder: PurchaseOrder }>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!isValidCivilIsoDate(input.receivedDate)) {
      return { ok: false, error: 'Data efetiva de recebimento inválida.' };
    }
    if (!input.receiptIdempotencyKey.trim()) {
      return { ok: false, error: 'Chave de identificação do recebimento ausente.' };
    }
    if (input.items.length === 0) {
      return { ok: false, error: 'Informe ao menos um item efetivamente recebido.' };
    }

    const orders = store.purchaseOrders ?? [];
    const order = orders.find((o) => o.id === input.purchaseOrderId);
    if (!order) return { ok: false, error: 'Pedido de compra não encontrado.' };
    if (order.status === 'cancelado' || order.status === 'rascunho') {
      return {
        ok: false,
        error: 'Não é possível registrar recebimento para pedidos cancelados ou em rascunho.',
      };
    }

    const existingReceipts = store.purchaseReceipts ?? [];
    if (
      isDuplicateReceiptKey(
        existingReceipts,
        store.selectedOrganizationId,
        order.id,
        input.receiptIdempotencyKey
      )
    ) {
      return {
        ok: false,
        error:
          'Este recebimento já foi registrado anteriormente. Duplicidade de recebimento bloqueada.',
      };
    }

    const destLocationId = input.destinationLocationId || order.destinationLocationId;
    const now = new Date().toISOString();
    const receiptId = generateUuid();
    const nextLots = [...(store.inventoryLots ?? [])];
    const nextSerials = [...(store.inventorySerialItems ?? [])];
    const newMovements: InventoryMovement[] = [];
    const receiptItems: PurchaseReceiptItem[] = [];
    const orderItemDeltaMap = new Map<EntityId, number>();

    for (const reqItem of input.items) {
      const orderItem = order.items.find((oi) => oi.id === reqItem.purchaseOrderItemId);
      if (!orderItem) {
        return { ok: false, error: 'Item do pedido de compra não localizado.' };
      }

      const qtyCheck = validatePurchaseReceiptItemQty({
        orderItem,
        receivedPurchaseQty: reqItem.receivedPurchaseQty,
      });
      if (!qtyCheck.ok) return { ok: false, error: qtyCheck.error };

      const product = (store.inventoryProducts ?? []).find((p) => p.id === orderItem.productId);
      if (!product) return { ok: false, error: 'Produto do pedido não encontrado no catálogo.' };

      const receivedConsQty = qtyCheck.receivedConsumptionQty;
      const effectiveUnitCost = isOwnStockOwnership(order.ownership)
        ? orderItem.unitConsumptionCostCents
        : 0;
      const totalCostCents = computeConsumptionCostCents(receivedConsQty, effectiveUnitCost);

      // Lote (criar novo ou reutilizar existente do mesmo produto + número de lote)
      let lotId: EntityId | undefined;
      if (reqItem.lotNumber?.trim()) {
        if (
          reqItem.expirationDate &&
          !reqItem.expirationNotApplicable &&
          !isValidCivilIsoDate(reqItem.expirationDate)
        ) {
          return { ok: false, error: `Data de validade inválida no lote ${reqItem.lotNumber}.` };
        }
        const newLot: InventoryLot = {
          id: generateUuid(),
          organizationId: store.selectedOrganizationId,
          productId: product.id,
          variantId: orderItem.variantId,
          lotNumber: reqItem.lotNumber.trim(),
          manufacturer: product.manufacturer,
          manufacturingDate: reqItem.manufacturingDate || undefined,
          expirationDate: reqItem.expirationNotApplicable
            ? undefined
            : reqItem.expirationDate || undefined,
          expirationNotApplicable: Boolean(
            reqItem.expirationNotApplicable || product.expirationNotApplicable
          ),
          acquisitionDate: input.receivedDate,
          supplierId: order.supplierId,
          receivedQty: receivedConsQty,
          unitAcquisitionCostCents: effectiveUnitCost,
          initialLocationId: destLocationId,
          ownership: order.ownership,
          status: 'disponivel',
          statusHistory: [],
          createdAt: now,
          updatedAt: now,
        };
        nextLots.unshift(newLot);
        lotId = newLot.id;
      } else if (product.controlLot) {
        return {
          ok: false,
          error: `O produto "${product.name}" exige identificação de lote no recebimento.`,
        };
      }

      for (const rawSn of reqItem.serialNumbers ?? []) {
        const sn = rawSn.trim();
        if (!sn) continue;
        const snCheck = validateSerialUniqueness({
          existingSerials: nextSerials,
          organizationId: store.selectedOrganizationId,
          productId: product.id,
          serialNumber: sn,
        });
        if (!snCheck.ok) return { ok: false, error: snCheck.error };
        nextSerials.unshift({
          id: generateUuid(),
          organizationId: store.selectedOrganizationId,
          productId: product.id,
          variantId: orderItem.variantId,
          lotId,
          serialNumber: sn,
          udiCode: product.udiCode,
          locationId: destLocationId,
          ownership: order.ownership,
          unitAcquisitionCostCents: effectiveUnitCost,
          status: 'disponivel',
          createdAt: now,
          updatedAt: now,
        });
      }

      const movId = generateUuid();
      newMovements.push({
        id: movId,
        organizationId: store.selectedOrganizationId,
        productId: product.id,
        variantId: orderItem.variantId,
        lotId,
        locationId: destLocationId,
        destinationLocationId: destLocationId,
        ownership: order.ownership,
        movementType: 'entrada_compra',
        quantity: receivedConsQty,
        signedDeltaQty: receivedConsQty,
        unit: product.consumptionUnit,
        originalInputQty: roundQty4(reqItem.receivedPurchaseQty),
        originalInputUnit: orderItem.purchaseUnit,
        unitCostCentsSnapshot: effectiveUnitCost,
        totalCostCentsSnapshot: totalCostCents,
        movementDate: input.receivedDate,
        recordedAt: now,
        responsibleProfessionalId: actor.professionalId,
        responsibleNameSnapshot: actor.name,
        originType: 'compra_recebimento',
        originId: receiptId,
        purchaseOrderId: order.id,
        purchaseReceiptId: receiptId,
        justification: `Recebimento do pedido ${order.code} (${reqItem.receivedPurchaseQty} ${orderItem.purchaseUnit} = ${receivedConsQty} ${product.consumptionUnit})`,
        notes: reqItem.divergenceNotes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      });

      receiptItems.push({
        id: generateUuid(),
        purchaseOrderItemId: orderItem.id,
        productId: product.id,
        variantId: orderItem.variantId,
        receivedPurchaseQty: roundQty4(reqItem.receivedPurchaseQty),
        purchaseUnit: orderItem.purchaseUnit,
        receivedConsumptionQty: receivedConsQty,
        unitConsumptionCostCents: effectiveUnitCost,
        totalCostCents,
        lotId,
        lotNumber: reqItem.lotNumber?.trim() || undefined,
        manufacturingDate: reqItem.manufacturingDate || undefined,
        expirationDate: reqItem.expirationDate || undefined,
        expirationNotApplicable: reqItem.expirationNotApplicable,
        serialNumbers: reqItem.serialNumbers?.filter((s) => s.trim()),
        divergenceNotes: reqItem.divergenceNotes?.trim() || undefined,
      });

      orderItemDeltaMap.set(
        orderItem.id,
        roundQty4((orderItemDeltaMap.get(orderItem.id) ?? 0) + receivedConsQty)
      );
    }

    const updatedOrderItems = order.items.map((oi) => {
      const added = orderItemDeltaMap.get(oi.id) ?? 0;
      return {
        ...oi,
        receivedConsumptionQty: roundQty4(oi.receivedConsumptionQty + added),
      };
    });

    const allReceived = updatedOrderItems.every(
      (oi) => oi.receivedConsumptionQty >= oi.orderedConsumptionQty
    );

    const updatedOrder: PurchaseOrder = {
      ...order,
      items: updatedOrderItems,
      status: allReceived ? 'recebido' : 'parcialmente_recebido',
      updatedAt: now,
    };

    const receipt: PurchaseReceipt = {
      id: receiptId,
      code: nextSequentialCode(
        existingReceipts.map((r) => r.code),
        'REC'
      ),
      organizationId: store.selectedOrganizationId,
      purchaseOrderId: order.id,
      supplierId: order.supplierId,
      destinationLocationId: destLocationId,
      receiptIdempotencyKey: input.receiptIdempotencyKey.trim(),
      receivedDate: input.receivedDate,
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      invoiceReferenceDemo: input.invoiceReferenceDemo?.trim() || undefined,
      divergenceSummary: input.divergenceSummary?.trim() || undefined,
      items: receiptItems,
      generatedMovementIds: newMovements.map((m) => m.id),
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryLots: nextLots,
      inventorySerialItems: nextSerials,
      inventoryMovements: [...newMovements, ...(store.inventoryMovements ?? [])],
      purchaseOrders: orders.map((o) => (o.id === order.id ? updatedOrder : o)),
      purchaseReceipts: [receipt, ...existingReceipts],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: { receipt, updatedOrder } };
  },

  /**
   * Gera Contas a Pagar vinculada ao Pedido de Compra mediante confirmação explícita.
   * Reutiliza store.payableTitles, permite à vista, entrada + parcelas e vencimentos personalizados,
   * e bloqueia geração duplicada para a mesma obrigação.
   */
  async generatePayableFromPurchaseOrder(input: {
    purchaseOrderId: EntityId;
    explicitUserConfirmed: boolean;
    categoryId: EntityId;
    costCenterId?: EntityId;
    issueDate: string;
    installments: Array<{ dueDate: string; amountCents: MoneyCents; label?: string }>;
    notes?: string;
  }): Promise<RepositoryResult<PayableTitle[]>> {
    if (!input.explicitUserConfirmed) {
      return {
        ok: false,
        error: 'É necessária confirmação explícita do usuário para gerar obrigações em Contas a Pagar.',
      };
    }
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const orders = store.purchaseOrders ?? [];
    const order = orders.find((o) => o.id === input.purchaseOrderId);
    if (!order) return { ok: false, error: 'Pedido de compra não encontrado.' };
    if (order.status === 'cancelado') {
      return { ok: false, error: 'Não é possível gerar contas a pagar para um pedido cancelado.' };
    }

    const existingPayables = store.payableTitles ?? [];
    if (hasActivePayableForPurchaseOrder(order, existingPayables)) {
      return {
        ok: false,
        error:
          'Este pedido de compra já possui obrigação financeira ativa vinculada em Contas a Pagar. Geração duplicada bloqueada.',
      };
    }

    if (!isValidCivilIsoDate(input.issueDate)) {
      return { ok: false, error: 'Data de emissão inválida.' };
    }
    if (input.installments.length === 0) {
      return { ok: false, error: 'Informe ao menos uma parcela/vencimento.' };
    }

    let sumInstallments = 0;
    for (const inst of input.installments) {
      if (!isValidCivilIsoDate(inst.dueDate)) {
        return { ok: false, error: `Data de vencimento inválida (${inst.dueDate}).` };
      }
      if (!isSafeMoneyCents(inst.amountCents) || inst.amountCents <= 0) {
        return { ok: false, error: 'Todos os valores de parcelas devem ser maiores que zero.' };
      }
      sumInstallments += inst.amountCents;
    }
    if (sumInstallments !== order.totalOrderCents) {
      return {
        ok: false,
        error: `A soma das parcelas (${sumInstallments} centavos) deve coincidir exatamente com o total do pedido (${order.totalOrderCents} centavos).`,
      };
    }

    const supplier = (store.suppliers ?? []).find((s) => s.id === order.supplierId);
    const now = new Date().toISOString();

    const createdPayables: PayableTitle[] = input.installments.map((inst, idx) => ({
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      supplierId: order.supplierId,
      supplierNameSnapshot: supplier?.tradeName ?? supplier?.name ?? 'Fornecedor',
      categoryId: input.categoryId,
      costCenterId: input.costCenterId || undefined,
      expenseBehavior: 'variable',
      description:
        input.installments.length === 1
          ? `Compra de Estoque ${order.code}${inst.label ? ` — ${inst.label}` : ''}`
          : `Compra de Estoque ${order.code} — Parcela ${idx + 1}/${input.installments.length}${
              inst.label ? ` (${inst.label})` : ''
            }`,
      amountCents: Math.round(inst.amountCents),
      issueDate: input.issueDate,
      competenceDate: input.issueDate,
      dueDate: inst.dueDate,
      paidAmountCents: 0,
      status: 'aberto',
      purchaseOrderId: order.id,
      isInventoryAcquisition: true,
      notes:
        input.notes?.trim() ||
        `Obrigação financeira gerada do pedido ${order.code} (aquisição de estoque — separada do custo econômico de consumo clínico).`,
      createdAt: now,
      updatedAt: now,
    }));

    const updatedOrder: PurchaseOrder = {
      ...order,
      linkedPayableIds: createdPayables.map((p) => p.id),
      financialObligationGeneratedAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      payableTitles: [...createdPayables, ...existingPayables],
      purchaseOrders: orders.map((o) => (o.id === order.id ? updatedOrder : o)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: createdPayables };
  },

  // =========================================================================
  // 012-F — INVENTÁRIO E CONCILIAÇÃO
  // =========================================================================

  async createInventoryCount(
    input: {
      referenceDate: string;
      scopeType: InventoryCountScopeType;
      scopeLocationId?: EntityId;
      scopeCategory?: InventoryCategory;
      scopeProductId?: EntityId;
      scopeLotId?: EntityId;
      notes?: string;
    },
    actor: InventoryActor
  ): Promise<RepositoryResult<InventoryCount>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!isValidCivilIsoDate(input.referenceDate)) {
      return { ok: false, error: 'Data de referência do inventário inválida.' };
    }

    const orgId = store.selectedOrganizationId;
    const products = store.inventoryProducts ?? [];
    const productMap = new Map(products.map((p) => [p.id, p]));
    const lotsMap = new Map((store.inventoryLots ?? []).map((l) => [l.id, l]));

    const buckets = buildStockBalanceBuckets({
      movements: store.inventoryMovements ?? [],
      reservations: store.inventoryReservations ?? [],
      organizationId: orgId,
      includeZero: false,
    });

    const filteredBuckets = buckets.filter((b) => {
      if (input.scopeType === 'local' && input.scopeLocationId && b.locationId !== input.scopeLocationId) {
        return false;
      }
      if (input.scopeType === 'categoria' && input.scopeCategory) {
        const prod = productMap.get(b.productId);
        if (!prod || prod.category !== input.scopeCategory) return false;
      }
      if (input.scopeType === 'produto' && input.scopeProductId && b.productId !== input.scopeProductId) {
        return false;
      }
      if (input.scopeType === 'lote' && input.scopeLotId && b.lotId !== input.scopeLotId) {
        return false;
      }
      return true;
    });

    const now = new Date().toISOString();
    const items: InventoryCountItem[] = filteredBuckets.map((b) => {
      const prod = productMap.get(b.productId);
      const lot = b.lotId ? lotsMap.get(b.lotId) : undefined;
      const unitCost = prod
        ? resolveUnitCostForConsumption({
            store,
            product: prod,
            variantId: b.variantId,
            lot,
            ownership: b.ownership,
          })
        : 0;
      return {
        id: generateUuid(),
        productId: b.productId,
        variantId: b.variantId,
        lotId: b.lotId,
        locationId: b.locationId,
        ownership: b.ownership,
        unit: prod?.consumptionUnit ?? 'unidade',
        recordedQtyAtSnapshot: b.physicalQty,
        countedQty: null,
        divergenceQty: 0,
        unitCostCentsSnapshot: unitCost,
      };
    });

    const list = store.inventoryCounts ?? [];
    const count: InventoryCount = {
      id: generateUuid(),
      code: nextSequentialCode(
        list.map((c) => c.code),
        'INV'
      ),
      organizationId: orgId,
      referenceDate: input.referenceDate,
      snapshotTakenAt: now,
      scopeType: input.scopeType,
      scopeLocationId: input.scopeLocationId || undefined,
      scopeCategory: input.scopeCategory || undefined,
      scopeProductId: input.scopeProductId || undefined,
      scopeLotId: input.scopeLotId || undefined,
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      status: 'em_contagem',
      items,
      adjustmentsApplied: false,
      generatedAdjustmentMovementIds: [],
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryCounts: [count, ...list],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: count };
  },

  /**
   * Salva contagens em rascunho / revisão. JAMAIS modifica saldos de estoque.
   */
  async saveInventoryCountDraft(
    countId: EntityId,
    updates: Array<{ itemId: EntityId; countedQty: number | null; justification?: string }>,
    nextStatus: 'em_contagem' | 'em_revisao' | 'cancelado' = 'em_revisao'
  ): Promise<RepositoryResult<InventoryCount>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const list = store.inventoryCounts ?? [];
    const target = list.find((c) => c.id === countId);
    if (!target) return { ok: false, error: 'Inventário não encontrado.' };
    if (target.status === 'concluido' || target.adjustmentsApplied) {
      return { ok: false, error: 'Inventário já concluído não pode ser editado.' };
    }

    const updateMap = new Map(updates.map((u) => [u.itemId, u]));
    const nextItems: InventoryCountItem[] = target.items.map((item) => {
      const upd = updateMap.get(item.id);
      if (!upd) return item;
      const countedQty =
        upd.countedQty !== null && Number.isFinite(upd.countedQty) && upd.countedQty >= 0
          ? roundQty4(upd.countedQty)
          : null;
      const divergenceQty =
        countedQty !== null ? roundQty4(countedQty - item.recordedQtyAtSnapshot) : 0;
      return {
        ...item,
        countedQty,
        divergenceQty,
        justification: upd.justification?.trim() || item.justification,
      };
    });

    const updated: InventoryCount = {
      ...target,
      status: nextStatus,
      items: nextItems,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryCounts: list.map((c) => (c.id === countId ? updated : c)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  /**
   * Conclui inventário e gera movimentações de ajuste UMA ÚNICA VEZ.
   * Revalida saldos caso tenham ocorrido movimentações entre o snapshot e a conclusão.
   */
  async concludeInventoryCount(
    countId: EntityId,
    generalJustification: string,
    actor: InventoryActor,
    options?: { allowRebaseToCurrentBalance?: boolean }
  ): Promise<RepositoryResult<{ count: InventoryCount; adjustmentMovements: InventoryMovement[] }>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!generalJustification.trim()) {
      return { ok: false, error: 'Informe a justificativa obrigatória para concluir o inventário.' };
    }

    const list = store.inventoryCounts ?? [];
    const target = list.find((c) => c.id === countId);
    if (!target) return { ok: false, error: 'Inventário não encontrado.' };

    if (target.status === 'concluido' || target.adjustmentsApplied) {
      return {
        ok: false,
        error:
          'Os ajustes deste inventário já foram aplicados anteriormente. Aplicação duplicada bloqueada.',
      };
    }
    if (target.status === 'cancelado') {
      return { ok: false, error: 'Inventário cancelado não pode ser concluído.' };
    }

    const uncounted = target.items.filter((it) => it.countedQty === null);
    if (uncounted.length > 0) {
      return {
        ok: false,
        error: `Existem ${uncounted.length} item(ns) ainda sem quantidade física contada.`,
      };
    }

    const staleWarnings = detectStaleInventoryCountItems(target, store.inventoryMovements ?? []);
    if (staleWarnings.length > 0 && !options?.allowRebaseToCurrentBalance) {
      return {
        ok: false,
        error: `Ocorreram movimentações após o início da contagem em ${staleWarnings.length} item(ns). Revalide os saldos atuais antes de confirmar a conciliação.`,
      };
    }

    const now = new Date().toISOString();
    const adjustmentMovements: InventoryMovement[] = [];
    const updatedItems: InventoryCountItem[] = target.items.map((item) => {
      const currentDerived = derivePhysicalBalanceQty(store.inventoryMovements ?? [], {
        organizationId: target.organizationId,
        productId: item.productId,
        variantId: item.variantId ?? null,
        locationId: item.locationId,
        lotId: item.lotId ?? null,
        ownership: item.ownership,
      });

      const counted = item.countedQty as number;
      const diff = roundQty4(counted - currentDerived);
      if (diff === 0) {
        return {
          ...item,
          recordedQtyAtSnapshot: currentDerived,
          divergenceQty: 0,
        };
      }

      const movId = generateUuid();
      const absQty = Math.abs(diff);
      const isPositive = diff > 0;

      adjustmentMovements.push({
        id: movId,
        organizationId: target.organizationId,
        productId: item.productId,
        variantId: item.variantId,
        lotId: item.lotId,
        locationId: item.locationId,
        sourceLocationId: isPositive ? undefined : item.locationId,
        destinationLocationId: isPositive ? item.locationId : undefined,
        ownership: item.ownership,
        movementType: isPositive ? 'ajuste_positivo' : 'ajuste_negativo',
        quantity: absQty,
        signedDeltaQty: diff,
        unit: item.unit,
        unitCostCentsSnapshot: item.unitCostCentsSnapshot,
        totalCostCentsSnapshot: computeConsumptionCostCents(absQty, item.unitCostCentsSnapshot),
        movementDate: target.referenceDate,
        recordedAt: now,
        responsibleProfessionalId: actor.professionalId,
        responsibleNameSnapshot: actor.name,
        originType: 'inventario',
        originId: target.id,
        inventoryCountId: target.id,
        lossReason: isPositive ? undefined : 'divergencia_inventario',
        justification:
          item.justification?.trim() ||
          `Ajuste de inventário ${target.code}: ${generalJustification.trim()}`,
        createdAt: now,
        updatedAt: now,
      });

      return {
        ...item,
        recordedQtyAtSnapshot: currentDerived,
        divergenceQty: diff,
        adjustedMovementId: movId,
      };
    });

    const concludedCount: InventoryCount = {
      ...target,
      status: 'concluido',
      items: updatedItems,
      adjustmentsApplied: true,
      adjustmentsAppliedAt: now,
      generatedAdjustmentMovementIds: adjustmentMovements.map((m) => m.id),
      generalJustification: generalJustification.trim(),
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryCounts: list.map((c) => (c.id === countId ? concludedCount : c)),
      inventoryMovements: [...adjustmentMovements, ...(store.inventoryMovements ?? [])],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: { count: concludedCount, adjustmentMovements } };
  },

  // =========================================================================
  // 012-G — CONSUMO CLÍNICO / CIRÚRGICO, PENDÊNCIAS E RETORNO DE NÃO UTILIZADOS
  // =========================================================================

  async recordClinicalConsumption(
    input: {
      productId: EntityId;
      variantId?: EntityId;
      lotId?: EntityId;
      serialItemId?: EntityId;
      locationId: EntityId;
      ownership: MaterialOwnershipType;
      quantity: number;
      movementDate: string;
      originType: 'cirurgia' | 'procedimento' | 'prontuario' | 'manual';
      patientId?: EntityId;
      surgicalCaseId?: EntityId;
      surgicalMaterialItemId?: EntityId;
      procedureId?: EntityId;
      appointmentId?: EntityId;
      clinicalRecordId?: EntityId;
      consumingReservationId?: EntityId;
      explicitConfirmation: boolean;
      /**
       * Quando true, se houver saldo insuficiente ou lote vencido/bloqueado em um procedimento
       * já realizado, preserva a documentação clínica criando uma pendência administrativa
       * de conciliação SEM gerar estoque negativo nem baixa operacional normal.
       */
      allowClinicalPendingOnIssue?: boolean;
      justification: string;
      notes?: string;
    },
    actor: InventoryActor,
    options?: InventoryWriteOptions
  ): Promise<
    RepositoryResult<{
      mode: 'deducted' | 'pending_reconciliation';
      movement?: InventoryMovement;
      pendingItem?: InventoryConsumptionPendingItem;
    }>
  > {
    const guardError = guardInventoryWrite(options);
    if (guardError) return { ok: false, error: guardError };

    if (!input.explicitConfirmation) {
      return {
        ok: false,
        error: 'É necessária confirmação explícita antes de gerar baixa de consumo no estoque.',
      };
    }

    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    if (!isValidPositiveQty(input.quantity)) {
      return { ok: false, error: 'A quantidade consumida deve ser maior que zero.' };
    }
    if (!isValidCivilIsoDate(input.movementDate)) {
      return { ok: false, error: 'Data do consumo inválida.' };
    }

    const product = (store.inventoryProducts ?? []).find(
      (p) => p.id === input.productId && p.organizationId === store.selectedOrganizationId
    );
    if (!product) return { ok: false, error: 'Produto não encontrado na organização ativa.' };

    // Impedir baixa duplicada do mesmo registro clínico / material cirúrgico
    if (input.surgicalMaterialItemId) {
      const alreadyDeducted = (store.inventoryMovements ?? []).some(
        (m) =>
          m.surgicalMaterialItemId === input.surgicalMaterialItemId &&
          m.movementType === 'saida_consumo' &&
          !m.isReversed
      );
      if (alreadyDeducted) {
        return {
          ok: false,
          error:
            'Já existe baixa de estoque ativa vinculada a este registro cirúrgico. Baixa duplicada bloqueada.',
        };
      }
    }

    const lot = input.lotId
      ? (store.inventoryLots ?? []).find((l) => l.id === input.lotId)
      : undefined;
    const serial = input.serialItemId
      ? (store.inventorySerialItems ?? []).find((s) => s.id === input.serialItemId)
      : undefined;

    const unitCostCents = resolveUnitCostForConsumption({
      store,
      product,
      variantId: input.variantId,
      lot,
      serialItem: serial,
      ownership: input.ownership,
    });
    const qty = roundQty4(input.quantity);
    const totalCostCents = computeConsumptionCostCents(qty, unitCostCents);
    const now = new Date().toISOString();

    // 1. Verificar elegibilidade operacional do lote (vencido / quarentena / interditado / recolhimento)
    if (lot) {
      const lotCheck = validateLotOperationalUse(lot, input.movementDate);
      if (!lotCheck.ok) {
        if (!input.allowClinicalPendingOnIssue) {
          return { ok: false, error: lotCheck.error };
        }
        const pending: InventoryConsumptionPendingItem = {
          id: generateUuid(),
          organizationId: store.selectedOrganizationId,
          productId: product.id,
          variantId: input.variantId || undefined,
          lotId: lot.id,
          lotNumberSnapshot: lot.lotNumber,
          locationId: input.locationId,
          ownership: input.ownership,
          quantity: qty,
          unit: product.consumptionUnit,
          estimatedUnitCostCents: unitCostCents,
          estimatedTotalCostCents: totalCostCents,
          patientId: input.patientId,
          surgicalCaseId: input.surgicalCaseId,
          surgicalMaterialItemId: input.surgicalMaterialItemId,
          procedureId: input.procedureId,
          clinicalRecordId: input.clinicalRecordId,
          responsibleProfessionalId: actor.professionalId,
          responsibleNameSnapshot: actor.name,
          recordedDate: input.movementDate,
          reason:
            lotCheck.code === 'lote_vencido'
              ? 'lote_vencido_documentacao_historica'
              : 'lote_indisponivel_documentacao_historica',
          availableQtyAtRecordTime: 0,
          status: 'pendente_conciliacao',
          notes: `${lotCheck.error} | Registro histórico preservado: ${input.justification.trim()}`,
          createdAt: now,
          updatedAt: now,
        };

        const saveRes = await clinicStoreRepository.saveStore({
          ...store,
          inventoryConsumptionPendings: [
            pending,
            ...(store.inventoryConsumptionPendings ?? []),
          ],
        });
        if (!saveRes.ok) return { ok: false, error: saveRes.error };
        return { ok: true, data: { mode: 'pending_reconciliation', pendingItem: pending } };
      }
    }

    // 2. Verificar saldo disponível (prevenção estrita de estoque negativo)
    const availCheck = validateSufficientStock({
      movements: store.inventoryMovements ?? [],
      reservations: store.inventoryReservations ?? [],
      organizationId: store.selectedOrganizationId,
      productId: product.id,
      variantId: input.variantId ?? null,
      locationId: input.locationId,
      lotId: input.lotId ?? null,
      ownership: input.ownership,
      requestedQty: qty,
      consumingReservationId: input.consumingReservationId,
    });

    if (!availCheck.ok) {
      if (!input.allowClinicalPendingOnIssue) {
        return { ok: false, error: availCheck.error };
      }

      // Preserva o registro clínico e gera pendência administrativa SEM estoque negativo
      const pending: InventoryConsumptionPendingItem = {
        id: generateUuid(),
        organizationId: store.selectedOrganizationId,
        productId: product.id,
        variantId: input.variantId || undefined,
        lotId: lot?.id,
        lotNumberSnapshot: lot?.lotNumber,
        locationId: input.locationId,
        ownership: input.ownership,
        quantity: qty,
        unit: product.consumptionUnit,
        estimatedUnitCostCents: unitCostCents,
        estimatedTotalCostCents: totalCostCents,
        patientId: input.patientId,
        surgicalCaseId: input.surgicalCaseId,
        surgicalMaterialItemId: input.surgicalMaterialItemId,
        procedureId: input.procedureId,
        clinicalRecordId: input.clinicalRecordId,
        responsibleProfessionalId: actor.professionalId,
        responsibleNameSnapshot: actor.name,
        recordedDate: input.movementDate,
        reason: 'saldo_insuficiente',
        availableQtyAtRecordTime: availCheck.availableQty,
        status: 'pendente_conciliacao',
        notes: `${availCheck.error} | ${input.justification.trim()}`,
        createdAt: now,
        updatedAt: now,
      };

      const saveRes = await clinicStoreRepository.saveStore({
        ...store,
        inventoryConsumptionPendings: [pending, ...(store.inventoryConsumptionPendings ?? [])],
      });
      if (!saveRes.ok) return { ok: false, error: saveRes.error };
      return { ok: true, data: { mode: 'pending_reconciliation', pendingItem: pending } };
    }

    // 3. Baixa normal validada — congela custo unitário e custo total no momento do consumo
    const movement: InventoryMovement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      productId: product.id,
      variantId: input.variantId || undefined,
      lotId: lot?.id,
      serialItemId: serial?.id,
      locationId: input.locationId,
      sourceLocationId: input.locationId,
      ownership: input.ownership,
      movementType: 'saida_consumo',
      quantity: qty,
      signedDeltaQty: -qty,
      unit: product.consumptionUnit,
      unitCostCentsSnapshot: unitCostCents,
      totalCostCentsSnapshot: totalCostCents,
      movementDate: input.movementDate,
      recordedAt: now,
      responsibleProfessionalId: actor.professionalId,
      responsibleNameSnapshot: actor.name,
      originType: input.originType,
      originId: input.surgicalCaseId ?? input.clinicalRecordId ?? input.procedureId,
      patientId: input.patientId,
      surgicalCaseId: input.surgicalCaseId,
      surgicalMaterialItemId: input.surgicalMaterialItemId,
      procedureId: input.procedureId,
      appointmentId: input.appointmentId,
      clinicalRecordId: input.clinicalRecordId,
      justification: input.justification.trim() || 'Consumo registrado em atendimento',
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const nextReservations = (store.inventoryReservations ?? []).map((r) =>
      r.id === input.consumingReservationId
        ? {
            ...r,
            status: 'consumida' as const,
            linkedConsumptionMovementId: movement.id,
            updatedAt: now,
          }
        : r
    );

    const nextSerials = (store.inventorySerialItems ?? []).map((s) =>
      s.id === serial?.id
        ? {
            ...s,
            status: 'consumido' as const,
            linkedPatientId: input.patientId,
            linkedSurgicalCaseId: input.surgicalCaseId,
            linkedConsumptionMovementId: movement.id,
            updatedAt: now,
          }
        : s
    );

    // Atualizar status do lote para esgotado se saldo chegar a 0
    const updatedMovements = [movement, ...(store.inventoryMovements ?? [])];
    const nextLots = (store.inventoryLots ?? []).map((l) => {
      if (l.id !== lot?.id) return l;
      const remaining = derivePhysicalBalanceQty(updatedMovements, {
        organizationId: store.selectedOrganizationId,
        lotId: l.id,
      });
      if (remaining <= 0 && l.status === 'disponivel') {
        return { ...l, status: 'esgotado' as const, updatedAt: now };
      }
      return l;
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryMovements: updatedMovements,
      inventoryReservations: nextReservations,
      inventorySerialItems: nextSerials,
      inventoryLots: nextLots,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: { mode: 'deducted', movement } };
  },

  async resolvePendingConsumption(
    pendingId: EntityId,
    resolutionNotes: string,
    actor: InventoryActor
  ): Promise<RepositoryResult<InventoryConsumptionPendingItem>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const list = store.inventoryConsumptionPendings ?? [];
    const target = list.find((p) => p.id === pendingId);
    if (!target) return { ok: false, error: 'Pendência de conciliação não encontrada.' };
    if (target.status !== 'pendente_conciliacao') {
      return { ok: false, error: 'Esta pendência já foi tratada.' };
    }

    const now = new Date().toISOString();
    const updated: InventoryConsumptionPendingItem = {
      ...target,
      status: 'conciliado',
      reconciledAt: now,
      reconciledByName: actor.name,
      resolutionNotes: resolutionNotes.trim() || 'Conciliado administrativamente.',
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryConsumptionPendings: list.map((p) => (p.id === pendingId ? updated : p)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  /**
   * Retorno administrativo de material comprovadamente NÃO utilizado e íntegro ao estoque.
   * Exige confirmação administrativa explícita (nunca reutiliza material aberto automaticamente).
   */
  async returnUnusedMaterialToStock(
    input: {
      productId: EntityId;
      variantId?: EntityId;
      lotId?: EntityId;
      locationId: EntityId;
      ownership: MaterialOwnershipType;
      quantity: number;
      movementDate: string;
      administrativeIntegrityConfirmed: boolean;
      justification: string;
    },
    actor: InventoryActor,
    options?: InventoryWriteOptions
  ): Promise<RepositoryResult<InventoryMovement>> {
    const guardError = guardInventoryWrite(options);
    if (guardError) return { ok: false, error: guardError };

    if (!input.administrativeIntegrityConfirmed) {
      return {
        ok: false,
        error:
          'Confirme administrativamente que o material não foi aberto nem utilizado antes de devolvê-lo ao estoque.',
      };
    }

    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const product = (store.inventoryProducts ?? []).find(
      (p) => p.id === input.productId && p.organizationId === store.selectedOrganizationId
    );
    if (!product) return { ok: false, error: 'Produto não encontrado na organização ativa.' };

    const lot = input.lotId
      ? (store.inventoryLots ?? []).find((l) => l.id === input.lotId)
      : undefined;
    const unitCost = resolveUnitCostForConsumption({
      store,
      product,
      variantId: input.variantId,
      lot,
      ownership: input.ownership,
    });

    const res = await this.recordStockEntry(
      {
        productId: input.productId,
        variantId: input.variantId,
        locationId: input.locationId,
        ownership: input.ownership,
        movementType: 'entrada_devolucao',
        inputQty: input.quantity,
        inputUnit: product.consumptionUnit,
        unitConsumptionCostCents: unitCost,
        movementDate: input.movementDate,
        lotId: input.lotId,
        justification: `Devolução administrativa de material não utilizado: ${input.justification.trim()}`,
      },
      actor
    );
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    return { ok: true, data: res.data.movement };
  },

  // =========================================================================
  // CONFIGURAÇÕES DO MÓDULO DE ESTOQUE
  // =========================================================================

  async updateInventorySettings(
    patch: Partial<Omit<InventoryModuleSettings, 'organizationId' | 'updatedAt'>>
  ): Promise<RepositoryResult<InventoryModuleSettings>> {
    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;

    const current: InventoryModuleSettings = store.inventorySettings ?? {
      organizationId: store.selectedOrganizationId,
      expiryAlertDays: { criticalDays: 30, warningDays: 60, noticeDays: 90 },
      customCategories: [],
      customUnits: [],
      defaultCostingMethod: 'custo_medio_ponderado',
      useSpecificCostForTrackedDevices: true,
      updatedAt: new Date().toISOString(),
    };

    const nextExpiry = patch.expiryAlertDays ?? current.expiryAlertDays;
    if (
      nextExpiry.criticalDays <= 0 ||
      nextExpiry.warningDays <= nextExpiry.criticalDays ||
      nextExpiry.noticeDays <= nextExpiry.warningDays
    ) {
      return {
        ok: false,
        error:
          'Os intervalos de validade devem ser crescentes e positivos (ex.: 30 < 60 < 90 dias).',
      };
    }

    const updated: InventoryModuleSettings = {
      ...current,
      ...patch,
      expiryAlertDays: nextExpiry,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventorySettings: updated,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  // =========================================================================
  // HT-DEV-CZ-I009 — EXECUÇÃO DE PROCEDIMENTO + CONSUMO POR FICHA TÉCNICA
  // =========================================================================

  /**
   * Confirma execução clínica de um procedimento e seu consumo real de materiais
   * (próprios da organização e/ou fornecidos por clínica parceira/hospital).
   * - Previne duplicidade por chave de execução (idempotência).
   * - Nunca deduz estoque próprio para materiais fornecidos por parceiros/terceiros.
   * - Rejeita lotes vencidos ou bloqueados no consumo ordinário.
   * - Mantém documentação clínica, consumo de estoque e faturamento totalmente independentes.
   */
  async confirmProcedureMaterialConsumption(
    input: {
      executionKey?: string;
      patientId: EntityId;
      professionalId: EntityId;
      procedureId: EntityId;
      technicalSheetId?: EntityId;
      appointmentId?: EntityId;
      treatmentPlanId?: EntityId;
      treatmentPlanStageId?: EntityId;
      surgicalCaseId?: EntityId;
      serviceLocationId?: EntityId;
      executedAt: string; // YYYY-MM-DD
      productionReferenceCents?: MoneyCents;
      explicitConfirmation: boolean;
      items: Array<{
        productId?: EntityId;
        variantId?: EntityId;
        lotId?: EntityId;
        lotNumberSnapshot?: string;
        locationId?: EntityId;
        ownership: MaterialOwnershipType;
        descriptionSnapshot?: string;
        unit?: InventoryUnit;
        estimatedQty?: number;
        actualQty: number;
        isAdditional?: boolean;
        isUnused?: boolean;
        providedByPartnerLabel?: string;
        notes?: string;
      }>;
      notes?: string;
    },
    actor: InventoryActor,
    options?: InventoryWriteOptions
  ): Promise<
    RepositoryResult<{
      execution: ProcedureExecutionRecord;
      movements: InventoryMovement[];
    }>
  > {
    const guardError = guardInventoryWrite(options);
    if (guardError) return { ok: false, error: guardError };

    if (!input.explicitConfirmation) {
      return {
        ok: false,
        error:
          'Confirmação explícita do profissional é obrigatória antes de registrar consumo de materiais.',
      };
    }
    if (!isValidCivilIsoDate(input.executedAt)) {
      return { ok: false, error: 'Data de execução do procedimento inválida.' };
    }

    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    const patient = store.patients.find(
      (p) => p.id === input.patientId && p.organizationId === orgId
    );
    if (!patient) {
      return { ok: false, error: 'Paciente não encontrado na organização ativa.' };
    }
    const professional = store.professionals.find(
      (pr) => pr.id === input.professionalId && pr.organizationId === orgId
    );
    if (!professional) {
      return { ok: false, error: 'Profissional não encontrado na organização ativa.' };
    }
    const procedure = store.procedures.find(
      (pr) => pr.id === input.procedureId && pr.organizationId === orgId
    );
    if (!procedure) {
      return { ok: false, error: 'Procedimento não encontrado no catálogo da organização ativa.' };
    }

    if (input.appointmentId) {
      const linkedAppt = store.appointments.find(
        (a) => a.id === input.appointmentId && a.organizationId === orgId
      );
      if (!linkedAppt) {
        return { ok: false, error: 'Agendamento vinculado não encontrado na organização ativa.' };
      }
      if (linkedAppt.patientId !== input.patientId) {
        return {
          ok: false,
          error: 'O agendamento vinculado à execução pertence a outro paciente.',
        };
      }
    }
    if (input.treatmentPlanId) {
      const linkedPlan = (store.treatmentPlans ?? []).find(
        (p) => p.id === input.treatmentPlanId && p.organizationId === orgId
      );
      if (!linkedPlan) {
        return {
          ok: false,
          error: 'Plano de tratamento vinculado não encontrado na organização ativa.',
        };
      }
      if (linkedPlan.patientId !== input.patientId) {
        return {
          ok: false,
          error: 'O plano de tratamento vinculado à execução pertence a outro paciente.',
        };
      }
    }
    if (input.treatmentPlanStageId) {
      const stagePlan = (store.treatmentPlans ?? []).find(
        (p) =>
          p.organizationId === orgId &&
          p.stages.some((s) => s.id === input.treatmentPlanStageId)
      );
      if (!stagePlan) {
        return {
          ok: false,
          error: 'Etapa do plano de tratamento vinculada não encontrada na organização ativa.',
        };
      }
      if (stagePlan.patientId !== input.patientId) {
        return {
          ok: false,
          error: 'A etapa do plano de tratamento vinculada pertence a outro paciente.',
        };
      }
      if (input.treatmentPlanId && stagePlan.id !== input.treatmentPlanId) {
        return {
          ok: false,
          error: 'A etapa informada não pertence ao plano de tratamento selecionado.',
        };
      }
    }
    if (input.surgicalCaseId) {
      const linkedSurgery = (store.surgicalCases ?? []).find(
        (sc) => sc.id === input.surgicalCaseId && sc.organizationId === orgId
      );
      if (!linkedSurgery) {
        return {
          ok: false,
          error: 'Caso cirúrgico vinculado não encontrado na organização ativa.',
        };
      }
      if (linkedSurgery.patientId !== input.patientId) {
        return {
          ok: false,
          error: 'O caso cirúrgico vinculado à execução pertence a outro paciente.',
        };
      }
    }

    const executionKey = deriveExecutionIdempotencyKey({
      explicitExecutionKey: input.executionKey,
      treatmentPlanStageId: input.treatmentPlanStageId,
      appointmentId: input.appointmentId,
      surgicalCaseId: input.surgicalCaseId,
      patientId: input.patientId,
      procedureId: input.procedureId,
      executedAt: input.executedAt,
    });

    const existingExecutions = store.procedureExecutions ?? [];
    const duplicate = existingExecutions.find(
      (ex) =>
        ex.organizationId === orgId &&
        ex.executionKey === executionKey &&
        ex.status !== 'cancelado'
    );
    if (duplicate) {
      return {
        ok: false,
        error:
          'Execução e consumo de materiais já foram confirmados para este procedimento/atendimento (bloqueio de duplicidade).',
      };
    }

    const technicalSheet = input.technicalSheetId
      ? (store.procedureTechnicalSheets ?? []).find(
          (s) => s.id === input.technicalSheetId && s.organizationId === orgId
        )
      : (store.procedureTechnicalSheets ?? []).find(
          (s) => s.procedureId === procedure.id && s.organizationId === orgId && s.isCurrentVersion
        );

    const estimatedDrafts = buildEstimatedMaterialsFromTechnicalSheet({
      technicalSheet,
      products: (store.inventoryProducts ?? []).filter((p) => p.organizationId === orgId),
      pricingMaterials: (store.pricingMaterials ?? []).filter((m) => m.organizationId === orgId),
    });
    const estimatedMaterialsCostCents = estimatedDrafts.reduce(
      (sum, d) => sum + (isOwnStockOwnership(d.defaultOwnership) ? d.estimatedTotalCostCents : 0),
      0
    );

    const now = new Date().toISOString();
    const workingMovements: InventoryMovement[] = [...(store.inventoryMovements ?? [])];
    let workingLots: InventoryLot[] = [...(store.inventoryLots ?? [])];
    const createdMovements: InventoryMovement[] = [];
    const partnerMaterials: ProcedureExecutionPartnerMaterial[] = [];
    const unusedEstimatedItems: ProcedureExecutionRecord['unusedEstimatedItems'] = [];
    let confirmedOwnMaterialsCostCents: MoneyCents = 0;

    for (const item of input.items) {
      if (!isValidNonNegativeQty(item.actualQty)) {
        return { ok: false, error: 'As quantidades informadas devem ser números válidos não negativos.' };
      }

      const qty = roundQty4(item.actualQty);
      const isMarkedUnused = Boolean(item.isUnused) || qty === 0;

      if (isMarkedUnused) {
        if ((item.estimatedQty ?? 0) > 0) {
          const prod = item.productId
            ? (store.inventoryProducts ?? []).find(
                (p) => p.id === item.productId && p.organizationId === orgId
              )
            : undefined;
          unusedEstimatedItems.push({
            productId: prod?.id,
            description: prod?.name ?? item.descriptionSnapshot ?? 'Item previsto na ficha técnica',
            estimatedQty: roundQty4(item.estimatedQty ?? 0),
            unit: prod?.consumptionUnit ?? item.unit ?? 'unidade',
          });
        }
        continue;
      }

      // Material fornecido por clínica parceira / hospital / terceiros: rastreável SEM deduzir estoque próprio
      if (!isOwnStockOwnership(item.ownership)) {
        const prod = item.productId
          ? (store.inventoryProducts ?? []).find(
              (p) => p.id === item.productId && p.organizationId === orgId
            )
          : undefined;
        partnerMaterials.push({
          id: generateUuid(),
          productId: prod?.id,
          productNameSnapshot: prod?.name ?? item.descriptionSnapshot?.trim() ?? 'Material de parceiro',
          lotNumberSnapshot: item.lotNumberSnapshot?.trim() || undefined,
          quantity: qty,
          unit: prod?.consumptionUnit ?? item.unit ?? 'unidade',
          ownership: item.ownership,
          providedByLabel:
            item.providedByPartnerLabel?.trim() ||
            (item.ownership === 'hospital'
              ? 'Hospital'
              : item.ownership === 'consignado'
                ? 'Consignado'
                : 'Clínica parceira / terceiro'),
          notes: item.notes?.trim() || undefined,
        });
        continue;
      }

      // Material próprio da organização: valida produto, local, lote não vencido/bloqueado e saldo suficiente
      if (!item.productId) {
        return {
          ok: false,
          error: 'Selecione o produto do estoque próprio para cada item próprio consumido.',
        };
      }
      const product = (store.inventoryProducts ?? []).find(
        (p) => p.id === item.productId && p.organizationId === orgId
      );
      if (!product) {
        return { ok: false, error: 'Produto do estoque próprio não encontrado na organização ativa.' };
      }
      if (!item.locationId) {
        return {
          ok: false,
          error: `Informe o local de estoque de origem para o produto "${product.name}".`,
        };
      }
      const location = (store.inventoryLocations ?? []).find(
        (l) => l.id === item.locationId && l.organizationId === orgId
      );
      if (!location) {
        return { ok: false, error: 'Local de estoque inválido para a organização ativa.' };
      }

      let lot: InventoryLot | undefined;
      if (item.lotId) {
        lot = workingLots.find(
          (l) =>
            l.id === item.lotId &&
            l.organizationId === orgId &&
            l.productId === product.id
        );
        if (!lot) {
          return {
            ok: false,
            error: `Lote selecionado não encontrado ou incompatível com "${product.name}".`,
          };
        }
        const lotCheck = validateLotOperationalUse(lot, input.executedAt);
        if (!lotCheck.ok) {
          return { ok: false, error: lotCheck.error };
        }
      } else if (product.controlLot) {
        return {
          ok: false,
          error: `O produto "${product.name}" exige seleção de lote válido para rastreabilidade.`,
        };
      }

      const sufficient = validateSufficientStock({
        movements: workingMovements,
        reservations: store.inventoryReservations ?? [],
        organizationId: orgId,
        productId: product.id,
        variantId: item.variantId ?? null,
        locationId: location.id,
        lotId: lot?.id ?? null,
        ownership: item.ownership,
        requestedQty: qty,
      });
      if (!sufficient.ok) {
        return { ok: false, error: sufficient.error };
      }

      const unitCostCents = resolveUnitCostForConsumption({
        store: { ...store, inventoryMovements: workingMovements, inventoryLots: workingLots },
        product,
        variantId: item.variantId,
        lot,
        ownership: item.ownership,
      });
      const totalCostCents = computeConsumptionCostCents(qty, unitCostCents);

      const movement: InventoryMovement = {
        id: generateUuid(),
        organizationId: orgId,
        productId: product.id,
        variantId: item.variantId,
        lotId: lot?.id,
        locationId: location.id,
        ownership: item.ownership,
        movementType: 'saida_consumo',
        quantity: qty,
        signedDeltaQty: -qty,
        unit: product.consumptionUnit,
        unitCostCentsSnapshot: unitCostCents,
        totalCostCentsSnapshot: totalCostCents,
        movementDate: input.executedAt,
        recordedAt: now,
        responsibleProfessionalId: actor.professionalId ?? professional.id,
        responsibleNameSnapshot: actor.name || professional.name,
        originType: input.surgicalCaseId ? 'cirurgia' : 'procedimento',
        patientId: patient.id,
        procedureId: procedure.id,
        appointmentId: input.appointmentId,
        surgicalCaseId: input.surgicalCaseId,
        justification: item.isAdditional
          ? `Material adicional confirmado em ${procedure.name}`
          : `Consumo confirmado em ${procedure.name}`,
        notes: item.notes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };

      workingMovements.push(movement);
      createdMovements.push(movement);
      confirmedOwnMaterialsCostCents += totalCostCents;

      if (lot) {
        const remainingLotQty = derivePhysicalBalanceQty(workingMovements, {
          organizationId: orgId,
          productId: product.id,
          lotId: lot.id,
        });
        if (remainingLotQty <= 0.0001) {
          workingLots = workingLots.map((l) =>
            l.id === lot!.id ? { ...l, status: 'esgotado', updatedAt: now } : l
          );
        }
      }
    }

    const executionRecord: ProcedureExecutionRecord = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId: store.selectedClinicId,
      executionKey,
      patientId: patient.id,
      professionalId: professional.id,
      procedureId: procedure.id,
      procedureNameSnapshot: procedure.name,
      technicalSheetId: technicalSheet?.id,
      appointmentId: input.appointmentId,
      treatmentPlanId: input.treatmentPlanId,
      treatmentPlanStageId: input.treatmentPlanStageId,
      serviceLocationId: input.serviceLocationId,
      executedAt: input.executedAt,
      status: 'concluido',
      productionReferenceCents:
        input.productionReferenceCents ?? procedure.financialPrep?.referenceFeeCents ?? 0,
      estimatedMaterialsCostCents,
      confirmedOwnMaterialsCostCents,
      consumptionConfirmedAt: now,
      consumptionMovementIds: createdMovements.map((m) => m.id),
      partnerProvidedMaterials: partnerMaterials,
      unusedEstimatedItems,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryMovements: workingMovements,
      inventoryLots: workingLots,
      procedureExecutions: [...existingExecutions, executionRecord],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return {
      ok: true,
      data: {
        execution: executionRecord,
        movements: createdMovements,
      },
    };
  },

  // =========================================================================
  // HT-DEV-CZ-I009 — RETIRADA EXTERNA (MALETA / PARCEIRO) SEM BAIXA DUPLA
  // =========================================================================

  /**
   * Registra retirada de materiais do estoque de origem para um local externo / maleta.
   * Implementado como transferência rastreável (saída da origem + entrada na maleta):
   * - O saldo da origem diminui uma única vez.
   * - O estoque total consolidado da organização é preservado até a conciliação do consumo real.
   */
  async createExternalMaterialWithdrawal(
    input: {
      sourceLocationId: EntityId;
      externalLocationId: EntityId;
      serviceLocationNameSnapshot?: string;
      professionalId: EntityId;
      patientId?: EntityId;
      appointmentId?: EntityId;
      procedureId?: EntityId;
      surgicalCaseId?: EntityId;
      withdrawalDate: string; // YYYY-MM-DD
      expectedReturnDate?: string; // YYYY-MM-DD
      justification: string;
      notes?: string;
      items: Array<{
        productId: EntityId;
        variantId?: EntityId;
        lotId?: EntityId;
        ownership: MaterialOwnershipType;
        quantity: number;
        notes?: string;
      }>;
    },
    actor: InventoryActor,
    options?: InventoryWriteOptions
  ): Promise<RepositoryResult<ExternalMaterialWithdrawal>> {
    const guardError = guardInventoryWrite(options);
    if (guardError) return { ok: false, error: guardError };

    if (input.sourceLocationId === input.externalLocationId) {
      return {
        ok: false,
        error: 'O local de origem e o local externo/maleta devem ser diferentes.',
      };
    }
    if (!isValidCivilIsoDate(input.withdrawalDate)) {
      return { ok: false, error: 'Data de retirada inválida.' };
    }
    if (input.expectedReturnDate && !isValidCivilIsoDate(input.expectedReturnDate)) {
      return { ok: false, error: 'Data prevista de retorno inválida.' };
    }
    if (input.expectedReturnDate && input.expectedReturnDate < input.withdrawalDate) {
      return {
        ok: false,
        error: 'A data prevista de retorno não pode ser anterior à data de retirada.',
      };
    }
    if (!input.justification.trim()) {
      return { ok: false, error: 'Informe a justificativa da retirada externa.' };
    }
    if (!input.items || input.items.length === 0) {
      return { ok: false, error: 'Adicione ao menos um item à retirada externa.' };
    }

    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    const srcLoc = (store.inventoryLocations ?? []).find(
      (l) => l.id === input.sourceLocationId && l.organizationId === orgId
    );
    const extLoc = (store.inventoryLocations ?? []).find(
      (l) => l.id === input.externalLocationId && l.organizationId === orgId
    );
    if (!srcLoc || !extLoc) {
      return { ok: false, error: 'Locais de origem ou maleta/externo inválidos na organização ativa.' };
    }

    const professional = store.professionals.find(
      (pr) => pr.id === input.professionalId && pr.organizationId === orgId
    );
    if (!professional) {
      return { ok: false, error: 'Profissional responsável não encontrado na organização ativa.' };
    }

    if (input.patientId) {
      const linkedPatient = store.patients.find(
        (p) => p.id === input.patientId && p.organizationId === orgId
      );
      if (!linkedPatient) {
        return {
          ok: false,
          error: 'Paciente vinculado à retirada externa não encontrado na organização ativa.',
        };
      }
    }
    if (input.appointmentId) {
      const linkedAppt = store.appointments.find(
        (a) => a.id === input.appointmentId && a.organizationId === orgId
      );
      if (!linkedAppt) {
        return {
          ok: false,
          error: 'Agendamento vinculado à retirada externa não encontrado na organização ativa.',
        };
      }
      if (input.patientId && linkedAppt.patientId !== input.patientId) {
        return {
          ok: false,
          error: 'O agendamento vinculado à retirada externa pertence a outro paciente.',
        };
      }
    }
    if (input.procedureId) {
      const linkedProc = store.procedures.find(
        (pr) => pr.id === input.procedureId && pr.organizationId === orgId
      );
      if (!linkedProc) {
        return {
          ok: false,
          error: 'Procedimento vinculado à retirada externa não encontrado na organização ativa.',
        };
      }
    }
    if (input.surgicalCaseId) {
      const linkedSurgery = (store.surgicalCases ?? []).find(
        (sc) => sc.id === input.surgicalCaseId && sc.organizationId === orgId
      );
      if (!linkedSurgery) {
        return {
          ok: false,
          error: 'Caso cirúrgico vinculado à retirada externa não encontrado na organização ativa.',
        };
      }
      if (input.patientId && linkedSurgery.patientId !== input.patientId) {
        return {
          ok: false,
          error: 'O caso cirúrgico vinculado à retirada externa pertence a outro paciente.',
        };
      }
    }

    const now = new Date().toISOString();
    const workingMovements: InventoryMovement[] = [...(store.inventoryMovements ?? [])];
    const withdrawalItems: ExternalMaterialWithdrawalItem[] = [];

    for (const reqItem of input.items) {
      if (!isValidPositiveQty(reqItem.quantity)) {
        return { ok: false, error: 'A quantidade retirada deve ser maior que zero.' };
      }
      const qty = roundQty4(reqItem.quantity);

      const product = (store.inventoryProducts ?? []).find(
        (p) => p.id === reqItem.productId && p.organizationId === orgId
      );
      if (!product) {
        return { ok: false, error: 'Produto da retirada externa não encontrado na organização ativa.' };
      }

      let lot: InventoryLot | undefined;
      if (reqItem.lotId) {
        lot = (store.inventoryLots ?? []).find(
          (l) => l.id === reqItem.lotId && l.organizationId === orgId && l.productId === product.id
        );
        if (!lot) {
          return { ok: false, error: `Lote inválido para o produto "${product.name}".` };
        }
        const lotCheck = validateLotOperationalUse(lot, input.withdrawalDate);
        if (!lotCheck.ok) return { ok: false, error: lotCheck.error };
      } else if (product.controlLot) {
        return {
          ok: false,
          error: `O produto "${product.name}" exige lote específico na retirada externa.`,
        };
      }

      const sufficient = validateSufficientStock({
        movements: workingMovements,
        reservations: store.inventoryReservations ?? [],
        organizationId: orgId,
        productId: product.id,
        variantId: reqItem.variantId ?? null,
        locationId: srcLoc.id,
        lotId: lot?.id ?? null,
        ownership: reqItem.ownership,
        requestedQty: qty,
      });
      if (!sufficient.ok) {
        return { ok: false, error: sufficient.error };
      }

      const unitCostCents = resolveUnitCostForConsumption({
        store: { ...store, inventoryMovements: workingMovements },
        product,
        variantId: reqItem.variantId,
        lot,
        ownership: reqItem.ownership,
      });
      const totalCostCents = computeConsumptionCostCents(qty, unitCostCents);
      const transferGroupId = generateUuid();

      const outMov: InventoryMovement = {
        id: generateUuid(),
        organizationId: orgId,
        productId: product.id,
        variantId: reqItem.variantId,
        lotId: lot?.id,
        locationId: srcLoc.id,
        ownership: reqItem.ownership,
        movementType: 'transferencia_saida',
        quantity: qty,
        signedDeltaQty: -qty,
        unit: product.consumptionUnit,
        unitCostCentsSnapshot: unitCostCents,
        totalCostCentsSnapshot: totalCostCents,
        movementDate: input.withdrawalDate,
        recordedAt: now,
        responsibleProfessionalId: actor.professionalId ?? professional.id,
        responsibleNameSnapshot: actor.name || professional.name,
        originType: 'transferencia',
        transferGroupId,
        patientId: input.patientId,
        appointmentId: input.appointmentId,
        procedureId: input.procedureId,
        surgicalCaseId: input.surgicalCaseId,
        justification: `Retirada externa (${srcLoc.name} → ${extLoc.name}): ${input.justification.trim()}`,
        notes: reqItem.notes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };

      const inMov: InventoryMovement = {
        ...outMov,
        id: generateUuid(),
        locationId: extLoc.id,
        movementType: 'transferencia_entrada',
        signedDeltaQty: qty,
      };

      workingMovements.push(outMov, inMov);

      withdrawalItems.push({
        id: generateUuid(),
        productId: product.id,
        variantId: reqItem.variantId,
        lotId: lot?.id,
        ownership: reqItem.ownership,
        unit: product.consumptionUnit,
        withdrawnQty: qty,
        consumedQty: 0,
        returnedQty: 0,
        withdrawalTransferGroupId: transferGroupId,
        consumptionMovementIds: [],
        returnTransferGroupIds: [],
        notes: reqItem.notes?.trim() || undefined,
      });
    }

    const existingWithdrawals = store.externalMaterialWithdrawals ?? [];
    const code = nextSequentialCode(
      existingWithdrawals.filter((w) => w.organizationId === orgId).map((w) => w.code),
      'RET'
    );

    const withdrawal: ExternalMaterialWithdrawal = {
      id: generateUuid(),
      code,
      organizationId: orgId,
      clinicId: store.selectedClinicId,
      sourceLocationId: srcLoc.id,
      externalLocationId: extLoc.id,
      serviceLocationNameSnapshot: input.serviceLocationNameSnapshot?.trim() || extLoc.name,
      professionalId: professional.id,
      professionalNameSnapshot: professional.name,
      patientId: input.patientId,
      appointmentId: input.appointmentId,
      procedureId: input.procedureId,
      surgicalCaseId: input.surgicalCaseId,
      withdrawalDate: input.withdrawalDate,
      expectedReturnDate: input.expectedReturnDate,
      status: 'retirado',
      items: withdrawalItems,
      justification: input.justification.trim(),
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryMovements: workingMovements,
      externalMaterialWithdrawals: [...existingWithdrawals, withdrawal],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: withdrawal };
  },

  /**
   * Concilia uma retirada externa registrando:
   * - Consumo real (saida_consumo a partir do local externo/maleta -> NUNCA deduz novamente da origem!).
   * - Devolução de sobras não utilizadas (transferencia_saida da maleta + transferencia_entrada na origem).
   */
  async reconcileExternalMaterialWithdrawal(
    withdrawalId: EntityId,
    input: {
      reconciledDate: string; // YYYY-MM-DD
      items: ExternalWithdrawalReconciliationItemInput[];
      notes?: string;
    },
    actor: InventoryActor,
    options?: InventoryWriteOptions
  ): Promise<
    RepositoryResult<{
      withdrawal: ExternalMaterialWithdrawal;
      consumptionMovements: InventoryMovement[];
      returnTransferGroupIds: EntityId[];
    }>
  > {
    const guardError = guardInventoryWrite(options);
    if (guardError) return { ok: false, error: guardError };

    if (!isValidCivilIsoDate(input.reconciledDate)) {
      return { ok: false, error: 'Data de conciliação da retirada externa inválida.' };
    }

    const storeRes = await loadStore();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    const existingWithdrawals = store.externalMaterialWithdrawals ?? [];
    const target = existingWithdrawals.find(
      (w) => w.id === withdrawalId && w.organizationId === orgId
    );
    if (!target) {
      return { ok: false, error: 'Retirada externa não encontrada na organização ativa.' };
    }
    if (input.reconciledDate < target.withdrawalDate) {
      return {
        ok: false,
        error: 'A data de conciliação não pode ser anterior à data da retirada externa.',
      };
    }

    const validation = validateExternalWithdrawalReconciliation(target, input.items);
    if (!validation.ok || !validation.normalizedItems) {
      return { ok: false, error: validation.error };
    }

    const now = new Date().toISOString();
    const workingMovements: InventoryMovement[] = [...(store.inventoryMovements ?? [])];
    let workingLots: InventoryLot[] = [...(store.inventoryLots ?? [])];
    const consumptionMovements: InventoryMovement[] = [];
    const returnTransferGroupIds: EntityId[] = [];
    const updatedItemsMap = new Map(target.items.map((it) => [it.id, { ...it }]));

    for (const rec of validation.normalizedItems) {
      const wItem = updatedItemsMap.get(rec.withdrawalItemId)!;
      const product = (store.inventoryProducts ?? []).find(
        (p) => p.id === wItem.productId && p.organizationId === orgId
      );
      if (!product) {
        return { ok: false, error: 'Produto vinculado à retirada externa não encontrado.' };
      }

      const lot = wItem.lotId
        ? workingLots.find((l) => l.id === wItem.lotId && l.organizationId === orgId)
        : undefined;

      // 1. Consumo efetivo a partir do local externo/maleta (redução líquida única no estoque da organização)
      if (rec.consumedQty > 0) {
        if (lot) {
          const lotCheck = validateLotOperationalUse(lot, input.reconciledDate);
          if (!lotCheck.ok) return { ok: false, error: lotCheck.error };
        }
        const sufficient = validateSufficientStock({
          movements: workingMovements,
          reservations: store.inventoryReservations ?? [],
          organizationId: orgId,
          productId: product.id,
          variantId: wItem.variantId ?? null,
          locationId: target.externalLocationId,
          lotId: lot?.id ?? null,
          ownership: wItem.ownership,
          requestedQty: rec.consumedQty,
        });
        if (!sufficient.ok) {
          return { ok: false, error: sufficient.error };
        }

        const unitCostCents = resolveUnitCostForConsumption({
          store: { ...store, inventoryMovements: workingMovements, inventoryLots: workingLots },
          product,
          variantId: wItem.variantId,
          lot,
          ownership: wItem.ownership,
        });
        const totalCostCents = computeConsumptionCostCents(rec.consumedQty, unitCostCents);

        const consMov: InventoryMovement = {
          id: generateUuid(),
          organizationId: orgId,
          productId: product.id,
          variantId: wItem.variantId,
          lotId: lot?.id,
          locationId: target.externalLocationId,
          ownership: wItem.ownership,
          movementType: 'saida_consumo',
          quantity: rec.consumedQty,
          signedDeltaQty: -rec.consumedQty,
          unit: product.consumptionUnit,
          unitCostCentsSnapshot: unitCostCents,
          totalCostCentsSnapshot: totalCostCents,
          movementDate: input.reconciledDate,
          recordedAt: now,
          responsibleProfessionalId: actor.professionalId ?? target.professionalId,
          responsibleNameSnapshot: actor.name || target.professionalNameSnapshot,
          originType: rec.surgicalCaseId || target.surgicalCaseId ? 'cirurgia' : 'procedimento',
          patientId: rec.patientId ?? target.patientId,
          appointmentId: rec.appointmentId ?? target.appointmentId,
          procedureId: rec.procedureId ?? target.procedureId,
          surgicalCaseId: rec.surgicalCaseId ?? target.surgicalCaseId,
          justification: `Consumo confirmado na conciliação da retirada externa ${target.code}`,
          notes: rec.notes?.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        };

        workingMovements.push(consMov);
        consumptionMovements.push(consMov);
        wItem.consumedQty = roundQty4(wItem.consumedQty + rec.consumedQty);
        wItem.consumptionMovementIds = [...wItem.consumptionMovementIds, consMov.id];
      }

      // 2. Retorno de sobras íntegras não utilizadas da maleta para o estoque de origem
      if (rec.returnedQty > 0) {
        const sufficientReturn = validateSufficientStock({
          movements: workingMovements,
          reservations: store.inventoryReservations ?? [],
          organizationId: orgId,
          productId: product.id,
          variantId: wItem.variantId ?? null,
          locationId: target.externalLocationId,
          lotId: lot?.id ?? null,
          ownership: wItem.ownership,
          requestedQty: rec.returnedQty,
        });
        if (!sufficientReturn.ok) {
          return { ok: false, error: sufficientReturn.error };
        }

        const unitCostCents = resolveUnitCostForConsumption({
          store: { ...store, inventoryMovements: workingMovements, inventoryLots: workingLots },
          product,
          variantId: wItem.variantId,
          lot,
          ownership: wItem.ownership,
        });
        const totalCostCents = computeConsumptionCostCents(rec.returnedQty, unitCostCents);
        const returnGroupId = generateUuid();

        const retOut: InventoryMovement = {
          id: generateUuid(),
          organizationId: orgId,
          productId: product.id,
          variantId: wItem.variantId,
          lotId: lot?.id,
          locationId: target.externalLocationId,
          ownership: wItem.ownership,
          movementType: 'transferencia_saida',
          quantity: rec.returnedQty,
          signedDeltaQty: -rec.returnedQty,
          unit: product.consumptionUnit,
          unitCostCentsSnapshot: unitCostCents,
          totalCostCentsSnapshot: totalCostCents,
          movementDate: input.reconciledDate,
          recordedAt: now,
          responsibleProfessionalId: actor.professionalId ?? target.professionalId,
          responsibleNameSnapshot: actor.name || target.professionalNameSnapshot,
          originType: 'transferencia',
          transferGroupId: returnGroupId,
          justification: `Retorno de sobra não utilizada da retirada externa ${target.code}`,
          notes: rec.notes?.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        };

        const retIn: InventoryMovement = {
          ...retOut,
          id: generateUuid(),
          locationId: target.sourceLocationId,
          movementType: 'transferencia_entrada',
          signedDeltaQty: rec.returnedQty,
        };

        workingMovements.push(retOut, retIn);
        returnTransferGroupIds.push(returnGroupId);
        wItem.returnedQty = roundQty4(wItem.returnedQty + rec.returnedQty);
        wItem.returnTransferGroupIds = [...wItem.returnTransferGroupIds, returnGroupId];
      }

      if (lot) {
        const remainingLotQty = derivePhysicalBalanceQty(workingMovements, {
          organizationId: orgId,
          productId: product.id,
          lotId: lot.id,
        });
        if (remainingLotQty <= 0.0001) {
          workingLots = workingLots.map((l) =>
            l.id === lot.id ? { ...l, status: 'esgotado', updatedAt: now } : l
          );
        }
      }
    }

    const updatedItems = Array.from(updatedItemsMap.values());
    const allReconciled = updatedItems.every(
      (it) => roundQty4(it.withdrawnQty - it.consumedQty - it.returnedQty) <= 0.0001
    );

    const updatedWithdrawal: ExternalMaterialWithdrawal = {
      ...target,
      items: updatedItems,
      status: allReconciled ? 'conciliado' : 'parcialmente_conciliado',
      reconciledAt: allReconciled ? now : target.reconciledAt,
      notes: input.notes?.trim() ? `${target.notes ? `${target.notes} · ` : ''}${input.notes.trim()}` : target.notes,
      updatedAt: now,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      inventoryMovements: workingMovements,
      inventoryLots: workingLots,
      externalMaterialWithdrawals: existingWithdrawals.map((w) =>
        w.id === target.id ? updatedWithdrawal : w
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return {
      ok: true,
      data: {
        withdrawal: updatedWithdrawal,
        consumptionMovements,
        returnTransferGroupIds,
      },
    };
  },
};
