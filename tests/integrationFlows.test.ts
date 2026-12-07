import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { computeExecutiveKpiSnapshot } from '@/src/domain/analytics/kpiCatalogAndComparisonRules';
import { runManagerialDiagnostics } from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import { deriveAvailabilitySummary } from '@/src/domain/inventory/stockLedgerRules';
import { calculateProcedurePricing } from '@/src/domain/pricing/pricingEngine';
import {
  findHistoricalInconsistencies,
  validateStoreReferentialIntegrity,
} from '@/src/domain/storeIntegrityRules';
import {
  APPOINTMENT_STATUS_TRANSITIONS,
  BUDGET_STATUS_TRANSITIONS,
  PAYABLE_STATUS_TRANSITIONS,
  RECEIVABLE_STATUS_TRANSITIONS,
  isUuidFormat,
  isValidEntityId,
  parseAndValidatePtBrMoneyInput,
  validateBasisPoints,
  validateCivilDateRange,
  validateEntityReference,
  validateMoneyCentsField,
  validatePatientOwnershipMatch,
  validatePercent0To100,
  validatePositiveQuantity,
  validateStateTransition,
  validateTimeInterval,
} from '@/src/domain/validation/centralValidationRules';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { APP_STORAGE_KEY } from '@/src/lib/storage';
import { clinicStoreRepository } from '@/src/repositories/localStorageRepository';
import { backupService } from '@/src/services/backupService';
import { clinicService } from '@/src/services/clinicService';
import { crmService } from '@/src/services/crmService';
import { inventoryService } from '@/src/services/inventoryService';
import { patientService } from '@/src/services/patientService';
import { pricingService } from '@/src/services/pricingService';
import { surgeryService } from '@/src/services/surgeryService';
import { treatmentService } from '@/src/services/treatmentService';

// ---------------------------------------------------------------------------
// In-memory Storage mock (isolated per test)
// ---------------------------------------------------------------------------
class MemoryStorage implements Storage {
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
      throw new Error(`Simulated quota error on ${key}`);
    }
    this.map.set(key, String(value));
  }
}

const mockStorage = new MemoryStorage();

function installMockLocalStorage() {
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: mockStorage },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
}

const DEMO_ACTOR = {
  professionalId: 'prof-demo-01',
  name: 'Dr. Demo Cirurgião',
};

describe('Pacote 014-A — Validações Centralizadas e Scanner Somente Leitura (V0.7.11)', () => {
  it('valida identificadores, datas civis, intervalos horários, dinheiro pt-BR, quantidades, percentuais e transições', () => {
    assert.equal(isValidEntityId('pat-demo-001'), true);
    assert.equal(isValidEntityId('   '), false);
    assert.equal(isUuidFormat('550e8400-e29b-41d4-a716-446655440000'), true);
    assert.equal(isUuidFormat('not-a-uuid'), false);

    assert.equal(validateCivilDateRange('2026-05-01', '2026-05-31').valid, true);
    assert.equal(validateCivilDateRange('2026-02-30', '2026-05-31').valid, false);
    assert.equal(validateCivilDateRange('2026-06-01', '2026-05-01').valid, false);

    assert.equal(validateTimeInterval('09:00', '10:00').valid, true);
    assert.equal(validateTimeInterval('10:00', '09:00').valid, false);
    assert.equal(
      validateTimeInterval('22:30', '01:15', { allowOvernight: true }).value?.durationMinutes,
      165
    );

    assert.equal(validateMoneyCentsField(125000, 'Valor', { allowZero: false }).valid, true);
    assert.equal(validateMoneyCentsField(125.5, 'Valor').valid, false);
    const parsedMoney = parseAndValidatePtBrMoneyInput('1.250,50', 'Honorário', {
      allowZero: false,
    });
    assert.equal(parsedMoney.valid, true);
    assert.equal(parsedMoney.value, 125050);
    assert.equal(parseAndValidatePtBrMoneyInput('abc', 'Honorário').valid, false);

    assert.equal(validatePositiveQuantity(2.5, 'Qtd', { integerOnly: false }).valid, true);
    assert.equal(validatePositiveQuantity(2.5, 'Qtd', { integerOnly: true }).valid, false);
    assert.equal(validatePositiveQuantity(0, 'Qtd').valid, false);

    assert.equal(validatePercent0To100(35.5, 'Margem').valid, true);
    assert.equal(validatePercent0To100(120, 'Margem').valid, false);
    assert.equal(validateBasisPoints(10000, 'Taxa').valid, true);
    assert.equal(validateBasisPoints(10001, 'Taxa').valid, false);

    assert.equal(validateEntityReference('p1', new Set(['p1', 'p2']), 'Paciente').valid, true);
    assert.equal(validateEntityReference('p9', new Set(['p1', 'p2']), 'Paciente').valid, false);
    assert.equal(validatePatientOwnershipMatch('p1', 'p1', 'Orçamento').valid, true);
    assert.equal(validatePatientOwnershipMatch('p1', 'p2', 'Orçamento').valid, false);

    assert.equal(
      validateStateTransition('rascunho', 'aceito', BUDGET_STATUS_TRANSITIONS, 'Orçamento').valid,
      true
    );
    assert.equal(
      validateStateTransition('aceito', 'rascunho', BUDGET_STATUS_TRANSITIONS, 'Orçamento').valid,
      false
    );
    assert.equal(
      validateStateTransition('agendado', 'confirmado', APPOINTMENT_STATUS_TRANSITIONS, 'Agenda')
        .valid,
      true
    );
    assert.equal(
      validateStateTransition('cancelada', 'aberto', RECEIVABLE_STATUS_TRANSITIONS, 'Recebível')
        .valid,
      false
    );
    assert.equal(
      validateStateTransition('cancelada', 'aberto', PAYABLE_STATUS_TRANSITIONS, 'Pagável').valid,
      false
    );
  });

  it('findHistoricalInconsistencies inspeciona sem jamais mutar ou apagar o store', async () => {
    installMockLocalStorage();
    mockStorage.clear();
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;
    const beforeJson = JSON.stringify(store);

    const report = findHistoricalInconsistencies(store);
    assert.ok(report.readOnlyNotice.length > 0);
    assert.equal(report.totalIssues, 0);
    assert.equal(JSON.stringify(store), beforeJson);
  });
});

describe('Pacote 014-A.4 — Fluxos Integrados Ponta a Ponta (Cenários A a H)', () => {
  beforeEach(async () => {
    mockStorage.clear();
    mockStorage.failOnKeys.clear();
    installMockLocalStorage();
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true, init.error);
  });

  // =========================================================================
  // CENÁRIO A — CRM -> Paciente -> Agenda
  // =========================================================================
  it('Cenário A: CRM lead -> oportunidade -> vínculo com paciente -> agendamento de avaliação -> preserva origem e bloqueia duplicidade', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const channel = store.crmAcquisitionChannels![0];
    const stage = store.crmPipelineStages![0];
    const professional = store.professionals[0];

    // 1. Criar lead sintético
    const leadRes = await crmService.saveLead(
      {
        name: 'Lead Fluxo A Demo',
        phone: '(82) 99876-5432',
        email: 'lead.fluxo.a@example.com',
        firstContactDate: '2026-06-10',
        acquisitionChannelId: channel.id,
        initialContactChannel: 'whatsapp',
        interestService: 'Avaliação odontológica integrada',
        commercialOwnerName: DEMO_ACTOR.name,
        commercialOwnerProfessionalId: professional.id,
        contactPreference: 'whatsapp',
        status: 'novo',
        interestProfessionalId: professional.id,
      },
      DEMO_ACTOR
    );
    assert.equal(leadRes.ok, true, leadRes.error);
    const lead = leadRes.data!;

    // 2. Bloquear duplicidade não confirmada
    const dupLeadRes = await crmService.saveLead(
      {
        name: 'Lead Fluxo A Demo',
        phone: '(82) 99876-5432',
        email: 'lead.fluxo.a@example.com',
        firstContactDate: '2026-06-11',
        acquisitionChannelId: channel.id,
        initialContactChannel: 'whatsapp',
        interestService: 'Duplicado',
        commercialOwnerName: DEMO_ACTOR.name,
        contactPreference: 'whatsapp',
        status: 'novo',
      },
      DEMO_ACTOR
    );
    assert.equal(dupLeadRes.ok, false);
    assert.ok((dupLeadRes.duplicateWarning?.length ?? 0) > 0);

    // 3. Criar oportunidade vinculada ao lead
    const oppRes = await crmService.saveOpportunity(
      {
        leadId: lead.id,
        serviceInterest: 'Avaliação Fluxo A',
        stageId: stage.id,
        professionalId: professional.id,
        commercialOwnerName: DEMO_ACTOR.name,
        commercialOwnerProfessionalId: professional.id,
        estimatedValueCents: 150000,
        nextAction: 'Agendar avaliação',
        nextActionDate: '2026-06-15',
      },
      DEMO_ACTOR
    );
    assert.equal(oppRes.ok, true, oppRes.error);
    const opp = oppRes.data!;

    // 4. Criar paciente e vincular lead ao paciente preservando origem
    const patRes = await patientService.createPatient({
      fullName: 'Paciente Fluxo A Demo',
      birthDate: '1992-04-12',
      sex: 'feminino',
      phone: '(82) 99876-5432',
      email: 'paciente.fluxo.a@example.com',
      status: 'active',
      origin: channel.name,
    });
    assert.equal(patRes.ok, true, patRes.error);
    const patient = patRes.data!;

    const linkPatRes = await crmService.linkLeadToPatient(
      { leadId: lead.id, patientId: patient.id, isExistingPatientBeforeLead: false },
      DEMO_ACTOR
    );
    assert.equal(linkPatRes.ok, true, linkPatRes.error);
    assert.equal(linkPatRes.data!.linkedPatientId, patient.id);
    assert.equal(linkPatRes.data!.acquisitionChannelId, channel.id);

    // 5. Agendar avaliação e vincular à oportunidade
    const apptRes = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: professional.id,
      date: '2026-06-18',
      startTime: '10:00',
      endTime: '10:45',
      type: 'avaliacao',
      status: 'agendado',
      notes: 'Avaliação oriunda do CRM Fluxo A',
    });
    assert.equal(apptRes.ok, true, apptRes.error);

    const linkApptRes = await crmService.linkAppointmentToOpportunity(
      { opportunityId: opp.id, appointmentId: apptRes.data!.id },
      DEMO_ACTOR
    );
    assert.equal(linkApptRes.ok, true, linkApptRes.error);
    assert.equal(linkApptRes.data!.linkedAppointmentId, apptRes.data!.id);
    assert.equal(linkApptRes.data!.patientId, patient.id);

    const finalStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(validateStoreReferentialIntegrity(finalStore).valid, true);
  });

  // =========================================================================
  // CENÁRIO B — Plano -> Orçamento -> Aceite -> Proteção -> Financeiro
  // =========================================================================
  it('Cenário B: plano -> orçamento -> aceite bloqueia sobrescrita -> conversão em contas a receber -> recebimento parcial -> bloqueia conversão duplicada', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const procedure = store.procedures[0];
    const account = store.financialAccounts![0];
    const category = store.financialCategories!.find((c) => c.kind === 'income')!;
    const paymentMethod =
      store.paymentMethods!.find((pm) => pm.kind === 'pix') ?? store.paymentMethods![0];

    // 1. Criar plano de tratamento
    const planRes = await treatmentService.createTreatmentPlan({
      patientId: patient.id,
      responsibleProfessionalId: professional.id,
      title: 'Plano Integrado Fluxo B',
      objective: 'Reabilitação demonstrativa',
      specialty: 'Odontologia',
      status: 'proposto',
      stages: [
        {
          procedureId: procedure.id,
          procedureNameSnapshot: procedure.name,
          title: procedure.name,
          status: 'planejada',
        },
      ],
    });
    assert.equal(planRes.ok, true, planRes.error);
    const plan = planRes.data!;

    // 2. Criar orçamento vinculado ao plano
    const budgetRes = await clinicService.createBudget({
      patientId: patient.id,
      professionalId: professional.id,
      treatmentPlanId: plan.id,
      title: 'Orçamento Fluxo B',
      status: 'apresentado',
      issueDate: '2026-06-10',
      validUntil: '2026-06-30',
      globalDiscountCents: 0,
      items: [
        {
          procedureId: procedure.id,
          nameSnapshot: procedure.name,
          quantity: 1,
          unitPriceCents: 100_000, // R$ 1.000,00
          discountCents: 0,
        },
      ],
    });
    assert.equal(budgetRes.ok, true, budgetRes.error);
    const budget = budgetRes.data!;

    // 3. Aceitar orçamento e verificar bloqueio de sobrescrita (correção 014-A.2)
    const acceptRes = await clinicService.updateBudgetStatus(budget.id, 'aceito');
    assert.equal(acceptRes.ok, true, acceptRes.error);

    const overwriteAcceptedRes = await clinicService.updateBudget(budget.id, {
      patientId: patient.id,
      professionalId: professional.id,
      treatmentPlanId: plan.id,
      title: 'Tentativa de sobrescrita de orçamento aceito',
      status: 'aceito',
      issueDate: '2026-06-10',
      validUntil: '2026-06-30',
      globalDiscountCents: 0,
      items: [
        {
          procedureId: procedure.id,
          nameSnapshot: procedure.name,
          quantity: 1,
          unitPriceCents: 50_000,
          discountCents: 0,
        },
      ],
    });
    assert.equal(overwriteAcceptedRes.ok, false);

    // 4. Converter orçamento em contas a receber com vencimento futuro
    const todayIso = getTodayIsoDate();
    const futureDueDate = addDaysToIsoDate(todayIso, 20);
    const convertRes = await clinicService.convertBudgetToReceivables(budget.id, {
      categoryId: category.id,
      issueDate: todayIso,
      competenceDate: todayIso,
      firstDueDate: futureDueDate,
      installmentCount: 1,
    });
    assert.equal(convertRes.ok, true, convertRes.error);
    const title = convertRes.data!.receivableTitle;
    assert.equal(title.netAmountCents, 100_000);

    // 5. Bloquear conversão financeira duplicada
    const dupConvertRes = await clinicService.convertBudgetToReceivables(budget.id, {
      categoryId: category.id,
      issueDate: todayIso,
      competenceDate: todayIso,
      firstDueDate: futureDueDate,
      installmentCount: 1,
    });
    assert.equal(dupConvertRes.ok, false);

    // 6. Registrar recebimento parcial de R$ 400,00 e verificar saldo pendente de R$ 600,00
    const receiptRes = await clinicService.registerReceivableReceipt({
      receivableTitleId: title.id,
      installmentId: title.installments[0].id,
      receivedAt: todayIso,
      amountCents: 40_000,
      paymentMethodId: paymentMethod.id,
      financialAccountId: account.id,
    });
    assert.equal(receiptRes.ok, true, receiptRes.error);
    assert.equal(receiptRes.data!.title.status, 'parcial');
    const totalReceived = receiptRes.data!.title.installments.reduce(
      (sum, inst) => sum + inst.paidAmountCents,
      0
    );
    assert.equal(totalReceived, 40_000);
    assert.equal(receiptRes.data!.title.netAmountCents - totalReceived, 60_000);
  });

  // =========================================================================
  // CENÁRIO C — Cirurgia -> Reserva -> Consumo -> Estoque
  // =========================================================================
  it('Cenário C: caso cirúrgico -> material planejado -> reserva -> material utilizado -> consumo com confirmação -> verifica saldo e bloqueia baixa duplicada', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const location = store.inventoryLocations![0];
    const product = store.inventoryProducts!.find((p) => p.active && !p.controlSerial)!;

    // Garantir saldo próprio conhecido mediante entrada inicial
    const entryRes = await inventoryService.recordStockEntry(
      {
        productId: product.id,
        locationId: location.id,
        ownership: 'clinica',
        movementType: 'entrada_inicial',
        inputQty: 10,
        inputUnit: product.consumptionUnit,
        unitConsumptionCostCents: 12_000,
        movementDate: '2026-06-01',
        justification: 'Entrada para teste integrado Fluxo C',
        newLot: {
          lotNumber: 'LOTE-INT-C',
          expirationDate: '2028-12-31',
        },
      },
      DEMO_ACTOR
    );
    assert.equal(entryRes.ok, true, entryRes.error);
    const createdLotId = entryRes.data!.lot?.id;

    const storeBefore = (await clinicStoreRepository.getStore()).data!;
    const balanceBefore = deriveAvailabilitySummary({
      movements: storeBefore.inventoryMovements ?? [],
      reservations: storeBefore.inventoryReservations ?? [],
      purchaseOrders: storeBefore.purchaseOrders ?? [],
      organizationId: storeBefore.selectedOrganizationId,
      productId: product.id,
      lotId: createdLotId,
      locationId: location.id,
      ownership: 'clinica',
    });

    // 1. Criar caso cirúrgico vinculado ao paciente
    const caseRes = await surgeryService.createSurgicalCase({
      patientId: patient.id,
      responsibleProfessionalId: professional.id,
      specialty: 'Cirurgia Bucomaxilofacial',
      primaryProcedureNameSnapshot: 'Instalação de implante (Fluxo C)',
      locationType: 'consultorio_odontologico',
      locationName: 'Sala Cirúrgica Demo',
      plannedDate: '2026-06-22',
      plannedStartTime: '14:00',
      plannedDurationMinutes: 90,
      description: 'Caso cirúrgico integrado para teste de rastreabilidade e baixa de estoque.',
    });
    assert.equal(caseRes.ok, true, caseRes.error);
    const surgicalCase = caseRes.data!;

    // 2. Registrar material planejado na cirurgia e reservar produto no estoque
    const plannedMatRes = await surgeryService.saveSurgicalMaterial({
      surgicalCaseId: surgicalCase.id,
      category: 'implante_dentario',
      usageStage: 'planejado',
      productName: product.name,
      unit: product.consumptionUnit,
      quantity: 2,
      unitCostCents: 12_000,
    });
    assert.equal(plannedMatRes.ok, true, plannedMatRes.error);

    const resvRes = await inventoryService.createReservation(
      {
        productId: product.id,
        lotId: createdLotId,
        locationId: location.id,
        ownership: 'clinica',
        quantity: 2,
        surgicalCaseId: surgicalCase.id,
        patientId: patient.id,
        notes: 'Reserva para Fluxo C',
      },
      DEMO_ACTOR
    );
    assert.equal(resvRes.ok, true, resvRes.error);
    const reservation = resvRes.data!;

    // 3. Registrar material utilizado com rastreabilidade
    const usedMatRes = await surgeryService.saveSurgicalMaterial({
      surgicalCaseId: surgicalCase.id,
      category: 'implante_dentario',
      usageStage: 'utilizado',
      productName: product.name,
      unit: product.consumptionUnit,
      quantity: 2,
      unitCostCents: 12_000,
      lotNumber: 'LOTE-INT-C',
      usageDate: '2026-06-22',
    });
    assert.equal(usedMatRes.ok, true, usedMatRes.error);
    const usedMat = usedMatRes.data!;

    // 4. Confirmar consumo explícito consumindo a reserva
    const consumeRes = await inventoryService.recordClinicalConsumption(
      {
        productId: product.id,
        lotId: createdLotId,
        locationId: location.id,
        ownership: 'clinica',
        quantity: 2,
        movementDate: '2026-06-22',
        originType: 'cirurgia',
        patientId: patient.id,
        surgicalCaseId: surgicalCase.id,
        surgicalMaterialItemId: usedMat.id,
        consumingReservationId: reservation.id,
        explicitConfirmation: true,
        justification: 'Consumo confirmado em cirurgia Fluxo C',
      },
      DEMO_ACTOR
    );
    assert.equal(consumeRes.ok, true, consumeRes.error);
    assert.equal(consumeRes.data!.mode, 'deducted');
    assert.equal(consumeRes.data!.movement?.patientId, patient.id);
    assert.equal(consumeRes.data!.movement?.surgicalCaseId, surgicalCase.id);

    // 5. Bloquear baixa duplicada para o mesmo surgicalMaterialItemId
    const dupConsumeRes = await inventoryService.recordClinicalConsumption(
      {
        productId: product.id,
        lotId: createdLotId,
        locationId: location.id,
        ownership: 'clinica',
        quantity: 2,
        movementDate: '2026-06-22',
        originType: 'cirurgia',
        patientId: patient.id,
        surgicalCaseId: surgicalCase.id,
        surgicalMaterialItemId: usedMat.id,
        explicitConfirmation: true,
        justification: 'Tentativa de baixa duplicada',
      },
      DEMO_ACTOR
    );
    assert.equal(dupConsumeRes.ok, false);

    // 6. Verificar saldo final (diminuiu exatamente 2 unidades)
    const storeAfter = (await clinicStoreRepository.getStore()).data!;
    const balanceAfter = deriveAvailabilitySummary({
      movements: storeAfter.inventoryMovements ?? [],
      reservations: storeAfter.inventoryReservations ?? [],
      purchaseOrders: storeAfter.purchaseOrders ?? [],
      organizationId: storeAfter.selectedOrganizationId,
      productId: product.id,
      lotId: createdLotId,
      locationId: location.id,
      ownership: 'clinica',
    });
    assert.equal(balanceAfter.physicalQty, balanceBefore.physicalQty - 2);
    assert.equal(balanceAfter.reservedQty, 0);
  });

  // =========================================================================
  // CENÁRIO D — Precificação -> Orçamento -> Preservação Histórica
  // =========================================================================
  it('Cenário D: ficha técnica -> calcula preço -> vincula preço aprovado ao orçamento -> altera custo futuro de insumo -> orçamento histórico preservado', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const profile = store.careStructureProfiles![0];
    const sheet = store.procedureTechnicalSheets![0];
    const material = store.pricingMaterials![0];
    const procedure =
      store.procedures.find((p) => p.id === sheet.procedureId) ?? store.procedures[0];
    const patient = store.patients[0];
    const professional = store.professionals[0];

    const deductionRules = [
      {
        id: 'ded-tax-d',
        label: 'Impostos estimados',
        kind: 'tributo' as const,
        rateBp: 600,
        base: 'gross_revenue' as const,
        active: true,
      },
    ];

    // 1. Calcular preço determinístico pela ficha técnica
    const directVariableCostCents = sheet.items.reduce(
      (acc, item) => acc + item.computedCostCents,
      0
    );
    const calc = calculateProcedurePricing({
      hourlyFixedCostCents: 20_000, // R$ 200,00/h
      durationMinutes: sheet.estimatedDurationMinutes || 60,
      directVariableCostCents,
      directStructureRentalCents: sheet.directStructureRentalCents,
      additionalProfessionalRemunerationCents: sheet.additionalProfessionalRemunerationCents,
      deductionRules,
      targetMarginBp: 2500, // 25%
    });
    assert.equal(calc.ok, true, calc.error);
    assert.ok(calc.memory);
    const approvedPriceCents = calc.memory.targetPriceCents;
    assert.ok(approvedPriceCents > 0);

    // 2. Salvar snapshot aprovado de precificação
    const snapRes = await pricingService.savePricingSnapshot({
      procedureId: procedure.id,
      profileId: profile.id,
      technicalSheetId: sheet.id,
      status: 'aprovada',
      approvedPriceCents,
      occupancyScenario: 'esperado',
      occupancyBpSnapshot: 7000,
      deductionsSnapshot: deductionRules,
      memory: calc.memory,
    });
    assert.equal(snapRes.ok, true, snapRes.error);

    // 3. Criar orçamento utilizando o preço aprovado da precificação
    const budgetRes = await clinicService.createBudget({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Orçamento baseado em Precificação Fluxo D',
      status: 'apresentado',
      issueDate: '2026-06-10',
      validUntil: '2026-06-25',
      globalDiscountCents: 0,
      items: [
        {
          procedureId: procedure.id,
          nameSnapshot: procedure.name,
          quantity: 1,
          unitPriceCents: approvedPriceCents,
          discountCents: 0,
        },
      ],
    });
    assert.equal(budgetRes.ok, true, budgetRes.error);
    const budgetId = budgetRes.data!.id;
    const originalBudgetTotal = budgetRes.data!.netTotalCents;

    // 4. Alterar custo futuro do insumo na precificação (dobrar preço de compra)
    const updateMatRes = await pricingService.updateMaterial(material.id, {
      name: material.name,
      category: material.category,
      purchaseUnit: material.purchaseUnit,
      purchaseQuantity: material.purchaseQuantity,
      purchaseTotalCents: material.purchaseTotalCents * 2,
      usageUnit: material.usageUnit,
      conversionFactor: material.conversionFactor,
      defaultLossBp: material.defaultLossBp,
      active: true,
    });
    assert.equal(updateMatRes.ok, true, updateMatRes.error);

    // 5. Verificar que o orçamento histórico e o snapshot permanecem intactos
    const storeAfter = (await clinicStoreRepository.getStore()).data!;
    const persistedBudget = storeAfter.budgets!.find((b) => b.id === budgetId)!;
    const persistedSnap = storeAfter.pricingSnapshots!.find((s) => s.id === snapRes.data!.id)!;
    assert.equal(persistedBudget.netTotalCents, originalBudgetTotal);
    assert.equal(persistedBudget.items[0].unitPriceCents, approvedPriceCents);
    assert.equal(persistedSnap.approvedPriceCents, approvedPriceCents);
  });

  // =========================================================================
  // CENÁRIO E — Financeiro -> Dashboard Executivo e Consistência Cross-Module
  // =========================================================================
  it('Cenário E: título a receber + recebimento parcial + título a pagar + pagamento + transferência interna -> KPIs executivos e auditoria cross-module consistentes', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const accounts = store.financialAccounts!.filter((a) => a.active);
    assert.ok(accounts.length >= 2, 'Seed precisa de pelo menos 2 contas financeiras ativas');
    const [accA, accB] = accounts;
    const revenueCat = store.financialCategories!.find((c) => c.kind === 'income')!;
    const expenseCat = store.financialCategories!.find((c) => c.kind === 'expense')!;
    const pixMethod =
      store.paymentMethods!.find((pm) => pm.kind === 'pix') ?? store.paymentMethods![0];

    const opDate = getTodayIsoDate();
    const periodStart = addDaysToIsoDate(opDate, -10);
    const periodEnd = addDaysToIsoDate(opDate, 10);

    // 1. Criar conta a receber e registrar recebimento parcial
    const recRes = await clinicService.createReceivableTitle({
      patientId: patient.id,
      professionalId: professional.id,
      description: 'Honorário Fluxo E',
      origin: 'manual',
      categoryId: revenueCat.id,
      issueDate: opDate,
      competenceDate: opDate,
      firstDueDate: opDate,
      grossAmountCents: 200_000,
      discountCents: 0,
      additionCents: 0,
      installmentCount: 1,
    });
    assert.equal(recRes.ok, true, recRes.error);

    const receiptRes = await clinicService.registerReceivableReceipt({
      receivableTitleId: recRes.data!.id,
      installmentId: recRes.data!.installments[0].id,
      receivedAt: opDate,
      amountCents: 120_000,
      paymentMethodId: pixMethod.id,
      financialAccountId: accA.id,
    });
    assert.equal(receiptRes.ok, true, receiptRes.error);

    // 2. Criar conta a pagar e efetuar pagamento
    const payRes = await clinicService.createPayableTitle({
      description: 'Despesa Operacional Fluxo E',
      categoryId: expenseCat.id,
      expenseBehavior: 'variable',
      issueDate: opDate,
      competenceDate: opDate,
      dueDate: opDate,
      amountCents: 50_000,
    });
    assert.equal(payRes.ok, true, payRes.error);

    const paymentRes = await clinicService.registerPayablePayment({
      payableTitleId: payRes.data!.id,
      paidAt: opDate,
      principalPaidCents: 50_000,
      interestCents: 0,
      fineCents: 0,
      discountCents: 0,
      paymentMethodId: pixMethod.id,
      financialAccountId: accA.id,
    });
    assert.equal(paymentRes.ok, true, paymentRes.error);

    // 3. Registrar transferência interna entre contas (não pode inflar receita nem despesa)
    const transferRes = await clinicService.createAccountTransfer({
      sourceAccountId: accA.id,
      destinationAccountId: accB.id,
      amountCents: 30_000,
      transferDate: opDate,
      description: 'Transferência interna Fluxo E',
    });
    assert.equal(transferRes.ok, true, transferRes.error);

    // 4. Carregar snapshot e conferir consistência no catálogo de KPIs e auditoria cross-module
    const snapRes = await clinicService.loadSnapshot();
    assert.equal(snapRes.ok, true);
    const snapshot = snapRes.data!;

    const filters = { periodStart, periodEnd };
    const kpiSnapshot = computeExecutiveKpiSnapshot(snapshot, filters, opDate);
    const receivedKpi = kpiSnapshot.kpiById['fin_effective_receipts'];
    assert.ok(receivedKpi && typeof receivedKpi.value === 'number' && receivedKpi.value >= 120_000);

    const diag = runManagerialDiagnostics(snapshot, filters, opDate, kpiSnapshot);
    assert.equal(
      diag.allChecksConsistent,
      true,
      `Inconsistências detectadas: ${JSON.stringify(diag.consistencyChecks.filter((c) => !c.consistent))}`
    );
  });

  // =========================================================================
  // CENÁRIO F — Prontuário: Finalização Imutável e Retificação Vinculada
  // =========================================================================
  it('Cenário F: evolução clínica finalizada não pode ser sobrescrita e aceita retificação vinculada preservando conteúdo original', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];

    // 1. Criar e finalizar evolução
    const createRes = await clinicService.saveClinicalNote({
      finalize: true,
      input: {
        patientId: patient.id,
        professionalId: professional.id,
        dateTime: '2026-06-15T09:30',
        reason: 'Consulta de avaliação Fluxo F',
        evolutionDescription: 'Texto clínico original imutável do Fluxo F.',
        conduct: 'Conduta original registrada.',
        guidance: 'Orientações originais.',
        complementaryNotes: '',
      },
    });
    assert.equal(createRes.ok, true, createRes.error);
    const finalizedNote = createRes.data!;
    assert.equal(finalizedNote.status, 'finalized');

    // 2. Tentar sobrescrever evolução finalizada -> deve ser bloqueado
    const overwriteRes = await clinicService.saveClinicalNote({
      noteId: finalizedNote.id,
      finalize: true,
      input: {
        patientId: patient.id,
        professionalId: professional.id,
        dateTime: '2026-06-15T09:30',
        reason: 'Tentativa de sobrescrita',
        evolutionDescription: 'Texto adulterado',
        conduct: 'Adulterado',
        guidance: '',
        complementaryNotes: '',
      },
    });
    assert.equal(overwriteRes.ok, false);

    // 3. Registrar retificação vinculada ao registro original
    const amendRes = await clinicService.saveClinicalNote({
      parentNoteId: finalizedNote.id,
      finalize: true,
      input: {
        patientId: patient.id,
        professionalId: professional.id,
        dateTime: '2026-06-15T10:00',
        reason: 'Retificação complementar',
        evolutionDescription: 'Adendo formal preservando o texto original.',
        conduct: 'Conduta atualizada por retificação.',
        guidance: '',
        complementaryNotes: '',
      },
    });
    assert.equal(amendRes.ok, true, amendRes.error);
    assert.equal(amendRes.data!.parentNoteId, finalizedNote.id);

    // 4. Confirmar que o registro original permanece exatamente intacto
    const storeAfter = (await clinicStoreRepository.getStore()).data!;
    const originalPersisted = storeAfter.clinicalNotes.find((n) => n.id === finalizedNote.id)!;
    assert.equal(
      originalPersisted.evolutionDescription,
      'Texto clínico original imutável do Fluxo F.'
    );
  });

  // =========================================================================
  // CENÁRIO G — Agenda: Conflito, Encaixe, Bloqueio Restritivo e Reagendamento
  // =========================================================================
  it('Cenário G: conflito rejeitado -> encaixe autorizado -> bloqueio restritivo respeitado -> reagendamento preserva ID e duração', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const [pat1, pat2] = store.patients;
    const professional = store.professionals[0];
    const testDate = '2026-07-07'; // Terça-feira sintética limpa

    // 1. Criar agendamento base (09:00 - 09:45)
    const baseRes = await clinicService.createAppointment({
      patientId: pat1.id,
      professionalId: professional.id,
      date: testDate,
      startTime: '09:00',
      endTime: '09:45',
      type: 'consulta',
      status: 'agendado',
      notes: 'Base Fluxo G',
    });
    assert.equal(baseRes.ok, true, baseRes.error);

    // 2. Conflito no mesmo horário sem autorização de encaixe -> rejeitado
    const conflictRes = await clinicService.createAppointment({
      patientId: pat2.id,
      professionalId: professional.id,
      date: testDate,
      startTime: '09:15',
      endTime: '09:45',
      type: 'retorno',
      status: 'agendado',
      notes: 'Conflito não autorizado',
    });
    assert.equal(conflictRes.ok, false);

    // 3. Mesmo horário com autorização explícita de encaixe -> permitido
    const overbookRes = await clinicService.createAppointment({
      patientId: pat2.id,
      professionalId: professional.id,
      date: testDate,
      startTime: '09:15',
      endTime: '09:45',
      type: 'retorno',
      status: 'agendado',
      notes: 'Encaixe autorizado Fluxo G',
      overbookingConfirmation: {
        confirmed: true,
        acknowledgedConflictIds: [baseRes.data!.id],
        reason: 'urgencia_emergencia',
        justification: 'Urgência clínica demonstrativa',
        authorizedByUserId: 'user-demo-01',
        authorizedByName: DEMO_ACTOR.name,
      },
    });
    assert.equal(overbookRes.ok, true, overbookRes.error);
    assert.equal(overbookRes.data!.overbooking?.isOverbooking, true);

    // 4. Criar bloqueio restritivo (14:00 - 15:00) e validar rejeição de agendamento nesse bloco
    const blockRes = await clinicService.createScheduleBlock({
      professionalId: professional.id,
      title: 'Reunião clínica bloqueada',
      type: 'reuniao',
      modality: 'restritivo',
      startDate: testDate,
      endDate: testDate,
      allDay: false,
      startTime: '14:00',
      endTime: '15:00',
      recurrence: 'none',
    });
    assert.equal(blockRes.ok, true, blockRes.error);

    const blockedApptRes = await clinicService.createAppointment({
      patientId: pat1.id,
      professionalId: professional.id,
      date: testDate,
      startTime: '14:15',
      endTime: '14:45',
      type: 'consulta',
      status: 'agendado',
      notes: 'Em horário bloqueado restritivamente',
    });
    assert.equal(blockedApptRes.ok, false);

    // 5. Reagendar o agendamento base para 11:00 - 11:45 preservando ID e duração (45 min)
    const rescheduleRes = await clinicService.rescheduleAppointmentViaDragDrop({
      appointmentId: baseRes.data!.id,
      newDate: testDate,
      newStartTime: '11:00',
      newEndTime: '11:45',
      newProfessionalId: professional.id,
      reason: 'solicitacao_paciente',
      changedByUserId: 'user-demo-01',
      changedByProfessionalId: professional.id,
      changedByName: DEMO_ACTOR.name,
    });
    assert.equal(rescheduleRes.ok, true, rescheduleRes.error);
    assert.equal(rescheduleRes.data!.id, baseRes.data!.id);
    assert.equal(rescheduleRes.data!.startTime, '11:00');
    assert.equal(rescheduleRes.data!.endTime, '11:45');
  });

  // =========================================================================
  // CENÁRIO H — Backup JSON: Exportar, Validar, Importar e Proteger em Falha
  // =========================================================================
  it('Cenário H: exporta backup -> valida -> importa em armazenamento limpo preservando contagens -> rejeita inválido preservando base anterior', async () => {
    // 1. Criar um paciente novo para distinguir a base exportada
    const createdPat = await patientService.createPatient({
      fullName: 'Paciente Sentinela Backup H',
      birthDate: '1988-09-20',
      sex: 'masculino',
      phone: '(82) 99123-0099',
      email: 'sentinela.h@example.com',
      status: 'active',
    });
    assert.equal(createdPat.ok, true, createdPat.error);

    const exportRes = await backupService.exportDemoBackup();
    assert.equal(exportRes.ok, true, exportRes.error);
    const { jsonString, summary } = exportRes.data!;

    // 2. Validar payload exportado
    const validRes = backupService.validateDemoBackupPayload(jsonString);
    assert.equal(validRes.ok, true, validRes.error);
    assert.equal(validRes.data!.summary.patientsCount, summary.patientsCount);

    // 3. Limpar armazenamento (simular ambiente zerado) e importar
    mockStorage.clear();
    const importRes = await clinicService.importDemoBackup(jsonString);
    assert.equal(importRes.ok, true, importRes.error);
    assert.equal(importRes.data!.snapshot.patients.length, summary.patientsCount);
    assert.ok(
      importRes.data!.snapshot.patients.some((p) => p.fullName === 'Paciente Sentinela Backup H')
    );

    // 4. Tentar importar JSON inválido/corrompido -> deve rejeitar e preservar intacta a base anterior
    const beforeInvalidRaw = mockStorage.getItem(APP_STORAGE_KEY);
    const invalidImportRes = await clinicService.importDemoBackup('{"invalid": true}');
    assert.equal(invalidImportRes.ok, false);
    assert.equal(mockStorage.getItem(APP_STORAGE_KEY), beforeInvalidRaw);
  });
});
