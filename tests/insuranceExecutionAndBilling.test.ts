import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { createDemoSeedData } from '../src/data/seedData';
import { computeFiveBucketFinancialReconciliation } from '../src/domain/financialReportingRules';
import {
  DEMO_GUIDE_PRINT_DISCLAIMER,
  MANUAL_INSURANCE_WORKFLOW_DISCLAIMER,
  TISS_XML_UNAVAILABLE_NOTICE,
  computeInsuranceFinancialDistinction,
  validateGuideItemExecutionLink,
} from '../src/domain/insurance/insuranceRules';
import { setPersistenceModeOverrideForTests } from '../src/lib/persistenceMode';
import { clinicStoreRepository } from '../src/repositories/localStorageRepository';
import { backupService } from '../src/services/backupService';
import { clinicService } from '../src/services/clinicService';
import { insuranceBillingService } from '../src/services/insuranceBillingService';
import { insuranceService } from '../src/services/insuranceService';
import { inventoryService } from '../src/services/inventoryService';
import type {
  FeeCalculationRecord,
  ProcedureExecutionRecord,
  ServiceLocation,
  StorageSchemaV1,
} from '../src/types/models';

class MockStorage implements Storage {
  private map = new Map<string, string>();
  public failWrites = false;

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
    if (this.failWrites) {
      throw new Error('QuotaExceededError: falha simulada de persistência local.');
    }
    this.map.set(key, value);
  }
}

let storage: MockStorage;

async function resetSeededStore(): Promise<StorageSchemaV1> {
  storage = new MockStorage();
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  setPersistenceModeOverrideForTests('demo_local');
  const seed = createDemoSeedData();
  const saveRes = await clinicStoreRepository.saveStore(seed);
  assert.equal(saveRes.ok, true);
  const res = await clinicStoreRepository.getStore();
  assert.equal(res.ok, true);
  return res.data!;
}

async function seedExecutionRecord(
  overrides: Partial<ProcedureExecutionRecord> & {
    id: string;
    patientId: string;
    professionalId: string;
    procedureId: string;
  }
): Promise<ProcedureExecutionRecord> {
  const storeRes = await clinicStoreRepository.getStore();
  assert.equal(storeRes.ok, true);
  const store = storeRes.data!;
  const nowIso = new Date().toISOString();
  const proc = (store.procedures ?? []).find((p) => p.id === overrides.procedureId);
  const rec: ProcedureExecutionRecord = {
    id: overrides.id,
    organizationId: overrides.organizationId ?? store.selectedOrganizationId,
    clinicId: overrides.clinicId ?? store.selectedClinicId,
    executionKey: overrides.executionKey ?? `exec-${overrides.id}`,
    patientId: overrides.patientId,
    professionalId: overrides.professionalId,
    procedureId: overrides.procedureId,
    procedureNameSnapshot: overrides.procedureNameSnapshot ?? proc?.name ?? 'Procedimento Demo',
    appointmentId: overrides.appointmentId,
    treatmentPlanId: overrides.treatmentPlanId,
    treatmentPlanStageId: overrides.treatmentPlanStageId,
    serviceLocationId: overrides.serviceLocationId,
    executedAt: overrides.executedAt ?? '2026-08-18',
    status: overrides.status ?? 'concluido',
    productionReferenceCents: overrides.productionReferenceCents ?? 45_000,
    estimatedMaterialsCostCents: overrides.estimatedMaterialsCostCents ?? 6_000,
    confirmedOwnMaterialsCostCents: overrides.confirmedOwnMaterialsCostCents ?? 5_500,
    consumptionConfirmedAt: overrides.consumptionConfirmedAt ?? nowIso,
    consumptionMovementIds: overrides.consumptionMovementIds ?? [],
    partnerProvidedMaterials: overrides.partnerProvidedMaterials ?? [],
    unusedEstimatedItems: overrides.unusedEstimatedItems ?? [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const saveRes = await clinicStoreRepository.saveStore({
    ...store,
    procedureExecutions: [...(store.procedureExecutions ?? []), rec],
  });
  assert.equal(saveRes.ok, true);
  return rec;
}

describe('I011 — Integração de Convênios, Execução de Procedimentos e Faturamento (v0.12.21)', () => {
  beforeEach(async () => {
    await resetSeededStore();
  });

  it('I011-1: valida executionRecordId em createGuide e rejeita execuções inexistentes, canceladas, em andamento ou incompatíveis', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patIns = (store.patientInsurances ?? [])[0]!;
    const otherPatient = store.patients.find((p) => p.id !== patIns.patientId)!;
    const profA = store.professionals[0]!;
    const profB = store.professionals[1] ?? store.professionals[0]!;
    const procA = (store.procedures ?? [])[0]!;
    const procB = (store.procedures ?? [])[1]!;

    // Cria execuções com diferentes estados/vínculos
    const execValid = await seedExecutionRecord({
      id: 'exec-valid-001',
      patientId: patIns.patientId,
      professionalId: profA.id,
      procedureId: procA.id,
      executedAt: '2026-08-18',
      status: 'concluido',
      productionReferenceCents: 42_000,
    });
    await seedExecutionRecord({
      id: 'exec-canceled-002',
      patientId: patIns.patientId,
      professionalId: profA.id,
      procedureId: procA.id,
      status: 'cancelado',
    });
    await seedExecutionRecord({
      id: 'exec-in-progress-003',
      patientId: patIns.patientId,
      professionalId: profA.id,
      procedureId: procA.id,
      status: 'em_andamento',
    });
    await seedExecutionRecord({
      id: 'exec-wrong-org-004',
      organizationId: 'org-outra-nao-autorizada',
      patientId: patIns.patientId,
      professionalId: profA.id,
      procedureId: procA.id,
      status: 'concluido',
    });
    await seedExecutionRecord({
      id: 'exec-other-patient-005',
      patientId: otherPatient.id,
      professionalId: profA.id,
      procedureId: procA.id,
      status: 'concluido',
    });
    await seedExecutionRecord({
      id: 'exec-other-proc-006',
      patientId: patIns.patientId,
      professionalId: profA.id,
      procedureId: procB.id,
      status: 'concluido',
    });

    // Rejeições obrigatórias antes de persistência
    const missingRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: profA.id,
      executionDate: '2026-08-18',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: procA.id,
          executionDate: '2026-08-18',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: 'exec-inexistente-999',
        },
      ],
    });
    assert.equal(missingRes.ok, false);
    assert.match(missingRes.error ?? '', /não encontrada/i);

    const canceledRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: profA.id,
      executionDate: '2026-08-18',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: procA.id,
          executionDate: '2026-08-18',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: 'exec-canceled-002',
        },
      ],
    });
    assert.equal(canceledRes.ok, false);
    assert.match(canceledRes.error ?? '', /cancelada/i);

    const inProgressRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: profA.id,
      executionDate: '2026-08-18',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: procA.id,
          executionDate: '2026-08-18',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: 'exec-in-progress-003',
        },
      ],
    });
    assert.equal(inProgressRes.ok, false);
    assert.match(inProgressRes.error ?? '', /andamento/i);

    const wrongOrgRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: profA.id,
      executionDate: '2026-08-18',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: procA.id,
          executionDate: '2026-08-18',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: 'exec-wrong-org-004',
        },
      ],
    });
    assert.equal(wrongOrgRes.ok, false);

    const wrongPatientRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: profA.id,
      executionDate: '2026-08-18',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: procA.id,
          executionDate: '2026-08-18',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: 'exec-other-patient-005',
        },
      ],
    });
    assert.equal(wrongPatientRes.ok, false);
    assert.match(wrongPatientRes.error ?? '', /outro paciente/i);

    const wrongProcRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: profA.id,
      executionDate: '2026-08-18',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: procA.id,
          executionDate: '2026-08-18',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: 'exec-other-proc-006',
        },
      ],
    });
    assert.equal(wrongProcRes.ok, false);
    assert.match(wrongProcRes.error ?? '', /outro procedimento/i);

    if (profB.id !== profA.id) {
      const wrongProfRes = await insuranceBillingService.createGuide({
        flowType: 'tratamento_odontologico',
        patientId: patIns.patientId,
        patientInsuranceId: patIns.id,
        executingProfessionalId: profB.id,
        executionDate: '2026-08-18',
        createdByName: 'Faturamento Demo',
        items: [
          {
            procedureId: procA.id,
            executionDate: '2026-08-18',
            servicePerformed: true,
            quantity: 1,
            executionRecordId: execValid.id,
          },
        ],
      });
      assert.equal(wrongProfRes.ok, false);
      assert.match(wrongProfRes.error ?? '', /outro profissional/i);
    }

    // Rejeita inconsistência: servicePerformed = false com execução concluída
    const mismatchPerformedRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: profA.id,
      executionDate: '2026-08-18',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: procA.id,
          executionDate: '2026-08-18',
          servicePerformed: false,
          quantity: 1,
          executionRecordId: execValid.id,
        },
      ],
    });
    assert.equal(mismatchPerformedRes.ok, false);

    // Aceita vínculo válido
    const validRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: profA.id,
      executionDate: '2026-08-18',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: procA.id,
          executionDate: '2026-08-18',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: execValid.id,
          toothFdi: '16',
        },
      ],
    });
    assert.equal(validRes.ok, true);
    assert.equal(validRes.data!.items[0]!.executionRecordId, execValid.id);

    // Bloqueia faturamento duplicado do mesmo executionRecordId mesmo alterando billableItemKey e dente!
    const dupExecRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: profA.id,
      executionDate: '2026-08-19',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: procA.id,
          executionDate: '2026-08-19',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: execValid.id,
          billableItemKey: 'chave-diferente-tentando-burlar',
          toothFdi: '26',
        },
      ],
    });
    assert.equal(dupExecRes.ok, false);
    assert.match(dupExecRes.error ?? '', /duplicada bloqueada/i);

    // Validação pura de local de atendimento incompatível
    const locMismatch = validateGuideItemExecutionLink({
      executionRecordId: execValid.id,
      executionRecords: [
        { ...execValid, serviceLocationId: 'loc-propria-1' },
      ],
      organizationId: store.selectedOrganizationId,
      expectedPatientId: patIns.patientId,
      expectedProcedureId: procA.id,
      expectedProfessionalId: profA.id,
      expectedServiceLocationId: 'loc-parceira-2',
      servicePerformed: true,
    });
    assert.equal(locMismatch.valid, false);
    assert.match(locMismatch.error ?? '', /outro local de atendimento/i);
  });

  it('I011-2: preserva independência entre execução clínica, consumo de estoque, faturamento em guia e pagamento', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patIns = (store.patientInsurances ?? [])[0]!;
    const prof = store.professionals[0]!;
    const proc = (store.procedures ?? [])[0]!;
    const inboundMov = (store.inventoryMovements ?? []).find(
      (m) =>
        m.organizationId === store.selectedOrganizationId &&
        m.signedDeltaQty >= 2 &&
        m.ownership === 'clinica'
    );
    const stockLocId = inboundMov?.locationId ?? (store.inventoryLocations ?? [])[0]!.id;
    const prod =
      (inboundMov
        ? (store.inventoryProducts ?? []).find((p) => p.id === inboundMov.productId)
        : undefined) ?? (store.inventoryProducts ?? [])[0]!;
    const movementsBefore = (store.inventoryMovements ?? []).length;

    // 1) Execução clínica + confirmação de consumo de material (I009) — não cria guia nem título financeiro
    const execRes = await inventoryService.confirmProcedureMaterialConsumption(
      {
        patientId: patIns.patientId,
        professionalId: prof.id,
        procedureId: proc.id,
        executedAt: '2026-08-20',
        executionKey: 'i011-exec-independente-001',
        productionReferenceCents: 38_000,
        explicitConfirmation: true,
        items: [
          {
            productId: prod.id,
            lotId: inboundMov?.lotId,
            variantId: inboundMov?.variantId,
            locationId: stockLocId,
            ownership: 'clinica',
            actualQty: 1,
          },
        ],
      },
      { name: prof.name, professionalId: prof.id }
    );
    assert.equal(execRes.ok, true, execRes.error);
    const afterExecStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(
      (afterExecStore.inventoryMovements ?? []).length,
      movementsBefore + 1,
      'Execução clínica confirmou consumo no estoque'
    );
    const guidesCountBefore = (afterExecStore.insuranceGuides ?? []).length;
    const receivablesCountBefore = (afterExecStore.receivableTitles ?? []).length;

    // 2) Emite guia vinculada à execução — NÃO mexe no estoque nem gera contas a receber automaticamente
    const guideRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-20',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-20',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: execRes.data!.execution.id,
          manualUnitValueCents: 38_000,
        },
      ],
    });
    assert.equal(guideRes.ok, true);
    const afterGuideStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal((afterGuideStore.insuranceGuides ?? []).length, guidesCountBefore + 1);
    assert.equal(
      (afterGuideStore.inventoryMovements ?? []).length,
      movementsBefore + 1,
      'Emitir guia não deve criar nem alterar movimentações de estoque'
    );
    assert.equal(
      (afterGuideStore.receivableTitles ?? []).length,
      receivablesCountBefore,
      'Emitir guia não deve gerar título a receber automaticamente'
    );
  });

  it('I011-3: ciclo completo — preço contratual congelado, aprovação parcial, coparticipação separada, glosa, recurso, retenção, conciliação parcial, estorno e anti-duplicidade', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patIns = (store.patientInsurances ?? [])[0]!;
    const prof = store.professionals[0]!;
    const proc = (store.procedures ?? [])[0]!;
    const account = (store.financialAccounts ?? []).find((a) => a.active)!;

    // Tabela contratual com divisão explícita (800 operadora + 200 coparticipação = 1.000)
    const priceRes = await insuranceService.createContractualPriceEntry({
      operatorId: patIns.operatorId,
      planId: patIns.planId,
      procedureId: proc.id,
      unitValueCents: 100_000,
      operatorShareCents: 80_000,
      patientCopaymentCents: 20_000,
      requiresAuthorization: false,
      effectiveFrom: '2026-08-01',
      effectiveTo: '2026-08-31',
    });
    assert.equal(priceRes.ok, true);

    const exec = await seedExecutionRecord({
      id: 'exec-cycle-001',
      patientId: patIns.patientId,
      professionalId: prof.id,
      procedureId: proc.id,
      executedAt: '2026-08-22',
      productionReferenceCents: 100_000,
    });

    const guideRes = await insuranceBillingService.createGuide({
      flowType: 'procedimento_ambulatorial',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-22',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-22',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: exec.id,
        },
      ],
    });
    assert.equal(guideRes.ok, true);
    const guide = guideRes.data!;
    assert.equal(guide.totalOperatorShareCents, 80_000);
    assert.equal(guide.totalPatientCopaymentCents, 20_000);

    // Preço futuro diferente não altera guia histórica congelada
    await insuranceService.createContractualPriceEntry({
      operatorId: patIns.operatorId,
      planId: patIns.planId,
      procedureId: proc.id,
      unitValueCents: 150_000,
      operatorShareCents: 120_000,
      patientCopaymentCents: 30_000,
      requiresAuthorization: false,
      effectiveFrom: '2026-09-01',
    });

    // Monta lote, registra envio manual e retorno parcial (aprovado 600, glosa 200)
    const batchRes = await insuranceBillingService.createBillingBatch({
      operatorId: patIns.operatorId,
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
      guideIds: [guide.id],
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(batchRes.ok, true);
    const batch = batchRes.data!;

    const subRes = await insuranceBillingService.registerBatchManualSubmission({
      batchId: batch.id,
      submissionDate: '2026-08-23',
      submissionProtocol: 'PROT-DEMO-2026-088',
      submissionChannel: 'Portal manual demonstrativo',
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(subRes.ok, true);

    const retRes = await insuranceBillingService.registerBatchManualReturn({
      batchId: batch.id,
      responseDate: '2026-08-26',
      totalApprovedCents: 60_000,
      totalGlosaCents: 20_000,
      status: 'retorno_parcial',
      operatorResponseSummary: 'Aprovação parcial R$ 600, glosa R$ 200',
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(retRes.ok, true);

    // Registra glosa de R$ 200 (nunca transferida ao paciente) e recurso recuperando R$ 150
    const glosaRes = await insuranceBillingService.recordGlosa({
      guideId: guide.id,
      guideItemId: guide.items[0]!.id,
      approvedValueCents: 60_000,
      reasonDescription: 'Divergência documental na apresentação manual',
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(glosaRes.ok, true);
    assert.equal(glosaRes.data!.glosaValueCents, 20_000);
    assert.equal(glosaRes.data!.transferredToPatient, false);

    const appealRes = await insuranceBillingService.createGlosaAppeal({
      glosaId: glosaRes.data!.id,
      contestedValueCents: 20_000,
      documentationSummary: 'Comprovante de execução clínica vinculada',
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(appealRes.ok, true);

    const outcomeRes = await insuranceBillingService.updateGlosaAppealOutcome({
      appealId: appealRes.data!.id,
      status: 'aceito_parcialmente',
      recoveredValueCents: 15_000,
      responseDate: '2026-08-28',
      operatorDecisionNotes: 'Recuperação parcial de R$ 150; R$ 50 definitivos.',
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(outcomeRes.ok, true);
    assert.equal(outcomeRes.data!.glosa.recoveredValueCents, 15_000);
    assert.equal(outcomeRes.data!.glosa.definitiveGlosaCents, 5_000);

    // Gera título consolidado do lote (600 + 150 recuperados = 750) em 2 parcelas + bloqueia duplicidade
    const recTitleRes = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'lote',
      targetId: batch.id,
      confirmed: true,
      installmentCount: 2,
      intervalDays: 15,
    });
    assert.equal(recTitleRes.ok, true);
    assert.equal(recTitleRes.data!.netAmountCents, 75_000);
    assert.equal(recTitleRes.data!.installments.length, 2);

    // Bloqueia título duplicado no lote E título individual na guia do mesmo lote
    const dupBatchTitle = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'lote',
      targetId: batch.id,
      confirmed: true,
    });
    assert.equal(dupBatchTitle.ok, false);
    const dupGuideTitle = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: guide.id,
      confirmed: true,
    });
    assert.equal(dupGuideTitle.ok, false);

    // Coparticipação do paciente gerada separadamente (R$ 200 — nunca somada à glosa!)
    const copayTitleRes = await insuranceBillingService.generatePatientCopaymentReceivable({
      guideId: guide.id,
      contractualBasis: 'Cláusula contratual de coparticipação (R$ 200)',
      confirmed: true,
    });
    assert.equal(copayTitleRes.ok, true);
    assert.equal(copayTitleRes.data!.netAmountCents, 20_000);
    const dupCopay = await insuranceBillingService.generatePatientCopaymentReceivable({
      guideId: guide.id,
      contractualBasis: 'Duplicidade bloqueada',
      confirmed: true,
    });
    assert.equal(dupCopay.ok, false);

    // Conciliação parcial com retenção documentada: R$ 400 caixa + R$ 50 retenção -> saldo pendente R$ 300
    const recon1 = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'lote',
      batchId: batch.id,
      receivableTitleId: recTitleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'REC-I011-PARCIAL-01',
      expectedValueCents: 75_000,
      approvedValueCents: 75_000,
      depositedValueCents: 40_000,
      retentionCents: 5_000,
      retentionJustification: 'Retenção tributária IRRF documentada em demonstrativo',
      divergenceType: 'pagamento_parcial',
      reconciliationDate: '2026-08-29',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(recon1.ok, true);
    assert.equal(recon1.data!.outstandingBalanceCents, 30_000);

    // Idempotência bloqueia lançamento duplicado de caixa
    const dupRecon = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'lote',
      batchId: batch.id,
      receivableTitleId: recTitleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'REC-I011-PARCIAL-01',
      expectedValueCents: 75_000,
      approvedValueCents: 75_000,
      depositedValueCents: 40_000,
      retentionCents: 5_000,
      retentionJustification: 'Retenção tributária IRRF documentada em demonstrativo',
      divergenceType: 'pagamento_parcial',
      reconciliationDate: '2026-08-29',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(dupRecon.ok, false);

    // Estorno parcial de R$ 100 preserva histórico e reabre saldo (300 + 100 = 400)
    const revRecon = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'lote',
      batchId: batch.id,
      receivableTitleId: recTitleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'REC-I011-ESTORNO-02',
      expectedValueCents: 75_000,
      approvedValueCents: 75_000,
      depositedValueCents: 0,
      reversalCents: 10_000,
      reversedReconciliationId: recon1.data!.id,
      divergenceType: 'estorno',
      reconciliationDate: '2026-08-30',
      notes: 'Estorno parcial de depósito duplicado pela operadora',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(revRecon.ok, true);
    assert.equal(revRecon.data!.outstandingBalanceCents, 40_000);
    assert.ok(revRecon.data!.financialReversalId);
  });

  it('I011-4: distingue produção clínica, faturado, aprovado, recebido, saldo em aberto, clínica parceira e remuneração profissional e integra com os 5 blocos financeiros', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patIns = (store.patientInsurances ?? [])[0]!;
    const prof = store.professionals[0]!;
    const proc = (store.procedures ?? [])[0]!;
    const nowIso = new Date().toISOString();

    const partnerLocation: ServiceLocation = {
      id: 'loc-clinica-parceira-i011',
      organizationId: store.selectedOrganizationId,
      ownership: 'local_externo',
      kind: 'clinica_parceira',
      name: 'Clínica Parceira Externa Demo',
      internalCode: 'PARC-01',
      specialties: ['Odontologia'],
      linkedProfessionalIds: [prof.id],
      isolateRecordsFromExternalOwner: true,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const apptId = 'appt-i011-partner-01';
    const feeRecord: FeeCalculationRecord = {
      id: 'fee-i011-01',
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      serviceLocationId: partnerLocation.id,
      professionalId: prof.id,
      remunerationConditionId: 'cond-demo-01',
      conditionVersionSnapshot: 1,
      conditionSummarySnapshot: '35% sobre receita reconhecida',
      calculationBase: 'receita_reconhecida',
      referenceDate: '2026-08-25',
      procedureId: proc.id,
      procedureNameSnapshot: proc.name,
      appointmentId: apptId,
      organizationGrossCents: 90_000,
      eligibleBaseCents: 90_000,
      calculatedFeeCents: 31_500,
      status: 'previsto',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // Limpa registros anteriores do período de agosto para assertividade exata do teste
    await clinicStoreRepository.saveStore({
      ...store,
      serviceLocations: [...(store.serviceLocations ?? []), partnerLocation],
      appointments: [
        ...store.appointments,
        {
          id: apptId,
          organizationId: store.selectedOrganizationId,
          clinicId: store.selectedClinicId,
          patientId: patIns.patientId,
          professionalId: prof.id,
          serviceLocationId: partnerLocation.id,
          date: '2026-08-25',
          startTime: '10:00',
          endTime: '11:00',
          type: 'procedimento',
          status: 'concluido',
          notes: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      feeCalculationRecords: [...(store.feeCalculationRecords ?? []), feeRecord],
      insuranceGuides: [],
      billingBatches: [],
      glosaRecords: [],
      glosaAppeals: [],
      insuranceReconciliations: [],
      procedureExecutions: [],
      receivableTitles: [],
      receiptRecords: [],
    });

    const exec = await seedExecutionRecord({
      id: 'exec-partner-01',
      patientId: patIns.patientId,
      professionalId: prof.id,
      procedureId: proc.id,
      appointmentId: apptId,
      serviceLocationId: partnerLocation.id,
      executedAt: '2026-08-25',
      productionReferenceCents: 95_000,
    });

    const guideRes = await insuranceBillingService.createGuide({
      flowType: 'procedimento_ambulatorial',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      appointmentId: apptId,
      serviceLocationId: partnerLocation.id,
      executionDate: '2026-08-25',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-25',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: exec.id,
          manualUnitValueCents: 90_000,
          explicitOperatorShareCents: 75_000,
          explicitPatientCopaymentCents: 15_000,
        },
      ],
    });
    assert.equal(guideRes.ok, true);

    const batchRes = await insuranceBillingService.createBillingBatch({
      operatorId: patIns.operatorId,
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
      guideIds: [guideRes.data!.id],
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(batchRes.ok, true);

    const updatedStore = (await clinicStoreRepository.getStore()).data!;
    const distinction = computeInsuranceFinancialDistinction({
      guides: updatedStore.insuranceGuides ?? [],
      glosas: updatedStore.glosaRecords ?? [],
      reconciliations: updatedStore.insuranceReconciliations ?? [],
      procedureExecutions: updatedStore.procedureExecutions ?? [],
      procedures: updatedStore.procedures ?? [],
      receivableTitles: updatedStore.receivableTitles ?? [],
      receiptRecords: updatedStore.receiptRecords ?? [],
      feeCalculationRecords: updatedStore.feeCalculationRecords ?? [],
      commissionEntries: updatedStore.commissionEntries ?? [],
      serviceLocations: updatedStore.serviceLocations ?? [],
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
    });

    assert.equal(distinction.clinicalProductionCents, 95_000, 'Produção clínica distinta do faturamento');
    assert.equal(distinction.billedOperatorCents, 75_000);
    assert.equal(distinction.billedPatientCopaymentCents, 15_000);
    assert.equal(distinction.billedTotalCents, 90_000);
    assert.equal(distinction.partnerClinicRevenueCents, 90_000, 'Receita de clínica parceira isolada');
    assert.equal(distinction.ownClinicBilledCents, 0);
    assert.equal(
      distinction.professionalRemunerationCents,
      31_500,
      'Remuneração profissional separada da receita da clínica parceira'
    );
    assert.equal(distinction.manualModeDisclaimer, MANUAL_INSURANCE_WORKFLOW_DISCLAIMER);

    // Integração com os 5 blocos financeiros (I008 + I011)
    const snapRes = await clinicService.loadSnapshot();
    assert.equal(snapRes.ok, true);
    const fiveBuckets = computeFiveBucketFinancialReconciliation(
      snapRes.data!,
      '2026-08-01',
      '2026-08-31',
      '2026-08-31'
    );
    assert.equal(fiveBuckets.clinicalProductionCents, 95_000);
    assert.equal(fiveBuckets.insuranceBreakdown.billedTotalCents, 90_000);
    assert.equal(fiveBuckets.insuranceBreakdown.partnerClinicRevenueCents, 90_000);
    assert.equal(fiveBuckets.insuranceBreakdown.professionalRemunerationCents, 31_500);
  });

  it('I011-5: mantém fluxos manuais/demonstrativos explícitos, valida RBAC, modo backend, falha de armazenamento e compatibilidade de backup', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patIns = (store.patientInsurances ?? [])[0]!;
    const prof = store.professionals[0]!;
    const proc = (store.procedures ?? [])[0]!;

    // 1) Fluxo manual/demonstrativo — nunca afirma conformidade TISS/ANS nem transmissão XML oficial
    assert.equal(store.insuranceSettings?.tissOfficialComplianceClaimed, false);
    assert.equal(store.insuranceSettings?.xmlOfficialTransmissionEnabled, false);
    assert.match(DEMO_GUIDE_PRINT_DISCLAIMER, /não homologado para envio TISS/i);
    assert.match(TISS_XML_UNAVAILABLE_NOTICE, /transmissão oficial permanece desabilitada/i);

    const existingBatch = (store.billingBatches ?? [])[0];
    if (existingBatch) {
      const snapForXml = (await clinicService.loadSnapshot()).data!;
      const xmlPreview = insuranceBillingService.buildBatchXmlPreparationPreview(
        snapForXml,
        existingBatch.id
      );
      assert.ok(xmlPreview);
      assert.equal(xmlPreview!.officialXsdAvailable, false);
      assert.equal(xmlPreview!.officialTransmissionEnabled, false);
    }

    // 2) RBAC: usuário sem permissão insurance.guides.manage é bloqueado
    const deniedRes = await insuranceBillingService.createGuide(
      {
        flowType: 'consulta_medica',
        patientId: patIns.patientId,
        patientInsuranceId: patIns.id,
        executingProfessionalId: prof.id,
        executionDate: '2026-08-27',
        createdByName: 'Recepção sem permissão',
        items: [
          {
            procedureId: proc.id,
            executionDate: '2026-08-27',
            servicePerformed: true,
            quantity: 1,
          },
        ],
      },
      { effectivePermissions: ['insurance.reports.view'] }
    );
    assert.equal(deniedRes.ok, false);
    assert.match(deniedRes.error ?? '', /Permissão insuficiente/i);

    // 3) Modo backend bloqueia gravação local de convênios explicitamente
    setPersistenceModeOverrideForTests('backend_dev');
    const backendBlocked = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-27',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-27',
          servicePerformed: true,
          quantity: 1,
        },
      ],
    });
    assert.equal(backendBlocked.ok, false);
    assert.match(backendBlocked.error ?? '', /backend|PostgreSQL|localStorage/i);
    setPersistenceModeOverrideForTests('demo_local');

    // 4) Falha de armazenamento não pode retornar sucesso
    storage.failWrites = true;
    const storageFail = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-27',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-27',
          servicePerformed: true,
          quantity: 1,
        },
      ],
    });
    assert.equal(storageFail.ok, false);
    storage.failWrites = false;

    // 5) Compatibilidade de backup com schemaVersion 2.16.0 preservando executionRecordId em guia
    const exec = await seedExecutionRecord({
      id: 'exec-backup-01',
      patientId: patIns.patientId,
      professionalId: prof.id,
      procedureId: proc.id,
      executedAt: '2026-08-27',
    });
    const okGuide = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-27',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-27',
          servicePerformed: true,
          quantity: 1,
          executionRecordId: exec.id,
        },
      ],
    });
    assert.equal(okGuide.ok, true);

    const exportRes = await backupService.exportDemoBackup({ includeAttachmentBinaries: false });
    assert.equal(exportRes.ok, true, exportRes.error);
    const parsed = JSON.parse(exportRes.data!.jsonString) as {
      schemaVersion: string;
      store: StorageSchemaV1;
    };
    assert.equal(parsed.schemaVersion, '2.16.0');
    const exportedGuide = (parsed.store.insuranceGuides ?? []).find(
      (g) => g.id === okGuide.data!.id
    );
    assert.equal(exportedGuide?.items[0]?.executionRecordId, exec.id);
  });
});
