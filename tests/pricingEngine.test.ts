import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { APP_VERSION } from '../shared/version';
import { createDemoSeedData } from '../src/data/seedData';
import {
  calculateClinicalHourMetrics,
  computeScheduleHoursReference,
} from '../src/domain/pricing/capacityRules';
import { resolveProfileOwnRevenue } from '../src/domain/pricing/careStructureRules';
import {
  computeProfileAllocatedFixedCosts,
  evaluateSharedCostAllocation,
} from '../src/domain/pricing/costManagementRules';
import { simulateNegotiation } from '../src/domain/pricing/negotiationSimulatorRules';
import {
  calculateProcedurePricing,
  evaluateMetricsForPrice,
  resolveEffectiveDeductionRates,
} from '../src/domain/pricing/pricingEngine';
import {
  calculateSimpleBreakEvenRevenue,
  calculateWeightedBreakEven,
} from '../src/domain/pricing/profitabilityRules';
import {
  computeMaterialUnitCost,
  computeMaterialUsageCostCents,
} from '../src/domain/pricing/technicalSheetRules';
import { validateStoreReferentialIntegrity } from '../src/domain/storeIntegrityRules';
import { APP_STORAGE_KEY, MIGRATION_BACKUP_STORAGE_KEY } from '../src/lib/storage';
import { clinicStoreRepository } from '../src/repositories/localStorageRepository';
import { clinicService } from '../src/services/clinicService';
import { pricingService } from '../src/services/pricingService';
import {
  Appointment,
  CareStructureProfile,
  PricingCostItem,
  ProportionalDeductionRule,
  StorageSchemaV1,
} from '../src/types/models';

// ---------------------------------------------------------------------------
// In-memory Storage mock (isolated for localStorageRepository / pricingService)
// ---------------------------------------------------------------------------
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
      throw new Error(`Simulated quota/storage error on key ${key}`);
    }
    this.map.set(key, String(value));
  }
}

const mockStorage = new MemoryStorage();
Object.defineProperty(globalThis, 'window', {
  value: { localStorage: mockStorage },
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, 'localStorage', {
  value: mockStorage,
  writable: true,
  configurable: true,
});

beforeEach(() => {
  mockStorage.clear();
  mockStorage.failOnKeys.clear();
});

// ===========================================================================
// SEÇÃO 38 — TESTES MATEMÁTICOS OBRIGATÓRIOS (TESTES 1 A 15)
// ===========================================================================
describe('Pacote 010 — Testes Matemáticos Obrigatórios (Seção 38)', () => {
  // Teste 1: Hora clínica básica
  it('Teste 1 — Hora clínica básica: R$ 12.000,00 / (160h × 75% = 120h) = R$ 100,00/h', () => {
    const res = calculateClinicalHourMetrics({
      monthlyFixedCostCents: 1_200_000, // R$ 12.000,00
      monthlyWorkingDays: 20,
      dailyAvailableHours: 8,
      hoursAlreadyNetOfBreaks: true,
      monthlyNonProductiveHours: 0,
      monthlyAdminHours: 0,
      occupancyBp: 7500, // 75%
    });

    assert.equal(res.valid, true);
    assert.equal(res.netAvailableHours, 160);
    assert.equal(res.productiveHours, 120);
    assert.equal(res.hourlyFixedCostCents, 10_000); // R$ 100,00
  });

  // Teste 2: Preço de cobertura
  it('Teste 2 — Preço de cobertura: Custo R$ 700,00 e deduções 10% => R$ 777,78 (ceil exato)', () => {
    const rules: ProportionalDeductionRule[] = [
      {
        id: 't2-ded',
        label: 'Deduções proporcionais totais',
        kind: 'tributo',
        rateBp: 1000, // 10%
        base: 'gross_revenue',
        active: true,
      },
    ];

    const res = calculateProcedurePricing({
      hourlyFixedCostCents: 10_000,
      durationMinutes: 60, // R$ 100,00 fixo alocado
      directVariableCostCents: 60_000, // R$ 600,00 direto => total R$ 700,00
      deductionRules: rules,
      targetMarginBp: 0,
    });

    assert.equal(res.ok, true);
    assert.ok(res.memory);
    assert.equal(res.memory.totalEstimatedCostCents, 70_000);
    assert.equal(res.memory.coveragePriceCents, 77_778); // R$ 777,78
  });

  // Teste 3: Preço-alvo com margem sobre receita (diferenciando de acréscimo sobre custo)
  it('Teste 3 — Preço-alvo com margem sobre receita: R$ 700 / (1 - 0,10 - 0,20) = R$ 1.000,00', () => {
    const rules: ProportionalDeductionRule[] = [
      {
        id: 't3-ded',
        label: 'Deduções proporcionais',
        kind: 'tributo',
        rateBp: 1000, // 10%
        base: 'gross_revenue',
        active: true,
      },
    ];

    const res = calculateProcedurePricing({
      hourlyFixedCostCents: 10_000,
      durationMinutes: 60,
      directVariableCostCents: 60_000, // total R$ 700,00
      deductionRules: rules,
      targetMarginBp: 2000, // 20% sobre receita
    });

    assert.equal(res.ok, true);
    assert.ok(res.memory);
    assert.equal(res.memory.targetPriceCents, 100_000); // R$ 1.000,00 exato (sem drift de float)
    assert.equal(res.memory.totalDeductionsAtTargetCents, 10_000); // R$ 100,00
    assert.equal(res.memory.operatingResultAtTargetCents, 20_000); // R$ 200,00
    assert.equal(res.memory.operatingMarginOnGrossBp, 2000); // 20,00% sobre receita
    // Markup sobre custo é 42,86% (1000/700 - 1), claramente distinto da margem 20%
    assert.equal(res.memory.costMarkupPercentBp, 4286);
  });

  // Teste 4: Proteção contra denominador inválido
  it('Teste 4 — Proteção contra denominador <= 0: deduções 60% + margem 45% = 105% => rejeição explícita', () => {
    const rules: ProportionalDeductionRule[] = [
      {
        id: 't4-repasse',
        label: 'Repasse',
        kind: 'repasse_clinica',
        rateBp: 5000,
        base: 'gross_revenue',
        active: true,
      },
      {
        id: 't4-imposto',
        label: 'Tributo',
        kind: 'tributo',
        rateBp: 1000,
        base: 'gross_revenue',
        active: true,
      },
    ];

    const res = calculateProcedurePricing({
      hourlyFixedCostCents: 10_000,
      durationMinutes: 60,
      directVariableCostCents: 20_000,
      deductionRules: rules,
      targetMarginBp: 4500, // 60% + 45% = 105%
    });

    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /igual ou superior a 100%/i);
  });

  // Teste 5: Margem de contribuição (NÃO deduz custo fixo alocado)
  it('Teste 5 — Margem de contribuição: Preço R$ 1.000, deduções 10%, variável R$ 300 => R$ 600,00 (60%)', () => {
    const rules: ProportionalDeductionRule[] = [
      {
        id: 't5-ded',
        label: 'Deduções proporcionais',
        kind: 'tributo',
        rateBp: 1000, // 10%
        base: 'gross_revenue',
        active: true,
      },
    ];

    const metrics = evaluateMetricsForPrice({
      grossRevenueCents: 100_000, // R$ 1.000,00
      deductionRules: rules,
      directVariableCostCents: 30_000, // R$ 300,00
      allocatedFixedCostCents: 15_000, // R$ 150,00 (NÃO deve ser subtraído da MC!)
    });

    assert.equal(metrics.totalDeductionsCents, 10_000);
    assert.equal(metrics.netRevenueAfterDeductionsCents, 90_000);
    assert.equal(metrics.contributionMarginCents, 60_000); // R$ 600,00
    assert.equal(metrics.contributionMarginOnGrossBp, 6000); // 60,00%
    // Resultado operacional sim deduz o fixo alocado: 600 - 150 = R$ 450,00
    assert.equal(metrics.operatingResultCents, 45_000);
  });

  // Teste 6: Ponto de equilíbrio simples
  it('Teste 6 — Ponto de equilíbrio simples: Fixo R$ 12.000,00 e MC 60% => R$ 20.000,00', () => {
    const res = calculateSimpleBreakEvenRevenue({
      monthlyFixedCostCents: 1_200_000,
      contributionMarginBp: 6000,
    });

    assert.equal(res.reachable, true);
    assert.equal(res.breakEvenRevenueCents, 2_000_000); // R$ 20.000,00
  });

  // Teste 7: Rateio de custo compartilhado
  it('Teste 7 — Rateio compartilhado: rejeita soma > 100%, calcula parcela não distribuída e evita dupla contagem', () => {
    // 1. Soma > 100% rejeitada
    const overflow = evaluateSharedCostAllocation(1_000_000, [
      { id: 's1', targetType: 'profile', targetId: 'p1', targetLabel: 'A', percentageBp: 6000 },
      { id: 's2', targetType: 'profile', targetId: 'p2', targetLabel: 'B', percentageBp: 5000 },
    ]);
    assert.equal(overflow.valid, false);
    assert.match(overflow.error ?? '', /ultrapassa 100,00%/i);

    // 2. Soma parcial (70%) explicita 30% não alocados
    const partial = evaluateSharedCostAllocation(1_000_000, [
      { id: 's1', targetType: 'profile', targetId: 'p1', targetLabel: 'A', percentageBp: 4000 },
      { id: 's2', targetType: 'profile', targetId: 'p2', targetLabel: 'B', percentageBp: 3000 },
    ]);
    assert.equal(partial.valid, true);
    assert.equal(partial.totalAllocatedBp, 7000);
    assert.equal(partial.unallocatedBp, 3000);
    assert.equal(partial.allocatedTotalCents, 700_000);
    assert.equal(partial.unallocatedCents, 300_000);

    // 3. Custo compartilhado rateado entre 2 perfis soma exatamente 100% sem duplicar o original
    const nowIso = new Date().toISOString();
    const sharedItem: PricingCostItem = {
      id: 'cost-shared-1',
      organizationId: 'org-1',
      category: 'aluguel',
      nature: 'custo_compartilhado',
      description: 'Aluguel compartilhado',
      amountCents: 500_000,
      periodicity: 'mensal',
      monthlyEquivalentCents: 500_000,
      effectiveDate: '2026-01-01',
      origin: 'manual',
      responsibility: 'clinica',
      includeInOperationalCost: true,
      remunerationKind: 'nenhuma',
      isSharedCost: true,
      allocationMethod: 'manual_percentual',
      allocations: [
        { id: 'a1', targetType: 'profile', targetId: 'prof-a', targetLabel: 'A', percentageBp: 6000 },
        { id: 'a2', targetType: 'profile', targetId: 'prof-b', targetLabel: 'B', percentageBp: 4000 },
      ],
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const baseResp = {
      structureRent: 'clinica' as const,
      utilitiesAndOps: 'clinica' as const,
      adminTeam: 'clinica' as const,
      clinicalMaterials: 'clinica' as const,
      surgicalMaterials: 'clinica' as const,
      labServices: 'clinica' as const,
      hospitalFees: 'terceiros' as const,
      cardFees: 'clinica' as const,
      taxes: 'clinica' as const,
      equipmentDepreciation: 'clinica' as const,
    };
    const baseDed = {
      taxRateBp: 600,
      taxBase: 'gross_revenue' as const,
      cardFeeRateBp: 0,
      cardFeeBase: 'gross_revenue' as const,
      commissionRateBp: 0,
      commissionBase: 'gross_revenue' as const,
      clinicRepasseRateBp: 0,
      clinicRepasseBase: 'gross_revenue' as const,
      otherProportionalRateBp: 0,
      otherProportionalBase: 'gross_revenue' as const,
      targetMarginBp: 2000,
    };
    const profileA: CareStructureProfile = {
      id: 'prof-a',
      organizationId: 'org-1',
      name: 'Estrutura A',
      locationName: 'Unidade A',
      modelType: 'clinica_propria',
      currency: 'BRL',
      active: true,
      remuneration: { mode: 'receita_integral_propria', isOwnRevenue: true },
      responsibilities: baseResp,
      defaultDeductions: baseDed,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const profileB: CareStructureProfile = {
      ...profileA,
      id: 'prof-b',
      name: 'Estrutura B',
      locationName: 'Unidade B',
    };

    const allocA = computeProfileAllocatedFixedCosts(profileA, [sharedItem]);
    const allocB = computeProfileAllocatedFixedCosts(profileB, [sharedItem]);
    assert.equal(allocA.totalAllocatedFixedMonthlyCents, 300_000);
    assert.equal(allocB.totalAllocatedFixedMonthlyCents, 200_000);
    assert.equal(
      allocA.totalAllocatedFixedMonthlyCents + allocB.totalAllocatedFixedMonthlyCents,
      500_000
    );
  });

  // Teste 8: Precificação em consultório alugado por hora
  it('Teste 8 — Consultório alugado por hora: R$ 80/h × 1,5h = R$ 120 aluguel + R$ 100 insumos sem duplicar aluguel', () => {
    const res = calculateProcedurePricing({
      hourlyFixedCostCents: 0, // aluguel é direto por hora no atendimento, não está no pool fixo mensal
      durationMinutes: 90, // 1,5h
      directVariableCostCents: 10_000, // R$ 100,00 insumos
      directStructureRentalCents: 12_000, // R$ 80/h × 1,5h = R$ 120,00
      structureRentalAlreadyInFixedPool: false,
      deductionRules: [],
      targetMarginBp: 0,
    });

    assert.equal(res.ok, true);
    assert.ok(res.memory);
    assert.equal(res.memory.allocatedFixedCostCents, 0);
    assert.equal(res.memory.directStructureRentalCents, 12_000);
    assert.equal(res.memory.totalEstimatedCostCents, 22_000); // R$ 220,00
    assert.equal(res.memory.coveragePriceCents, 22_000);

    // Se o aluguel já estiver no custo fixo mensal, não pode ser somado novamente
    const antiDup = calculateProcedurePricing({
      hourlyFixedCostCents: 8_000, // R$ 80/h já no pool fixo
      durationMinutes: 90, // R$ 120,00 alocado via hora clínica
      directVariableCostCents: 10_000,
      directStructureRentalCents: 12_000, // tentativa duplicada
      structureRentalAlreadyInFixedPool: true,
      deductionRules: [],
      targetMarginBp: 0,
    });
    assert.equal(antiDup.ok, true);
    assert.ok(antiDup.memory);
    assert.equal(antiDup.memory.allocatedFixedCostCents, 12_000);
    assert.equal(antiDup.memory.directStructureRentalCents, 0);
    assert.equal(antiDup.memory.totalEstimatedCostCents, 22_000);
    assert.ok(antiDup.memory.warnings.some((w) => /evitar duplicidade/i.test(w)));
  });

  // Teste 9: Capacidade produtiva zero / divisão por zero
  it('Teste 9 — Capacidade produtiva zero: sem Infinity/NaN e indicação explícita de configuração incompleta', () => {
    const capZeroDays = calculateClinicalHourMetrics({
      monthlyFixedCostCents: 1_200_000,
      monthlyWorkingDays: 0,
      dailyAvailableHours: 8,
      hoursAlreadyNetOfBreaks: false,
      monthlyNonProductiveHours: 0,
      monthlyAdminHours: 0,
      occupancyBp: 7500,
    });
    assert.equal(capZeroDays.valid, false);
    assert.equal(Number.isFinite(capZeroDays.hourlyFixedCostCents), true);
    assert.equal(capZeroDays.hourlyFixedCostCents, 0);
    assert.match(capZeroDays.incompleteReason ?? '', /incompleta|maiores que zero/i);

    const capZeroOcc = calculateClinicalHourMetrics({
      monthlyFixedCostCents: 1_200_000,
      monthlyWorkingDays: 20,
      dailyAvailableHours: 8,
      hoursAlreadyNetOfBreaks: false,
      monthlyNonProductiveHours: 0,
      monthlyAdminHours: 0,
      occupancyBp: 0,
    });
    assert.equal(capZeroOcc.valid, false);
    assert.match(capZeroOcc.incompleteReason ?? '', /ocupação inválida/i);

    // Motor de precificação também bloqueia capacidade inválida
    const pricingBlocked = calculateProcedurePricing({
      hourlyFixedCostCents: 0,
      durationMinutes: 60,
      directVariableCostCents: 5_000,
      deductionRules: [],
      targetMarginBp: 2000,
      capacityValid: false,
      capacityErrorMessage: capZeroDays.incompleteReason,
    });
    assert.equal(pricingBlocked.ok, false);
    assert.match(pricingBlocked.error ?? '', /incompleta/i);

    // Ponto de equilíbrio com MC <= 0 não produz Infinity/NaN
    const beZero = calculateSimpleBreakEvenRevenue({
      monthlyFixedCostCents: 1_200_000,
      contributionMarginBp: 0,
    });
    assert.equal(beZero.reachable, false);
    assert.equal(Number.isFinite(beZero.breakEvenRevenueCents), true);
  });

  // Teste 10: Conversão de unidade em ficha técnica
  it('Teste 10 — Conversão de unidade: Caixa 100 un por R$ 80,00 => R$ 0,80/un; 5 un => R$ 4,00', () => {
    const material = {
      purchaseQuantity: 1,
      purchaseUnit: 'caixa',
      usageUnit: 'unidade',
      conversionFactor: 100,
      purchaseTotalCents: 8_000, // R$ 80,00
    };
    const unit = computeMaterialUnitCost(material);
    assert.equal(unit.valid, true);
    assert.equal(unit.totalUsageUnits, 100);
    assert.equal(unit.unitCostRoundedCents, 80); // R$ 0,80

    const usage = computeMaterialUsageCostCents({
      material,
      consumedQuantity: 5,
      lossBp: 0,
    });
    assert.equal(usage.valid, true);
    assert.equal(usage.costCents, 400); // R$ 4,00

    // Também suporta quantidade fracionária + perda estimada (ex.: 2,5 un + 10% perda = 2,75 × 80 = 220 centavos)
    const fractional = computeMaterialUsageCostCents({
      material,
      consumedQuantity: 2.5,
      lossBp: 1000,
    });
    assert.equal(fractional.valid, true);
    assert.equal(fractional.costCents, 220);
  });

  // Teste 11: Preservação de histórico (versionamento de ficha técnica + snapshots imutáveis + orçamentos preservados)
  it('Teste 11 — Preservação de histórico: nova versão da ficha e alteração de insumo não alteram snapshots nem orçamentos anteriores', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;

    const initialSnapshots = structuredClone(store.pricingSnapshots ?? []);
    const initialBudgets = structuredClone(store.budgets ?? []);
    assert.ok(initialSnapshots.length > 0);
    assert.ok(initialBudgets.length > 0);

    const firstSheet = (store.procedureTechnicalSheets ?? []).find((s) => s.isCurrentVersion)!;
    const firstMaterial = (store.pricingMaterials ?? [])[0]!;
    assert.ok(firstSheet);
    assert.ok(firstMaterial);

    // 1. Atualiza custo do material
    const matUpdate = await pricingService.updateMaterial(firstMaterial.id, {
      name: firstMaterial.name,
      category: firstMaterial.category,
      purchaseUnit: firstMaterial.purchaseUnit,
      purchaseQuantity: firstMaterial.purchaseQuantity,
      purchaseTotalCents: firstMaterial.purchaseTotalCents + 50_000,
      usageUnit: firstMaterial.usageUnit,
      conversionFactor: firstMaterial.conversionFactor,
      defaultLossBp: firstMaterial.defaultLossBp,
      active: true,
    });
    assert.equal(matUpdate.ok, true);

    // 2. Cria nova versão (v+1) da ficha técnica
    const sheetUpdate = await pricingService.saveTechnicalSheet(
      {
        procedureId: firstSheet.procedureId,
        profileId: firstSheet.profileId,
        professionalId: firstSheet.professionalId,
        techniqueLabel: `${firstSheet.techniqueLabel} (revisão v2)`,
        estimatedDurationMinutes: firstSheet.estimatedDurationMinutes + 15,
        directStructureRentalCents: firstSheet.directStructureRentalCents,
        additionalProfessionalRemunerationCents: firstSheet.additionalProfessionalRemunerationCents,
        items: firstSheet.items,
        createNewVersion: true,
      },
      firstSheet.id
    );
    assert.equal(sheetUpdate.ok, true);
    assert.equal(sheetUpdate.data!.versionNumber, firstSheet.versionNumber + 1);
    assert.equal(sheetUpdate.data!.previousVersionId, firstSheet.id);

    // 3. Verifica que a versão anterior da ficha, os snapshots históricos e os orçamentos permaneceram intactos
    const afterLoad = await clinicStoreRepository.getStore();
    assert.equal(afterLoad.ok, true);
    const afterStore = afterLoad.data!;

    const oldSheetAfter = (afterStore.procedureTechnicalSheets ?? []).find(
      (s) => s.id === firstSheet.id
    )!;
    assert.ok(oldSheetAfter);
    assert.equal(oldSheetAfter.isCurrentVersion, false);
    assert.equal(oldSheetAfter.estimatedDurationMinutes, firstSheet.estimatedDurationMinutes);
    assert.deepEqual(oldSheetAfter.items, firstSheet.items);

    assert.deepEqual(
      JSON.parse(JSON.stringify(afterStore.pricingSnapshots)),
      JSON.parse(JSON.stringify(initialSnapshots))
    );
    assert.deepEqual(
      JSON.parse(JSON.stringify(afterStore.budgets)),
      JSON.parse(JSON.stringify(initialBudgets))
    );
  });

  // Teste 12: Duplicidade de remuneração do profissional
  it('Teste 12 — Anti-duplicidade de remuneração fixa do profissional: não soma no custo direto se já está no custo fixo', () => {
    const res = calculateProcedurePricing({
      hourlyFixedCostCents: 15_000, // já contempla pró-labore fixo do profissional
      durationMinutes: 60, // R$ 150,00 fixo alocado
      directVariableCostCents: 20_000, // R$ 200,00 materiais
      additionalProfessionalRemunerationCents: 10_000, // tentativa duplicada
      remunerationAlreadyInFixedPool: true,
      deductionRules: [],
      targetMarginBp: 2000,
    });

    assert.equal(res.ok, true);
    assert.ok(res.memory);
    assert.equal(res.memory.additionalRemunerationCents, 0);
    assert.equal(res.memory.totalEstimatedCostCents, 35_000); // R$ 350,00 (e NÃO R$ 450,00)
    assert.ok(res.memory.warnings.some((w) => /contagem duplicada/i.test(w)));
  });

  // Teste 13: Desconto excessivo no simulador de negociação
  it('Teste 13 — Desconto excessivo no simulador: exibe MC negativa e alerta explícito abaixo dos custos variáveis', () => {
    const sim = simulateNegotiation({
      hourlyFixedCostCents: 10_000,
      durationMinutes: 60,
      directVariableCostCents: 60_000, // R$ 600,00 custo variável direto
      listPriceCents: 100_000, // R$ 1.000,00 tabela
      discountMode: 'percent',
      discountValueCents: 0,
      discountBp: 5000, // 50% desconto => preço negociado R$ 500,00
      taxRateBp: 600, // 6%
      processingFeeBp: 400, // 4%
      anticipationFeeBp: 0,
      clinicShareBp: 0,
      commissionBp: 0,
      targetMarginBp: 2000,
      installmentsCount: 1,
    });

    assert.equal(sim.ok, true);
    assert.equal(sim.negotiatedPriceCents, 50_000); // R$ 500,00
    // Deduções = 10% de 500 = 50 -> Receita líquida = 450 -> MC = 450 - 600 = -R$ 150,00
    assert.equal(sim.contributionMarginCents, -15_000);
    assert.equal(sim.marginZone, 'abaixo_variavel');
    assert.ok(sim.alerts.some((a) => /margem de contribuição negativa|abaixo dos custos variáveis/i.test(a)));
  });

  // Teste 14: Profissional que atua em clínica de terceiros por honorário
  it('Teste 14 — Profissional em clínica de terceiros: paciente paga R$ 2.000, honorário contratado R$ 500 => receita própria = R$ 500', () => {
    const partnerProfile: Pick<CareStructureProfile, 'name' | 'modelType' | 'remuneration'> = {
      name: 'Clínica Parceira Honorário Fixo',
      modelType: 'clinica_parceira',
      remuneration: {
        mode: 'honorario_por_procedimento',
        isOwnRevenue: false,
        perProcedureHonorariumCents: 50_000, // R$ 500,00
      },
    };

    const resolved = resolveProfileOwnRevenue(partnerProfile, 200_000); // R$ 2.000,00 cobrado pela clínica
    assert.equal(resolved.grossChargedToPatientCents, 200_000);
    assert.equal(resolved.profileOwnRevenueCents, 50_000); // R$ 500,00
    assert.equal(resolved.thirdPartyRetainedCents, 150_000); // R$ 1.500,00 retido pela clínica
    assert.equal(resolved.isOwnRevenueModel, false);
  });

  // Teste 15: Bases de cálculo mistas em despesas proporcionais
  it('Teste 15 — Bases mistas: cartão 4% sobre bruta + repasse 30% sobre líquida após cartão => taxa efetiva 32,80% (NÃO 34%)', () => {
    const rules: ProportionalDeductionRule[] = [
      {
        id: 'r-card',
        label: 'Taxa cartão',
        kind: 'taxa_cartao',
        rateBp: 400, // 4,00% sobre bruta
        base: 'gross_revenue',
        active: true,
      },
      {
        id: 'r-repasse',
        label: 'Repasse clínica',
        kind: 'repasse_clinica',
        rateBp: 3000, // 30,00% sobre líquida após cartão = 30% * 96% = 28,80%
        base: 'net_after_card_fees',
        active: true,
      },
    ];

    const solved = resolveEffectiveDeductionRates(rules);
    assert.equal(solved.hasMixedBases, true);
    assert.equal(solved.totalEffectiveRateBp, 3280); // 32,80% exato (NÃO 3400!)

    // Validação sobre preço de R$ 1.000,00: cartão R$ 40,00 + repasse 30% de R$ 960 = R$ 288,00 => total R$ 328,00
    const metrics = evaluateMetricsForPrice({
      grossRevenueCents: 100_000,
      deductionRules: rules,
      directVariableCostCents: 20_000,
      allocatedFixedCostCents: 10_000,
    });
    assert.equal(metrics.totalDeductionsCents, 32_800);
    assert.equal(metrics.netRevenueAfterDeductionsCents, 67_200);
  });
});

// ===========================================================================
// TESTES ADICIONAIS DE INTEGRIDADE DO PACOTE 010
// ===========================================================================
describe('Pacote 010 — Integridade de Agenda, Mix Ponderado, Migração 2.7.0 → 2.8.0 e Backup', () => {
  it('une intervalos sobrepostos de agenda (encaixes) para nunca duplicar horas na referência real', () => {
    const appointments: Appointment[] = [
      {
        id: 'a1',
        organizationId: 'org-1',
        clinicId: 'cli-1',
        patientId: 'pat-1',
        professionalId: 'prof-1',
        date: '2026-04-10',
        startTime: '09:00',
        endTime: '10:00',
        type: 'consulta',
        status: 'concluido',
        notes: '',
        createdAt: '2026-04-01T10:00:00Z',
        updatedAt: '2026-04-01T10:00:00Z',
      },
      // Encaixe sobreposto das 09:30 às 10:30 (união real = 09:00..10:30 = 90 min, e NÃO 120 min)
      {
        id: 'a2',
        organizationId: 'org-1',
        clinicId: 'cli-1',
        patientId: 'pat-2',
        professionalId: 'prof-1',
        date: '2026-04-10',
        startTime: '09:30',
        endTime: '10:30',
        type: 'retorno',
        status: 'confirmado',
        overbooking: {
          isOverbooking: true,
          reason: 'encaixe_autorizado',
          authorizedByUserId: 'user-1',
          authorizedByProfessionalId: 'prof-1',
          authorizedByName: 'Profissional Demo',
          authorizedAt: '2026-04-01T10:00:00Z',
          conflictingAppointmentIds: ['a1'],
        },
        notes: '',
        createdAt: '2026-04-01T10:00:00Z',
        updatedAt: '2026-04-01T10:00:00Z',
      },
      // Cancelado não deve entrar
      {
        id: 'a3',
        organizationId: 'org-1',
        clinicId: 'cli-1',
        patientId: 'pat-3',
        professionalId: 'prof-1',
        date: '2026-04-10',
        startTime: '14:00',
        endTime: '15:00',
        type: 'consulta',
        status: 'cancelado',
        notes: '',
        createdAt: '2026-04-01T10:00:00Z',
        updatedAt: '2026-04-01T10:00:00Z',
      },
    ];

    const summary = computeScheduleHoursReference({
      appointments,
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      professionalId: 'prof-1',
    });

    assert.equal(summary.scheduledNonOverlappingHours, 1.5); // 90 min
    assert.equal(summary.completedNonOverlappingHours, 1.0); // 60 min
    assert.equal(summary.mergedOverlapMinutesAvoided, 30);
  });

  it('usa margem de contribuição ponderada pelo mix de receitas e alerta quando capacidade necessária excede disponível', () => {
    const be = calculateWeightedBreakEven({
      monthlyFixedCostCents: 2_000_000, // R$ 20.000,00
      availableNetHours: 40, // capacidade reduzida para forçar alerta de inviabilidade
      mixItems: [
        {
          procedureId: 'p1',
          procedureName: 'Consulta (80% mix)',
          revenueWeightCents: 800_000, // peso 80%
          unitPriceCents: 20_000, // R$ 200
          durationMinutes: 60,
          contributionMarginOnGrossBp: 8000, // 80% MC
        },
        {
          procedureId: 'p2',
          procedureName: 'Implante (20% mix)',
          revenueWeightCents: 200_000, // peso 20%
          unitPriceCents: 200_000, // R$ 2.000
          durationMinutes: 120,
          contributionMarginOnGrossBp: 3000, // 30% MC
        },
      ],
    });

    // Ponderada = 0.8 * 80% + 0.2 * 30% = 64% + 6% = 70% (NÃO a média aritmética simples de 55%!)
    assert.equal(be.reachable, true);
    assert.equal(be.weightedContributionMarginBp, 7000);
    // R$ 20.000 / 0.70 = R$ 28.571,43 (ceil)
    assert.equal(be.breakEvenRevenueCents, 2_857_143);
    assert.equal(be.exceedsAvailableCapacity, true);
    assert.ok(be.capacityWarning);
  });

  it('migra store v2.7.0 (V0.3.7) para v2.8.0 (V0.4.6) com cópia de segurança prévia e aborta se backup falhar', async () => {
    const seed = createDemoSeedData();
    const v27Store: StorageSchemaV1 = {
      ...seed,
      schemaVersion: '2.7.0',
      appVersion: '0.3.7',
      careStructureProfiles: undefined,
      pricingCostItems: undefined,
      productiveCapacityConfigs: undefined,
      pricingMaterials: undefined,
      procedureTechnicalSheets: undefined,
      pricingSnapshots: undefined,
      pricingSimulationScenarios: undefined,
      pricingSettings: undefined,
    };

    const rawV27 = JSON.stringify(v27Store);
    mockStorage.setItem(APP_STORAGE_KEY, rawV27);

    // 1. Falha de backup prévio deve abortar sem tocar no estado v2.7.0
    mockStorage.failOnKeys.add(MIGRATION_BACKUP_STORAGE_KEY);
    const failRes = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(failRes.ok, false);
    assert.equal(mockStorage.getItem(APP_STORAGE_KEY), rawV27);

    // 2. Permitindo backup prévio, migra limpo para v2.11.0 preservando pacientes e financeiro
    mockStorage.failOnKeys.clear();
    const okRes = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(okRes.ok, true);
    assert.equal(okRes.data!.schemaVersion, '2.16.0');
    assert.equal(okRes.data!.appVersion, APP_VERSION);
    assert.equal(okRes.data!.patients.length, v27Store.patients.length);
    assert.ok((okRes.data!.careStructureProfiles ?? []).length >= 3);
    assert.ok(mockStorage.getItem(MIGRATION_BACKUP_STORAGE_KEY));
  });

  it('rejeita backup contendo rateio de custo compartilhado > 100% ou ficha técnica órfã', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = structuredClone(init.data!);

    // Injeta rateio inválido > 100%
    const shared = (store.pricingCostItems ?? []).find((c) => c.isSharedCost);
    assert.ok(shared && shared.allocations && shared.allocations.length >= 2);
    shared.allocations[0].percentageBp = 7000;
    shared.allocations[1].percentageBp = 5000; // 120%

    const integrity = validateStoreReferentialIntegrity(store);
    assert.equal(integrity.valid, false);
    assert.ok(integrity.errors.some((e) => /100%|rateio/i.test(e)));

    // Também rejeita via importDemoBackup preservando o store atual
    const exported = await clinicService.exportDemoBackup();
    assert.equal(exported.ok, true);
    const parsed = JSON.parse(exported.data!.jsonString);
    const targetShared = (parsed.store?.pricingCostItems ?? parsed.pricingCostItems ?? []).find(
      (c: PricingCostItem) => c.isSharedCost
    );
    assert.ok(targetShared);
    targetShared.allocations[0].percentageBp = 8000;
    targetShared.allocations[1].percentageBp = 4000;

    const importRes = await clinicService.importDemoBackup(JSON.stringify(parsed));
    assert.equal(importRes.ok, false);
    assert.match(importRes.error ?? '', /integridade/i);
  });
});
