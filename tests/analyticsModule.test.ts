import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { APP_VERSION } from '@/shared/version';
import { createDemoSeedData } from '@/src/data/seedData';
import { computeFinancialIntelligenceSummary } from '@/src/domain/analytics/financialIntelligenceRules';
import {
  buildIntegratedReport,
  buildOperationalAlerts,
  evaluateManagerialGoal,
  runManagerialDiagnostics,
} from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import {
  computeExecutiveKpiSnapshot,
  computePeriodVariation,
} from '@/src/domain/analytics/kpiCatalogAndComparisonRules';
import {
  computeAgendaProductivityMetrics,
  computeOccupancyRatePercent,
  mergeAppointmentIntervalsMinutes,
} from '@/src/domain/analytics/productivityAndCapacityRules';
import { computeFinancialOverviewMetrics } from '@/src/domain/financialReportingRules';
import { computeInventoryDashboardKpis } from '@/src/domain/inventory/inventoryCountAndReportingRules';
import { calculateSimpleBreakEvenRevenue } from '@/src/domain/pricing/profitabilityRules';
import { validateStoreReferentialIntegrity } from '@/src/domain/storeIntegrityRules';
import { buildSafeCsvContent } from '@/src/lib/csvExport';
import { APP_STORAGE_KEY, MIGRATION_BACKUP_STORAGE_KEY } from '@/src/lib/storage';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { LocalStorageClinicRepository } from '@/src/repositories/localStorageRepository';
import type { AnalyticsAlertState, ManagerialGoal } from '@/src/types/analytics';
import type {
  Appointment,
  FinancialAccount,
  FinancialMovement,
  InventoryMovement,
  StorageSchemaV1,
} from '@/src/types/models';

function installMockLocalStorage(opts?: { failOnKey?: string }) {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      if (opts?.failOnKey && key === opts.failOnKey) {
        throw new Error('QuotaExceededError (simulated)');
      }
      store.set(key, String(value));
    },
  };
  (globalThis as unknown as { window: { localStorage: Storage } }).window = {
    localStorage: mockStorage,
  };
  return store;
}

function buildSnapshotFromSeed(seed: StorageSchemaV1): ClinicDataSnapshot {
  return {
    organization: seed.organizations[0],
    clinic: seed.clinics[0],
    professionals: seed.professionals,
    patients: seed.patients,
    appointments: seed.appointments,
    medicalHistories: seed.medicalHistories,
    clinicalNotes: seed.clinicalNotes,
    professionalAvailabilities: seed.professionalAvailabilities,
    scheduleBlocks: seed.scheduleBlocks,
    waitlistEntries: seed.waitlistEntries,
    procedures: seed.procedures,
    treatmentPlans: seed.treatmentPlans,
    clinicalTemplates: seed.clinicalTemplates,
    clinicalFormRecords: seed.clinicalFormRecords,
    patientClinicalAlerts: seed.patientClinicalAlerts,
    clinicalDocuments: seed.clinicalDocuments,
    clinicalAttachments: seed.clinicalAttachments,
    odontogramRecords: seed.odontogramRecords,
    vitalSignsRecords: seed.vitalSignsRecords,
    financialAccounts: seed.financialAccounts ?? [],
    financialCategories: seed.financialCategories ?? [],
    costCenters: seed.costCenters ?? [],
    paymentMethods: seed.paymentMethods ?? [],
    receivableTitles: seed.receivableTitles ?? [],
    receivableInstallments: seed.receivableInstallments ?? [],
    receiptRecords: seed.receiptRecords ?? [],
    cardSettlements: seed.cardSettlements ?? [],
    suppliers: seed.suppliers ?? [],
    payableTitles: seed.payableTitles ?? [],
    paymentRecords: seed.paymentRecords ?? [],
    recurringExpenseTemplates: seed.recurringExpenseTemplates ?? [],
    financialMovements: seed.financialMovements ?? [],
    accountTransfers: seed.accountTransfers ?? [],
    financialReversals: seed.financialReversals ?? [],
    budgets: seed.budgets ?? [],
    commissionRules: seed.commissionRules ?? [],
    commissionEntries: seed.commissionEntries ?? [],
    professionalPayouts: seed.professionalPayouts ?? [],
    careStructureProfiles: seed.careStructureProfiles ?? [],
    pricingCostItems: seed.pricingCostItems ?? [],
    productiveCapacityConfigs: seed.productiveCapacityConfigs ?? [],
    pricingMaterials: seed.pricingMaterials ?? [],
    procedureTechnicalSheets: seed.procedureTechnicalSheets ?? [],
    pricingSnapshots: seed.pricingSnapshots ?? [],
    pricingSimulationScenarios: seed.pricingSimulationScenarios ?? [],
    pricingSettings: seed.pricingSettings,
    surgicalCases: seed.surgicalCases ?? [],
    surgicalOperativeRecords: seed.surgicalOperativeRecords ?? [],
    surgicalMaterialItems: seed.surgicalMaterialItems ?? [],
    postOpFollowUpPlans: seed.postOpFollowUpPlans ?? [],
    postOpEvolutions: seed.postOpEvolutions ?? [],
    postOpComplications: seed.postOpComplications ?? [],
    postOpContacts: seed.postOpContacts ?? [],
    surgicalProtocolTemplates: seed.surgicalProtocolTemplates ?? [],
    inventoryProducts: seed.inventoryProducts ?? [],
    inventoryProductVariants: seed.inventoryProductVariants ?? [],
    productSupplierLinks: seed.productSupplierLinks ?? [],
    inventoryLocations: seed.inventoryLocations ?? [],
    inventoryLots: seed.inventoryLots ?? [],
    inventorySerialItems: seed.inventorySerialItems ?? [],
    inventoryMovements: seed.inventoryMovements ?? [],
    inventoryReservations: seed.inventoryReservations ?? [],
    inventoryConsumptionPendings: seed.inventoryConsumptionPendings ?? [],
    purchaseRequisitions: seed.purchaseRequisitions ?? [],
    purchaseQuotes: seed.purchaseQuotes ?? [],
    purchaseOrders: seed.purchaseOrders ?? [],
    purchaseReceipts: seed.purchaseReceipts ?? [],
    inventoryCounts: seed.inventoryCounts ?? [],
    inventorySettings: seed.inventorySettings,
    crmAcquisitionChannels: seed.crmAcquisitionChannels ?? [],
    crmLeads: seed.crmLeads ?? [],
    crmPipelineStages: seed.crmPipelineStages ?? [],
    crmOpportunities: seed.crmOpportunities ?? [],
    crmContactLogs: seed.crmContactLogs ?? [],
    crmTasks: seed.crmTasks ?? [],
    crmMessageTemplates: seed.crmMessageTemplates ?? [],
    crmCampaigns: seed.crmCampaigns ?? [],
    crmCampaignInvestments: seed.crmCampaignInvestments ?? [],
    crmPatientContactPreferences: seed.crmPatientContactPreferences ?? [],
    crmSettings: seed.crmSettings,
    executiveDashboardPrefs: seed.executiveDashboardPrefs,
    managerialGoals: seed.managerialGoals ?? [],
    alertStates: seed.alertStates ?? [],
    favoriteReportIds: seed.favoriteReportIds ?? [],
    selectedOrganizationId: seed.selectedOrganizationId,
    selectedClinicId: seed.selectedClinicId,
  };
}

describe('Pacote 014 — Inteligência Gerencial, Indicadores, Metas, Alertas e Relatórios (V0.7.7)', () => {
  it('Teste 1 — Taxa de ocupação: 30h ocupadas / 40h disponíveis = 75% (e null se 0 disponíveis)', () => {
    const rate = computeOccupancyRatePercent(30 * 60, 40 * 60);
    assert.equal(rate, 75);

    const zeroAvail = computeOccupancyRatePercent(60, 0);
    assert.equal(zeroAvail, null);
  });

  it('Teste 2 — União de intervalos sobrepostos: dois agendamentos simultâneos de 1h somam 1h (60 min), nunca 2h', () => {
    // 09:00–10:00 (540–600) e 09:00–10:00 (540–600)
    const merged = mergeAppointmentIntervalsMinutes([
      [9 * 60, 10 * 60],
      [9 * 60, 10 * 60],
    ]);
    assert.equal(merged.mergedMinutes, 60);
    assert.equal(merged.rawMinutes, 120);
    assert.equal(merged.overlapMinutesAvoided, 60);

    // End-to-end check inside computeAgendaProductivityMetrics
    const seed = createDemoSeedData();
    const snap = buildSnapshotFromSeed(seed);
    const prof = snap.professionals[0];
    const patient = snap.patients[0];
    const testDate = '2026-06-15'; // Monday

    const overlapAppts: Appointment[] = [
      {
        id: 'appt-ov-1',
        organizationId: snap.selectedOrganizationId,
        clinicId: snap.selectedClinicId,
        patientId: patient.id,
        professionalId: prof.id,
        date: testDate,
        startTime: '09:00',
        endTime: '10:00',
        type: 'consulta',
        status: 'concluido',
        notes: 'Simultâneo 1',
        createdAt: '2026-06-15T08:00:00Z',
        updatedAt: '2026-06-15T08:00:00Z',
      },
      {
        id: 'appt-ov-2',
        organizationId: snap.selectedOrganizationId,
        clinicId: snap.selectedClinicId,
        patientId: snap.patients[1].id,
        professionalId: prof.id,
        date: testDate,
        startTime: '09:00',
        endTime: '10:00',
        type: 'avaliacao',
        status: 'concluido',
        notes: 'Simultâneo 2 (encaixe)',
        createdAt: '2026-06-15T08:00:00Z',
        updatedAt: '2026-06-15T08:00:00Z',
      },
    ];

    const prod = computeAgendaProductivityMetrics(
      { ...snap, appointments: overlapAppts },
      { periodStart: testDate, periodEnd: testDate, professionalId: prof.id }
    );
    assert.equal(prod.scheduledHours, 1);
    assert.equal(prod.attendedHours, 1);
    assert.equal(prod.overlapMinutesAvoided, 60);
  });

  it('Teste 3 — Variação temporal: período anterior 20.000 e atual 25.000 = +25%', () => {
    const variation = computePeriodVariation(25000, 20000);
    assert.equal(variation.isAvailable, true);
    assert.equal(variation.absoluteChange, 5000);
    assert.equal(variation.percentChange, 25);
  });

  it('Teste 4 — Variação temporal com período anterior zerado retorna null (nunca Infinity nem NaN)', () => {
    const variation = computePeriodVariation(15000, 0);
    assert.equal(variation.isAvailable, false);
    assert.equal(variation.percentChange, null);
    assert.equal(Number.isNaN(variation.percentChange), false);
  });

  it('Teste 5 — Meta de crescimento: alvo 50.000, atual 40.000 => 80% de atingimento (não atingida)', () => {
    const goal: ManagerialGoal = {
      id: 'g-inc',
      organizationId: 'org-1',
      clinicId: 'cli-1',
      title: 'Meta faturamento',
      metricKey: 'recognized_billing_cents',
      direction: 'increase',
      targetValue: 5000000, // R$ 50.000,00
      unit: 'currency_cents',
      periodStart: '2026-05-01',
      periodEnd: '2026-05-30',
      active: true,
      createdAt: '2026-05-01T00:00:00Z',
      updatedAt: '2026-05-01T00:00:00Z',
    };
    const res = evaluateManagerialGoal(goal, 4000000, '2026-05-15');
    assert.equal(res.progressPercent, 80);
    assert.equal(res.achieved, false);
    assert.equal(res.deltaFromTarget, -1000000);
    assert.ok(res.projectedEndValue !== null && res.projectedEndValue > 4000000);
  });

  it('Teste 6 — Meta de redução: alvo <= 5%, atual 4% => atingida (true, 100%)', () => {
    const goal: ManagerialGoal = {
      id: 'g-dec',
      organizationId: 'org-1',
      clinicId: 'cli-1',
      title: 'Reduzir no-show',
      metricKey: 'no_show_rate_percent',
      direction: 'decrease',
      targetValue: 5,
      unit: 'percent',
      periodStart: '2026-05-01',
      periodEnd: '2026-05-30',
      active: true,
      createdAt: '2026-05-01T00:00:00Z',
      updatedAt: '2026-05-01T00:00:00Z',
    };
    const achievedRes = evaluateManagerialGoal(goal, 4, '2026-05-15');
    assert.equal(achievedRes.achieved, true);
    assert.equal(achievedRes.progressPercent, 100);

    const missedRes = evaluateManagerialGoal(goal, 10, '2026-05-15');
    assert.equal(missedRes.achieved, false);
    assert.equal(missedRes.progressPercent, 50);
  });

  it('Teste 7 — Ponto de equilíbrio: custos fixos R$ 10.000,00 / MC 50% = R$ 20.000,00', () => {
    const be = calculateSimpleBreakEvenRevenue({
      monthlyFixedCostCents: 1000000, // R$ 10.000,00
      contributionMarginBp: 5000, // 50%
    });
    assert.equal(be.reachable, true);
    assert.equal(be.breakEvenRevenueCents, 2000000); // R$ 20.000,00
  });

  it('Testes 8 e 9 — Resultado de caixa exclui transferências internas e não altera receitas nem despesas', () => {
    const seed = createDemoSeedData();
    const snap = buildSnapshotFromSeed(seed);
    const accA: FinancialAccount = {
      id: 'acc-a',
      organizationId: snap.selectedOrganizationId,
      clinicId: snap.selectedClinicId,
      name: 'Conta A',
      type: 'conta_bancaria',
      initialBalanceCents: 0,
      initialBalanceDate: '2026-01-01',
      active: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const accB: FinancialAccount = { ...accA, id: 'acc-b', name: 'Conta B' };

    const movements: FinancialMovement[] = [
      {
        id: 'm-in',
        organizationId: snap.selectedOrganizationId,
        clinicId: snap.selectedClinicId,
        accountId: accA.id,
        direction: 'in',
        origin: 'recebimento',
        amountCents: 500000, // R$ 5.000,00
        occurredAt: '2026-05-10',
        description: 'Recebimento operacional',
        sourceType: 'receivable',
        sourceId: 'rec-1',
        isTransfer: false,
        isReversal: false,
        affectsOperationalResult: true,
        createdAt: '2026-05-10T10:00:00Z',
        updatedAt: '2026-05-10T10:00:00Z',
      },
      {
        id: 'm-out',
        organizationId: snap.selectedOrganizationId,
        clinicId: snap.selectedClinicId,
        accountId: accA.id,
        direction: 'out',
        origin: 'pagamento',
        amountCents: 200000, // R$ 2.000,00
        occurredAt: '2026-05-11',
        description: 'Pagamento operacional',
        sourceType: 'payable',
        sourceId: 'pay-1',
        isTransfer: false,
        isReversal: false,
        affectsOperationalResult: true,
        createdAt: '2026-05-11T10:00:00Z',
        updatedAt: '2026-05-11T10:00:00Z',
      },
      // Transferência interna de R$ 10.000,00 entre Conta A -> Conta B
      {
        id: 'm-tr-out',
        organizationId: snap.selectedOrganizationId,
        clinicId: snap.selectedClinicId,
        accountId: accA.id,
        direction: 'out',
        origin: 'transferencia_saida',
        amountCents: 1000000,
        occurredAt: '2026-05-12',
        description: 'Transferência interna saída',
        sourceType: 'transfer',
        sourceId: 'tr-1',
        isTransfer: true,
        isReversal: false,
        affectsOperationalResult: false,
        createdAt: '2026-05-12T10:00:00Z',
        updatedAt: '2026-05-12T10:00:00Z',
      },
      {
        id: 'm-tr-in',
        organizationId: snap.selectedOrganizationId,
        clinicId: snap.selectedClinicId,
        accountId: accB.id,
        direction: 'in',
        origin: 'transferencia_entrada',
        amountCents: 1000000,
        occurredAt: '2026-05-12',
        description: 'Transferência interna entrada',
        sourceType: 'transfer',
        sourceId: 'tr-1',
        isTransfer: true,
        isReversal: false,
        affectsOperationalResult: false,
        createdAt: '2026-05-12T10:00:00Z',
        updatedAt: '2026-05-12T10:00:00Z',
      },
    ];

    const customSnap: ClinicDataSnapshot = {
      ...snap,
      financialAccounts: [accA, accB],
      financialMovements: movements,
      receivableTitles: [],
      payableTitles: [],
      cardSettlements: [],
      commissionEntries: [],
      professionalPayouts: [],
    };

    const finIntel = computeFinancialIntelligenceSummary(
      customSnap,
      { periodStart: '2026-05-01', periodEnd: '2026-05-31' },
      '2026-05-31'
    );

    assert.equal(finIntel.cashVsAccrual.effectiveReceiptsCents, 500000);
    assert.equal(finIntel.cashVsAccrual.effectivePaymentsCents, 200000);
    assert.equal(finIntel.cashVsAccrual.cashResultCents, 300000); // R$ 3.000,00
    assert.equal(finIntel.cashVsAccrual.internalTransfersInCents, 1000000);
    assert.equal(finIntel.cashVsAccrual.internalTransfersOutCents, 1000000);
  });

  it('Teste 10 — Ausência de dados suficientes retorna indisponível (null), nunca zero artificial', () => {
    const seed = createDemoSeedData();
    const emptySnap: ClinicDataSnapshot = {
      ...buildSnapshotFromSeed(seed),
      appointments: [],
      professionalAvailabilities: [],
      receivableTitles: [],
      payableTitles: [],
      financialMovements: [],
      careStructureProfiles: [],
      pricingCostItems: [],
      procedureTechnicalSheets: [],
      crmLeads: [],
      crmOpportunities: [],
      crmCampaignInvestments: [],
      inventoryProducts: [],
      inventoryMovements: [],
    };

    const exec = computeExecutiveKpiSnapshot(
      emptySnap,
      { periodStart: '2026-05-01', periodEnd: '2026-05-31' },
      '2026-05-31'
    );

    assert.equal(exec.kpiById['op_agenda_occupancy'].value, null);
    assert.equal(exec.kpiById['op_agenda_occupancy'].dataBasis, 'indisponivel');
    assert.equal(exec.kpiById['fin_average_ticket'].value, null);
    assert.equal(exec.kpiById['fin_average_ticket'].dataBasis, 'indisponivel');
    assert.equal(exec.kpiById['eco_break_even_revenue'].value, null);
    assert.equal(exec.kpiById['eco_break_even_revenue'].dataBasis, 'indisponivel');
    assert.equal(exec.kpiById['crm_lead_to_patient_conversion'].value, null);
    assert.equal(exec.kpiById['crm_lead_to_patient_conversion'].dataBasis, 'indisponivel');
    assert.equal(exec.kpiById['inv_own_stock_value'].value, null);
    assert.equal(exec.kpiById['inv_own_stock_value'].dataBasis, 'indisponivel');
  });

  it('Teste 11 — Alertas administrativos são deduplicados por alertKey determinística', () => {
    const seed = createDemoSeedData();
    const snap = buildSnapshotFromSeed(seed);
    const todayIso = '2026-05-20';

    const alerts1 = buildOperationalAlerts(snap, [], todayIso);
    const alerts2 = buildOperationalAlerts(snap, [], todayIso);

    const keys1 = alerts1.map((a) => a.alertKey);
    assert.equal(new Set(keys1).size, keys1.length, 'Alertas não podem conter chaves duplicadas');
    assert.deepEqual(
      keys1,
      alerts2.map((a) => a.alertKey),
      'Chaves determinísticas devem ser idênticas em recomputações'
    );
  });

  it('Teste 12 — Marcar alerta como lido (isRead = true) NUNCA resolve a causa raiz (isResolved permanece false)', () => {
    const seed = createDemoSeedData();
    const snap = buildSnapshotFromSeed(seed);
    const todayIso = '2026-05-20';

    const initialAlerts = buildOperationalAlerts(snap, [], todayIso);
    assert.ok(initialAlerts.length > 0, 'Seed deve produzir ao menos um alerta administrativo');

    const targetKey = initialAlerts[0].alertKey;
    const readStates: AnalyticsAlertState[] = [
      {
        alertKey: targetKey,
        isRead: true,
        readAt: '2026-05-20T12:00:00Z',
        readByName: 'Dr. Demo',
        updatedAt: '2026-05-20T12:00:00Z',
      },
    ];

    const afterReadAlerts = buildOperationalAlerts(snap, readStates, todayIso);
    const sameAlert = afterReadAlerts.find((a) => a.alertKey === targetKey);
    assert.ok(sameAlert, 'Alerta lido deve continuar ativo enquanto a causa persistir');
    assert.equal(sameAlert!.isRead, true);
    assert.equal(sameAlert!.isResolved, false);
  });

  it('Teste 13 — Consistência cross-module: indicadores consolidados batem exatamente com os módulos de origem', () => {
    const seed = createDemoSeedData();
    const snap = buildSnapshotFromSeed(seed);
    const todayIso = '2026-05-20';
    const filters = { periodStart: '2026-04-21', periodEnd: '2026-05-20' };

    const exec = computeExecutiveKpiSnapshot(snap, filters, todayIso);
    const directFin = computeFinancialOverviewMetrics(
      snap,
      filters.periodStart,
      filters.periodEnd,
      todayIso
    );
    const directInv = computeInventoryDashboardKpis({
      organizationId: snap.selectedOrganizationId,
      products: snap.inventoryProducts ?? [],
      locations: snap.inventoryLocations ?? [],
      lots: snap.inventoryLots ?? [],
      movements: snap.inventoryMovements ?? [],
      reservations: snap.inventoryReservations ?? [],
      purchaseOrders: snap.purchaseOrders ?? [],
      settings: snap.inventorySettings,
      referenceIsoDate: todayIso,
    });

    assert.equal(exec.kpiById['fin_recognized_billing'].value, directFin.recognizedBillingCents);
    assert.equal(exec.kpiById['fin_effective_receipts'].value, directFin.effectiveReceiptsCents);
    assert.equal(exec.kpiById['fin_cash_result'].value, directFin.cashResultCents);
    assert.equal(exec.kpiById['inv_own_stock_value'].value, directInv.ownStockManagerialValueCents);

    const diagnostics = runManagerialDiagnostics(snap, filters, todayIso, exec);
    assert.equal(diagnostics.allChecksConsistent, true);
  });

  it('Teste 14 — Valor patrimonial de estoque próprio no hub consolidado EXCLUI materiais de terceiros/consignados', () => {
    const seed = createDemoSeedData();
    const snap = buildSnapshotFromSeed(seed);
    const todayIso = '2026-05-20';
    const prod = {
      ...snap.inventoryProducts![0],
      costingMethod: 'custo_medio_ponderado' as const,
      referenceCostCents: 5000,
    };
    const loc = snap.inventoryLocations![0];

    const ownMov: InventoryMovement = {
      id: 'inv-m-own',
      organizationId: snap.selectedOrganizationId,
      productId: prod.id,
      locationId: loc.id,
      ownership: 'clinica',
      movementType: 'entrada_compra',
      quantity: 10,
      signedDeltaQty: 10,
      unit: prod.consumptionUnit,
      unitCostCentsSnapshot: 5000, // R$ 50,00 * 10 = R$ 500,00
      totalCostCentsSnapshot: 50000,
      movementDate: '2026-05-05',
      recordedAt: '2026-05-05T10:00:00Z',
      responsibleNameSnapshot: 'Gestor Demo',
      originType: 'compra_recebimento',
      justification: 'Compra própria',
      createdAt: '2026-05-05T10:00:00Z',
      updatedAt: '2026-05-05T10:00:00Z',
    };
    const thirdPartyMov: InventoryMovement = {
      ...ownMov,
      id: 'inv-m-consig',
      ownership: 'consignado',
      quantity: 100,
      signedDeltaQty: 100,
      unitCostCentsSnapshot: 90000, // R$ 90.000,00 de terceiros
      totalCostCentsSnapshot: 9000000,
      justification: 'Consignado fornecedor',
    };

    const customSnap: ClinicDataSnapshot = {
      ...snap,
      inventoryProducts: [prod],
      inventoryMovements: [ownMov, thirdPartyMov],
      inventoryReservations: [],
    };

    const exec = computeExecutiveKpiSnapshot(
      customSnap,
      { periodStart: '2026-05-01', periodEnd: '2026-05-31' },
      todayIso
    );

    assert.equal(exec.kpiById['inv_own_stock_value'].value, 50000);
    assert.equal(exec.inventoryKpis.thirdPartyBucketsCount, 1);
  });

  it('Teste 15 — Separação explícita entre dados apurados e estimados nos indicadores gerenciais', () => {
    const seed = createDemoSeedData();
    const snap = buildSnapshotFromSeed(seed);
    const todayIso = '2026-05-20';
    const exec = computeExecutiveKpiSnapshot(
      snap,
      { periodStart: '2026-04-21', periodEnd: '2026-05-20' },
      todayIso
    );

    // Financeiro apurado vs Econômico/Precificação estimado
    assert.equal(exec.kpiById['fin_recognized_billing'].dataBasis, 'apurado');
    assert.equal(exec.kpiById['fin_cash_result'].dataBasis, 'apurado');
    assert.equal(exec.kpiById['eco_contribution_margin'].dataBasis, 'estimado');
    assert.equal(exec.kpiById['eco_break_even_revenue'].dataBasis, 'estimado');
    assert.equal(exec.financialIntelligence.ownVsThirdParty.dataBasis, 'estimado');
  });

  it('Migração 2.11.0 -> 2.12.0 exige backup prévio, aborta em caso de falha e preserva todos os módulos anteriores', async () => {
    const seed = createDemoSeedData();
    const legacyV211: Partial<StorageSchemaV1> = {
      ...seed,
      schemaVersion: '2.11.0',
      appVersion: '0.6.14',
      executiveDashboardPrefs: undefined,
      managerialGoals: undefined,
      alertStates: undefined,
      favoriteReportIds: undefined,
    };

    // 1. Falha ao gravar backup => aborta sem sobrescrever APP_STORAGE_KEY
    const storeFail = installMockLocalStorage({ failOnKey: MIGRATION_BACKUP_STORAGE_KEY });
    storeFail.set(APP_STORAGE_KEY, JSON.stringify(legacyV211));
    const repoFail = new LocalStorageClinicRepository();
    const failRes = await repoFail.initializeIfEmpty();
    assert.equal(failRes.ok, false);
    const unchanged = JSON.parse(storeFail.get(APP_STORAGE_KEY)!) as StorageSchemaV1;
    assert.equal(unchanged.schemaVersion, '2.11.0');

    // 2. Com backup disponível => migra limpo para 2.12.0 / 0.7.7 preservando todos os dados
    const storeOk = installMockLocalStorage();
    storeOk.set(APP_STORAGE_KEY, JSON.stringify(legacyV211));
    const repoOk = new LocalStorageClinicRepository();
    const okRes = await repoOk.initializeIfEmpty();
    assert.equal(okRes.ok, true);
    assert.equal(okRes.data!.schemaVersion, '2.16.0');
    assert.equal(okRes.data!.appVersion, APP_VERSION);
    assert.ok(storeOk.has(MIGRATION_BACKUP_STORAGE_KEY));
    assert.equal(okRes.data!.patients.length, seed.patients.length);
    assert.ok((okRes.data!.managerialGoals ?? []).length > 0);
    assert.ok(okRes.data!.executiveDashboardPrefs);

    // 3. Integridade referencial do seed V0.7.7 + sanitização CSV
    const integrity = validateStoreReferentialIntegrity(okRes.data!);
    assert.equal(integrity.valid, true, `Erros inesperados: ${integrity.errors.join(' | ')}`);

    const report = buildIntegratedReport(
      'executive_summary',
      buildSnapshotFromSeed(okRes.data!),
      { periodStart: '2026-04-21', periodEnd: '2026-05-20' },
      '2026-05-20'
    );
    assert.ok(report.rows.length >= 15);
    const csv = buildSafeCsvContent(['Formula'], [['=CMD("calc")'], ['+SUM(A1:A2)']]);
    assert.ok(csv.includes(`"'=CMD(""calc"")"`));
    assert.ok(csv.includes(`"'+SUM(A1:A2)"`));
  });
});
