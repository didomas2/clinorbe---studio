import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { APP_VERSION } from '../shared/version';

import {
  allocateInstallmentsCents,
  calculateBasisPointsCents,
  computeNetAmountCents,
  deriveFinancialAccountBalanceCents,
  deriveFinancialAccountOpeningBalanceAtStartCents,
  MAX_SAFE_MONEY_CENTS,
  parseCurrencyInputForLocale,
  parseCurrencyInputToCents,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { computeRealizedCashFlow, validateAccountTransferInput } from '@/src/domain/cashFlowRules';
import { validateBudgetInput } from '@/src/domain/budgetRules';
import { validateFinancialAccountInput } from '@/src/domain/financialFoundationRules';
import { computeFinancialOverviewMetrics } from '@/src/domain/financialReportingRules';
import { validateCreatePayableInput } from '@/src/domain/payablesRules';
import { validateCreateReceivableInput } from '@/src/domain/receivablesRules';
import {
  findInconsistentFinancialDates,
  validateStoreReferentialIntegrity,
} from '@/src/domain/storeIntegrityRules';
import { addDaysToIsoDate, getTodayIsoDate, isValidCivilDate, isValidIsoDate } from '@/src/lib/date';
import { APP_STORAGE_KEY, MIGRATION_BACKUP_STORAGE_KEY } from '@/src/lib/storage';
import { createDemoSeedData } from '@/src/data/seedData';
import { clinicStoreRepository } from '@/src/repositories/localStorageRepository';
import { clinicService } from '@/src/services/clinicService';
import {
  FinancialAccount,
  FinancialMovement,
  StorageSchemaV1,
} from '@/src/types/models';

// ---------------------------------------------------------------------------
// Deterministic In-Memory localStorage mock (with optional write-failure hook)
// ---------------------------------------------------------------------------
class MockLocalStorage implements Storage {
  private map = new Map<string, string>();
  public failOnKeys = new Set<string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.failOnKeys.has(key)) {
      throw new Error(`QuotaExceededError simulated for key: ${key}`);
    }
    this.map.set(key, String(value));
  }
}

const mockStorage = new MockLocalStorage();

function installMockBrowserEnv(): void {
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: mockStorage,
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    configurable: true,
    writable: true,
  });
}

installMockBrowserEnv();

beforeEach(() => {
  mockStorage.clear();
  mockStorage.failOnKeys.clear();
});

// ===========================================================================
// 1. HT-BUG-002 — Conversão Monetária pt-BR
// ===========================================================================
describe('HT-BUG-002: Conversão monetária pt-BR e cálculos inteiros', () => {
  it('converte todos os formatos pt-BR válidos para centavos exatos', () => {
    assert.equal(parseCurrencyInputToCents('1250'), 125000);
    assert.equal(parseCurrencyInputToCents('1.250'), 125000);
    assert.equal(parseCurrencyInputToCents('1.250,50'), 125050);
    assert.equal(parseCurrencyInputToCents('1250,50'), 125050);
    assert.equal(parseCurrencyInputToCents('R$ 1.250,50'), 125050);
    assert.equal(parseCurrencyInputToCents('0,01'), 1);
    assert.equal(parseCurrencyInputToCents('1.250.000,00'), 125000000);
    assert.equal(parseCurrencyInputToCents('1250,5'), 125050);
    assert.equal(parseCurrencyInputToCents('0'), 0);
    assert.equal(parseCurrencyInputToCents('0,00'), 0);
    assert.equal(parseCurrencyInputToCents('-1.250,50', { allowNegative: true }), -125050);
    assert.equal(parseCurrencyInputToCents('R$ -1.250,00', { allowNegative: true }), -125000);
  });

  it('rejeita formatos malformados, ambíguos ou fora de faixa segura', () => {
    assert.equal(parseCurrencyInputToCents('1.25'), null);
    assert.equal(parseCurrencyInputToCents('1250.50'), null);
    assert.equal(parseCurrencyInputToCents('10,123'), null);
    assert.equal(parseCurrencyInputToCents('10,'), null);
    assert.equal(parseCurrencyInputToCents(',50'), null);
    assert.equal(parseCurrencyInputToCents('1..000'), null);
    assert.equal(parseCurrencyInputToCents('10,00,00'), null);
    assert.equal(parseCurrencyInputToCents('abc'), null);
    assert.equal(parseCurrencyInputToCents('R$ 1.250,50abc'), null);
    assert.equal(parseCurrencyInputToCents(''), null);
    assert.equal(parseCurrencyInputToCents('-10,00'), null);
    assert.equal(parseCurrencyInputToCents('0,00', { allowZero: false }), null);
    assert.equal(parseCurrencyInputToCents('999999999999999,99'), null);
  });

  it('trata campos opcionais sem mascarar strings malformadas em zero', () => {
    assert.equal(parseOptionalCurrencyInputToCents(''), 0);
    assert.equal(parseOptionalCurrencyInputToCents('   '), 0);
    assert.equal(parseOptionalCurrencyInputToCents('25,50'), 2550);
    assert.equal(parseOptionalCurrencyInputToCents('1.25'), null);
    assert.equal(parseOptionalCurrencyInputToCents('10,123'), null);
  });

  it('oferece função explícita para localidade internacional sem afetar o padrão pt-BR', () => {
    assert.equal(parseCurrencyInputForLocale('1,250.50', 'en-US'), 125050);
    assert.equal(parseCurrencyInputForLocale('1.250,50', 'pt-BR'), 125050);
    assert.equal(parseCurrencyInputForLocale('1.250,50', 'en-US'), null);
  });

  it('preserva soma exata em parcelamentos e arredondamento de taxas em basis points', () => {
    const parts = allocateInstallmentsCents(10000, 3);
    assert.deepEqual(parts, [3334, 3333, 3333]);
    assert.equal(parts.reduce((a, b) => a + b, 0), 10000);
    assert.equal(calculateBasisPointsCents(10000, 349), 349);
    assert.equal(calculateBasisPointsCents(125050, 250), 3126); // 3126.25 -> 3126
    assert.equal(computeNetAmountCents(100000, 5000, 2000), 97000);
    assert.ok(MAX_SAFE_MONEY_CENTS <= Number.MAX_SAFE_INTEGER);
  });
});

// ===========================================================================
// 2. HT-BUG-003 — Validação de Datas Civis
// ===========================================================================
describe('HT-BUG-003: Validação estrita de datas civis YYYY-MM-DD', () => {
  it('rejeita datas inexistentes e valida anos bissextos corretamente', () => {
    assert.equal(isValidCivilDate('2026-02-31'), false);
    assert.equal(isValidCivilDate('2026-02-29'), false);
    assert.equal(isValidCivilDate('2026-13-01'), false);
    assert.equal(isValidCivilDate('2026-04-31'), false);
    assert.equal(isValidCivilDate('2026-00-10'), false);
    assert.equal(isValidCivilDate('2026-01-00'), false);
    assert.equal(isValidCivilDate('2026-2-5'), false);
    assert.equal(isValidCivilDate('not-a-date'), false);

    assert.equal(isValidCivilDate('2028-02-29'), true);
    assert.equal(isValidCivilDate('2024-02-29'), true);
    assert.equal(isValidCivilDate('2026-02-28'), true);
    assert.equal(isValidIsoDate('2026-12-31'), true);
  });

  it('bloqueia datas civis inválidas nos validadores financeiros de domínio', () => {
    const recErrs = validateCreateReceivableInput({
      categoryId: 'cat-1',
      origin: 'manual',
      description: 'Teste data',
      grossAmountCents: 10000,
      discountCents: 0,
      additionCents: 0,
      issueDate: '2026-02-31',
      competenceDate: '2026-02-29',
      firstDueDate: '2026-04-31',
      installmentCount: 1,
    });
    assert.ok(recErrs.issueDate);
    assert.ok(recErrs.competenceDate);
    assert.ok(recErrs.firstDueDate);

    const payErrs = validateCreatePayableInput({
      categoryId: 'cat-exp',
      description: 'Despesa teste',
      expenseBehavior: 'fixed',
      amountCents: 5000,
      issueDate: '2026-13-01',
      competenceDate: '2026-02-29',
      dueDate: '2026-06-31',
    });
    assert.ok(payErrs.issueDate);
    assert.ok(payErrs.competenceDate);
    assert.ok(payErrs.dueDate);

    const budgetErrs = validateBudgetInput({
      patientId: 'p-1',
      professionalId: 'prof-1',
      title: 'Orçamento teste',
      status: 'rascunho',
      issueDate: '2026-02-30',
      validUntil: '2026-04-31',
      items: [{ nameSnapshot: 'Consulta', quantity: 1, unitPriceCents: 10000, discountCents: 0 }],
      globalDiscountCents: 0,
    });
    assert.ok(budgetErrs.issueDate);
    assert.ok(budgetErrs.validUntil);

    const transferErrs = validateAccountTransferInput({
      sourceAccountId: 'a1',
      destinationAccountId: 'a2',
      amountCents: 10000,
      transferDate: '2026-02-29',
      description: 'Transferência teste',
    });
    assert.ok(transferErrs.transferDate);

    const accountErrs = validateFinancialAccountInput(
      {
        name: 'Conta Teste',
        type: 'conta_bancaria',
        initialBalanceCents: 10000,
        initialBalanceDate: '2026-02-31',
        active: true,
      },
      []
    );
    assert.ok(accountErrs.initialBalanceDate);
  });

  it('sinaliza datas históricas inconsistentes sem alterar registros existentes', () => {
    const seed = createDemoSeedData();
    const targetPayable = (seed.payableTitles ?? [])[0];
    assert.ok(targetPayable);
    const originalDue = '2026-02-31';
    targetPayable.dueDate = originalDue;

    const issues = findInconsistentFinancialDates({
      financialAccounts: seed.financialAccounts,
      receivableTitles: seed.receivableTitles,
      receiptRecords: seed.receiptRecords,
      cardSettlements: seed.cardSettlements,
      payableTitles: seed.payableTitles,
      paymentRecords: seed.paymentRecords,
      financialMovements: seed.financialMovements,
      accountTransfers: seed.accountTransfers,
      budgets: seed.budgets,
      commissionEntries: seed.commissionEntries,
      professionalPayouts: seed.professionalPayouts,
    });
    assert.ok(issues.some((i) => i.recordId === targetPayable.id && i.field === 'dueDate'));
    assert.equal(targetPayable.dueDate, originalDue); // untouched
  });
});

// ===========================================================================
// 3. HT-BUG-004 — Saldo Inicial, Data de Referência e Corte
// ===========================================================================
describe('HT-BUG-004: Saldo inicial com data de referência sem dupla contagem', () => {
  const baseAccount: FinancialAccount = {
    id: 'acc-1',
    organizationId: 'org-1',
    clinicId: 'cli-1',
    name: 'Banco Demo',
    type: 'conta_bancaria',
    initialBalanceCents: 100000, // R$ 1.000,00 em 2026-03-10
    initialBalanceDate: '2026-03-10',
    initialBalanceDateSource: 'configured',
    active: true,
    createdAt: '2026-03-10T10:00:00Z',
    updatedAt: '2026-03-10T10:00:00Z',
  };

  const movements: FinancialMovement[] = [
    {
      id: 'm-before',
      organizationId: 'org-1',
      clinicId: 'cli-1',
      accountId: 'acc-1',
      direction: 'in',
      origin: 'recebimento',
      sourceType: 'receipt',
      sourceId: 'r-0',
      amountCents: 50000,
      occurredAt: '2026-03-05', // anterior à data de referência!
      description: 'Recebimento antigo já embutido no saldo inicial',
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      createdAt: '2026-03-05T10:00:00Z',
      updatedAt: '2026-03-05T10:00:00Z',
    },
    {
      id: 'm-same-day',
      organizationId: 'org-1',
      clinicId: 'cli-1',
      accountId: 'acc-1',
      direction: 'in',
      origin: 'recebimento',
      sourceType: 'receipt',
      sourceId: 'r-1',
      amountCents: 25000,
      occurredAt: '2026-03-10',
      description: 'Recebimento no dia de referência',
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      createdAt: '2026-03-10T12:00:00Z',
      updatedAt: '2026-03-10T12:00:00Z',
    },
    {
      id: 'm-after',
      organizationId: 'org-1',
      clinicId: 'cli-1',
      accountId: 'acc-1',
      direction: 'out',
      origin: 'pagamento',
      sourceType: 'payment',
      sourceId: 'p-1',
      amountCents: 10000,
      occurredAt: '2026-03-15',
      description: 'Pagamento posterior',
      isTransfer: false,
      isReversal: false,
      affectsOperationalResult: true,
      createdAt: '2026-03-15T14:00:00Z',
      updatedAt: '2026-03-15T14:00:00Z',
    },
  ];

  it('não soma movimentações anteriores a initialBalanceDate e respeita datas de corte', () => {
    assert.equal(deriveFinancialAccountBalanceCents(baseAccount, movements), 115000);
    assert.equal(deriveFinancialAccountBalanceCents(baseAccount, movements, '2026-03-09'), 0);
    assert.equal(deriveFinancialAccountBalanceCents(baseAccount, movements, '2026-03-10'), 125000);
    assert.equal(deriveFinancialAccountBalanceCents(baseAccount, movements, '2026-03-15'), 115000);
    assert.equal(
      deriveFinancialAccountOpeningBalanceAtStartCents(baseAccount, movements, '2026-03-10'),
      100000
    );
    assert.equal(
      deriveFinancialAccountOpeningBalanceAtStartCents(baseAccount, movements, '2026-03-11'),
      125000
    );
  });

  it('mantém continuidade matemática no fluxo de caixa realizado', () => {
    const summary = computeRealizedCashFlow([baseAccount], movements, {
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      accountId: 'acc-1',
      categoryId: 'all',
      costCenterId: 'all',
      origin: 'all',
    });
    assert.equal(summary.excludedPriorMovementsCount, 1);
    assert.equal(summary.openingBalanceCents, 0);
    assert.equal(summary.openingBalancesEnteredInPeriodCents, 100000);
    assert.equal(summary.operationalInflowsCents, 25000);
    assert.equal(summary.operationalOutflowsCents, 10000);
    assert.equal(summary.closingBalanceCents, 115000);
    assert.equal(
      summary.openingBalanceCents +
        summary.openingBalancesEnteredInPeriodCents +
        summary.periodCashResultCents,
      summary.closingBalanceCents
    );
  });

  it('migra contas legadas (v2.6.0 sem initialBalanceDate) preservando saldo integralmente', async () => {
    const seed = createDemoSeedData();
    const seedAccounts = seed.financialAccounts ?? [];
    const seedMovements = seed.financialMovements ?? [];
    const legacyAccounts = seedAccounts.map((acc) => {
      const clone = { ...acc };
      delete clone.initialBalanceDate;
      delete clone.initialBalanceDateSource;
      return clone;
    });
    const legacyStore: StorageSchemaV1 = {
      ...seed,
      schemaVersion: '2.6.0',
      appVersion: '0.3.6',
      financialAccounts: legacyAccounts,
    };

    const balancesBefore = new Map(
      legacyAccounts.map((acc) => [
        acc.id,
        deriveFinancialAccountBalanceCents(acc, seedMovements),
      ])
    );

    mockStorage.setItem(APP_STORAGE_KEY, JSON.stringify(legacyStore));
    const migratedRes = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(migratedRes.ok, true);
    assert.ok(migratedRes.data);
    assert.equal(migratedRes.data.schemaVersion, '2.16.0');
    assert.equal(migratedRes.data.appVersion, APP_VERSION);

    const migratedAccounts = migratedRes.data.financialAccounts ?? [];
    const migratedMovements = migratedRes.data.financialMovements ?? [];
    for (const acc of migratedAccounts) {
      assert.ok(acc.initialBalanceDate && isValidCivilDate(acc.initialBalanceDate));
      assert.equal(acc.initialBalanceDateSource, 'migrated_unreviewed');
      const afterBalance = deriveFinancialAccountBalanceCents(acc, migratedMovements);
      assert.equal(afterBalance, balancesBefore.get(acc.id));
    }
  });
});

// ===========================================================================
// 4. HT-BUG-005 — Backup, Migração Segura e Integridade Referencial
// ===========================================================================
describe('HT-BUG-005: Falha de backup aborta migração/importação e rejeita referências órfãs', () => {
  it('aborta migração se a cópia de segurança prévia falhar, preservando o estado anterior', async () => {
    const seed = createDemoSeedData();
    const legacyStore = { ...seed, schemaVersion: '2.6.0', appVersion: '0.3.6' };
    const originalRaw = JSON.stringify(legacyStore);
    mockStorage.setItem(APP_STORAGE_KEY, originalRaw);
    mockStorage.failOnKeys.add(MIGRATION_BACKUP_STORAGE_KEY);

    const res = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /Migração abortada|cópia de segurança/i);
    // Original data must remain completely untouched
    assert.equal(mockStorage.getItem(APP_STORAGE_KEY), originalRaw);
  });

  it('aborta importação de backup se a cópia de segurança prévia falhar', async () => {
    const initRes = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(initRes.ok, true);
    const originalRaw = mockStorage.getItem(APP_STORAGE_KEY);

    const validExport = await clinicService.exportDemoBackup();
    assert.equal(validExport.ok, true);

    mockStorage.failOnKeys.add(MIGRATION_BACKUP_STORAGE_KEY);
    const importRes = await clinicService.importDemoBackup(validExport.data!.jsonString);
    assert.equal(importRes.ok, false);
    assert.match(importRes.error ?? '', /Importação abortada|cópia de segurança/i);
    assert.equal(mockStorage.getItem(APP_STORAGE_KEY), originalRaw);
  });

  it('rejeita backup JSON com referências órfãs ou datas inválidas e aceita backup íntegro', async () => {
    const seed = createDemoSeedData();
    const cleanIntegrity = validateStoreReferentialIntegrity(seed);
    assert.equal(cleanIntegrity.valid, true, cleanIntegrity.errors.join(' | '));

    const validCheck = clinicService.validateDemoBackupPayload(JSON.stringify(seed));
    assert.equal(validCheck.ok, true);

    // Corrupt with orphan patientId in appointment
    const orphanApptStore = structuredClone(seed);
    orphanApptStore.appointments[0].patientId = 'non-existent-patient-id';
    const resOrphanAppt = clinicService.validateDemoBackupPayload(JSON.stringify(orphanApptStore));
    assert.equal(resOrphanAppt.ok, false);
    assert.match(resOrphanAppt.error ?? '', /integridade/i);

    // Corrupt with orphan accountId in financialMovement
    const orphanMovStore = structuredClone(seed);
    assert.ok(orphanMovStore.financialMovements && orphanMovStore.financialMovements.length > 0);
    orphanMovStore.financialMovements[0].accountId = 'non-existent-account-id';
    const resOrphanMov = clinicService.validateDemoBackupPayload(JSON.stringify(orphanMovStore));
    assert.equal(resOrphanMov.ok, false);
    assert.match(resOrphanMov.error ?? '', /integridade/i);
  });
});

// ===========================================================================
// 5. HT-BUG-006 — Integridade de Prontuários, Documentos e Anexos
// ===========================================================================
describe('HT-BUG-006: Integridade referencial clínica e proteção contra sobrescrita', () => {
  it('valida paciente, profissional e atendimento do mesmo paciente em documentos e anexos', async () => {
    const loadRes = await clinicService.loadSnapshot();
    assert.equal(loadRes.ok, true);
    const snap = loadRes.data!;

    const patientA = snap.patients[0];
    const patientB = snap.patients[1];
    const prof = snap.professionals[0];
    const apptOfPatientA = snap.appointments.find((a) => a.patientId === patientA.id);
    assert.ok(apptOfPatientA);

    // Rejects nonexistent patient
    const badPatientDoc = await clinicService.createClinicalDocument({
      patientId: 'missing-patient',
      professionalId: prof.id,
      title: 'Atestado Demo',
      documentType: 'atestado_demo',
      content: 'Conteúdo demonstrativo',
      finalize: false,
    });
    assert.equal(badPatientDoc.ok, false);

    // Rejects nonexistent professional
    const badProfDoc = await clinicService.createClinicalDocument({
      patientId: patientA.id,
      professionalId: 'missing-prof',
      title: 'Atestado Demo',
      documentType: 'atestado_demo',
      content: 'Conteúdo demonstrativo',
      finalize: false,
    });
    assert.equal(badProfDoc.ok, false);

    // Rejects appointment belonging to another patient
    const crossPatientDoc = await clinicService.createClinicalDocument({
      patientId: patientB.id,
      professionalId: prof.id,
      appointmentId: apptOfPatientA.id,
      title: 'Documento cruzado',
      documentType: 'declaracao_demo',
      content: 'Conteúdo demonstrativo',
      finalize: false,
    });
    assert.equal(crossPatientDoc.ok, false);
    assert.match(crossPatientDoc.error ?? '', /outro paciente/i);

    // Creates valid draft document, finalizes once, rejects second finalization
    const createdDraft = await clinicService.createClinicalDocument({
      patientId: patientA.id,
      professionalId: prof.id,
      appointmentId: apptOfPatientA.id,
      title: 'Declaração de comparecimento demo',
      documentType: 'declaracao_demo',
      content: 'Paciente compareceu em ambiente demonstrativo.',
      finalize: false,
    });
    assert.equal(createdDraft.ok, true);
    const docId = createdDraft.data!.id;

    const finalized = await clinicService.finalizeClinicalDocument(docId);
    assert.equal(finalized.ok, true);
    assert.equal(finalized.data!.status, 'finalized');
    assert.equal(finalized.data!.professionalId, prof.id);

    const refinalizeAttempt = await clinicService.finalizeClinicalDocument(docId);
    assert.equal(refinalizeAttempt.ok, false);
    assert.match(refinalizeAttempt.error ?? '', /já foi finalizado/i);

    // Attachment rejects invalid civil date and cross-patient appointment
    const badDateAtt = await clinicService.createClinicalAttachment({
      patientId: patientA.id,
      professionalId: prof.id,
      title: 'Radiografia',
      category: 'imagem',
      fileNameDemo: 'rx-demo.jpg',
      recordedAt: '2026-02-31',
    });
    assert.equal(badDateAtt.ok, false);

    const crossPatientAtt = await clinicService.createClinicalAttachment({
      patientId: patientB.id,
      professionalId: prof.id,
      appointmentId: apptOfPatientA.id,
      title: 'Radiografia',
      category: 'imagem',
      fileNameDemo: 'rx-demo.jpg',
      recordedAt: '2026-03-15',
    });
    assert.equal(crossPatientAtt.ok, false);
  });
});

// ===========================================================================
// 6. HT-MEL-007 — Separação Metodológica: Caixa vs Competência
// ===========================================================================
describe('HT-MEL-007: Separação metodológica entre regime de caixa e competência', () => {
  it('não mistura repasses pagos nem taxas liquidadas de outro período no quadro de competência', () => {
    const seed = createDemoSeedData();
    const orgId = seed.selectedOrganizationId;
    const clinicId = seed.selectedClinicId;
    const seedAccounts = seed.financialAccounts ?? [];
    const seedCategories = seed.financialCategories ?? [];
    const seedCostCenters = seed.costCenters ?? [];
    const seedPaymentMethods = seed.paymentMethods ?? [];
    const bankAcc = seedAccounts.find((a) => a.type === 'conta_bancaria')!;
    const incomeCat = seedCategories.find((c) => c.kind === 'income')!;
    const expenseCat = seedCategories.find((c) => c.kind === 'expense')!;
    const cardMethod = seedPaymentMethods.find((m) => m.requiresCardSettlement)!;
    const prof = seed.professionals[0];
    const patient = seed.patients[0];

    const customSnapshot = {
      organization: seed.organizations[0],
      clinic: seed.clinics[0],
      selectedOrganizationId: orgId,
      selectedClinicId: clinicId,
      professionals: seed.professionals,
      patients: seed.patients,
      appointments: [],
      medicalHistories: [],
      clinicalNotes: [],
      professionalAvailabilities: [],
      scheduleBlocks: [],
      waitlistEntries: [],
      procedures: seed.procedures ?? [],
      treatmentPlans: [],
      clinicalTemplates: [],
      clinicalFormRecords: [],
      patientClinicalAlerts: [],
      clinicalDocuments: [],
      clinicalAttachments: [],
      odontogramRecords: [],
      vitalSignsRecords: [],
      financialAccounts: [
        { ...bankAcc, initialBalanceCents: 500000, initialBalanceDate: '2026-01-01' },
      ],
      financialCategories: seedCategories,
      costCenters: seedCostCenters,
      paymentMethods: seedPaymentMethods,
      receivableTitles: [
        {
          id: 'rec-mar',
          organizationId: orgId,
          clinicId,
          patientId: patient.id,
          professionalId: prof.id,
          categoryId: incomeCat.id,
          origin: 'manual' as const,
          description: 'Tratamento Março',
          grossAmountCents: 100000,
          discountCents: 0,
          additionCents: 0,
          netAmountCents: 100000,
          issueDate: '2026-03-10',
          competenceDate: '2026-03-10',
          dueDate: '2026-04-10',
          status: 'aberto' as const,
          installments: [
            {
              id: 'inst-mar-1',
              installmentNumber: 1,
              totalInstallments: 1,
              dueDate: '2026-04-10',
              amountCents: 100000,
              paidAmountCents: 0,
              status: 'aberto' as const,
            },
          ],
          createdAt: '2026-03-10T10:00:00Z',
          updatedAt: '2026-03-10T10:00:00Z',
        },
      ],
      receivableInstallments: [],
      receiptRecords: [],
      cardSettlements: [
        {
          id: 'cs-mar',
          organizationId: orgId,
          clinicId,
          receiptRecordId: 'rr-1',
          receivableTitleId: 'rec-mar',
          installmentId: 'inst-mar-1',
          paymentMethodId: cardMethod.id,
          destinationAccountId: bankAcc.id,
          grossAmountCents: 100000,
          operatorFeeBp: 300,
          operatorFeeCents: 3000,
          expectedNetAmountCents: 97000,
          settledNetAmountCents: 97000,
          transactionDate: '2026-03-20',
          expectedSettlementDate: '2026-04-19',
          actualSettlementDate: '2026-04-19',
          status: 'liquidada' as const,
          createdAt: '2026-03-20T10:00:00Z',
          updatedAt: '2026-04-19T10:00:00Z',
        },
      ],
      suppliers: [],
      payableTitles: [
        {
          id: 'pay-mar',
          organizationId: orgId,
          clinicId,
          categoryId: expenseCat.id,
          description: 'Aluguel Março',
          expenseBehavior: 'fixed' as const,
          amountCents: 20000,
          paidAmountCents: 0,
          issueDate: '2026-03-05',
          competenceDate: '2026-03-05',
          dueDate: '2026-04-05',
          status: 'aberto' as const,
          createdAt: '2026-03-05T10:00:00Z',
          updatedAt: '2026-03-05T10:00:00Z',
        },
      ],
      paymentRecords: [],
      recurringExpenseTemplates: [],
      financialMovements: [
        {
          id: 'mov-payout-mar',
          organizationId: orgId,
          clinicId,
          accountId: bankAcc.id,
          direction: 'out' as const,
          origin: 'repasse' as const,
          sourceType: 'payout' as const,
          sourceId: 'po-mar',
          amountCents: 9000,
          occurredAt: '2026-03-10',
          description: 'Repasse pago em Março referente a Fevereiro',
          isTransfer: false,
          isReversal: false,
          affectsOperationalResult: true,
          createdAt: '2026-03-10T10:00:00Z',
          updatedAt: '2026-03-10T10:00:00Z',
        },
      ],
      accountTransfers: [],
      financialReversals: [],
      budgets: [],
      commissionRules: [],
      commissionEntries: [
        {
          id: 'ce-feb',
          organizationId: orgId,
          clinicId,
          professionalId: prof.id,
          procedureNameSnapshot: 'Atendimento Fev',
          ruleDescriptionSnapshot: '15%',
          sourceKey: 'src-feb',
          baseAmountCents: 60000,
          commissionAmountCents: 9000,
          referenceDate: '2026-02-20',
          status: 'paid' as const,
          payoutId: 'po-mar',
          createdAt: '2026-02-20T10:00:00Z',
          updatedAt: '2026-03-10T10:00:00Z',
        },
        {
          id: 'ce-mar',
          organizationId: orgId,
          clinicId,
          professionalId: prof.id,
          procedureNameSnapshot: 'Atendimento Mar',
          ruleDescriptionSnapshot: '15%',
          sourceKey: 'src-mar',
          baseAmountCents: 100000,
          commissionAmountCents: 15000,
          referenceDate: '2026-03-15',
          status: 'approved' as const,
          createdAt: '2026-03-15T10:00:00Z',
          updatedAt: '2026-03-15T10:00:00Z',
        },
        {
          id: 'ce-mar-rev',
          organizationId: orgId,
          clinicId,
          professionalId: prof.id,
          procedureNameSnapshot: 'Atendimento Mar Estornado',
          ruleDescriptionSnapshot: '15%',
          sourceKey: 'src-mar-rev',
          baseAmountCents: 40000,
          commissionAmountCents: 6000,
          referenceDate: '2026-03-18',
          status: 'reversed' as const,
          createdAt: '2026-03-18T10:00:00Z',
          updatedAt: '2026-03-19T10:00:00Z',
        },
      ],
      professionalPayouts: [
        {
          id: 'po-mar',
          organizationId: orgId,
          clinicId,
          professionalId: prof.id,
          financialAccountId: bankAcc.id,
          paymentMethodId: cardMethod.id,
          paidAt: '2026-03-10',
          periodStart: '2026-02-01',
          periodEnd: '2026-02-28',
          commissionEntryIds: ['ce-feb'],
          totalAmountCents: 9000,
          movementId: 'mov-payout-mar',
          createdAt: '2026-03-10T10:00:00Z',
          updatedAt: '2026-03-10T10:00:00Z',
        },
      ],
    };

    const marchMetrics = computeFinancialOverviewMetrics(
      customSnapshot,
      '2026-03-01',
      '2026-03-31',
      '2026-03-31'
    );

    assert.equal(marchMetrics.recognizedBillingCents, 100000);
    assert.equal(marchMetrics.recognizedPayablesCents, 20000);
    assert.equal(marchMetrics.recognizedCommissionsCents, 15000); // competence (March)
    assert.equal(marchMetrics.paidPayoutsCents, 9000); // cash (March payout of Feb commission)
    assert.equal(marchMetrics.recognizedCardFeesCents, 3000); // competence (transactionDate March)
    assert.equal(marchMetrics.settledCardFeesCents, 0); // settled only in April
    assert.equal(marchMetrics.recognizedExpensesTotalCents, 20000 + 15000 + 3000);
    assert.equal(marchMetrics.managerialResultCents, 100000 - 38000);
    assert.equal(marchMetrics.cashResultCents, -9000);
  });
});

// ===========================================================================
// 7. Fluxos Financeiros Integrados (Cartão, Transferência, Ajuste, Estorno)
// ===========================================================================
describe('Fluxos financeiros críticos de ponta a ponta', () => {
  it('processa recebimento em cartão, liquidação, transferência, ajuste manual e estorno com consistência', async () => {
    const loadRes = await clinicService.loadSnapshot();
    assert.equal(loadRes.ok, true);
    const snap = loadRes.data!;

    const bankAcc = snap.financialAccounts.find((a) => a.type === 'conta_bancaria')!;
    const cashAcc = snap.financialAccounts.find((a) => a.type === 'caixa_fisico')!;
    const incomeCat = snap.financialCategories.find((c) => c.kind === 'income')!;
    const creditCardMethod = snap.paymentMethods.find(
      (m) => m.requiresCardSettlement && m.defaultFeeBp > 0
    )!;
    const patient = snap.patients[0];
    const prof = snap.professionals[0];
    const todayIso = getTodayIsoDate(snap.clinic.timezone);
    const settleIso = addDaysToIsoDate(todayIso, 30);
    const transferIso = addDaysToIsoDate(todayIso, 31);
    const adjustIso = addDaysToIsoDate(todayIso, 32);
    const reversalIso = addDaysToIsoDate(todayIso, 33);

    // 1. Create receivable with 2 installments
    const recRes = await clinicService.createReceivableTitle({
      patientId: patient.id,
      professionalId: prof.id,
      categoryId: incomeCat.id,
      origin: 'manual',
      description: 'Implante teste fluxo integrado',
      grossAmountCents: 200000,
      discountCents: 0,
      additionCents: 0,
      issueDate: todayIso,
      competenceDate: todayIso,
      firstDueDate: todayIso,
      installmentCount: 2,
      intervalDays: 30,
    });
    assert.equal(recRes.ok, true);
    const firstInstallment = recRes.data!.installments[0];
    assert.equal(firstInstallment.amountCents, 100000);

    // 2. Register credit card receipt -> should NOT credit bank account yet
    const beforeBankBalance = deriveFinancialAccountBalanceCents(
      bankAcc,
      (await clinicService.loadSnapshot()).data!.financialMovements
    );

    const receiptRes = await clinicService.registerReceivableReceipt({
      receivableTitleId: recRes.data!.id,
      installmentId: firstInstallment.id,
      paymentMethodId: creditCardMethod.id,
      financialAccountId: bankAcc.id,
      amountCents: 100000,
      receivedAt: todayIso,
      expectedSettlementDate: settleIso,
    });
    assert.equal(receiptRes.ok, true);
    assert.ok(receiptRes.data!.cardSettlement);
    assert.equal(receiptRes.data!.cardSettlement!.status, 'pendente');

    const midBankBalance = deriveFinancialAccountBalanceCents(
      bankAcc,
      (await clinicService.loadSnapshot()).data!.financialMovements
    );
    assert.equal(midBankBalance, beforeBankBalance); // pending card is NOT available cash

    // 3. Reject invalid civil date on settlement, then settle validly
    const badSettle = await clinicService.settleCardSettlement({
      cardSettlementId: receiptRes.data!.cardSettlement!.id,
      destinationAccountId: bankAcc.id,
      actualSettlementDate: '2026-02-31',
    });
    assert.equal(badSettle.ok, false);

    const settleRes = await clinicService.settleCardSettlement({
      cardSettlementId: receiptRes.data!.cardSettlement!.id,
      destinationAccountId: bankAcc.id,
      actualSettlementDate: settleIso,
    });
    assert.equal(settleRes.ok, true);
    const expectedNet = receiptRes.data!.cardSettlement!.expectedNetAmountCents;

    const afterSettleBankBalance = deriveFinancialAccountBalanceCents(
      bankAcc,
      (await clinicService.loadSnapshot()).data!.financialMovements
    );
    assert.equal(afterSettleBankBalance, beforeBankBalance + expectedNet);

    // 4. Transfer between accounts -> consolidated balance unchanged
    const beforeCashBalance = deriveFinancialAccountBalanceCents(
      cashAcc,
      (await clinicService.loadSnapshot()).data!.financialMovements
    );
    const transferRes = await clinicService.createAccountTransfer({
      sourceAccountId: bankAcc.id,
      destinationAccountId: cashAcc.id,
      amountCents: 15000,
      transferDate: transferIso,
      description: 'Reforço de caixa demo',
    });
    assert.equal(transferRes.ok, true);

    const postTransferMovs = (await clinicService.loadSnapshot()).data!.financialMovements;
    assert.equal(
      deriveFinancialAccountBalanceCents(bankAcc, postTransferMovs),
      afterSettleBankBalance - 15000
    );
    assert.equal(
      deriveFinancialAccountBalanceCents(cashAcc, postTransferMovs),
      beforeCashBalance + 15000
    );

    // 5. Manual balance adjustment -> affects balance, does not affect operational result
    const adjRes = await clinicService.adjustFinancialAccountBalance({
      accountId: cashAcc.id,
      direction: 'in',
      amountCents: 5000,
      occurredAt: adjustIso,
      justification: 'Conferência de moedas no caixa físico',
    });
    assert.equal(adjRes.ok, true);
    assert.equal(adjRes.data!.affectsOperationalResult, false);

    // 6. Card settlement reversal requires full settled amount and blocks duplicate reversals
    const partialCardRev = await clinicService.createFinancialReversal({
      targetType: 'card_settlement',
      targetId: receiptRes.data!.cardSettlement!.id,
      amountCents: 10000,
      reversedAt: reversalIso,
      reason: 'Tentativa de estorno parcial de liquidação de cartão',
    });
    assert.equal(partialCardRev.ok, false);

    const fullCardRev = await clinicService.createFinancialReversal({
      targetType: 'card_settlement',
      targetId: receiptRes.data!.cardSettlement!.id,
      amountCents: expectedNet,
      reversedAt: reversalIso,
      reason: 'Estorno integral da liquidação de cartão para teste',
    });
    assert.equal(fullCardRev.ok, true);

    const duplicateRev = await clinicService.createFinancialReversal({
      targetType: 'card_settlement',
      targetId: receiptRes.data!.cardSettlement!.id,
      amountCents: expectedNet,
      reversedAt: reversalIso,
      reason: 'Tentativa duplicada de estorno',
    });
    assert.equal(duplicateRev.ok, false);
  });
});
