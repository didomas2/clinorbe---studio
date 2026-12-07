/**
 * HT-DEV-CZ-I009 — Inventory, Procedure Execution & End-to-End Integration (v0.12.19)
 * Testes automatizados cobrindo:
 * - Separação entre estoque próprio da organização e materiais fornecidos por parceiro/hospital.
 * - Variantes, conversões de embalagem, fornecedores, lotes, validades e custos de aquisição.
 * - Integração com ficha técnica: pré-preenchimento estimado, confirmação clínica de quantidades
 *   reais, materiais adicionais, itens não utilizados e rastreabilidade por lote/paciente/profissional.
 * - Rejeição de lotes vencidos ou bloqueados (quarentena/interditado) no consumo ordinário.
 * - Agendamento e aceite de orçamento jamais baixam estoque automaticamente.
 * - Retirada externa (maleta) + consumo real + devolução de sobras SEM baixa dupla.
 * - Prevenção de duplicidade de execução/consumo e independência entre execução, estoque,
 *   prontuário e faturamento.
 * - Alertas de disponibilidade de materiais para procedimentos próximos.
 * - Fluxo integrado ponta a ponta: Orçamento aceito parcialmente → Contas a receber →
 *   Execução de procedimento com consumo próprio/parceiro → Recebimento parcial + desconto +
 *   estorno → Relatório de rentabilidade e reconciliação dos 5 blocos financeiros.
 * - RBAC, isolamento organizacional, rejeição em modo backend e propagação de falhas de storage.
 */
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { createDemoSeedData } from '@/src/data/seedData';
import { computeFiveBucketFinancialReconciliation } from '@/src/domain/financialReportingRules';
import {
  buildEstimatedMaterialsFromTechnicalSheet,
  buildUpcomingProcedureAvailabilityAlerts,
} from '@/src/domain/inventory/procedureExecutionAndExternalRules';
import { derivePhysicalBalanceQty } from '@/src/domain/inventory/stockLedgerRules';
import { computePricingProfitabilityOverview } from '@/src/domain/pricing/profitabilityRules';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { DATA_SCHEMA_VERSION } from '@/shared/version';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import { backupService } from '@/src/services/backupService';
import { clinicService } from '@/src/services/clinicService';
import { inventoryService } from '@/src/services/inventoryService';

function createMemoryStorage(failOnWrite = false): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      if (failOnWrite) {
        throw new Error('QuotaExceededError: falha simulada de armazenamento');
      }
      map.set(key, String(value));
    },
  };
}

async function resetDemoEnvironment() {
  const mem = createMemoryStorage(false);
  (globalThis as unknown as { localStorage: Storage }).localStorage = mem;
  (globalThis as unknown as { window: { localStorage: Storage } }).window = {
    localStorage: mem,
  };
  setPersistenceModeOverrideForTests('demo_local');
  const seeded = createDemoSeedData();
  const res = await clinicStoreRepository.saveStore(seeded);
  assert.equal(res.ok, true, res.error);
  return seeded;
}

describe('HT-DEV-CZ-I009 — Execução de Procedimentos, Ficha Técnica, Lotes e Parceiros', () => {
  test('agendamento e aceite de orçamento jamais deduzem estoque automaticamente', async () => {
    const seeded = await resetDemoEnvironment();
    const patient = seeded.patients[0];
    const professional = seeded.professionals[0];
    const procedure = seeded.procedures[0];
    const todayIso = getTodayIsoDate('America/Maceio');
    const [y0, m0, d0] = addDaysToIsoDate(todayIso, 4).split('-').map(Number);
    const probe0 = new Date(Date.UTC(y0, m0 - 1, d0));
    while (probe0.getUTCDay() === 0 || probe0.getUTCDay() === 6) {
      probe0.setUTCDate(probe0.getUTCDate() + 1);
    }
    const freeFutureDate = probe0.toISOString().slice(0, 10);

    const beforeMovementsCount = (seeded.inventoryMovements ?? []).length;

    // 1. Criar agendamento para procedimento com ficha técnica (data sem bloqueio restritivo)
    const apptRes = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: professional.id,
      procedureId: procedure.id,
      date: freeFutureDate,
      startTime: '10:00',
      endTime: '11:00',
      type: 'procedimento',
      status: 'confirmado',
      notes: 'Teste I009 — não pode baixar estoque no agendamento',
    });
    assert.equal(apptRes.ok, true, apptRes.error);

    // 2. Criar e aceitar orçamento
    const budRes = await clinicService.createBudget({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Orçamento I009 — sem baixa automática',
      status: 'apresentado',
      issueDate: todayIso,
      globalDiscountCents: 0,
      items: [
        {
          procedureId: procedure.id,
          nameSnapshot: procedure.name,
          quantity: 1,
          unitPriceCents: 80_000,
          discountCents: 0,
        },
      ],
    });
    assert.equal(budRes.ok, true, budRes.error);

    const accRes = await clinicService.acceptBudget(budRes.data!.id, {
      acceptedByName: patient.fullName,
    });
    assert.equal(accRes.ok, true, accRes.error);

    const afterSnap = (await clinicService.loadSnapshot()).data!;
    assert.equal(
      (afterSnap.inventoryMovements ?? []).length,
      beforeMovementsCount,
      'Agendamento e aceite de orçamento não devem gerar movimentações de estoque.'
    );
  });

  test('confirma consumo por ficha técnica com material próprio, adicional, não utilizado e material de parceiro; rejeita lotes vencidos/bloqueados e duplicidade', async () => {
    const seeded = await resetDemoEnvironment();
    const todayIso = getTodayIsoDate('America/Maceio');
    const futureExp = addDaysToIsoDate(todayIso, 180);
    const pastExp = addDaysToIsoDate(todayIso, -10);
    const patient = seeded.patients[0];
    const professional = seeded.professionals[0];
    const procedure = seeded.procedures[0];
    const location = seeded.inventoryLocations![0];
    const actor = { professionalId: professional.id, name: professional.name };

    // Criar produto com conversão caixa -> unidade (1 caixa = 10 unidades) e controle de lote/validade
    const prodRes = await inventoryService.createOrUpdateProduct(
      {
        name: 'Fio Cirúrgico Nylon 5-0 Demo',
        category: 'descartavel',
        purchaseUnit: 'caixa',
        storageUnit: 'caixa',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 10,
        controlLot: true,
        controlExpiration: true,
        controlSerial: false,
        expirationNotApplicable: false,
        minStockQty: 5,
        referenceCostCents: 1_500, // R$ 15,00/un
        costingMethod: 'custo_medio_ponderado',
      }
    );
    assert.equal(prodRes.ok, true, prodRes.error);
    const product = prodRes.data!;

    // Entrada de 1 caixa (= 10 unidades) em lote válido a R$ 15,00/un
    const validEntry = await inventoryService.recordStockEntry(
      {
        productId: product.id,
        locationId: location.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 1,
        inputUnit: 'caixa',
        unitConsumptionCostCents: 1_500,
        movementDate: todayIso,
        newLot: {
          lotNumber: 'LOT-OK-I009',
          expirationDate: futureExp,
        },
        justification: 'Entrada inicial lote válido I009',
      },
      actor
    );
    assert.equal(validEntry.ok, true, validEntry.error);
    const validLot = validEntry.data!.lot!;
    assert.equal(validEntry.data!.movement.quantity, 10);

    // Entrada de lote vencido e lote em quarentena para testar bloqueio operacional
    const expiredEntry = await inventoryService.recordStockEntry(
      {
        productId: product.id,
        locationId: location.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 2,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 1_500,
        movementDate: todayIso,
        newLot: {
          lotNumber: 'LOT-EXP-I009',
          expirationDate: pastExp,
        },
        justification: 'Entrada lote vencido teste bloqueio',
      },
      actor
    );
    assert.equal(expiredEntry.ok, true, expiredEntry.error);
    const expiredLot = expiredEntry.data!.lot!;

    const blockedEntry = await inventoryService.recordStockEntry(
      {
        productId: product.id,
        locationId: location.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 2,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 1_500,
        movementDate: todayIso,
        newLot: {
          lotNumber: 'LOT-QUAR-I009',
          expirationDate: futureExp,
        },
        justification: 'Entrada lote para quarentena',
      },
      actor
    );
    assert.equal(blockedEntry.ok, true, blockedEntry.error);
    const blockedLot = blockedEntry.data!.lot!;
    const blockStatusRes = await inventoryService.updateLotStatus(
      blockedLot.id,
      'quarentena',
      'Bloqueio sanitário de teste',
      actor
    );
    assert.equal(blockStatusRes.ok, true, blockStatusRes.error);

    // 1. Rejeitar consumo com lote vencido
    const rejectExpired = await inventoryService.confirmProcedureMaterialConsumption(
      {
        executionKey: 'exec-test-expired',
        patientId: patient.id,
        professionalId: professional.id,
        procedureId: procedure.id,
        executedAt: todayIso,
        explicitConfirmation: true,
        items: [
          {
            productId: product.id,
            lotId: expiredLot.id,
            locationId: location.id,
            ownership: 'clinica',
            actualQty: 1,
          },
        ],
      },
      actor
    );
    assert.equal(rejectExpired.ok, false);
    assert.ok(rejectExpired.error?.toLowerCase().includes('vencid'));

    // 2. Rejeitar consumo com lote bloqueado/quarentena
    const rejectBlocked = await inventoryService.confirmProcedureMaterialConsumption(
      {
        executionKey: 'exec-test-blocked',
        patientId: patient.id,
        professionalId: professional.id,
        procedureId: procedure.id,
        executedAt: todayIso,
        explicitConfirmation: true,
        items: [
          {
            productId: product.id,
            lotId: blockedLot.id,
            locationId: location.id,
            ownership: 'clinica',
            actualQty: 1,
          },
        ],
      },
      actor
    );
    assert.equal(rejectBlocked.ok, false);

    // 3. Confirmar execução real com:
    //    - 3 unidades próprias do lote válido (R$ 45,00)
    //    - 1 item previsto marcado como NÃO utilizado
    //    - 2 unidades fornecidas por clínica parceira (NÃO deve deduzir estoque próprio nem somar custo próprio)
    const beforeReceivablesCount = (await clinicService.loadSnapshot()).data!.receivableTitles.length;
    const beforeNotesCount = (await clinicService.loadSnapshot()).data!.clinicalNotes.length;

    const confirmRes = await inventoryService.confirmProcedureMaterialConsumption(
      {
        executionKey: 'exec-i009-unique-001',
        patientId: patient.id,
        professionalId: professional.id,
        procedureId: procedure.id,
        executedAt: todayIso,
        explicitConfirmation: true,
        items: [
          {
            productId: product.id,
            lotId: validLot.id,
            locationId: location.id,
            ownership: 'clinica',
            estimatedQty: 2,
            actualQty: 3, // quantidade real ajustada acima do estimado
            isAdditional: false,
          },
          {
            productId: product.id,
            ownership: 'clinica',
            descriptionSnapshot: 'Membrana prevista não utilizada',
            estimatedQty: 1,
            actualQty: 0,
            isUnused: true,
          },
          {
            productId: product.id,
            ownership: 'terceiros',
            descriptionSnapshot: 'Kit cirúrgico fornecido pela clínica parceira',
            lotNumberSnapshot: 'LOT-PARCEIRO-99',
            actualQty: 2,
            providedByPartnerLabel: 'Clínica Parceira Centro',
          },
        ],
      },
      actor
    );
    assert.equal(confirmRes.ok, true, confirmRes.error);
    const { execution, movements } = confirmRes.data!;

    // Verificar separação próprio vs parceiro e rastreabilidade de lote/paciente/profissional
    assert.equal(movements.length, 1);
    assert.equal(movements[0].lotId, validLot.id);
    assert.equal(movements[0].patientId, patient.id);
    assert.equal(movements[0].procedureId, procedure.id);
    assert.equal(movements[0].responsibleProfessionalId, professional.id);
    assert.equal(execution.confirmedOwnMaterialsCostCents, 4_500); // 3 x R$ 15,00 (exclui parceiro!)
    assert.equal(execution.partnerProvidedMaterials.length, 1);
    assert.equal(execution.partnerProvidedMaterials[0].lotNumberSnapshot, 'LOT-PARCEIRO-99');
    assert.equal(execution.unusedEstimatedItems.length, 1);

    // Saldo do lote válido deve ser exatamente 10 - 3 = 7 (parceiro não deduziu!)
    const snap = (await clinicService.loadSnapshot()).data!;
    const validLotBalance = derivePhysicalBalanceQty(snap.inventoryMovements ?? [], {
      organizationId: snap.organization.id,
      productId: product.id,
      lotId: validLot.id,
      locationId: location.id,
      ownership: 'clinica',
    });
    assert.equal(validLotBalance, 7);

    // Independência: execução/consumo NÃO gerou título financeiro nem nota clínica automaticamente
    assert.equal(snap.receivableTitles.length, beforeReceivablesCount);
    assert.equal(snap.clinicalNotes.length, beforeNotesCount);

    // 4. Bloquear duplicidade com a mesma executionKey
    const dupRes = await inventoryService.confirmProcedureMaterialConsumption(
      {
        executionKey: 'exec-i009-unique-001',
        patientId: patient.id,
        professionalId: professional.id,
        procedureId: procedure.id,
        executedAt: todayIso,
        explicitConfirmation: true,
        items: [
          {
            productId: product.id,
            lotId: validLot.id,
            locationId: location.id,
            ownership: 'clinica',
            actualQty: 1,
          },
        ],
      },
      actor
    );
    assert.equal(dupRes.ok, false);
    assert.ok(dupRes.error?.toLowerCase().includes('duplicidade'));
  });

  test('retirada externa (maleta) + consumo real + devolução de sobras preserva saldo exato sem baixa dupla', async () => {
    const seeded = await resetDemoEnvironment();
    const todayIso = getTodayIsoDate('America/Maceio');
    const futureExp = addDaysToIsoDate(todayIso, 200);
    const professional = seeded.professionals[0];
    const patient = seeded.patients[0];
    const procedure = seeded.procedures[0];
    const originLoc = seeded.inventoryLocations![0];
    const actor = { professionalId: professional.id, name: professional.name };

    // Criar local externo / maleta cirúrgica
    const maletaRes = await inventoryService.createOrUpdateLocation({
      name: 'Maleta Cirúrgica Externa — Dr. Demo',
      type: 'maleta_cirurgica',
      responsibleProfessionalId: professional.id,
      active: true,
    });
    assert.equal(maletaRes.ok, true, maletaRes.error);
    const maletaLoc = maletaRes.data!;

    // Criar produto e dar entrada de 10 unidades na origem
    const prodRes = await inventoryService.createOrUpdateProduct(
      {
        name: 'Biomaterial Granulado 0,5g Demo',
        category: 'biomaterial',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: true,
        controlExpiration: true,
        controlSerial: false,
        expirationNotApplicable: false,
        minStockQty: 2,
        referenceCostCents: 25_000,
        costingMethod: 'custo_especifico',
      }
    );
    assert.equal(prodRes.ok, true, prodRes.error);
    const product = prodRes.data!;

    const entryRes = await inventoryService.recordStockEntry(
      {
        productId: product.id,
        locationId: originLoc.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 10,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 25_000,
        movementDate: todayIso,
        newLot: { lotNumber: 'BIO-EXT-01', expirationDate: futureExp },
        justification: 'Saldo inicial biomaterial para teste maleta',
      },
      actor
    );
    assert.equal(entryRes.ok, true, entryRes.error);
    const lot = entryRes.data!.lot!;

    // PASSO 1: Retirar 4 unidades da origem para a maleta externa
    const wRes = await inventoryService.createExternalMaterialWithdrawal(
      {
        sourceLocationId: originLoc.id,
        externalLocationId: maletaLoc.id,
        professionalId: professional.id,
        patientId: patient.id,
        procedureId: procedure.id,
        withdrawalDate: todayIso,
        justification: 'Cirurgia em clínica parceira',
        items: [
          {
            productId: product.id,
            lotId: lot.id,
            ownership: 'clinica',
            quantity: 4,
          },
        ],
      },
      actor
    );
    assert.equal(wRes.ok, true, wRes.error);
    const withdrawal = wRes.data!;

    // Conferir conservação imediata após retirada: origem = 6, maleta = 4, total org = 10
    const snapAfterWithdrawal = (await clinicService.loadSnapshot()).data!;
    assert.equal(
      derivePhysicalBalanceQty(snapAfterWithdrawal.inventoryMovements ?? [], {
        organizationId: snapAfterWithdrawal.organization.id,
        productId: product.id,
        locationId: originLoc.id,
      }),
      6
    );
    assert.equal(
      derivePhysicalBalanceQty(snapAfterWithdrawal.inventoryMovements ?? [], {
        organizationId: snapAfterWithdrawal.organization.id,
        productId: product.id,
        locationId: maletaLoc.id,
      }),
      4
    );
    assert.equal(
      derivePhysicalBalanceQty(snapAfterWithdrawal.inventoryMovements ?? [], {
        organizationId: snapAfterWithdrawal.organization.id,
        productId: product.id,
      }),
      10
    );

    // Rejeitar conciliação que exceda o retirado (3 + 2 = 5 > 4)
    const overRec = await inventoryService.reconcileExternalMaterialWithdrawal(
      withdrawal.id,
      {
        reconciledDate: todayIso,
        items: [{ withdrawalItemId: withdrawal.items[0].id, consumedQty: 3, returnedQty: 2 }],
      },
      actor
    );
    assert.equal(overRec.ok, false);

    // PASSO 2: Conciliar: 2 consumidos no paciente + 2 devolvidos sem uso à origem
    const recRes = await inventoryService.reconcileExternalMaterialWithdrawal(
      withdrawal.id,
      {
        reconciledDate: todayIso,
        items: [
          {
            withdrawalItemId: withdrawal.items[0].id,
            consumedQty: 2,
            returnedQty: 2,
            patientId: patient.id,
            procedureId: procedure.id,
          },
        ],
      },
      actor
    );
    assert.equal(recRes.ok, true, recRes.error);
    assert.equal(recRes.data!.withdrawal.status, 'conciliado');

    // VERIFICAÇÃO ANTI-BAIXA DUPLA:
    // Inicial = 10; Retirado = 4; Consumido = 2; Devolvido = 2
    // => Origem DEVE ser 8 (10 - 4 + 2), Maleta DEVE ser 0 (4 - 2 - 2), Total org DEVE ser 8 (NUNCA 6!)
    const snapFinal = (await clinicService.loadSnapshot()).data!;
    const finalOrigin = derivePhysicalBalanceQty(snapFinal.inventoryMovements ?? [], {
      organizationId: snapFinal.organization.id,
      productId: product.id,
      locationId: originLoc.id,
    });
    const finalMaleta = derivePhysicalBalanceQty(snapFinal.inventoryMovements ?? [], {
      organizationId: snapFinal.organization.id,
      productId: product.id,
      locationId: maletaLoc.id,
    });
    const finalTotal = derivePhysicalBalanceQty(snapFinal.inventoryMovements ?? [], {
      organizationId: snapFinal.organization.id,
      productId: product.id,
    });
    assert.equal(finalOrigin, 8);
    assert.equal(finalMaleta, 0);
    assert.equal(finalTotal, 8);
  });

  test('gera alertas de disponibilidade para procedimentos próximos vinculados a ficha técnica', async () => {
    const seeded = await resetDemoEnvironment();
    const todayIso = getTodayIsoDate('America/Maceio');
    const [y1, m1, d1] = addDaysToIsoDate(todayIso, 3).split('-').map(Number);
    const probe1 = new Date(Date.UTC(y1, m1 - 1, d1));
    while (probe1.getUTCDay() === 0 || probe1.getUTCDay() === 6) {
      probe1.setUTCDate(probe1.getUTCDate() + 1);
    }
    const in3Days = probe1.toISOString().slice(0, 10);
    const patient = seeded.patients[0];
    const professional = seeded.professionals[0];
    const procedure = seeded.procedures[0];
    const profile = seeded.careStructureProfiles![0];
    const actor = { professionalId: professional.id, name: professional.name };

    // Criar produto sem estoque suficiente (0 unidades disponíveis)
    const prodRes = await inventoryService.createOrUpdateProduct(
      {
        name: 'Implante Especial 4.0x11.5mm Demo',
        category: 'implante',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: true,
        controlExpiration: true,
        controlSerial: false,
        expirationNotApplicable: false,
        minStockQty: 2,
        referenceCostCents: 40_000,
        costingMethod: 'custo_especifico',
      }
    );
    assert.equal(prodRes.ok, true, prodRes.error);
    const rareProduct = prodRes.data!;

    // Vincular ficha técnica vigente do procedimento exigindo 2 unidades deste implante
    const storeRes = await clinicStoreRepository.getStore();
    assert.ok(storeRes.ok && storeRes.data);
    const store = storeRes.data;
    const now = new Date().toISOString();
    const customSheet = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      procedureId: procedure.id,
      profileId: profile.id,
      techniqueLabel: 'Protocolo Demo I009',
      versionNumber: 99,
      isCurrentVersion: true,
      estimatedDurationMinutes: 60,
      directStructureRentalCents: 0,
      additionalProfessionalRemunerationCents: 0,
      items: [
        {
          id: generateUuid(),
          kind: 'material' as const,
          inventoryProductId: rareProduct.id,
          description: rareProduct.name,
          quantity: 2,
          unitLabel: 'unidade',
          unitCostCents: 40_000,
          lossBp: 0,
          computedCostCents: 80_000,
          paidDirectlyByPatientToThirdParty: false,
          responsibility: 'clinica' as const,
          isVariableCost: true,
        },
      ],
      active: true,
      createdAt: now,
      updatedAt: now,
    };

    const existingSheets = (store.procedureTechnicalSheets ?? []).map((s) =>
      s.procedureId === procedure.id ? { ...s, isCurrentVersion: false } : s
    );
    await clinicStoreRepository.saveStore({
      ...store,
      procedureTechnicalSheets: [...existingSheets, customSheet],
    });

    // Verificar pré-preenchimento a partir da ficha técnica
    const drafts = buildEstimatedMaterialsFromTechnicalSheet({
      technicalSheet: customSheet,
      products: [rareProduct],
    });
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0].productId, rareProduct.id);
    assert.equal(drafts[0].estimatedQty, 2);

    // Agendar o procedimento daqui a 3 dias
    const apptRes = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: professional.id,
      procedureId: procedure.id,
      date: in3Days,
      startTime: '09:00',
      endTime: '10:00',
      type: 'cirurgia',
      status: 'confirmado',
      notes: 'Teste alerta de disponibilidade futura',
    });
    assert.equal(apptRes.ok, true, apptRes.error);

    const snap = (await clinicService.loadSnapshot()).data!;
    const alerts = buildUpcomingProcedureAvailabilityAlerts({
      organizationId: snap.organization.id,
      referenceIsoDate: todayIso,
      horizonDays: 14,
      appointments: snap.appointments,
      treatmentPlans: snap.treatmentPlans,
      surgicalCases: snap.surgicalCases,
      procedures: snap.procedures,
      technicalSheets: snap.procedureTechnicalSheets ?? [],
      pricingMaterials: snap.pricingMaterials ?? [],
      products: snap.inventoryProducts ?? [],
      lots: snap.inventoryLots ?? [],
      movements: snap.inventoryMovements ?? [],
      reservations: snap.inventoryReservations ?? [],
    });

    const match = alerts.find((a) => a.productId === rareProduct.id);
    assert.ok(match, 'Deveria alertar déficit de material para procedimento agendado em 3 dias.');
    assert.equal(match.requiredQty, 2);
    assert.equal(match.availableQty, 0);
    assert.equal(match.shortfallQty, 2);
  });
});

describe('HT-DEV-CZ-I008 + I009 — Integração Ponta a Ponta, RBAC, Modo Backend, Storage e Backup', () => {
  test('fluxo completo: orçamento aceito parcialmente -> contas a receber -> execução/consumo -> recebimento/desconto/estorno -> rentabilidade e 5 blocos', async () => {
    const seeded = await resetDemoEnvironment();
    const todayIso = getTodayIsoDate('America/Maceio');
    const futureExp = addDaysToIsoDate(todayIso, 365);
    const patient = seeded.patients[0];
    const professional = seeded.professionals[0];
    const procedure = seeded.procedures[0];
    const location = seeded.inventoryLocations![0];
    const incomeCategory = seeded.financialCategories!.find((c) => c.kind === 'income' && c.active)!;
    const paymentMethod = seeded.paymentMethods!.find((m) => m.active && !m.requiresCardSettlement)!;
    const account = seeded.financialAccounts!.find((a) => a.active && a.type !== 'cartao_recebimento')!;
    const actor = { professionalId: professional.id, name: professional.name };

    // 1. Criar estoque próprio do material (5 un x R$ 100,00 = R$ 500,00)
    const prodRes = await inventoryService.createOrUpdateProduct(
      {
        name: 'Kit Cirúrgico End-to-End Demo',
        category: 'material_clinico',
        purchaseUnit: 'unidade',
        storageUnit: 'unidade',
        consumptionUnit: 'unidade',
        purchaseToStorageFactor: 1,
        storageToConsumptionFactor: 1,
        controlLot: true,
        controlExpiration: true,
        controlSerial: false,
        expirationNotApplicable: false,
        minStockQty: 1,
        referenceCostCents: 10_000,
        costingMethod: 'custo_medio_ponderado',
      }
    );
    assert.equal(prodRes.ok, true);
    const entry = await inventoryService.recordStockEntry(
      {
        productId: prodRes.data!.id,
        locationId: location.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 5,
        inputUnit: 'unidade',
        unitConsumptionCostCents: 10_000,
        movementDate: todayIso,
        newLot: { lotNumber: 'E2E-LOT-01', expirationDate: futureExp },
        justification: 'Saldo inicial E2E',
      },
      actor
    );
    assert.equal(entry.ok, true);

    // 2. Orçamento com 2 itens (R$ 1.200 + R$ 800) -> aceite parcial SOMENTE do item 1 (R$ 1.200)
    const bRes = await clinicService.createBudget({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Orçamento E2E I008+I009',
      status: 'apresentado',
      issueDate: todayIso,
      globalDiscountCents: 0,
      items: [
        {
          procedureId: procedure.id,
          nameSnapshot: procedure.name,
          quantity: 1,
          unitPriceCents: 120_000,
          discountCents: 0,
        },
        {
          procedureId: procedure.id,
          nameSnapshot: `${procedure.name} (Opcional não aceito)`,
          quantity: 1,
          unitPriceCents: 80_000,
          discountCents: 0,
        },
      ],
    });
    assert.equal(bRes.ok, true);
    const accRes = await clinicService.acceptBudget(bRes.data!.id, {
      acceptedItemIds: [bRes.data!.items[0].id],
      acceptedByName: patient.fullName,
    });
    assert.equal(accRes.ok, true);
    assert.equal(accRes.data!.acceptedTotalCents, 120_000);

    // 3. Gerar título a receber exclusivamente do valor aceito (2 x R$ 600,00)
    const convRes = await clinicService.convertBudgetToReceivables(bRes.data!.id, {
      categoryId: incomeCategory.id,
      issueDate: todayIso,
      competenceDate: todayIso,
      firstDueDate: todayIso,
      installmentCount: 2,
    });
    assert.equal(convRes.ok, true);
    const title = convRes.data!.receivableTitle;
    assert.equal(title.netAmountCents, 120_000);

    // 4. Executar procedimento e confirmar consumo real (2 un próprias = R$ 200,00 + 1 item parceiro)
    const execRes = await inventoryService.confirmProcedureMaterialConsumption(
      {
        executionKey: 'e2e-exec-001',
        patientId: patient.id,
        professionalId: professional.id,
        procedureId: procedure.id,
        executedAt: todayIso,
        productionReferenceCents: 120_000,
        explicitConfirmation: true,
        items: [
          {
            productId: prodRes.data!.id,
            lotId: entry.data!.lot!.id,
            locationId: location.id,
            ownership: 'clinica',
            actualQty: 2,
          },
          {
            ownership: 'terceiros',
            descriptionSnapshot: 'Prótese fornecida pelo parceiro',
            actualQty: 1,
            providedByPartnerLabel: 'Laboratório Parceiro Demo',
          },
        ],
      },
      actor
    );
    assert.equal(execRes.ok, true, execRes.error);
    assert.equal(execRes.data!.execution.confirmedOwnMaterialsCostCents, 20_000);

    // 5. Recebimento parcial (R$ 500,00), desconto comercial (R$ 100,00) e estorno parcial (R$ 50,00)
    const recRes = await clinicService.registerReceivableReceipt({
      receivableTitleId: title.id,
      installmentId: title.installments[0].id,
      receivedAt: todayIso,
      amountCents: 50_000,
      paymentMethodId: paymentMethod.id,
      financialAccountId: account.id,
    });
    assert.equal(recRes.ok, true);

    const discRes = await clinicService.applyReceivableDiscount(
      title.id,
      10_000,
      'Desconto comercial E2E'
    );
    assert.equal(discRes.ok, true);
    assert.equal(discRes.data!.netAmountCents, 110_000);

    const revRes = await clinicService.createFinancialReversal({
      targetType: 'receipt',
      targetId: recRes.data!.receipt.id,
      amountCents: 5_000,
      reversedAt: todayIso,
      reason: 'Estorno parcial E2E',
    });
    assert.equal(revRes.ok, true);

    // 6. Verificar reconciliação dos 5 blocos e rentabilidade comparativa Estimado × Real
    const snap = (await clinicService.loadSnapshot()).data!;
    const buckets = computeFiveBucketFinancialReconciliation(snap, todayIso, todayIso, todayIso);
    assert.ok(buckets.contractedAmountsCents >= 120_000);
    assert.ok(buckets.clinicalProductionCents >= 120_000);
    assert.ok(buckets.recognizedRevenueCents >= 110_000);
    assert.ok(buckets.refundsAndReversalsCents >= 5_000);

    const profOverview = computePricingProfitabilityOverview({
      profiles: snap.careStructureProfiles ?? [],
      costItems: snap.pricingCostItems ?? [],
      capacityConfigs: snap.productiveCapacityConfigs ?? [],
      technicalSheets: snap.procedureTechnicalSheets ?? [],
      snapshots: snap.pricingSnapshots ?? [],
      procedures: snap.procedures,
      professionals: snap.professionals,
      budgets: snap.budgets,
      receivableTitles: snap.receivableTitles,
      receiptRecords: snap.receiptRecords,
      commissionEntries: snap.commissionEntries,
      inventoryMovements: snap.inventoryMovements ?? [],
      patients: snap.patients,
      patientInsurances: snap.patientInsurances ?? [],
      settings: snap.pricingSettings,
      periodStart: todayIso,
      periodEnd: todayIso,
    });
    const procRow = profOverview.procedureRows.find((r) => r.procedureId === procedure.id)!;
    assert.ok(procRow);
    assert.ok(procRow.confirmedMaterialCostCents >= 20_000);
    assert.equal(procRow.estimatedCostIsConfirmedExpense, false);

    // 7. Compatibilidade de backup preservando schemaVersion 2.16.0 e novas coleções
    const exported = await backupService.exportDemoBackup();
    assert.equal(exported.ok, true, exported.error);
    const parsedBackup = JSON.parse(exported.data!.jsonString) as {
      schemaVersion: string;
      store: { procedureExecutions?: unknown[] };
    };
    assert.equal(parsedBackup.schemaVersion, DATA_SCHEMA_VERSION);
    assert.ok((parsedBackup.store.procedureExecutions ?? []).length >= 1);
  });

  test('aplica RBAC, rejeita modo backend explícito e propaga falha de armazenamento', async () => {
    const seeded = await resetDemoEnvironment();
    const todayIso = getTodayIsoDate('America/Maceio');
    const actor = { professionalId: seeded.professionals[0].id, name: seeded.professionals[0].name };

    // RBAC: sem inventory.manage -> bloqueado
    const denied = await inventoryService.confirmProcedureMaterialConsumption(
      {
        patientId: seeded.patients[0].id,
        professionalId: seeded.professionals[0].id,
        procedureId: seeded.procedures[0].id,
        executedAt: todayIso,
        explicitConfirmation: true,
        items: [],
      },
      actor,
      { effectivePermissions: ['patients.view'] }
    );
    assert.equal(denied.ok, false);
    assert.ok(denied.error?.includes('Permissão insuficiente'));

    // Modo backend explícito -> rejeição sem fallback silencioso
    setPersistenceModeOverrideForTests('production');
    const blockedProd = await inventoryService.confirmProcedureMaterialConsumption(
      {
        patientId: seeded.patients[0].id,
        professionalId: seeded.professionals[0].id,
        procedureId: seeded.procedures[0].id,
        executedAt: todayIso,
        explicitConfirmation: true,
        items: [],
      },
      actor
    );
    assert.equal(blockedProd.ok, false);
    setPersistenceModeOverrideForTests('demo_local');

    // Falha de armazenamento (localStorage.setItem lança erro) -> retorna ok: false sem sucesso falso
    const currentStore = (await clinicStoreRepository.getStore()).data!;
    const failingStorage = createMemoryStorage(true);
    // Pré-popular leitura via getItem retornando store atual, enquanto setItem falha
    const rawSnapshot = JSON.stringify(currentStore);
    const origGetItem = failingStorage.getItem.bind(failingStorage);
    failingStorage.getItem = (key: string) =>
      key.includes('healthtech') || key.includes('clinorbe') ? rawSnapshot : origGetItem(key);
    (globalThis as unknown as { localStorage: Storage }).localStorage = failingStorage;
    (globalThis as unknown as { window: { localStorage: Storage } }).window = {
      localStorage: failingStorage,
    };

    const failSave = await inventoryService.confirmProcedureMaterialConsumption(
      {
        executionKey: 'fail-storage-key',
        patientId: seeded.patients[0].id,
        professionalId: seeded.professionals[0].id,
        procedureId: seeded.procedures[0].id,
        executedAt: todayIso,
        explicitConfirmation: true,
        items: [],
      },
      actor
    );
    assert.equal(failSave.ok, false);
  });
});
