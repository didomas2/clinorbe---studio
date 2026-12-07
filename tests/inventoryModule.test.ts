import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { APP_VERSION } from '../shared/version';
import { createDemoSeedData } from '../src/data/seedData';
import { computeInventoryDashboardKpis } from '../src/domain/inventory/inventoryCountAndReportingRules';
import {
  traceLotToPatientsAndSurgeries,
  validateLotOperationalUse,
} from '../src/domain/inventory/lotAndTraceabilityRules';
import { computeSeparatedAcquisitionVsConsumptionSummary } from '../src/domain/inventory/procurementRules';
import {
  computeConsumptionCostCents,
  convertProductUnitToConsumptionQty,
} from '../src/domain/inventory/quantityAndCostRules';
import {
  deriveAvailabilitySummary,
  deriveMovingWeightedAverageState,
  derivePhysicalBalanceQty,
} from '../src/domain/inventory/stockLedgerRules';
import { validateStoreReferentialIntegrity } from '../src/domain/storeIntegrityRules';
import { sanitizeCsvCell } from '../src/lib/csvExport';
import {
  APP_STORAGE_KEY,
  MIGRATION_BACKUP_STORAGE_KEY,
} from '../src/lib/storage';
import { clinicStoreRepository } from '../src/repositories/localStorageRepository';
import { inventoryService, type InventoryActor } from '../src/services/inventoryService';
import { surgeryService } from '../src/services/surgeryService';
import type { StorageSchemaV1 } from '../src/types/models';

// ============================================================================
// Mock determinístico de localStorage (isolado para testes do Pacote 012)
// ============================================================================
class MemoryStorage {
  private map = new Map<string, string>();
  public failOnKeys = new Set<string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.failOnKeys.has(key)) {
      throw new Error('QuotaExceededError (simulated)');
    }
    this.map.set(key, String(value));
  }
}

const mockStorage = new MemoryStorage();

Object.defineProperty(globalThis, 'window', {
  value: { localStorage: mockStorage },
  configurable: true,
});
Object.defineProperty(globalThis, 'localStorage', {
  value: mockStorage,
  configurable: true,
});

const DEMO_ACTOR: InventoryActor = {
  professionalId: 'prof-demo-001',
  name: 'Dr. Carlos Mendes Demo',
};

async function resetFreshSeed(): Promise<StorageSchemaV1> {
  mockStorage.clear();
  mockStorage.failOnKeys.clear();
  const res = await clinicStoreRepository.initializeIfEmpty();
  assert.equal(res.ok, true, res.error);
  assert.ok(res.data);
  return res.data;
}

describe('Pacote 012 — Estoque, Compras e Fornecedores (18 Testes Obrigatórios da Seção 47 + Migração)', () => {
  beforeEach(() => {
    mockStorage.clear();
    mockStorage.failOnKeys.clear();
  });

  // --------------------------------------------------------------------------
  // TESTE 1: Compra de 2 caixas x 100 unidades = entrada de 200 unidades
  // --------------------------------------------------------------------------
  it('Teste 01: compra de 2 caixas contendo 100 unidades cada gera entrada efetiva de 200 unidades', async () => {
    const pureConv = convertProductUnitToConsumptionQty({
      product: {
        purchaseUnit: 'caixa',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 100,
        storageToConsumptionFactor: 1,
      },
      inputQty: 2,
      inputUnit: 'caixa',
    });
    assert.equal(pureConv.ok, true);
    if (pureConv.ok) {
      assert.equal(pureConv.consumptionQty, 200);
    }

    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const prodRes = await inventoryService.createOrUpdateProduct({
      internalCode: 'TST-CX-001',
      name: 'Luva Teste 100un',
      category: 'epi',
      purchaseUnit: 'caixa',
      storageUnit: 'unidade',
      consumptionUnit: 'unidade',
      purchaseToStorageFactor: 100,
      storageToConsumptionFactor: 1,
      controlLot: false,
      controlExpiration: false,
      controlSerial: false,
      expirationNotApplicable: true,
      costingMethod: 'custo_medio_ponderado',
      referenceCostCents: 60,
      minStockQty: 50,
    });
    assert.equal(prodRes.ok, true, prodRes.error);

    const entryRes = await inventoryService.recordStockEntry(
      {
        productId: prodRes.data!.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_compra',
        inputQty: 2,
        inputUnit: 'caixa',
        unitConsumptionCostCents: 60,
        movementDate: '2026-12-01',
        justification: 'Teste 01 — entrada de 2 caixas x 100 unidades',
      },
      DEMO_ACTOR
    );
    assert.equal(entryRes.ok, true, entryRes.error);
    assert.equal(entryRes.data!.movement.quantity, 200);
    assert.equal(entryRes.data!.movement.unit, 'unidade');
  });

  // --------------------------------------------------------------------------
  // TESTE 2: Estoque inicial de 200 unidades + consumo de 35 => saldo 165
  // --------------------------------------------------------------------------
  it('Teste 02: estoque inicial de 200 unidades com consumo de 35 resulta em saldo físico de 165 unidades', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const prodRes = await inventoryService.createOrUpdateProduct({
      internalCode: 'TST-SLD-002',
      name: 'Compressa Teste 002',
      category: 'materiais_descartaveis',
      purchaseUnit: 'pacote',
      storageUnit: 'unidade',
      consumptionUnit: 'unidade',
      purchaseToStorageFactor: 100,
      storageToConsumptionFactor: 1,
      controlLot: false,
      controlExpiration: false,
      controlSerial: false,
      expirationNotApplicable: true,
      costingMethod: 'custo_medio_ponderado',
      referenceCostCents: 50,
      minStockQty: 20,
    });
    assert.equal(prodRes.ok, true);
    const prod = prodRes.data!;

    const e1 = await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 200,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 50,
        movementDate: '2026-12-01',
        justification: 'Saldo inicial 200 unidades',
      },
      DEMO_ACTOR
    );
    assert.equal(e1.ok, true, e1.error);

    const c1 = await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 35,
        movementDate: '2026-12-01',
        originType: 'procedimento',
        explicitConfirmation: true,
        justification: 'Consumo confirmado de 35 unidades',
      },
      DEMO_ACTOR
    );
    assert.equal(c1.ok, true, c1.error);
    assert.equal(c1.data!.mode, 'deducted');

    const latest = (await clinicStoreRepository.getStore()).data!;
    const balance = derivePhysicalBalanceQty(latest.inventoryMovements ?? [], {
      organizationId: latest.selectedOrganizationId,
      productId: prod.id,
      locationId: loc.id,
      ownership: 'clinica',
    });
    assert.equal(balance, 165);
  });

  // --------------------------------------------------------------------------
  // TESTE 3 & TESTE 4: Custo médio ponderado móvel (10@R$20 + 10@R$30 = R$25; consumo 4 = R$100)
  // --------------------------------------------------------------------------
  it('Testes 03 e 04: 10 un a R$ 20,00 + 10 un a R$ 30,00 => custo médio R$ 25,00/un e consumo de 4 un = R$ 100,00', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const prodRes = await inventoryService.createOrUpdateProduct({
      internalCode: 'TST-CMP-003',
      name: 'Insumo Custo Médio Teste',
      category: 'materiais_descartaveis',
      purchaseUnit: 'unidade',
      storageUnit: 'unidade',
      consumptionUnit: 'unidade',
      purchaseToStorageFactor: 1,
      storageToConsumptionFactor: 1,
      controlLot: false,
      controlExpiration: false,
      controlSerial: false,
      expirationNotApplicable: true,
      costingMethod: 'custo_medio_ponderado',
      referenceCostCents: 2000,
      minStockQty: 5,
    });
    const prod = prodRes.data!;

    // Compra 1: 10 un @ R$ 20,00 (2000 centavos)
    const e1 = await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_compra',
        inputQty: 10,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 2000,
        movementDate: '2026-11-20',
        justification: 'Entrada 1: 10 un @ R$ 20,00',
      },
      DEMO_ACTOR
    );
    assert.equal(e1.ok, true);

    // Compra 2: 10 un @ R$ 30,00 (3000 centavos)
    const e2 = await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_compra',
        inputQty: 10,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 3000,
        movementDate: '2026-11-25',
        justification: 'Entrada 2: 10 un @ R$ 30,00',
      },
      DEMO_ACTOR
    );
    assert.equal(e2.ok, true);

    const midStore = (await clinicStoreRepository.getStore()).data!;
    const avg = deriveMovingWeightedAverageState({
      movements: midStore.inventoryMovements ?? [],
      organizationId: midStore.selectedOrganizationId,
      productId: prod.id,
    });
    assert.equal(avg.ownQty, 20);
    assert.equal(avg.averageUnitCostCents, 2500);
    assert.equal(avg.ownTotalValueCents, 50000);

    // Teste 04: consumo de 4 unidades => custo R$ 100,00 (10000 centavos)
    const cons = await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 4,
        movementDate: '2026-12-01',
        originType: 'procedimento',
        explicitConfirmation: true,
        justification: 'Consumo de 4 unidades ao custo médio R$ 25,00',
      },
      DEMO_ACTOR
    );
    assert.equal(cons.ok, true, cons.error);
    assert.equal(cons.data!.mode, 'deducted');
    assert.equal(cons.data!.movement!.unitCostCentsSnapshot, 2500);
    assert.equal(cons.data!.movement!.totalCostCentsSnapshot, 10000);
    assert.equal(computeConsumptionCostCents(4, 2500), 10000);
  });

  // --------------------------------------------------------------------------
  // TESTE 5: Transferência de 20 unidades entre 2 locais preserva total geral
  // --------------------------------------------------------------------------
  it('Teste 05: transferência de 20 unidades entre dois locais reduz origem em 20, aumenta destino em 20 e mantém total inalterado', async () => {
    const store = await resetFreshSeed();
    const locA = store.inventoryLocations![0];
    const locB = store.inventoryLocations![1];
    assert.notEqual(locA.id, locB.id);

    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-TRF-005',
        name: 'Seringa Transferência Teste',
        category: 'materiais_descartaveis',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: false,
        controlExpiration: false,
        controlSerial: false,
        expirationNotApplicable: true,
        costingMethod: 'custo_medio_ponderado',
        referenceCostCents: 150,
        minStockQty: 10,
      })
    ).data!;

    await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: locA.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 50,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 150,
        movementDate: '2026-12-01',
        justification: 'Saldo inicial no local A',
      },
      DEMO_ACTOR
    );

    const trf = await inventoryService.recordStockTransfer(
      {
        productId: prod.id,
        sourceLocationId: locA.id,
        destinationLocationId: locB.id,
        ownership: 'clinica',
        quantity: 20,
        movementDate: '2026-12-01',
        justification: 'Transferência para sala clínica',
      },
      DEMO_ACTOR
    );
    assert.equal(trf.ok, true, trf.error);

    const after = (await clinicStoreRepository.getStore()).data!;
    const balA = derivePhysicalBalanceQty(after.inventoryMovements ?? [], {
      organizationId: after.selectedOrganizationId,
      productId: prod.id,
      locationId: locA.id,
    });
    const balB = derivePhysicalBalanceQty(after.inventoryMovements ?? [], {
      organizationId: after.selectedOrganizationId,
      productId: prod.id,
      locationId: locB.id,
    });
    const balTotal = derivePhysicalBalanceQty(after.inventoryMovements ?? [], {
      organizationId: after.selectedOrganizationId,
      productId: prod.id,
    });

    assert.equal(balA, 30);
    assert.equal(balB, 20);
    assert.equal(balTotal, 50);
  });

  // --------------------------------------------------------------------------
  // TESTE 6: Estoque físico 100 com 30 reservadas => 70 disponíveis
  // --------------------------------------------------------------------------
  it('Teste 06: estoque físico de 100 unidades com 30 reservadas resulta em 70 unidades disponíveis', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-RES-006',
        name: 'Fio Sutura Reserva Teste',
        category: 'materiais_cirurgicos',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: false,
        controlExpiration: false,
        controlSerial: false,
        expirationNotApplicable: true,
        costingMethod: 'custo_medio_ponderado',
        referenceCostCents: 1200,
        minStockQty: 10,
      })
    ).data!;

    await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 100,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 1200,
        movementDate: '2026-12-01',
        justification: 'Saldo inicial 100 un',
      },
      DEMO_ACTOR
    );

    const resv = await inventoryService.createReservation(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 30,
        notes: 'Reserva para caso cirúrgico demo',
      },
      DEMO_ACTOR
    );
    assert.equal(resv.ok, true, resv.error);

    const latest = (await clinicStoreRepository.getStore()).data!;
    const summary = deriveAvailabilitySummary({
      movements: latest.inventoryMovements ?? [],
      reservations: latest.inventoryReservations ?? [],
      purchaseOrders: latest.purchaseOrders ?? [],
      organizationId: latest.selectedOrganizationId,
      productId: prod.id,
      locationId: loc.id,
      ownership: 'clinica',
    });
    assert.equal(summary.physicalQty, 100);
    assert.equal(summary.reservedQty, 30);
    assert.equal(summary.availableQty, 70);
  });

  // --------------------------------------------------------------------------
  // TESTE 7 & TESTE 8: Recebimento parcial (100 pedido, 40 recebido => 60 pendente) + bloqueio de duplicidade
  // --------------------------------------------------------------------------
  it('Testes 07 e 08: pedido de 100 com recebimento parcial de 40 gera entrada 40 e pendente 60; duplicidade de recebimento é bloqueada', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const supplier = store.suppliers![0];
    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-PO-007',
        name: 'Anestésico Pedido Teste',
        category: 'anestesicos',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: false,
        controlExpiration: false,
        controlSerial: false,
        expirationNotApplicable: true,
        costingMethod: 'custo_medio_ponderado',
        referenceCostCents: 400,
        minStockQty: 10,
      })
    ).data!;

    const poRes = await inventoryService.createPurchaseOrder(
      {
        supplierId: supplier.id,
        destinationLocationId: loc.id,
        ownership: 'clinica',
        status: 'confirmado',
        paymentTerms: '30 dias',
        expectedDeliveryDate: '2026-12-10',
        items: [
          {
            productId: prod.id,
            orderedPurchaseQty: 100,
            purchaseUnit: 'unidade',
            conversionToConsumptionFactor: 1,
            unitPurchasePriceCents: 400,
          },
        ],
      },
      DEMO_ACTOR
    );
    assert.equal(poRes.ok, true, poRes.error);
    const po = poRes.data!;

    // Antes do recebimento, pedido confirmado NÃO gera saldo físico
    const beforeStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(
      derivePhysicalBalanceQty(beforeStore.inventoryMovements ?? [], {
        organizationId: beforeStore.selectedOrganizationId,
        productId: prod.id,
      }),
      0
    );

    // Recebimento parcial de 40 unidades
    const rec1 = await inventoryService.registerPurchaseReceipt(
      {
        purchaseOrderId: po.id,
        receiptIdempotencyKey: 'REC-IDEMP-TEST-007',
        receivedDate: '2026-12-01',
        items: [
          {
            purchaseOrderItemId: po.items[0].id,
            receivedPurchaseQty: 40,
          },
        ],
      },
      DEMO_ACTOR
    );
    assert.equal(rec1.ok, true, rec1.error);
    assert.equal(rec1.data!.updatedOrder.status, 'parcialmente_recebido');
    assert.equal(rec1.data!.updatedOrder.items[0].receivedConsumptionQty, 40);
    assert.equal(
      rec1.data!.updatedOrder.items[0].orderedConsumptionQty -
        rec1.data!.updatedOrder.items[0].receivedConsumptionQty,
      60
    );

    const midStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(
      derivePhysicalBalanceQty(midStore.inventoryMovements ?? [], {
        organizationId: midStore.selectedOrganizationId,
        productId: prod.id,
      }),
      40
    );

    // Teste 08: tentativa duplicada com mesma chave de idempotência é bloqueada
    const recDup = await inventoryService.registerPurchaseReceipt(
      {
        purchaseOrderId: po.id,
        receiptIdempotencyKey: 'REC-IDEMP-TEST-007',
        receivedDate: '2026-12-01',
        items: [
          {
            purchaseOrderItemId: po.items[0].id,
            receivedPurchaseQty: 40,
          },
        ],
      },
      DEMO_ACTOR
    );
    assert.equal(recDup.ok, false);
    assert.match(recDup.error ?? '', /duplicad|duplicidade|já foi registrado/i);
  });

  // --------------------------------------------------------------------------
  // TESTE 9: Consumo acima do saldo disponível é bloqueado (sem saldo negativo)
  // --------------------------------------------------------------------------
  it('Teste 09: tentativa de consumo acima do saldo disponível é bloqueada sem permitir estoque negativo', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-NEG-009',
        name: 'Agulha Sem Negativo',
        category: 'materiais_descartaveis',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: false,
        controlExpiration: false,
        controlSerial: false,
        expirationNotApplicable: true,
        costingMethod: 'custo_medio_ponderado',
        referenceCostCents: 100,
        minStockQty: 5,
      })
    ).data!;

    await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 10,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 100,
        movementDate: '2026-12-01',
        justification: 'Saldo inicial 10 un',
      },
      DEMO_ACTOR
    );

    const overCons = await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 15,
        movementDate: '2026-12-01',
        originType: 'procedimento',
        explicitConfirmation: true,
        allowClinicalPendingOnIssue: false,
        justification: 'Tentativa de consumo excessivo',
      },
      DEMO_ACTOR
    );
    assert.equal(overCons.ok, false);

    const latest = (await clinicStoreRepository.getStore()).data!;
    const balance = derivePhysicalBalanceQty(latest.inventoryMovements ?? [], {
      organizationId: latest.selectedOrganizationId,
      productId: prod.id,
      locationId: loc.id,
    });
    assert.equal(balance, 10);
  });

  // --------------------------------------------------------------------------
  // TESTE 10: Lote vencido é bloqueado para uso operacional normal
  // --------------------------------------------------------------------------
  it('Teste 10: lote vencido é bloqueado para baixa operacional normal e permite documentação histórica como pendência', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-EXP-010',
        name: 'Membrana Vencida Teste',
        category: 'membranas',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: true,
        controlExpiration: true,
        controlSerial: false,
        expirationNotApplicable: false,
        costingMethod: 'custo_especifico',
        referenceCostCents: 35000,
        minStockQty: 2,
      })
    ).data!;

    const entry = await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 3,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 35000,
        movementDate: '2026-01-10',
        newLot: {
          lotNumber: 'LOT-VENC-010',
          expirationDate: '2026-06-01',
        },
        justification: 'Entrada de lote já vencido para validação',
      },
      DEMO_ACTOR
    );
    assert.equal(entry.ok, true, entry.error);
    const expiredLot = entry.data!.lot!;

    const opCheck = validateLotOperationalUse(expiredLot, '2026-12-01');
    assert.equal(opCheck.ok, false);

    // Baixa operacional normal bloqueada
    const normalBlock = await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        lotId: expiredLot.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 1,
        movementDate: '2026-12-01',
        originType: 'cirurgia',
        explicitConfirmation: true,
        allowClinicalPendingOnIssue: false,
        justification: 'Tentativa normal de uso de lote vencido',
      },
      DEMO_ACTOR
    );
    assert.equal(normalBlock.ok, false);

    // Documentação histórica de ocorrência preserva registro clínico em pendência sem baixa
    const pendingDoc = await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        lotId: expiredLot.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 1,
        movementDate: '2026-12-01',
        originType: 'cirurgia',
        explicitConfirmation: true,
        allowClinicalPendingOnIssue: true,
        justification: 'Documentação histórica de divergência em lote vencido',
      },
      DEMO_ACTOR
    );
    assert.equal(pendingDoc.ok, true, pendingDoc.error);
    assert.equal(pendingDoc.data!.mode, 'pending_reconciliation');
    assert.equal(pendingDoc.data!.pendingItem!.reason, 'lote_vencido_documentacao_historica');
  });

  // --------------------------------------------------------------------------
  // TESTE 11: Implante de terceiros utilizado em cirurgia preserva rastreabilidade sem reduzir estoque próprio
  // --------------------------------------------------------------------------
  it('Teste 11: implante consignado/terceiros utilizado em cirurgia preserva rastreabilidade sem reduzir estoque próprio nem valor patrimonial', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const sCase = store.surgicalCases![0];

    const kpisBefore = computeInventoryDashboardKpis({
      organizationId: store.selectedOrganizationId,
      products: store.inventoryProducts ?? [],
      locations: store.inventoryLocations ?? [],
      lots: store.inventoryLots ?? [],
      movements: store.inventoryMovements ?? [],
      reservations: store.inventoryReservations ?? [],
      purchaseOrders: store.purchaseOrders ?? [],
      settings: store.inventorySettings,
      referenceIsoDate: '2026-12-01',
    });

    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-TERC-011',
        name: 'Placa Consignada Hospitalar Teste',
        category: 'materiais_osteossintese',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: true,
        controlExpiration: true,
        controlSerial: false,
        expirationNotApplicable: false,
        costingMethod: 'custo_especifico',
        referenceCostCents: 0,
        minStockQty: 0,
      })
    ).data!;

    const entry = await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'consignado',
        movementType: 'entrada_inicial',
        inputQty: 2,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 250000, // será forçado a 0 por ser terceiros
        movementDate: '2026-12-01',
        newLot: { lotNumber: 'LOT-TERC-011', expirationDate: '2028-12-01' },
        justification: 'Recebimento de placa consignada de fornecedor',
      },
      DEMO_ACTOR
    );
    assert.equal(entry.ok, true, entry.error);
    assert.equal(entry.data!.movement.totalCostCentsSnapshot, 0);

    const cons = await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        lotId: entry.data!.lot!.id,
        locationId: loc.id,
        ownership: 'consignado',
        quantity: 1,
        movementDate: '2026-12-01',
        originType: 'cirurgia',
        patientId: sCase.patientId,
        surgicalCaseId: sCase.id,
        explicitConfirmation: true,
        justification: 'Utilização de placa consignada em cirurgia',
      },
      DEMO_ACTOR
    );
    assert.equal(cons.ok, true, cons.error);
    assert.equal(cons.data!.mode, 'deducted');
    assert.equal(cons.data!.movement!.totalCostCentsSnapshot, 0);

    const afterStore = (await clinicStoreRepository.getStore()).data!;
    const kpisAfter = computeInventoryDashboardKpis({
      organizationId: afterStore.selectedOrganizationId,
      products: afterStore.inventoryProducts ?? [],
      locations: afterStore.inventoryLocations ?? [],
      lots: afterStore.inventoryLots ?? [],
      movements: afterStore.inventoryMovements ?? [],
      reservations: afterStore.inventoryReservations ?? [],
      purchaseOrders: afterStore.purchaseOrders ?? [],
      settings: afterStore.inventorySettings,
      referenceIsoDate: '2026-12-01',
    });
    assert.equal(kpisAfter.ownStockManagerialValueCents, kpisBefore.ownStockManagerialValueCents);

    const trace = traceLotToPatientsAndSurgeries({
      organizationId: afterStore.selectedOrganizationId,
      lotNumberQuery: 'LOT-TERC-011',
      lots: afterStore.inventoryLots ?? [],
      movements: afterStore.inventoryMovements ?? [],
      surgicalMaterials: afterStore.surgicalMaterialItems ?? [],
      surgicalCases: afterStore.surgicalCases ?? [],
      patients: afterStore.patients,
    });
    assert.equal(trace.length, 1);
    assert.equal(trace[0].patientId, sCase.patientId);
    assert.equal(trace[0].surgicalCaseId, sCase.id);
  });

  // --------------------------------------------------------------------------
  // TESTE 12: Pedido já vinculado a Contas a Pagar bloqueia geração duplicada
  // --------------------------------------------------------------------------
  it('Teste 12: pedido de compra já vinculado a título em Contas a Pagar bloqueia geração financeira duplicada', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const supplier = store.suppliers![0];
    const expenseCat = store.financialCategories!.find((c) => c.kind === 'expense')!;
    const prod = store.inventoryProducts![0];

    const po = (
      await inventoryService.createPurchaseOrder(
        {
          supplierId: supplier.id,
          destinationLocationId: loc.id,
          ownership: 'clinica',
          status: 'confirmado',
          paymentTerms: '30 dias',
          items: [
            {
              productId: prod.id,
              orderedPurchaseQty: 5,
              purchaseUnit: prod.purchaseUnit,
              conversionToConsumptionFactor:
                prod.purchaseToStorageFactor * prod.storageToConsumptionFactor,
              unitPurchasePriceCents: 10000,
            },
          ],
        },
        DEMO_ACTOR
      )
    ).data!;

    // Sem confirmação explícita deve rejeitar
    const noConfirm = await inventoryService.generatePayableFromPurchaseOrder({
      purchaseOrderId: po.id,
      explicitUserConfirmed: false,
      categoryId: expenseCat.id,
      issueDate: '2026-12-01',
      installments: [{ dueDate: '2026-12-30', amountCents: po.totalOrderCents }],
    });
    assert.equal(noConfirm.ok, false);

    // Primeira geração confirmada passa
    const firstPay = await inventoryService.generatePayableFromPurchaseOrder({
      purchaseOrderId: po.id,
      explicitUserConfirmed: true,
      categoryId: expenseCat.id,
      issueDate: '2026-12-01',
      installments: [{ dueDate: '2026-12-30', amountCents: po.totalOrderCents }],
    });
    assert.equal(firstPay.ok, true, firstPay.error);
    assert.equal(firstPay.data!.length, 1);
    assert.equal(firstPay.data![0].isInventoryAcquisition, true);

    // Segunda tentativa para o mesmo pedido é bloqueada
    const dupPay = await inventoryService.generatePayableFromPurchaseOrder({
      purchaseOrderId: po.id,
      explicitUserConfirmed: true,
      categoryId: expenseCat.id,
      issueDate: '2026-12-01',
      installments: [{ dueDate: '2026-12-30', amountCents: po.totalOrderCents }],
    });
    assert.equal(dupPay.ok, false);
    assert.match(dupPay.error ?? '', /duplicad/i);
  });

  // --------------------------------------------------------------------------
  // TESTE 13: Alteração posterior de custo não reescreve custo histórico consumido
  // --------------------------------------------------------------------------
  it('Teste 13: alteração de preço do fornecedor ou nova compra posterior não altera o custo histórico de consumos anteriores', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-HIST-013',
        name: 'Resina Histórica Teste',
        category: 'materiais_odontologicos',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: false,
        controlExpiration: false,
        controlSerial: false,
        expirationNotApplicable: true,
        costingMethod: 'custo_medio_ponderado',
        referenceCostCents: 10000,
        minStockQty: 2,
      })
    ).data!;

    await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_compra',
        inputQty: 5,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 10000,
        movementDate: '2026-11-01',
        justification: 'Compra inicial @ R$ 100,00',
      },
      DEMO_ACTOR
    );

    const oldConsumption = await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 2,
        movementDate: '2026-11-10',
        originType: 'procedimento',
        explicitConfirmation: true,
        justification: 'Consumo histórico de 2 un',
      },
      DEMO_ACTOR
    );
    assert.equal(oldConsumption.ok, true);
    const oldMovId = oldConsumption.data!.movement!.id;
    assert.equal(oldConsumption.data!.movement!.totalCostCentsSnapshot, 20000);

    // Nova compra muito mais cara (R$ 400,00/un) + atualização do custo de referência do produto
    await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_compra',
        inputQty: 10,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 40000,
        movementDate: '2026-12-01',
        justification: 'Nova compra com reajuste @ R$ 400,00',
      },
      DEMO_ACTOR
    );
    await inventoryService.createOrUpdateProduct({
      id: prod.id,
      internalCode: prod.internalCode,
      name: prod.name,
      category: prod.category,
      purchaseUnit: prod.purchaseUnit,
      storageUnit: prod.storageUnit,
      consumptionUnit: prod.consumptionUnit,
      purchaseToStorageFactor: prod.purchaseToStorageFactor,
      storageToConsumptionFactor: prod.storageToConsumptionFactor,
      controlLot: prod.controlLot,
      controlExpiration: prod.controlExpiration,
      controlSerial: prod.controlSerial,
      expirationNotApplicable: prod.expirationNotApplicable,
      costingMethod: prod.costingMethod,
      referenceCostCents: 45000,
      minStockQty: prod.minStockQty,
    });

    const latest = (await clinicStoreRepository.getStore()).data!;
    const persistedOldMov = (latest.inventoryMovements ?? []).find((m) => m.id === oldMovId)!;
    assert.equal(persistedOldMov.unitCostCentsSnapshot, 10000);
    assert.equal(persistedOldMov.totalCostCentsSnapshot, 20000);
  });

  // --------------------------------------------------------------------------
  // TESTE 14: Cancelamento de cirurgia com materiais reservados libera reservas sem baixar estoque
  // --------------------------------------------------------------------------
  it('Teste 14: cancelamento de cirurgia com materiais reservados e não utilizados libera reservas sem gerar baixa no estoque', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-CANC-014',
        name: 'Kit Cirúrgico Cancelamento Teste',
        category: 'materiais_cirurgicos',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: false,
        controlExpiration: false,
        controlSerial: false,
        expirationNotApplicable: true,
        costingMethod: 'custo_medio_ponderado',
        referenceCostCents: 5000,
        minStockQty: 2,
      })
    ).data!;

    await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 10,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 5000,
        movementDate: '2026-12-01',
        justification: 'Saldo inicial 10 kits',
      },
      DEMO_ACTOR
    );

    const openCase = store.surgicalCases!.find(
      (c) =>
        c.status === 'em_planejamento' ||
        c.status === 'preparacao_pre_op' ||
        c.status === 'programada'
    )!;

    const rsv = await inventoryService.createReservation(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 3,
        surgicalCaseId: openCase.id,
        patientId: openCase.patientId,
      },
      DEMO_ACTOR
    );
    assert.equal(rsv.ok, true, rsv.error);

    const movCountBefore = (await clinicStoreRepository.getStore()).data!.inventoryMovements!.length;

    // Cancela a cirurgia via surgeryService
    const cancelRes = await surgeryService.transitionSurgicalCaseStatus({
      caseId: openCase.id,
      nextStatus: 'cancelada',
      changedByProfessionalId: DEMO_ACTOR.professionalId,
      changedByName: DEMO_ACTOR.name,
      note: 'Cancelamento por desistência do paciente demo',
    });
    assert.equal(cancelRes.ok, true, cancelRes.error);

    const afterStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(afterStore.inventoryMovements!.length, movCountBefore);
    const updatedRsv = afterStore.inventoryReservations!.find((r) => r.id === rsv.data!.id)!;
    assert.equal(updatedRsv.status, 'liberada');

    const avail = deriveAvailabilitySummary({
      movements: afterStore.inventoryMovements ?? [],
      reservations: afterStore.inventoryReservations ?? [],
      purchaseOrders: afterStore.purchaseOrders ?? [],
      organizationId: afterStore.selectedOrganizationId,
      productId: prod.id,
      locationId: loc.id,
      ownership: 'clinica',
    });
    assert.equal(avail.physicalQty, 10);
    assert.equal(avail.reservedQty, 0);
    assert.equal(avail.availableQty, 10);
  });

  // --------------------------------------------------------------------------
  // TESTE 15: Inventário concluído com divergência de 5 unidades aplica ajuste uma única vez
  // --------------------------------------------------------------------------
  it('Teste 15: inventário concluído com divergência de 5 unidades gera ajuste único e bloqueia reaplicação duplicada', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-INV-015',
        name: 'Gaze Inventário Teste',
        category: 'materiais_descartaveis',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: false,
        controlExpiration: false,
        controlSerial: false,
        expirationNotApplicable: true,
        costingMethod: 'custo_medio_ponderado',
        referenceCostCents: 200,
        minStockQty: 5,
      })
    ).data!;

    await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 50,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 200,
        movementDate: '2026-12-01',
        justification: 'Saldo inicial 50 un',
      },
      DEMO_ACTOR
    );

    const cntRes = await inventoryService.createInventoryCount(
      {
        referenceDate: '2026-12-01',
        scopeType: 'produto',
        scopeProductId: prod.id,
      },
      DEMO_ACTOR
    );
    assert.equal(cntRes.ok, true, cntRes.error);
    const cnt = cntRes.data!;
    assert.equal(cnt.items.length, 1);

    // Rascunho com divergência de -5 unidades (contado 45 vs 50 registrado) — não altera saldo ainda
    const draftRes = await inventoryService.saveInventoryCountDraft(
      cnt.id,
      [{ itemId: cnt.items[0].id, countedQty: 45, justification: 'Falta apurada na prateleira' }],
      'em_revisao'
    );
    assert.equal(draftRes.ok, true);
    const midStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(
      derivePhysicalBalanceQty(midStore.inventoryMovements ?? [], {
        organizationId: midStore.selectedOrganizationId,
        productId: prod.id,
      }),
      50
    );

    // Conclusão gera exatamente 1 ajuste de 5 unidades
    const concl = await inventoryService.concludeInventoryCount(
      cnt.id,
      'Conciliação mensal aprovada',
      DEMO_ACTOR
    );
    assert.equal(concl.ok, true, concl.error);
    assert.equal(concl.data!.adjustmentMovements.length, 1);
    assert.equal(concl.data!.adjustmentMovements[0].quantity, 5);
    assert.equal(concl.data!.adjustmentMovements[0].movementType, 'ajuste_negativo');

    const afterStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(
      derivePhysicalBalanceQty(afterStore.inventoryMovements ?? [], {
        organizationId: afterStore.selectedOrganizationId,
        productId: prod.id,
      }),
      45
    );

    // Segunda tentativa de conclusão/aplicação de ajustes deve ser bloqueada
    const secondConcl = await inventoryService.concludeInventoryCount(
      cnt.id,
      'Tentativa duplicada',
      DEMO_ACTOR
    );
    assert.equal(secondConcl.ok, false);
    assert.match(secondConcl.error ?? '', /duplicada|já foram aplicados/i);
  });

  // --------------------------------------------------------------------------
  // TESTE 16: Consumo clínico com saldo insuficiente preserva registro clínico e gera pendência
  // --------------------------------------------------------------------------
  it('Teste 16: registro clínico de consumo sem saldo suficiente preserva prontuário/cirurgia e cria pendência administrativa sem saldo negativo', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const patient = store.patients[0];
    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-PEND-016',
        name: 'Biomaterial Pendência Teste',
        category: 'biomateriais',
        purchaseUnit: 'grama',
        storageUnit: 'grama',
        consumptionUnit: 'grama',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: false,
        controlExpiration: false,
        controlSerial: false,
        expirationNotApplicable: true,
        costingMethod: 'custo_medio_ponderado',
        referenceCostCents: 50000,
        minStockQty: 1,
      })
    ).data!;

    const res = await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 0.5,
        movementDate: '2026-12-01',
        originType: 'cirurgia',
        patientId: patient.id,
        explicitConfirmation: true,
        allowClinicalPendingOnIssue: true,
        justification: 'Enxerto aplicado antes do lançamento da nota de entrada',
      },
      DEMO_ACTOR
    );
    assert.equal(res.ok, true, res.error);
    assert.equal(res.data!.mode, 'pending_reconciliation');
    assert.equal(res.data!.pendingItem!.reason, 'saldo_insuficiente');
    assert.equal(res.data!.pendingItem!.status, 'pendente_conciliacao');

    const afterStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(
      derivePhysicalBalanceQty(afterStore.inventoryMovements ?? [], {
        organizationId: afterStore.selectedOrganizationId,
        productId: prod.id,
      }),
      0
    );
  });

  // --------------------------------------------------------------------------
  // TESTE 17: Aquisição e consumo posterior não são somados em dupla contagem no custo econômico
  // --------------------------------------------------------------------------
  it('Teste 17: aquisição de materiais posteriormente consumidos separa fluxo de caixa e custo econômico sem dupla contagem', () => {
    const summary = computeSeparatedAcquisitionVsConsumptionSummary({
      inventoryAcquisitionPayablesCents: 150000, // R$ 1.500,00 em compras
      consumedMaterialsCostCents: 42000, // R$ 420,00 efetivamente consumidos em procedimentos
    });
    assert.equal(summary.doubleCountingPrevented, true);
    assert.equal(summary.acquisitionCashOutflowCents, 150000);
    assert.equal(summary.consumedMaterialsEconomicCostCents, 42000);
    assert.equal(summary.economicCostOfProceduresCents, 42000);
    assert.notEqual(summary.economicCostOfProceduresCents, 150000 + 42000);
  });

  // --------------------------------------------------------------------------
  // TESTE 18: Consulta por lote específico retorna todos os pacientes vinculados e exclui incompatíveis
  // --------------------------------------------------------------------------
  it('Teste 18: consulta por lote específico de implante retorna todos os pacientes vinculados e nenhum paciente incompatível', async () => {
    const store = await resetFreshSeed();
    const loc = store.inventoryLocations![0];
    const patientA = store.patients[0];
    const patientB = store.patients[1];
    const patientC = store.patients[2];
    assert.notEqual(patientA.id, patientB.id);
    assert.notEqual(patientB.id, patientC.id);

    const prod = (
      await inventoryService.createOrUpdateProduct({
        internalCode: 'TST-IMP-018',
        name: 'Implante Cone Morse Rastreabilidade 018',
        category: 'implantes_dentarios',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: true,
        controlExpiration: true,
        controlSerial: false,
        expirationNotApplicable: false,
        costingMethod: 'custo_especifico',
        referenceCostCents: 42000,
        minStockQty: 2,
      })
    ).data!;

    const eLotTarget = await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 5,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 42000,
        movementDate: '2026-12-01',
        newLot: { lotNumber: 'LOT-ALVO-999', expirationDate: '2029-12-01' },
        justification: 'Entrada lote alvo',
      },
      DEMO_ACTOR
    );
    const eLotOther = await inventoryService.recordStockEntry(
      {
        productId: prod.id,
        locationId: loc.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 5,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 42000,
        movementDate: '2026-12-01',
        newLot: { lotNumber: 'LOT-OUTRO-111', expirationDate: '2029-12-01' },
        justification: 'Entrada outro lote',
      },
      DEMO_ACTOR
    );

    // Consome LOT-ALVO-999 nos pacientes A e B
    await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        lotId: eLotTarget.data!.lot!.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 1,
        movementDate: '2026-12-01',
        originType: 'cirurgia',
        patientId: patientA.id,
        explicitConfirmation: true,
        justification: 'Instalação implante paciente A',
      },
      DEMO_ACTOR
    );
    await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        lotId: eLotTarget.data!.lot!.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 1,
        movementDate: '2026-12-01',
        originType: 'cirurgia',
        patientId: patientB.id,
        explicitConfirmation: true,
        justification: 'Instalação implante paciente B',
      },
      DEMO_ACTOR
    );
    // Consome LOT-OUTRO-111 no paciente C (NÃO deve aparecer na consulta do lote alvo)
    await inventoryService.recordClinicalConsumption(
      {
        productId: prod.id,
        lotId: eLotOther.data!.lot!.id,
        locationId: loc.id,
        ownership: 'clinica',
        quantity: 1,
        movementDate: '2026-12-01',
        originType: 'cirurgia',
        patientId: patientC.id,
        explicitConfirmation: true,
        justification: 'Instalação outro lote paciente C',
      },
      DEMO_ACTOR
    );

    const afterStore = (await clinicStoreRepository.getStore()).data!;
    const matches = traceLotToPatientsAndSurgeries({
      organizationId: afterStore.selectedOrganizationId,
      lotNumberQuery: 'LOT-ALVO-999',
      lots: afterStore.inventoryLots ?? [],
      movements: afterStore.inventoryMovements ?? [],
      surgicalMaterials: afterStore.surgicalMaterialItems ?? [],
      surgicalCases: afterStore.surgicalCases ?? [],
      patients: afterStore.patients,
    });

    const matchedPatientIds = new Set(matches.map((m) => m.patientId));
    assert.equal(matchedPatientIds.has(patientA.id), true);
    assert.equal(matchedPatientIds.has(patientB.id), true);
    assert.equal(matchedPatientIds.has(patientC.id), false);
  });

  // --------------------------------------------------------------------------
  // MIGRAÇÃO 2.9.0 -> 2.10.0 + INTEGRIDADE REFERENCIAL + CSV FORMULA SAFETY
  // --------------------------------------------------------------------------
  it('Migração 2.9.0 -> 2.10.0 preserva todos os dados anteriores, cria backup obrigatório e aborta se backup falhar', async () => {
    const seed = createDemoSeedData();
    const v29Store: StorageSchemaV1 = {
      ...seed,
      schemaVersion: '2.9.0',
      appVersion: '0.5.7',
      inventoryProducts: undefined,
      inventoryProductVariants: undefined,
      productSupplierLinks: undefined,
      inventoryLocations: undefined,
      inventoryLots: undefined,
      inventorySerialItems: undefined,
      inventoryMovements: undefined,
      inventoryReservations: undefined,
      purchaseRequisitions: undefined,
      purchaseQuotes: undefined,
      purchaseOrders: undefined,
      purchaseReceipts: undefined,
      inventoryCounts: undefined,
      inventoryConsumptionPendings: undefined,
      inventorySettings: undefined,
    };

    const rawV29 = JSON.stringify(v29Store);
    mockStorage.setItem(APP_STORAGE_KEY, rawV29);

    // 1. Falha de backup prévio aborta migração preservando v2.9.0 intocado
    mockStorage.failOnKeys.add(MIGRATION_BACKUP_STORAGE_KEY);
    const failRes = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(failRes.ok, false);
    assert.equal(mockStorage.getItem(APP_STORAGE_KEY), rawV29);

    // 2. Com backup disponível, migra limpo para v2.11.0 / V0.6.14
    mockStorage.failOnKeys.clear();
    const okRes = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(okRes.ok, true, okRes.error);
    assert.equal(okRes.data!.schemaVersion, '2.16.0');
    assert.equal(okRes.data!.appVersion, APP_VERSION);
    assert.equal(okRes.data!.patients.length, v29Store.patients.length);
    assert.equal(okRes.data!.surgicalCases!.length, v29Store.surgicalCases!.length);
    assert.ok((okRes.data!.inventoryProducts ?? []).length >= 8);
    assert.ok((okRes.data!.inventoryLocations ?? []).length >= 4);
    assert.ok(mockStorage.getItem(MIGRATION_BACKUP_STORAGE_KEY));
  });

  it('Valida integridade referencial do estoque (rejeita movimentação com produto/local órfão) e neutraliza fórmulas em CSV', () => {
    const seed = createDemoSeedData();
    const cleanCheck = validateStoreReferentialIntegrity(seed);
    assert.equal(cleanCheck.valid, true, cleanCheck.errors.join(' | '));

    const brokenStore: StorageSchemaV1 = {
      ...seed,
      inventoryMovements: [
        ...(seed.inventoryMovements ?? []),
        {
          ...(seed.inventoryMovements![0]),
          id: 'mov-orphan-test',
          productId: 'prod-inexistente-xyz',
        },
      ],
    };
    const brokenCheck = validateStoreReferentialIntegrity(brokenStore);
    assert.equal(brokenCheck.valid, false);
    assert.ok(brokenCheck.errors.some((e) => e.includes('produto inexistente')));

    // Formula injection CSV safety (=, +, -, @)
    assert.ok(
      sanitizeCsvCell('=CMD("calc")').startsWith("'") ||
        sanitizeCsvCell('=CMD("calc")').startsWith("\"'")
    );
    assert.ok(sanitizeCsvCell('+1+1').includes("'+1+1"));
  });
});
