import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  buildPatientFacingQuotationView,
  computePartialAcceptanceTotals,
  containsForbiddenInternalCostLeak,
  deterministicProportionalCents,
} from '@/src/domain/budgetRules';
import { createDemoSeedData } from '@/src/data/seedData';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import { clinicService } from '@/src/services/clinicService';
import { documentCenterService } from '@/src/services/documentCenterService';
import { treatmentService } from '@/src/services/treatmentService';
import type { PricingCalculationSnapshot } from '@/src/types/models';

function createMemoryLocalStorage(): Storage {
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

describe('I007 — Orçamentos, Negociação, Aceite Parcial e Contratos (v0.12.17)', () => {
  beforeEach(async () => {
    const memStorage = createMemoryLocalStorage();
    (globalThis as unknown as { localStorage: Storage }).localStorage = memStorage;
    (globalThis as unknown as { window: { localStorage: Storage } }).window = {
      localStorage: memStorage,
    };
    setPersistenceModeOverrideForTests('demo_local');
    await clinicStoreRepository.saveStore(createDemoSeedData());
  });

  it('gera orçamento a partir de alternativa, fase ou procedimentos do plano reutilizando precificação e preservando snapshot histórico', async () => {
    const storeRes = await clinicStoreRepository.getStore();
    assert.ok(storeRes.ok && storeRes.data);
    const store = storeRes.data;
    const patient = store.patients[0];
    const prof = store.professionals[0];
    const procA = store.procedures[0];
    const procB = store.procedures[1] ?? store.procedures[0];
    assert.ok(patient && prof && procA && procB);

    // Seed an approved pricing snapshot for procA with explicit internal cost & profit margin
    const approvedSnap: PricingCalculationSnapshot = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      procedureId: procA.id,
      procedureCodeSnapshot: procA.code ?? 'PROC-001',
      procedureNameSnapshot: procA.name,
      profileId: store.careStructureProfiles?.[0]?.id ?? generateUuid(),
      profileNameSnapshot: 'Perfil Teste I007',
      technicalSheetId: store.procedureTechnicalSheets?.[0]?.id ?? generateUuid(),
      technicalSheetVersionSnapshot: 1,
      status: 'aprovada',
      approvedPriceCents: 125000, // R$ 1.250,00
      approvedAt: '2026-04-01T10:00:00.000Z',
      occupancyScenario: 'esperado',
      occupancyBpSnapshot: 7000,
      deductionsSnapshot: [],
      memory: {
        hourlyFixedCostCents: 6000,
        durationMinutes: 60,
        allocatedFixedCostCents: 6000,
        directVariableCostCents: 24000,
        directStructureRentalCents: 5000,
        additionalRemunerationCents: 0,
        totalEstimatedCostCents: 35000, // R$ 350,00 internal cost — MUST NEVER leak to patient
        thirdPartyPatientCostCents: 0,
        effectiveDeductionRateBp: 2850,
        targetMarginBp: 3500,
        coveragePriceCents: 48951,
        targetPriceCents: 125000,
        deductionsAtTargetCents: [],
        totalDeductionsAtTargetCents: 35625,
        contributionMarginAtTargetCents: 54375,
        contributionMarginOnGrossBp: 4350,
        operatingResultAtTargetCents: 54375,
        operatingMarginOnGrossBp: 4350, // 43.50% margin — MUST NEVER leak
        markupMultiplier: 3.57,
        costMarkupPercentBp: 25714,
        warnings: [],
        assumptions: [],
      },
      createdAt: '2026-04-01T10:00:00.000Z',
      updatedAt: '2026-04-01T10:00:00.000Z',
    };

    await clinicStoreRepository.saveStore({
      ...store,
      pricingSnapshots: [approvedSnap, ...(store.pricingSnapshots ?? [])],
    });

    const altConserv = generateUuid();
    const altRehab = generateUuid();
    const planRes = await treatmentService.createTreatmentPlan({
      patientId: patient.id,
      responsibleProfessionalId: prof.id,
      title: 'Plano Multi-Alternativa I007',
      specialty: 'Odontologia',
      objective: 'Testar orçamentação por alternativa e fase com snapshot de preço.',
      status: 'proposto',
      alternatives: [
        {
          id: altConserv,
          label: 'Alternativa Conservadora',
          status: 'selecionada',
          isRecommendedByClinician: true,
        },
        {
          id: altRehab,
          label: 'Alternativa Reabilitação Extensa',
          status: 'ativa',
        },
      ],
      selectedAlternativeId: altConserv,
      stages: [
        {
          id: generateUuid(),
          title: 'Etapa Fase 1 Conservadora',
          procedureId: procA.id,
          procedureNameSnapshot: procA.name,
          status: 'planejada',
          order: 1,
          alternativeId: altConserv,
          phaseName: 'Fase 1 — Adequação',
          phaseOrder: 1,
          teeth: ['11'],
          anatomicalRegion: 'Sextante anterior superior',
        },
        {
          id: generateUuid(),
          title: 'Etapa Fase 2 Conservadora',
          procedureId: procB.id,
          procedureNameSnapshot: procB.name,
          status: 'planejada',
          order: 2,
          alternativeId: altConserv,
          phaseName: 'Fase 2 — Reabilitação',
          phaseOrder: 2,
          teeth: ['21'],
          anatomicalRegion: 'Sextante anterior superior',
        },
        {
          id: generateUuid(),
          title: 'Etapa Exclusiva Reabilitação Extensa',
          procedureId: procB.id,
          procedureNameSnapshot: procB.name,
          status: 'planejada',
          order: 3,
          alternativeId: altRehab,
          phaseName: 'Fase Cirúrgica',
          phaseOrder: 1,
        },
      ],
    });
    assert.equal(planRes.ok, true);
    const plan = planRes.data!;

    // 1. Generate quotation for Alternativa Conservadora (2 items)
    const budgetRes = await clinicService.createBudgetFromTreatmentPlan({
      treatmentPlanId: plan.id,
      alternativeId: altConserv,
      issueDate: '2026-04-02',
      validityDays: 20,
      fallbackUnitPriceCents: 45000,
    });
    assert.equal(budgetRes.ok, true);
    const budget = budgetRes.data!;
    assert.equal(budget.items.length, 2);
    assert.equal(budget.validUntil, '2026-04-22'); // 2026-04-02 + 20 days
    assert.equal(budget.versionNumber, 1);

    // First item must freeze the approved pricing snapshot (125000 cents)
    const itemA = budget.items.find((i) => i.procedureId === procA.id);
    assert.ok(itemA);
    assert.equal(itemA.unitPriceCents, 125000);
    assert.equal(itemA.pricingSnapshotId, approvedSnap.id);
    assert.equal(itemA.pricingUnitSnapshotCents, 125000);
    assert.equal(itemA.internalCostSnapshotCents, 35000);
    assert.equal(itemA.internalMarginBpSnapshot, 4350);

    // Now mutate the pricing snapshot and catalog price to prove historical quotation snapshot stays frozen
    const afterStore = (await clinicStoreRepository.getStore()).data!;
    await clinicStoreRepository.saveStore({
      ...afterStore,
      pricingSnapshots: (afterStore.pricingSnapshots ?? []).map((s) =>
        s.id === approvedSnap.id ? { ...s, approvedPriceCents: 299900 } : s
      ),
    });

    const reloadedStore = (await clinicStoreRepository.getStore()).data!;
    const persistedBudget = (reloadedStore.budgets ?? []).find((b) => b.id === budget.id);
    assert.ok(persistedBudget);
    assert.equal(persistedBudget.items[0].unitPriceCents, 125000);
    assert.equal(persistedBudget.items[0].pricingUnitSnapshotCents, 125000);

    // 2. Generate quotation filtered strictly by phase ("Fase 1 — Adequação")
    const phaseBudgetRes = await clinicService.createBudgetFromTreatmentPlan({
      treatmentPlanId: plan.id,
      alternativeId: altConserv,
      selectedPhaseNames: ['Fase 1 — Adequação'],
      issueDate: '2026-04-02',
      validityDays: 10,
      fallbackUnitPriceCents: 45000,
    });
    assert.equal(phaseBudgetRes.ok, true);
    assert.equal(phaseBudgetRes.data!.items.length, 1);
    assert.equal(phaseBudgetRes.data!.items[0].phaseName, 'Fase 1 — Adequação');
  });

  it('suporta versionamento, negociação, aceite parcial por item e por fase com aritmética determinística em centavos e bloqueio de duplicidades', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const prof = store.professionals[0];
    const incomeCat = (store.financialCategories ?? []).find((c) => c.kind === 'income');
    assert.ok(patient && prof && incomeCat);

    // Create v1 budget with 3 items across 2 phases + global discount of R$ 100,00 (10000 cents)
    const v1Res = await clinicService.createBudget({
      patientId: patient.id,
      professionalId: prof.id,
      title: 'Proposta Reabilitação Completa',
      status: 'apresentado',
      issueDate: '2026-04-01',
      validityDays: 15,
      globalDiscountCents: 10000,
      suggestedInstallmentCount: 3,
      items: [
        {
          nameSnapshot: 'Procedimento Fase 1 — A',
          phaseName: 'Fase 1',
          quantity: 1,
          unitPriceCents: 100000, // R$ 1.000,00
          discountCents: 0,
          internalCostSnapshotCents: 30000,
          internalMarginBpSnapshot: 4500,
        },
        {
          nameSnapshot: 'Procedimento Fase 1 — B',
          phaseName: 'Fase 1',
          quantity: 1,
          unitPriceCents: 50000, // R$ 500,00
          discountCents: 0,
          internalCostSnapshotCents: 15000,
          internalMarginBpSnapshot: 4000,
        },
        {
          nameSnapshot: 'Procedimento Fase 2 — C',
          phaseName: 'Fase 2',
          quantity: 1,
          unitPriceCents: 150000, // R$ 1.500,00
          discountCents: 0,
          internalCostSnapshotCents: 50000,
          internalMarginBpSnapshot: 3800,
        },
      ],
    });
    assert.equal(v1Res.ok, true);
    const v1 = v1Res.data!;
    assert.equal(v1.subtotalCents, 300000);
    assert.equal(v1.netTotalCents, 290000);
    assert.equal(v1.validUntil, '2026-04-16');

    // Record negotiation on v1
    const negRes = await clinicService.recordBudgetNegotiation(v1.id, {
      actorName: 'Consultora Demo',
      summary: 'Paciente solicitou desconto adicional de R$ 50,00 e parcelamento em 4x.',
      discountDeltaCents: 5000,
      installmentCount: 4,
    });
    assert.equal(negRes.ok, true);
    assert.equal(negRes.data!.status, 'em_negociacao');
    assert.equal(negRes.data!.globalDiscountCents, 15000);
    assert.equal(negRes.data!.netTotalCents, 285000);

    // Create v2 revision preserving v1 as superseded historical snapshot
    const revRes = await clinicService.createBudgetRevision(v1.id, {
      issueDate: '2026-04-03',
      validityDays: 30,
      globalDiscountCents: 10001, // Odd cents to test deterministic BigInt half-up rounding!
      suggestedInstallmentCount: 3,
      negotiationSummary: 'Revisão v2 com validade estendida para 30 dias.',
    });
    assert.equal(revRes.ok, true);
    const { parent: v1After, revision: v2 } = revRes.data!;
    assert.equal(v2.versionNumber, 2);
    assert.equal(v2.parentBudgetId, v1.id);
    assert.equal(v2.budgetFamilyId, v1After.budgetFamilyId);
    assert.equal(v2.validUntil, '2026-05-03');
    assert.equal(v1After.supersededByBudgetId, v2.id);

    // Historical v1 must be immutable and rejected for edits, acceptance, or conversion
    const editV1 = await clinicService.updateBudgetStatus(v1.id, 'cancelado');
    assert.equal(editV1.ok, false);
    const acceptV1 = await clinicService.acceptBudget(v1.id, {});
    assert.equal(acceptV1.ok, false);

    // Deterministic proportional global discount check on partial acceptance of Fase 1 (150000 / 300000 = 50% of 10001 -> 5001 via half-up!)
    assert.equal(deterministicProportionalCents(10001, 150000, 300000), 5001);

    const previewPartial = computePartialAcceptanceTotals(v2, {
      acceptedPhaseNames: ['Fase 1'],
      installmentCount: 3,
    });
    assert.equal(previewPartial.ok, true);
    assert.equal(previewPartial.data.isPartial, true);
    assert.equal(previewPartial.data.acceptedItemIds.length, 2);
    assert.equal(previewPartial.data.acceptedSubtotalCents, 150000);
    assert.equal(previewPartial.data.acceptedGlobalDiscountCents, 5001);
    assert.equal(previewPartial.data.acceptedTotalCents, 144999);
    // Exact integer-cent installment allocation sum must match acceptedTotalCents
    const sumInst = previewPartial.data.installmentPreviewCents.reduce((a, b) => a + b, 0);
    assert.equal(sumInst, 144999);

    // Accept ONLY Fase 1 on v2 with distinct Legal Guardian vs Financial Responsible
    const acceptV2Res = await clinicService.acceptBudget(v2.id, {
      acceptedPhaseNames: ['Fase 1'],
      acceptedByName: 'Responsável Comercial Demo',
      legalGuardianName: 'Maria Legal Demo',
      legalGuardianContact: '(82) 99999-1111',
      financialResponsibleName: 'Carlos Pagador Demo',
      financialResponsibleContact: '(82) 98888-2222',
      financialResponsibleRelation: 'Titular Pagador',
      installmentCount: 3,
    });
    assert.equal(acceptV2Res.ok, true);
    const acceptedV2 = acceptV2Res.data!;
    assert.equal(acceptedV2.status, 'aceito');
    assert.equal(acceptedV2.partialAcceptance, true);
    assert.equal(acceptedV2.acceptedTotalCents, 144999);
    assert.equal(acceptedV2.items.filter((i) => i.acceptanceStatus === 'aceito').length, 2);
    assert.equal(acceptedV2.items.filter((i) => i.acceptanceStatus === 'recusado').length, 1);

    // Duplicate commercial acceptance MUST be blocked!
    const dupAccept = await clinicService.acceptBudget(v2.id, {
      acceptedPhaseNames: ['Fase 1'],
    });
    assert.equal(dupAccept.ok, false);

    // Convert partially accepted v2 into receivables — must use ONLY accepted amount (144999 cents)!
    const convRes = await clinicService.convertBudgetToReceivables(v2.id, {
      categoryId: incomeCat.id,
      issueDate: '2026-04-03',
      competenceDate: '2026-04-03',
      firstDueDate: '2026-04-10',
      installmentCount: 3,
      financialResponsibleName: acceptedV2.financialResponsibleName,
    });
    assert.equal(convRes.ok, true);
    const { receivableTitle } = convRes.data!;
    assert.equal(receivableTitle.grossAmountCents, 150000);
    assert.equal(receivableTitle.discountCents, 5001);
    assert.equal(receivableTitle.netAmountCents, 144999);
    assert.equal(
      receivableTitle.installments.reduce((s, i) => s + i.amountCents, 0),
      144999
    );

    // Duplicate receivable generation MUST be blocked!
    const dupConv = await clinicService.convertBudgetToReceivables(v2.id, {
      categoryId: incomeCat.id,
      issueDate: '2026-04-03',
      competenceDate: '2026-04-03',
      firstDueDate: '2026-04-10',
      installmentCount: 3,
    });
    assert.equal(dupConv.ok, false);
  });

  it('gera contrato a partir dos itens aceitos sem vazar custos/margens internos e distinguindo responsável legal de financeiro', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const prof = store.professionals[0];
    assert.ok(patient && prof);

    const bRes = await clinicService.createBudget({
      patientId: patient.id,
      professionalId: prof.id,
      title: 'Orçamento Contrato Seguro',
      status: 'apresentado',
      issueDate: '2026-04-05',
      validityDays: 15,
      globalDiscountCents: 2000,
      items: [
        {
          nameSnapshot: 'Implante Unitário',
          phaseName: 'Cirúrgica',
          quantity: 1,
          unitPriceCents: 200000,
          discountCents: 0,
          internalCostSnapshotCents: 62000,
          internalMarginBpSnapshot: 5125,
        },
        {
          nameSnapshot: 'Coroa Sobre Implante',
          phaseName: 'Protética',
          quantity: 1,
          unitPriceCents: 100000,
          discountCents: 0,
          internalCostSnapshotCents: 29000,
          internalMarginBpSnapshot: 4800,
        },
      ],
    });
    assert.equal(bRes.ok, true);
    const budget = bRes.data!;

    // Partial acceptance: accept only Implante Unitário (first item)
    const accRes = await clinicService.acceptBudget(budget.id, {
      acceptedItemIds: [budget.items[0].id],
      legalGuardianName: 'Ana Responsável Legal Demo',
      legalGuardianContact: '(82) 99111-0001',
      financialResponsibleName: 'Roberto Responsável Financeiro Demo',
      financialResponsibleContact: '(82) 99222-0002',
      financialResponsibleRelation: 'Cônjuge Pagador',
    });
    assert.equal(accRes.ok, true);
    const acceptedBudget = accRes.data!;

    // 1. Patient-facing quotation projection MUST NOT leak internal cost or profit margin
    const patientView = buildPatientFacingQuotationView({
      budget: acceptedBudget,
      patient,
      clinic: store.clinics[0],
      professional: prof,
    });
    assert.equal(containsForbiddenInternalCostLeak(patientView), false);
    assert.equal(JSON.stringify(patientView).includes('62000'), false);
    assert.equal(JSON.stringify(patientView).includes('5125'), false);
    assert.equal(patientView.legalGuardian?.name, 'Ana Responsável Legal Demo');
    assert.equal(patientView.financialResponsible?.name, 'Roberto Responsável Financeiro Demo');
    assert.equal(patientView.financialResponsible?.relation, 'Cônjuge Pagador');

    // 2. Attempting to generate a contract with an UNACCEPTED item must be rejected
    const badContractRes = await documentCenterService.createServiceAgreementFromBudget({
      patientId: patient.id,
      professionalId: prof.id,
      budgetId: acceptedBudget.id,
      providerKind: 'clinic_organization',
      title: 'Contrato com item não aceito',
      selectedBudgetItemIds: [budget.items[1].id],
      finalize: false,
    });
    assert.equal(badContractRes.ok, false);

    // 3. Generate finalized contract from accepted items — must NOT generate receivable automatically
    const receivablesBefore = (await clinicStoreRepository.getStore()).data!.receivableTitles?.length ?? 0;
    const contractRes = await documentCenterService.createServiceAgreementFromBudget({
      patientId: patient.id,
      professionalId: prof.id,
      budgetId: acceptedBudget.id,
      providerKind: 'clinic_organization',
      title: 'Contrato de Prestação de Serviços — Fase Cirúrgica',
      installmentCount: 2,
      firstDueDate: '2026-04-15',
      finalize: true,
      finalizedByName: prof.name,
      effectivePermissions: ['documents.contracts.manage', 'documents.finalize'],
    });
    assert.equal(contractRes.ok, true);
    const contract = contractRes.data!;

    assert.equal(contract.status, 'finalized');
    assert.equal(contract.serviceAgreement?.isPartialAcceptance, true);
    assert.equal(contract.serviceAgreement?.acceptedProcedureSnapshots.length, 1);
    assert.equal(
      contract.serviceAgreement?.contractedTotalCents,
      acceptedBudget.acceptedTotalCents
    );
    assert.equal(contract.serviceAgreement?.doesNotGenerateReceivableAutomatically, true);

    // Distinct legal guardian vs financial responsible preserved in contract snapshot
    assert.equal(contract.serviceAgreement?.legalGuardianName, 'Ana Responsável Legal Demo');
    assert.equal(
      contract.serviceAgreement?.financialGuardianName,
      'Roberto Responsável Financeiro Demo'
    );
    assert.equal(contract.serviceAgreement?.financialGuardianRelation, 'Cônjuge Pagador');

    // Zero leakage of internal costs or profit margins in contract snapshot or rendered HTML
    assert.equal(containsForbiddenInternalCostLeak(contract.serviceAgreement), false);
    assert.equal(containsForbiddenInternalCostLeak(contract.bodyHtml ?? ''), false);
    assert.equal((contract.bodyHtml ?? '').includes('62000'), false);
    assert.equal((contract.bodyHtml ?? '').includes('5125'), false);

    // Verify no receivable was created by contract generation
    const receivablesAfter = (await clinicStoreRepository.getStore()).data!.receivableTitles?.length ?? 0;
    assert.equal(receivablesAfter, receivablesBefore);

    // Finalized contract immutability: editing draft must fail
    const editFinalized = await documentCenterService.updateDraftDocument(contract.id, {
      professionalId: prof.id,
      title: 'Tentativa de sobrescrita',
      content: 'Alterado',
    });
    assert.equal(editFinalized.ok, false);
  });

  it('aplica RBAC, isolamento organizacional, modo backend explícito e propaga falhas de armazenamento', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const prof = store.professionals[0];
    assert.ok(patient && prof);

    // 1. RBAC rejection for creating budget without finance.manage_budgets
    const rbacBudget = await clinicService.createBudget(
      {
        patientId: patient.id,
        professionalId: prof.id,
        title: 'Bloqueado por RBAC',
        status: 'rascunho',
        issueDate: '2026-04-05',
        globalDiscountCents: 0,
        items: [{ nameSnapshot: 'Item', quantity: 1, unitPriceCents: 10000, discountCents: 0 }],
      },
      { effectivePermissions: ['patients.view'] }
    );
    assert.equal(rbacBudget.ok, false);

    // 2. RBAC rejection for contract generation without documents.contracts.manage
    const rbacContract = await documentCenterService.createServiceAgreementFromBudget({
      patientId: patient.id,
      professionalId: prof.id,
      providerKind: 'clinic_organization',
      title: 'Contrato RBAC',
      manualProcedures: [
        {
          itemId: generateUuid(),
          name: 'Consulta',
          quantity: 1,
          unitPriceCents: 20000,
          discountCents: 0,
          totalCents: 20000,
        },
      ],
      finalize: false,
      effectivePermissions: ['documents.view'],
    });
    assert.equal(rbacContract.ok, false);

    // 3. Cross-organization patient rejection
    const foreignOrgId = generateUuid();
    const foreignClinicId = generateUuid();
    const foreignPatient = {
      ...patient,
      id: generateUuid(),
      organizationId: foreignOrgId,
      clinicId: foreignClinicId,
      internalCode: 'PAC-9999',
    };
    await clinicStoreRepository.saveStore({
      ...store,
      patients: [...store.patients, foreignPatient],
    });
    const crossOrgRes = await clinicService.createBudget({
      patientId: foreignPatient.id,
      professionalId: prof.id,
      title: 'Orçamento cross-org',
      status: 'rascunho',
      issueDate: '2026-04-05',
      globalDiscountCents: 0,
      items: [{ nameSnapshot: 'Item', quantity: 1, unitPriceCents: 10000, discountCents: 0 }],
    });
    assert.equal(crossOrgRes.ok, false);

    // 4. Production persistence mode must reject LocalStorage budget writes explicitly
    setPersistenceModeOverrideForTests('production');
    const prodModeRes = await clinicService.createBudget({
      patientId: patient.id,
      professionalId: prof.id,
      title: 'Bloqueado em modo produção',
      status: 'rascunho',
      issueDate: '2026-04-05',
      globalDiscountCents: 0,
      items: [{ nameSnapshot: 'Item', quantity: 1, unitPriceCents: 10000, discountCents: 0 }],
    });
    assert.equal(prodModeRes.ok, false);
    setPersistenceModeOverrideForTests('demo_local');

    // 5. Storage write failure must NOT return success
    const origSetItem = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = () => {
      throw new Error('QuotaExceededError simulated');
    };
    try {
      const storageFailRes = await clinicService.createBudget({
        patientId: patient.id,
        professionalId: prof.id,
        title: 'Falha de disco',
        status: 'rascunho',
        issueDate: '2026-04-05',
        globalDiscountCents: 0,
        items: [{ nameSnapshot: 'Item', quantity: 1, unitPriceCents: 10000, discountCents: 0 }],
      });
      assert.equal(storageFailRes.ok, false);
    } finally {
      globalThis.localStorage.setItem = origSetItem;
    }

    // 6. Schema version preserved at 2.16.0
    const finalStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(finalStore.schemaVersion, '2.16.0');
  });
});
