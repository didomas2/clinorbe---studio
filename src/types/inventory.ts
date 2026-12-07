import type { EntityId, MoneyCents, Timestamps } from './models';

// ============================================================================
// HEALTHTECH — PACOTE 012: ESTOQUE, COMPRAS E FORNECEDORES
// Modelos de domínio isolados (Incrementos 012-A a 012-H, V0.6.0 → V0.6.7)
// ============================================================================

export type InventoryBuiltInCategory =
  | 'implantes_dentarios'
  | 'componentes_proteticos'
  | 'biomateriais'
  | 'membranas'
  | 'materiais_osteossintese'
  | 'materiais_odontologicos'
  | 'materiais_cirurgicos'
  | 'materiais_medicos'
  | 'medicamentos'
  | 'anestesicos'
  | 'materiais_descartaveis'
  | 'epi'
  | 'instrumentais'
  | 'produtos_limpeza'
  | 'materiais_administrativos'
  | 'outros';

/** Aceita categorias iniciais padronizadas ou categorias personalizadas cadastradas na organização. */
export type InventoryCategory = InventoryBuiltInCategory | (string & {});

export type InventoryBuiltInUnit =
  | 'unidade'
  | 'caixa'
  | 'pacote'
  | 'frasco'
  | 'ampola'
  | 'par'
  | 'quilograma'
  | 'grama'
  | 'miligrama'
  | 'litro'
  | 'mililitro'
  | 'metro'
  | 'centimetro';

export type InventoryUnit = InventoryBuiltInUnit | (string & {});

export type InventoryCostingMethod = 'custo_medio_ponderado' | 'custo_especifico';

export interface ProductLocationThreshold {
  locationId: EntityId;
  minStockQty: number;
  maxStockQty?: number;
}

// ----------------------------------------------------------------------------
// 012-A — CATÁLOGO DE PRODUTOS E VARIANTES
// ----------------------------------------------------------------------------

export interface InventoryProduct extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  name: string;
  internalCode: string; // Ex.: EST-0001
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
  /** Quantas unidades de armazenamento há em 1 unidade de compra (> 0). */
  purchaseToStorageFactor: number;
  /** Quantas unidades de consumo há em 1 unidade de armazenamento (> 0). */
  storageToConsumptionFactor: number;
  controlLot: boolean;
  controlExpiration: boolean;
  controlSerial: boolean;
  /** Diferencia explicitamente produtos sem validade aplicável de produtos cuja validade não foi informada. */
  expirationNotApplicable: boolean;
  /** Estoque mínimo global em unidade de consumo. */
  minStockQty: number;
  /** Estoque máximo global opcional em unidade de consumo. */
  maxStockQty?: number;
  /** Estoque mínimo/máximo específico por local de armazenamento. */
  locationThresholds: ProductLocationThreshold[];
  /** Custo unitário de referência (em centavos) por 1 unidade de consumo. */
  referenceCostCents: MoneyCents;
  /**
   * Metodologia econômica de atribuição de custos (distinta da estratégia física FEFO):
   * - custo_medio_ponderado: itens fungíveis
   * - custo_especifico: dispositivos individualmente rastreáveis (ex.: implantes/série)
   */
  costingMethod: InventoryCostingMethod;
  /** Vínculo opcional com material legado do módulo de precificação (evita catálogo paralelo). */
  legacyPricingMaterialId?: EntityId;
  active: boolean;
  notes?: string;
}

export interface InventoryProductVariant extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  productId: EntityId;
  label: string; // Ex.: Ø 3,75 mm × 11,5 mm | Tamanho M | 0,5 g
  skuCode: string;
  attributes: {
    diameter?: string;
    length?: string;
    size?: string;
    presentation?: string;
    specification?: string;
  };
  barcode?: string;
  udiCode?: string;
  referenceCostCents?: MoneyCents;
  minStockQty?: number;
  maxStockQty?: number;
  active: boolean;
  notes?: string;
}

// ----------------------------------------------------------------------------
// 012-B — RELACIONAMENTO PRODUTO-FORNECEDOR E HISTÓRICO DE PREÇOS
// ----------------------------------------------------------------------------

export interface SupplierPriceHistoryEntry {
  id: EntityId;
  recordedAt: string; // ISO datetime
  priceCents: MoneyCents;
  commercialUnit: InventoryUnit;
  conversionToConsumptionFactor: number;
  minOrderQty?: number;
  paymentTerms?: string;
  leadTimeDays?: number;
  recordedByName?: string;
  notes?: string;
}

export interface ProductSupplierLink extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  supplierId: EntityId;
  supplierProductCode?: string;
  /** Preço informado em centavos por 1 commercialUnit. */
  quotedPriceCents: MoneyCents;
  commercialUnit: InventoryUnit;
  /** Quantas unidades de consumo existem em 1 commercialUnit (> 0). */
  conversionToConsumptionFactor: number;
  minOrderQty?: number;
  paymentTerms?: string;
  leadTimeDays?: number;
  lastUpdatedAt: string; // ISO datetime
  active: boolean;
  notes?: string;
  priceHistory: SupplierPriceHistoryEntry[];
}

// ----------------------------------------------------------------------------
// 012-C — LOCAIS DE ARMAZENAMENTO, PROPRIEDADE, MOVIMENTAÇÕES E RESERVAS
// ----------------------------------------------------------------------------

export type InventoryLocationType =
  | 'estoque_central'
  | 'consultorio'
  | 'sala_cirurgica'
  | 'clinica_parceira'
  | 'almoxarifado'
  | 'estoque_pessoal_profissional'
  | 'maleta_cirurgica'
  | 'estoque_movel'
  | 'hospital'
  | 'outro';

export interface InventoryLocation extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  /** Estabelecimento de atendimento opcional (diferencia local de armazenamento de clínica/estabelecimento). */
  clinicId?: EntityId;
  /** Perfil econômico/local de atendimento do módulo de Precificação (quando aplicável). */
  careStructureProfileId?: EntityId;
  /** Profissional proprietário/responsável (ex.: maleta cirúrgica ou estoque pessoal). */
  responsibleProfessionalId?: EntityId;
  name: string;
  type: InventoryLocationType;
  addressOrDetail?: string;
  active: boolean;
  notes?: string;
}

export type MaterialOwnershipType =
  | 'proprio_profissional'
  | 'clinica'
  | 'consignado'
  | 'hospital'
  | 'terceiros';

export type InventoryMovementType =
  | 'entrada_compra'
  | 'entrada_inicial'
  | 'entrada_devolucao'
  | 'saida_consumo'
  | 'saida_perda'
  | 'saida_vencimento'
  | 'devolucao_fornecedor'
  | 'transferencia_saida'
  | 'transferencia_entrada'
  | 'ajuste_positivo'
  | 'ajuste_negativo'
  | 'estorno';

export type InventoryLossReason =
  | 'vencimento'
  | 'avaria'
  | 'contaminacao'
  | 'extravio'
  | 'divergencia_inventario'
  | 'descarte'
  | 'outro';

export type InventoryMovementOriginType =
  | 'manual'
  | 'compra_recebimento'
  | 'transferencia'
  | 'inventario'
  | 'cirurgia'
  | 'procedimento'
  | 'prontuario'
  | 'devolucao_reserva'
  | 'estorno';

export interface InventoryMovement extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  lotId?: EntityId;
  serialItemId?: EntityId;
  /** Local efetivamente afetado por esta linha do razão de estoque. */
  locationId: EntityId;
  sourceLocationId?: EntityId;
  destinationLocationId?: EntityId;
  ownership: MaterialOwnershipType;
  movementType: InventoryMovementType;
  /** Quantidade absoluta sempre > 0, expressa na unidade de consumo do produto. */
  quantity: number;
  /** Variação algébrica (+ entrada, - saída) usada para derivar o saldo do razão. */
  signedDeltaQty: number;
  /** Snapshot da unidade de consumo. */
  unit: InventoryUnit;
  /** Quantidade e unidade originais informadas (ex.: 2 caixas = 200 unidades). */
  originalInputQty?: number;
  originalInputUnit?: InventoryUnit;
  /** Custo unitário registrado no momento da movimentação (centavos por unidade de consumo). */
  unitCostCentsSnapshot: MoneyCents;
  /** Custo total associado à movimentação (centavos). Imutável após registro. */
  totalCostCentsSnapshot: MoneyCents;
  movementDate: string; // YYYY-MM-DD
  recordedAt: string; // ISO datetime
  responsibleProfessionalId?: EntityId;
  responsibleNameSnapshot: string;
  originType: InventoryMovementOriginType;
  originId?: EntityId;
  /** Agrupa saída e entrada da mesma operação lógica de transferência. */
  transferGroupId?: EntityId;
  /** Quando movementType === 'estorno', aponta para a movimentação compensada. */
  reversedMovementId?: EntityId;
  /** Indica se esta movimentação já recebeu estorno compensatório (impede estorno duplicado). */
  isReversed?: boolean;
  lossReason?: InventoryLossReason;
  /** Vínculos clínicos/cirúrgicos opcionais para rastreabilidade e custo realizado. */
  patientId?: EntityId;
  surgicalCaseId?: EntityId;
  surgicalMaterialItemId?: EntityId;
  procedureId?: EntityId;
  appointmentId?: EntityId;
  clinicalRecordId?: EntityId;
  purchaseOrderId?: EntityId;
  purchaseReceiptId?: EntityId;
  inventoryCountId?: EntityId;
  justification: string;
  notes?: string;
}

export type InventoryReservationStatus = 'ativa' | 'consumida' | 'liberada' | 'cancelada';

export interface InventoryReservation extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  lotId?: EntityId;
  serialItemId?: EntityId;
  locationId: EntityId;
  ownership: MaterialOwnershipType;
  quantity: number;
  unit: InventoryUnit;
  surgicalCaseId?: EntityId;
  procedureId?: EntityId;
  appointmentId?: EntityId;
  patientId?: EntityId;
  responsibleProfessionalId?: EntityId;
  responsibleNameSnapshot: string;
  status: InventoryReservationStatus;
  releasedAt?: string;
  releaseReason?: string;
  linkedConsumptionMovementId?: EntityId;
  notes?: string;
}

export type InventoryConsumptionPendingReason =
  | 'saldo_insuficiente'
  | 'lote_vencido_documentacao_historica'
  | 'lote_indisponivel_documentacao_historica';

export type InventoryConsumptionPendingStatus =
  | 'pendente_conciliacao'
  | 'conciliado'
  | 'cancelado';

/**
 * Permite documentar consumo clínico efetivamente realizado quando há divergência administrativa
 * de estoque ou lote vencido/bloqueado em registro histórico, SEM gerar baixa negativa fictícia.
 */
export interface InventoryConsumptionPendingItem extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  lotId?: EntityId;
  lotNumberSnapshot?: string;
  locationId?: EntityId;
  ownership: MaterialOwnershipType;
  quantity: number;
  unit: InventoryUnit;
  estimatedUnitCostCents: MoneyCents;
  estimatedTotalCostCents: MoneyCents;
  patientId?: EntityId;
  surgicalCaseId?: EntityId;
  surgicalMaterialItemId?: EntityId;
  procedureId?: EntityId;
  clinicalRecordId?: EntityId;
  responsibleProfessionalId?: EntityId;
  responsibleNameSnapshot: string;
  recordedDate: string; // YYYY-MM-DD
  reason: InventoryConsumptionPendingReason;
  availableQtyAtRecordTime: number;
  status: InventoryConsumptionPendingStatus;
  reconciledAt?: string;
  reconciledByName?: string;
  reconciledMovementId?: EntityId;
  resolutionNotes?: string;
  notes?: string;
}

// ----------------------------------------------------------------------------
// 012-D — LOTES, VALIDADES E NÚMEROS DE SÉRIE
// ----------------------------------------------------------------------------

export type InventoryLotStatus =
  | 'disponivel'
  | 'quarentena'
  | 'interditado'
  | 'em_recolhimento'
  | 'esgotado';

export interface InventoryLotStatusChange {
  id: EntityId;
  fromStatus: InventoryLotStatus;
  toStatus: InventoryLotStatus;
  changedAt: string; // ISO datetime
  changedByProfessionalId?: EntityId;
  changedByName: string;
  reason: string;
}

export interface InventoryLot extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  lotNumber: string;
  manufacturer?: string;
  manufacturingDate?: string; // YYYY-MM-DD
  /** Ausente quando não informada ou não aplicável (ver expirationNotApplicable). */
  expirationDate?: string; // YYYY-MM-DD
  expirationNotApplicable: boolean;
  acquisitionDate: string; // YYYY-MM-DD
  supplierId?: EntityId;
  receivedQty: number;
  /** Custo de aquisição unitário do lote em centavos por 1 unidade de consumo. */
  unitAcquisitionCostCents: MoneyCents;
  initialLocationId: EntityId;
  ownership: MaterialOwnershipType;
  status: InventoryLotStatus;
  statusHistory: InventoryLotStatusChange[];
  notes?: string;
}

export type InventorySerialStatus =
  | 'disponivel'
  | 'reservado'
  | 'consumido'
  | 'quarentena'
  | 'interditado'
  | 'em_recolhimento'
  | 'descartado';

export interface InventorySerialItem extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  lotId?: EntityId;
  serialNumber: string;
  udiCode?: string;
  locationId: EntityId;
  ownership: MaterialOwnershipType;
  unitAcquisitionCostCents: MoneyCents;
  status: InventorySerialStatus;
  linkedPatientId?: EntityId;
  linkedSurgicalCaseId?: EntityId;
  linkedConsumptionMovementId?: EntityId;
  notes?: string;
}

// ----------------------------------------------------------------------------
// 012-E — COMPRAS, SOLICITAÇÕES, COTAÇÕES, PEDIDOS E RECEBIMENTOS
// ----------------------------------------------------------------------------

export type PurchaseRequisitionStatus =
  | 'rascunho'
  | 'solicitada'
  | 'aprovada'
  | 'em_cotacao'
  | 'convertida_pedido'
  | 'cancelada';

export type PurchasePriority = 'baixa' | 'media' | 'alta' | 'urgente';

export interface PurchaseRequisition extends Timestamps {
  id: EntityId;
  code: string; // Ex.: SOL-0001
  organizationId: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  quantity: number;
  unit: InventoryUnit;
  destinationLocationId: EntityId;
  responsibleProfessionalId?: EntityId;
  responsibleNameSnapshot: string;
  justification: string;
  priority: PurchasePriority;
  desiredDate?: string; // YYYY-MM-DD
  status: PurchaseRequisitionStatus;
  convertedPurchaseOrderId?: EntityId;
  notes?: string;
}

export interface PurchaseQuote extends Timestamps {
  id: EntityId;
  code: string; // Ex.: COT-0001
  organizationId: EntityId;
  requisitionId?: EntityId;
  supplierId: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  quantity: number;
  commercialUnit: InventoryUnit;
  /** Fator de conversão para a unidade de consumo do produto (> 0) para normalização comparativa. */
  conversionToConsumptionFactor: number;
  unitPriceCents: MoneyCents;
  discountCents: MoneyCents;
  freightCents: MoneyCents;
  otherExpensesCents: MoneyCents;
  nonRecoverableTaxesCents: MoneyCents;
  totalCents: MoneyCents;
  paymentTerms: string;
  leadTimeDays?: number;
  validUntil?: string; // YYYY-MM-DD
  selectedByUser: boolean;
  selectedAt?: string;
  selectedByName?: string;
  convertedPurchaseOrderId?: EntityId;
  notes?: string;
}

export type PurchaseOrderStatus =
  | 'rascunho'
  | 'confirmado'
  | 'aguardando_entrega'
  | 'parcialmente_recebido'
  | 'recebido'
  | 'cancelado';

export type CostAllocationCriterion = 'proporcional_valor' | 'proporcional_quantidade';

export interface PurchaseOrderItem {
  id: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  orderedPurchaseQty: number;
  purchaseUnit: InventoryUnit;
  /** Quantas unidades de consumo existem em 1 purchaseUnit (> 0). */
  conversionToConsumptionFactor: number;
  /** Quantidade total autorizada já convertida para unidade de consumo. */
  orderedConsumptionQty: number;
  unitPurchasePriceCents: MoneyCents;
  discountCents: MoneyCents;
  /** Despesa diretamente atribuível específica deste item (centavos). */
  directExpenseCents: MoneyCents;
  /** Tributos não recuperáveis informados explicitamente pelo usuário (centavos). */
  nonRecoverableTaxesCents: MoneyCents;
  /** Valor líquido dos produtos antes do rateio de frete/despesas compartilhadas. */
  netProductSubtotalCents: MoneyCents;
  /** Parcela rateada de frete/outras despesas do pedido (centavos). */
  allocatedSharedExpenseCents: MoneyCents;
  /** Custo total de aquisição alocado ao item (centavos). */
  totalAcquisitionCostCents: MoneyCents;
  /** Custo unitário de aquisição por 1 unidade de consumo (centavos). */
  unitConsumptionCostCents: MoneyCents;
  receivedConsumptionQty: number;
  notes?: string;
}

export interface PurchaseOrder extends Timestamps {
  id: EntityId;
  code: string; // Ex.: PED-0001
  organizationId: EntityId;
  clinicId?: EntityId;
  supplierId: EntityId;
  destinationLocationId: EntityId;
  ownership: MaterialOwnershipType;
  requisitionId?: EntityId;
  quoteId?: EntityId;
  items: PurchaseOrderItem[];
  productsGrossCents: MoneyCents;
  orderDiscountCents: MoneyCents;
  freightCents: MoneyCents;
  otherExpensesCents: MoneyCents;
  nonRecoverableTaxesCents: MoneyCents;
  totalOrderCents: MoneyCents;
  costAllocationCriterion: CostAllocationCriterion;
  paymentTerms: string;
  expectedDeliveryDate?: string; // YYYY-MM-DD
  status: PurchaseOrderStatus;
  /** IDs de PayableTitle já gerados para este pedido (impede geração duplicada). */
  linkedPayableIds: EntityId[];
  financialObligationGeneratedAt?: string;
  responsibleProfessionalId?: EntityId;
  responsibleNameSnapshot: string;
  notes?: string;
}

export interface PurchaseReceiptItem {
  id: EntityId;
  purchaseOrderItemId: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  receivedPurchaseQty: number;
  purchaseUnit: InventoryUnit;
  receivedConsumptionQty: number;
  unitConsumptionCostCents: MoneyCents;
  totalCostCents: MoneyCents;
  lotId?: EntityId;
  lotNumber?: string;
  manufacturingDate?: string;
  expirationDate?: string;
  expirationNotApplicable?: boolean;
  serialNumbers?: string[];
  divergenceNotes?: string;
}

export interface PurchaseReceipt extends Timestamps {
  id: EntityId;
  code: string; // Ex.: REC-0001
  organizationId: EntityId;
  purchaseOrderId: EntityId;
  supplierId: EntityId;
  destinationLocationId: EntityId;
  /** Chave de idempotência para impedir registro duplicado do mesmo recebimento. */
  receiptIdempotencyKey: string;
  receivedDate: string; // YYYY-MM-DD
  responsibleProfessionalId?: EntityId;
  responsibleNameSnapshot: string;
  invoiceReferenceDemo?: string;
  divergenceSummary?: string;
  items: PurchaseReceiptItem[];
  generatedMovementIds: EntityId[];
  notes?: string;
}

// ----------------------------------------------------------------------------
// 012-F — INVENTÁRIO E CONCILIAÇÃO
// ----------------------------------------------------------------------------

export type InventoryCountStatus =
  | 'em_preparacao'
  | 'em_contagem'
  | 'em_revisao'
  | 'concluido'
  | 'cancelado';

export type InventoryCountScopeType = 'organizacao' | 'local' | 'categoria' | 'produto' | 'lote';

export interface InventoryCountItem {
  id: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  lotId?: EntityId;
  locationId: EntityId;
  ownership: MaterialOwnershipType;
  unit: InventoryUnit;
  /** Saldo derivado no momento da preparação/snapshot da contagem. */
  recordedQtyAtSnapshot: number;
  /** Quantidade física contada (null enquanto não contada). */
  countedQty: number | null;
  /** Divergência = countedQty - recordedQtyAtSnapshot. */
  divergenceQty: number;
  unitCostCentsSnapshot: MoneyCents;
  justification?: string;
  adjustedMovementId?: EntityId;
}

export interface InventoryCount extends Timestamps {
  id: EntityId;
  code: string; // Ex.: INV-0001
  organizationId: EntityId;
  referenceDate: string; // YYYY-MM-DD
  snapshotTakenAt: string; // ISO datetime
  scopeType: InventoryCountScopeType;
  scopeLocationId?: EntityId;
  scopeCategory?: InventoryCategory;
  scopeProductId?: EntityId;
  scopeLotId?: EntityId;
  responsibleProfessionalId?: EntityId;
  responsibleNameSnapshot: string;
  status: InventoryCountStatus;
  items: InventoryCountItem[];
  /** Marca se os ajustes já foram aplicados (impede aplicar duas vezes o mesmo inventário). */
  adjustmentsApplied: boolean;
  adjustmentsAppliedAt?: string;
  generatedAdjustmentMovementIds: EntityId[];
  generalJustification?: string;
  notes?: string;
}

// ----------------------------------------------------------------------------
// CONFIGURAÇÕES DO MÓDULO DE ESTOQUE
// ----------------------------------------------------------------------------

export interface InventoryModuleSettings {
  organizationId: EntityId;
  expiryAlertDays: {
    criticalDays: number; // padrão: 30
    warningDays: number; // padrão: 60
    noticeDays: number; // padrão: 90
  };
  customCategories: Array<{ key: string; label: string }>;
  customUnits: Array<{ key: string; label: string }>;
  defaultCostingMethod: InventoryCostingMethod;
  useSpecificCostForTrackedDevices: boolean;
  updatedAt: string;
}

// ----------------------------------------------------------------------------
// HT-DEV-CZ-I009 — RETIRADA EXTERNA (MALETA / PARCEIRO) E EXECUÇÃO DE PROCEDIMENTOS
// ----------------------------------------------------------------------------

export type ExternalMaterialWithdrawalStatus =
  | 'retirado'
  | 'parcialmente_conciliado'
  | 'conciliado'
  | 'cancelado';

export interface ExternalMaterialWithdrawalItem {
  id: EntityId;
  productId: EntityId;
  variantId?: EntityId;
  lotId?: EntityId;
  serialItemId?: EntityId;
  ownership: MaterialOwnershipType;
  unit: InventoryUnit;
  withdrawnQty: number;
  consumedQty: number;
  returnedQty: number;
  /** ID do grupo de transferência (saída origem + entrada maleta/local externo) gerado na retirada. */
  withdrawalTransferGroupId: EntityId;
  /** IDs de movimentações de consumo efetivo geradas a partir do kit/local externo (nunca deduz duas vezes da origem). */
  consumptionMovementIds: EntityId[];
  /** IDs de grupos de transferência de retorno das sobras não utilizadas ao estoque de origem. */
  returnTransferGroupIds: EntityId[];
  notes?: string;
}

export interface ExternalMaterialWithdrawal extends Timestamps {
  id: EntityId;
  code: string; // Ex.: RET-0001
  organizationId: EntityId;
  clinicId?: EntityId;
  sourceLocationId: EntityId;
  /** Local de destino externo / maleta cirúrgica / estoque pessoal do profissional. */
  externalLocationId: EntityId;
  serviceLocationNameSnapshot?: string;
  professionalId: EntityId;
  professionalNameSnapshot: string;
  patientId?: EntityId;
  appointmentId?: EntityId;
  procedureId?: EntityId;
  surgicalCaseId?: EntityId;
  withdrawalDate: string; // YYYY-MM-DD
  expectedReturnDate?: string; // YYYY-MM-DD
  status: ExternalMaterialWithdrawalStatus;
  items: ExternalMaterialWithdrawalItem[];
  reconciledAt?: string;
  justification: string;
  notes?: string;
}

export type ProcedureExecutionStatus = 'em_andamento' | 'concluido' | 'cancelado';

export interface ProcedureExecutionPartnerMaterial {
  id: EntityId;
  productId?: EntityId;
  productNameSnapshot: string;
  lotNumberSnapshot?: string;
  quantity: number;
  unit: InventoryUnit;
  ownership: MaterialOwnershipType;
  providedByLabel: string;
  notes?: string;
}

export interface ProcedureExecutionRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  /** Chave determinística de idempotência para impedir duplicação de execução/consumo. */
  executionKey: string;
  patientId: EntityId;
  professionalId: EntityId;
  procedureId: EntityId;
  procedureNameSnapshot: string;
  technicalSheetId?: EntityId;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentPlanStageId?: EntityId;
  serviceLocationId?: EntityId;
  executedAt: string; // YYYY-MM-DD
  status: ProcedureExecutionStatus;
  /** Valor de referência da produção clínica (independente de faturamento ou recebimento). */
  productionReferenceCents?: MoneyCents;
  /** Custo estimado pela ficha técnica no momento da execução (nunca exibido como despesa confirmada). */
  estimatedMaterialsCostCents?: MoneyCents;
  /** Custo real confirmado de materiais próprios consumidos nesta execução. */
  confirmedOwnMaterialsCostCents?: MoneyCents;
  consumptionConfirmedAt?: string;
  consumptionMovementIds: EntityId[];
  /** Materiais fornecidos por clínica parceira / hospital / terceiros (rastreáveis sem baixa no estoque próprio). */
  partnerProvidedMaterials: ProcedureExecutionPartnerMaterial[];
  /** Itens previstos na ficha técnica que o clínico confirmou como não utilizados. */
  unusedEstimatedItems: Array<{
    productId?: EntityId;
    description: string;
    estimatedQty: number;
    unit: string;
  }>;
  notes?: string;
}

