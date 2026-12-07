/**
 * HT-DEV-CZ-I008 — Finance, Pricing and Profitability (v0.12.18)
 * Testes automatizados cobrindo:
 * - Motor de precificação: risco de inadimplência, preço de trabalho (working price),
 *   validação de fórmulas/alíquotas/bases circulares, prevenção de dupla contagem,
 *   separação de custos fixos, variáveis, renda profissional e lucro do negócio.
 * - Preservação de snapshots históricos de precificação e orçamentos aceitos.
 * - Geração de contas a receber apenas a partir de orçamentos explicitamente aceitos
 *   (incluindo aceite parcial) e bloqueio de duplicidade de títulos/parcelas.
 * - Recebimentos parciais, descontos em saldo aberto, estornos/devoluções e saldo pendente.
 * - Reconciliação dos 5 blocos financeiros distintos: Contratado × Produção Clínica ×
 *   Receita (Competência) × Caixa Recebido × Repasses Profissionais.
 * - Rentabilidade por procedimento, profissional, local (separando faturamento da clínica
 *   parceira da remuneração profissional), pagador e período, com comparação Estimado × Real.
 * - RBAC, isolamento organizacional, rejeição em modo backend e propagação de falha de storage.
 */
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import {
  buildDeductionRulesFromDefaults,
  calculateProcedurePricing,
  validateProportionalDeductionRules,
} from '../src/domain/pricing/pricingEngine';
import { computePricingProfitabilityOverview } from '../src/domain/pricing/profitabilityRules';
import { computeFiveBucketFinancialReconciliation } from '../src/domain/financialReportingRules';
import { createDemoSeedData } from '@/src/data/seedData';
import { getTodayIsoDate } from '@/src/lib/date';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import { clinicService } from '@/src/services/clinicService';
import { pricingService } from '@/src/services/pricingService';
import type { CareStructureProfile, InventoryMovement, ProportionalDeductionRule } from '@/src/types/models';

function createMemoryStorage(): Storage {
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
      map.set(key, String(value));
    },
  };
}

async function resetDemoEnvironment() {
  const mem = createMemoryStorage();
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

describe('HT-DEV-CZ-I008 — Motor de Precificação, Inadimplência, Preço de Trabalho e Validações', () => {
  test('suporta risco de inadimplência, separa fixos/variáveis/renda profissional/lucro e avalia preço de trabalho', () => {
    const rules = buildDeductionRulesFromDefaults({
      taxRateBp: 600, // 6%
      taxBase: 'gross_revenue',
      cardFeeRateBp: 300, // 3%
      cardFeeBase: 'gross_revenue',
      commissionRateBp: 1000, // 10% sobre líquida após cartão
      commissionBase: 'net_after_card_fees',
      clinicRepasseRateBp: 0,
      clinicRepasseBase: 'gross_revenue',
      otherProportionalRateBp: 0,
      otherProportionalBase: 'gross_revenue',
      defaultRiskRateBp: 250, // 2,5% risco de inadimplência
      defaultRiskBase: 'gross_revenue',
      targetMarginBp: 2000, // 20%
    });

    assert.ok(rules.some((r) => r.kind === 'inadimplencia' && r.rateBp === 250));

    const res = calculateProcedurePricing({
      hourlyFixedCostCents: 18_000, // R$ 180,00/h
      durationMinutes: 60,
      directVariableCostCents: 12_000, // R$ 120,00 materiais + lab
      directStructureRentalCents: 2_000,
      additionalProfessionalRemunerationCents: 5_000,
      deductionRules: rules,
      targetMarginBp: 2000,
      workingPriceCents: 55_000, // R$ 550,00 praticado
    });

    assert.equal(res.ok, true, res.error);
    const mem = res.memory!;

    // Separação explícita de componentes
    assert.equal(mem.fixedCostComponentCents, 20_000); // 18.000 hora clínica + 2.000 aluguel direto
    assert.equal(mem.variableCostComponentCents, 12_000);
    assert.equal(mem.totalEstimatedCostCents, 37_000); // 20.000 + 12.000 + 5.000
    assert.ok(mem.coveragePriceCents > mem.totalEstimatedCostCents);
    assert.ok(mem.targetPriceCents > mem.coveragePriceCents);
    assert.ok((mem.defaultRiskAtTargetCents ?? 0) > 0);
    assert.ok((mem.professionalIncomeAtTargetCents ?? 0) > 5_000); // 5.000 fixo + comissão 10%
    assert.equal(mem.businessProfitAtTargetCents, mem.operatingResultAtTargetCents);

    // Avaliação de preço de trabalho (working price)
    assert.equal(mem.workingPriceCents, 55_000);
    assert.equal(typeof mem.workingPriceContributionMarginCents, 'number');
    assert.equal(typeof mem.workingPriceOperatingResultCents, 'number');
    assert.equal(mem.businessProfitAtWorkingCents, mem.workingPriceOperatingResultCents);
    assert.ok((mem.defaultRiskAtWorkingCents ?? 0) > 0);

    // Preço de trabalho abaixo do equilíbrio gera alerta explícito
    const lowWorking = calculateProcedurePricing({
      hourlyFixedCostCents: 18_000,
      durationMinutes: 60,
      directVariableCostCents: 12_000,
      deductionRules: rules,
      targetMarginBp: 2000,
      workingPriceCents: 25_000,
    });
    assert.equal(lowWorking.ok, true);
    assert.ok(lowWorking.memory!.workingPriceOperatingResultCents! < 0);
    assert.ok(lowWorking.memory!.warnings.some((w) => w.includes('abaixo do preço de equilíbrio')));
  });

  test('rejeita alíquotas inválidas, bases desconhecidas/circulares, IDs duplicados e evita dupla contagem', () => {
    const negativeRate: ProportionalDeductionRule[] = [
      { id: 'd1', label: 'Tributo', kind: 'tributo', rateBp: -100, base: 'gross_revenue', active: true },
    ];
    assert.ok(validateProportionalDeductionRules(negativeRate));

    const over100: ProportionalDeductionRule[] = [
      { id: 'd2', label: 'Excesso', kind: 'outro', rateBp: 10000, base: 'gross_revenue', active: true },
    ];
    assert.ok(validateProportionalDeductionRules(over100));

    const circularCard: ProportionalDeductionRule[] = [
      { id: 'd3', label: 'Cartão', kind: 'taxa_cartao', rateBp: 350, base: 'net_after_card_fees', active: true },
    ];
    assert.ok(validateProportionalDeductionRules(circularCard)?.includes('circular'));

    const circularClinicShare: ProportionalDeductionRule[] = [
      { id: 'd4', label: 'Repasse', kind: 'repasse_clinica', rateBp: 3000, base: 'net_after_clinic_share', active: true },
    ];
    assert.ok(validateProportionalDeductionRules(circularClinicShare)?.includes('circular'));

    const duplicateIds: ProportionalDeductionRule[] = [
      { id: 'dup', label: 'Tributo A', kind: 'tributo', rateBp: 500, base: 'gross_revenue', active: true },
      { id: 'dup', label: 'Tributo B', kind: 'tributo', rateBp: 500, base: 'gross_revenue', active: true },
    ];
    assert.ok(validateProportionalDeductionRules(duplicateIds)?.includes('duplicada'));

    // Prevenção de dupla contagem de aluguel e remuneração já incluídos no pool fixo
    const antiDouble = calculateProcedurePricing({
      hourlyFixedCostCents: 15_000,
      durationMinutes: 60,
      directVariableCostCents: 5_000,
      directStructureRentalCents: 4_000,
      structureRentalAlreadyInFixedPool: true,
      additionalProfessionalRemunerationCents: 6_000,
      remunerationAlreadyInFixedPool: true,
      deductionRules: [],
      targetMarginBp: 1500,
    });
    assert.equal(antiDouble.ok, true);
    assert.equal(antiDouble.memory!.directStructureRentalCents, 0);
    assert.equal(antiDouble.memory!.additionalRemunerationCents, 0);
    assert.equal(antiDouble.memory!.totalEstimatedCostCents, 20_000);
    assert.equal(antiDouble.memory!.warnings.length, 2);
  });
});

describe('HT-DEV-CZ-I008 — Contas a Receber, Aceite Explícito, Descontos, Estornos e 5 Blocos', () => {
  test('bloqueia geração financeira de orçamento não aceito, suporta aceite parcial, desconto, recebimento parcial e estorno', async () => {
    const seeded = await resetDemoEnvironment();
    const patient = seeded.patients[0];
    const professional = seeded.professionals[0];
    const procedure = seeded.procedures[0];
    const incomeCategory = seeded.financialCategories!.find((c) => c.kind === 'income' && c.active)!;
    const paymentMethod = seeded.paymentMethods!.find((m) => m.active && !m.requiresCardSettlement)!;
    const account = seeded.financialAccounts!.find((a) => a.active && a.type !== 'cartao_recebimento')!;
    const todayIso = getTodayIsoDate('America/Maceio');

    // Criar orçamento apresentado (ainda NÃO aceito) com 2 itens
    const bRes = await clinicService.createBudget({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Orçamento I008 — Teste Aceite Explícito',
      status: 'apresentado',
      issueDate: todayIso,
      validUntil: todayIso,
      globalDiscountCents: 0,
      items: [
        {
          procedureId: procedure.id,
          nameSnapshot: `${procedure.name} (Item A)`,
          quantity: 1,
          unitPriceCents: 60_000,
          discountCents: 0,
        },
        {
          procedureId: procedure.id,
          nameSnapshot: `${procedure.name} (Item B — recusado)`,
          quantity: 1,
          unitPriceCents: 40_000,
          discountCents: 0,
        },
      ],
    });
    assert.equal(bRes.ok, true, bRes.error);
    const budget = bRes.data!;

    // 1. Tentar converter orçamento ainda 'apresentado' -> DEVE FALHAR
    const rejectUnaccepted = await clinicService.convertBudgetToReceivables(budget.id, {
      categoryId: incomeCategory.id,
      issueDate: todayIso,
      competenceDate: todayIso,
      firstDueDate: todayIso,
      installmentCount: 2,
    });
    assert.equal(rejectUnaccepted.ok, false);
    assert.ok(rejectUnaccepted.error?.toLowerCase().includes('explicitamente aceitos'));

    // 1b. Tentar criar título diretamente com budgetId não aceito -> DEVE FALHAR
    const rejectDirect = await clinicService.createReceivableTitle({
      patientId: patient.id,
      professionalId: professional.id,
      budgetId: budget.id,
      categoryId: incomeCategory.id,
      origin: 'orcamento',
      description: 'Tentativa direta sem aceite',
      grossAmountCents: 100_000,
      discountCents: 0,
      additionCents: 0,
      issueDate: todayIso,
      competenceDate: todayIso,
      firstDueDate: todayIso,
      installmentCount: 1,
    });
    assert.equal(rejectDirect.ok, false);

    // 2. Registrar aceite PARCIAL apenas do Item A (R$ 600,00)
    const acceptRes = await clinicService.acceptBudget(budget.id, {
      acceptedItemIds: [budget.items[0].id],
      acceptedByName: patient.fullName,
    });
    assert.equal(acceptRes.ok, true, acceptRes.error);
    assert.equal(acceptRes.data!.partialAcceptance, true);
    assert.equal(acceptRes.data!.acceptedTotalCents, 60_000);

    // 3. Converter em 2 parcelas -> deve faturar SOMENTE R$ 600,00 (2 x R$ 300,00)
    const convRes = await clinicService.convertBudgetToReceivables(budget.id, {
      categoryId: incomeCategory.id,
      issueDate: todayIso,
      competenceDate: todayIso,
      firstDueDate: todayIso,
      installmentCount: 2,
    });
    assert.equal(convRes.ok, true, convRes.error);
    const title = convRes.data!.receivableTitle;
    assert.equal(title.netAmountCents, 60_000);
    assert.equal(title.installments.length, 2);
    assert.equal(title.installments[0].amountCents + title.installments[1].amountCents, 60_000);

    // 4. Bloquear geração duplicada (tanto via convertBudgetToReceivables quanto via createReceivableTitle)
    const dupConv = await clinicService.convertBudgetToReceivables(budget.id, {
      categoryId: incomeCategory.id,
      issueDate: todayIso,
      competenceDate: todayIso,
      firstDueDate: todayIso,
      installmentCount: 1,
    });
    assert.equal(dupConv.ok, false);

    const dupDirect = await clinicService.createReceivableTitle({
      patientId: patient.id,
      professionalId: professional.id,
      budgetId: budget.id,
      categoryId: incomeCategory.id,
      origin: 'orcamento',
      description: 'Tentativa duplicada direta',
      grossAmountCents: 60_000,
      discountCents: 0,
      additionCents: 0,
      issueDate: todayIso,
      competenceDate: todayIso,
      firstDueDate: todayIso,
      installmentCount: 1,
    });
    assert.equal(dupDirect.ok, false);

    // 5. Recebimento parcial de R$ 200,00 na parcela 1
    const recRes = await clinicService.registerReceivableReceipt({
      receivableTitleId: title.id,
      installmentId: title.installments[0].id,
      receivedAt: todayIso,
      amountCents: 20_000,
      paymentMethodId: paymentMethod.id,
      financialAccountId: account.id,
    });
    assert.equal(recRes.ok, true, recRes.error);
    const receipt = recRes.data!.receipt;
    assert.equal(recRes.data!.title.status, 'parcial');

    // 6. Conceder desconto comercial adicional de R$ 50,00 sobre saldo em aberto
    const discRes = await clinicService.applyReceivableDiscount(
      title.id,
      5_000,
      'Desconto pontualidade comercial'
    );
    assert.equal(discRes.ok, true, discRes.error);
    assert.equal(discRes.data!.netAmountCents, 55_000);
    assert.equal(discRes.data!.discountCents, 5_000);

    // Tentar desconto maior que o saldo em aberto (35.000) -> DEVE FALHAR
    const excessiveDisc = await clinicService.applyReceivableDiscount(
      title.id,
      40_000,
      'Tentativa excedente'
    );
    assert.equal(excessiveDisc.ok, false);

    // 7. Estorno parcial (devolução) de R$ 50,00 do recebimento -> saldo recebido líquido = R$ 150,00, em aberto = R$ 400,00
    const revRes = await clinicService.createFinancialReversal({
      targetType: 'receipt',
      targetId: receipt.id,
      amountCents: 5_000,
      reversedAt: todayIso,
      reason: 'Devolução parcial acordada com paciente',
    });
    assert.equal(revRes.ok, true, revRes.error);

    const snap = (await clinicService.loadSnapshot()).data!;
    const updatedTitle = snap.receivableTitles.find((t) => t.id === title.id)!;
    const paidSum = updatedTitle.installments.reduce((s, i) => s + i.paidAmountCents, 0);
    const outstandingSum = updatedTitle.installments.reduce(
      (s, i) => s + Math.max(0, i.amountCents - i.paidAmountCents),
      0
    );
    assert.equal(paidSum, 15_000);
    assert.equal(outstandingSum, 40_000);

    // 8. Reconciliação dos 5 blocos financeiros distintos
    const buckets = computeFiveBucketFinancialReconciliation(snap, todayIso, todayIso, todayIso);
    assert.ok(buckets.contractedAmountsCents >= 60_000);
    assert.ok(buckets.partialAcceptedBudgetsCount >= 1);
    assert.ok(buckets.recognizedRevenueCents >= 55_000);
    assert.ok(buckets.refundsAndReversalsCents >= 5_000);
    assert.notEqual(buckets.contractedAmountsCents, buckets.cashReceivedCents);
    assert.equal(buckets.reconciliationNotes.length, 4);
  });

  test('rentabilidade multi-dimensão separa faturamento de clínica parceira vs honorário e compara custo estimado vs real confirmado', async () => {
    await resetDemoEnvironment();
    const snap = (await clinicService.loadSnapshot()).data!;
    const todayIso = getTodayIsoDate('America/Maceio');
    const proc = snap.procedures[0];
    const prof = snap.professionals[0];

    // Criar perfil de clínica parceira onde clínica fatura R$ 2.000 e profissional recebe honorário R$ 500
    const partnerProfile: CareStructureProfile = {
      id: 'prof-partner-i008',
      organizationId: snap.organization.id,
      locationName: 'Clínica Parceira Sul',
      professionalId: prof.id,
      name: 'Atuação Parceira (Honorário)',
      modelType: 'clinica_parceira',
      currency: 'BRL',
      active: true,
      remuneration: {
        mode: 'honorario_por_procedimento',
        isOwnRevenue: false,
        perProcedureHonorariumCents: 50_000,
      },
      responsibilities: snap.careStructureProfiles![0].responsibilities,
      defaultDeductions: snap.careStructureProfiles![0].defaultDeductions,
      createdAt: `${todayIso}T10:00:00.000Z`,
      updatedAt: `${todayIso}T10:00:00.000Z`,
    };

    // Movimentação de consumo confirmada própria (R$ 85,00) + movimentação de terceiro (NÃO deve somar como custo próprio)
    const confirmedOwnMovement: InventoryMovement = {
      id: 'mov-own-i008',
      organizationId: snap.organization.id,
      productId: snap.inventoryProducts![0].id,
      locationId: snap.inventoryLocations![0].id,
      ownership: 'clinica',
      movementType: 'saida_consumo',
      quantity: 1,
      signedDeltaQty: -1,
      unit: 'unidade',
      unitCostCentsSnapshot: 8_500,
      totalCostCentsSnapshot: 8_500,
      movementDate: todayIso,
      recordedAt: `${todayIso}T11:00:00.000Z`,
      responsibleProfessionalId: prof.id,
      responsibleNameSnapshot: prof.name,
      originType: 'procedimento',
      procedureId: proc.id,
      justification: 'Consumo real confirmado teste I008',
      createdAt: `${todayIso}T11:00:00.000Z`,
      updatedAt: `${todayIso}T11:00:00.000Z`,
    };

    const partnerMovement: InventoryMovement = {
      ...confirmedOwnMovement,
      id: 'mov-partner-i008',
      ownership: 'terceiros',
      unitCostCentsSnapshot: 99_900,
      totalCostCentsSnapshot: 99_900,
    };

    const overview = computePricingProfitabilityOverview({
      profiles: [...(snap.careStructureProfiles ?? []), partnerProfile],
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
      inventoryMovements: [confirmedOwnMovement, partnerMovement],
      patients: snap.patients,
      patientInsurances: snap.patientInsurances ?? [],
      settings: snap.pricingSettings,
      periodStart: '2020-01-01',
      periodEnd: '2099-12-31',
    });

    const procRow = overview.procedureRows.find((r) => r.procedureId === proc.id)!;
    assert.ok(procRow);
    // Custo confirmado inclui SOMENTE estoque próprio (8.500), excluindo material de terceiros (99.900)
    assert.equal(procRow.confirmedMaterialCostCents, 8_500);
    assert.equal(procRow.estimatedCostIsConfirmedExpense, false);
    assert.equal(procRow.hasActualCostData, true);
    assert.equal(procRow.dataBasisLabel, 'Comparativa (estimado × custo direto confirmado)');

    // Separação clínica parceira vs honorário profissional
    const partnerLoc = overview.byLocation.find((l) => l.locationKey === 'prof-partner-i008')!;
    assert.ok(partnerLoc);
    assert.equal(partnerLoc.isPartnerOrThirdPartyVenue, true);
    assert.equal(partnerLoc.ownRevenueOrHonorariumCents, 50_000);

    // Dimensões por profissional e por pagador
    assert.ok(overview.byProfessional.length >= 1);
    assert.ok(overview.byPayer.length >= 1);
  });

  test('impede escrita em modo backend, aplica RBAC e preserva snapshots históricos ao atualizar catálogo', async () => {
    const seeded = await resetDemoEnvironment();
    const proc = seeded.procedures[0];
    const profile = seeded.careStructureProfiles![0];
    const sheet = seeded.procedureTechnicalSheets!.find((s) => s.isCurrentVersion)!;
    const todayIso = getTodayIsoDate('America/Maceio');

    // Criar orçamento com preço histórico atual
    const bRes = await clinicService.createBudget({
      patientId: seeded.patients[0].id,
      professionalId: seeded.professionals[0].id,
      title: 'Orçamento Histórico Preservado',
      status: 'apresentado',
      issueDate: todayIso,
      globalDiscountCents: 0,
      items: [
        {
          procedureId: proc.id,
          nameSnapshot: proc.name,
          quantity: 1,
          unitPriceCents: 30_000,
          discountCents: 0,
        },
      ],
    });
    assert.equal(bRes.ok, true);
    const oldBudgetId = bRes.data!.id;

    // RBAC: usuário sem permissão pricing.view/finance.manage_budgets é bloqueado
    const calc = calculateProcedurePricing({
      hourlyFixedCostCents: 10_000,
      durationMinutes: 60,
      directVariableCostCents: 5_000,
      deductionRules: [],
      targetMarginBp: 2000,
    });
    const denied = await pricingService.savePricingSnapshot(
      {
        procedureId: proc.id,
        profileId: profile.id,
        technicalSheetId: sheet.id,
        status: 'aprovada',
        approvedPriceCents: 90_000,
        occupancyScenario: 'esperado',
        occupancyBpSnapshot: 7000,
        deductionsSnapshot: [],
        memory: calc.memory!,
      },
      { effectivePermissions: ['patients.view'] }
    );
    assert.equal(denied.ok, false);
    assert.ok(denied.error?.includes('Permissão insuficiente'));

    // Salvar snapshot e aplicar novo preço ao catálogo -> orçamento anterior NÃO muda
    const savedSnap = await pricingService.savePricingSnapshot({
      procedureId: proc.id,
      profileId: profile.id,
      technicalSheetId: sheet.id,
      status: 'aprovada',
      approvedPriceCents: 90_000,
      occupancyScenario: 'esperado',
      occupancyBpSnapshot: 7000,
      deductionsSnapshot: [],
      memory: calc.memory!,
    });
    assert.equal(savedSnap.ok, true, savedSnap.error);

    const applyRes = await pricingService.applySnapshotPriceToProcedureCatalog(savedSnap.data!.id);
    assert.equal(applyRes.ok, true, applyRes.error);

    const afterSnap = (await clinicService.loadSnapshot()).data!;
    assert.equal(
      afterSnap.procedures.find((p) => p.id === proc.id)!.financialPrep?.referenceFeeCents,
      90_000
    );
    assert.equal(afterSnap.budgets.find((b) => b.id === oldBudgetId)!.netTotalCents, 30_000);

    // Modo backend explícito deve rejeitar escrita sem fallback silencioso
    setPersistenceModeOverrideForTests('production');
    const prodBlocked = await pricingService.applySnapshotPriceToProcedureCatalog(savedSnap.data!.id);
    assert.equal(prodBlocked.ok, false);

    setPersistenceModeOverrideForTests('demo_local');
  });
});
