/**
 * Clinorbe — Functional Stabilization Regression Tests (HT-DEV-CZ-EST-002 / v0.12.31)
 *
 * Valida regressões funcionais corrigidas sem alterar contratos públicos ou DATA_SCHEMA_VERSION:
 * 1. F-01: Limpeza explícita de serviceLocationId/roomId/patientInsuranceId ao editar agendamento,
 *    troca de local invalidando sala anterior e mudança de billingType para particular.
 * 2. F-04: Bloqueio RBAC em clinicService.saveClinicalNote sem clinical_records.create.
 * 3. F-06: Transições inválidas em clinicService.updateBudgetStatus (cancelado/recusado/expirado -> aceito
 *    e aceito -> rascunho/negociação) e preenchimento de acceptedItemIds/acceptedTotalCents.
 * 4. F-07: Bloqueio de conclusão de etapa em plano de tratamento cancelado.
 * 5. F-08: Validação de vínculo paciente/organização e consistência cronológica em consumo de materiais
 *    e retiradas externas de estoque.
 * 6. F-09: Bloqueio de glosa em guia cancelada e de recurso em glosa encerrada.
 * 7. F-10: Separação estrita entre documents.generate e documents.finalize na finalização de documentos.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createDemoSeedData } from '@/src/data/seedData';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import { clinicService } from '@/src/services/clinicService';
import { documentCenterService } from '@/src/services/documentCenterService';
import { insuranceBillingService } from '@/src/services/insuranceBillingService';
import { inventoryService } from '@/src/services/inventoryService';
import { treatmentService } from '@/src/services/treatmentService';
import type { PermissionCode } from '@/shared/authContracts';

class MemoryLocalStorage implements Storage {
  private map = new Map<string, string>();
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
    this.map.set(key, String(value));
  }
}

const originalLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;

beforeEach(async () => {
  const memStorage = new MemoryLocalStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: memStorage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: memStorage },
    configurable: true,
    writable: true,
  });
  setPersistenceModeOverrideForTests('demo_local');
  const seed = createDemoSeedData();
  const saveRes = await clinicStoreRepository.saveStore(seed);
  assert.equal(saveRes.ok, true, saveRes.error);
});

afterEach(() => {
  setPersistenceModeOverrideForTests(null);
  if (originalLocalStorage === undefined) {
    delete (globalThis as { localStorage?: Storage }).localStorage;
  } else {
    (globalThis as { localStorage?: Storage }).localStorage = originalLocalStorage;
  }
});

describe('HT-DEV-CZ-EST-002 — Functional Stabilization Regressions', () => {
  it('F-01: clears optional location/room/insurance on updateAppointment and invalidates stale room on location change', async () => {
    const storeRes = await clinicStoreRepository.getStore();
    assert.equal(storeRes.ok, true);
    const store = storeRes.data!;

    const patient = store.patients[0];
    const professional = store.professionals[0];
    const locations = (store.serviceLocations ?? []).filter(
      (l) => l.organizationId === store.selectedOrganizationId && l.active
    );
    assert.ok(locations.length >= 2, 'Seed must contain at least 2 active service locations');

    const loc1 = locations[0];
    const loc2 = locations[1];
    const roomLoc1 = (store.careRooms ?? []).find(
      (r) =>
        r.organizationId === store.selectedOrganizationId &&
        r.serviceLocationId === loc1.id &&
        r.active
    );
    assert.ok(roomLoc1, 'Seed must contain an active room in loc1');

    const patientIns = (store.patientInsurances ?? []).find(
      (pi) => pi.organizationId === store.selectedOrganizationId
    );
    const targetPatientId = patientIns ? patientIns.patientId : patient.id;
    const futureDate = addDaysToIsoDate(getTodayIsoDate(store.clinics[0].timezone), 14);

    const created = await clinicService.createAppointment({
      patientId: targetPatientId,
      professionalId: professional.id,
      date: futureDate,
      startTime: '14:00',
      endTime: '14:30',
      type: 'consulta',
      status: 'agendado',
      notes: 'Teste F-01',
      serviceLocationId: loc1.id,
      roomId: roomLoc1.id,
      billingType: patientIns ? 'convenio' : 'particular',
      patientInsuranceId: patientIns?.id,
    });
    assert.equal(created.ok, true, created.error);
    const appt = created.data!;
    assert.equal(appt.serviceLocationId, loc1.id);
    assert.equal(appt.roomId, roomLoc1.id);

    // 1. Omitting optional keys preserves existing location and room
    const kept = await clinicService.updateAppointment(appt.id, {
      patientId: appt.patientId,
      professionalId: appt.professionalId,
      date: appt.date,
      startTime: appt.startTime,
      endTime: appt.endTime,
      type: appt.type,
      status: 'confirmado',
      notes: appt.notes,
    });
    assert.equal(kept.ok, true, kept.error);
    assert.equal(kept.data!.serviceLocationId, loc1.id);
    assert.equal(kept.data!.roomId, roomLoc1.id);

    // 2. Switching serviceLocationId without specifying roomId clears mismatched room from loc1
    const moved = await clinicService.updateAppointment(appt.id, {
      patientId: appt.patientId,
      professionalId: appt.professionalId,
      date: appt.date,
      startTime: appt.startTime,
      endTime: appt.endTime,
      type: appt.type,
      status: 'confirmado',
      notes: appt.notes,
      serviceLocationId: loc2.id,
    });
    assert.equal(moved.ok, true, moved.error);
    assert.equal(moved.data!.serviceLocationId, loc2.id);
    assert.equal(moved.data!.roomId, undefined);

    // 3. Explicitly passing undefined clears serviceLocationId and switching to particular clears patientInsuranceId
    const cleared = await clinicService.updateAppointment(appt.id, {
      patientId: appt.patientId,
      professionalId: appt.professionalId,
      date: appt.date,
      startTime: appt.startTime,
      endTime: appt.endTime,
      type: appt.type,
      status: 'confirmado',
      notes: appt.notes,
      serviceLocationId: undefined,
      roomId: undefined,
      billingType: 'particular',
      patientInsuranceId: patientIns?.id,
    });
    assert.equal(cleared.ok, true, cleared.error);
    assert.equal(cleared.data!.serviceLocationId, undefined);
    assert.equal(cleared.data!.roomId, undefined);
    assert.equal(cleared.data!.billingType, 'particular');
    assert.equal(cleared.data!.patientInsuranceId, undefined);
  });

  it('F-04: enforces clinical_records.create permission in clinicService.saveClinicalNote', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const readOnlyPerms: PermissionCode[] = ['patients.view', 'clinical_records.view'];
    const clinicalPerms: PermissionCode[] = ['patients.view', 'clinical_records.view', 'clinical_records.create'];

    const denied = await clinicService.saveClinicalNote({
      input: {
        patientId: patient.id,
        professionalId: professional.id,
        dateTime: new Date().toISOString(),
        reason: 'Tentativa sem permissão',
        evolutionDescription: 'Não deve ser salvo.',
        conduct: 'N/A',
        guidance: '',
        complementaryNotes: '',
      },
      finalize: false,
      effectivePermissions: readOnlyPerms,
    });
    assert.equal(denied.ok, false);
    assert.match(denied.error ?? '', /Permissão insuficiente/i);

    const allowed = await clinicService.saveClinicalNote({
      input: {
        patientId: patient.id,
        professionalId: professional.id,
        dateTime: new Date().toISOString(),
        reason: 'Evolução autorizada',
        evolutionDescription: 'Paciente em acompanhamento demonstrativo.',
        conduct: 'Manter acompanhamento.',
        guidance: '',
        complementaryNotes: '',
      },
      finalize: false,
      effectivePermissions: clinicalPerms,
    });
    assert.equal(allowed.ok, true, allowed.error);
    assert.equal(allowed.data!.status, 'draft');
  });

  it('F-06: blocks invalid budget status transitions and populates acceptance totals on valid acceptance', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const today = getTodayIsoDate(store.clinics[0].timezone);
    const financePerms: PermissionCode[] = ['finance.manage_budgets'];

    const created = await clinicService.createBudget(
      {
        patientId: patient.id,
        professionalId: professional.id,
        title: 'Orçamento Estabilização EST-002',
        status: 'apresentado',
        issueDate: today,
        items: [
          {
            nameSnapshot: 'Avaliação Clínica Demo',
            quantity: 1,
            unitPriceCents: 35000,
            discountCents: 5000,
          },
        ],
        globalDiscountCents: 0,
      },
      { effectivePermissions: financePerms }
    );
    assert.equal(created.ok, true, created.error);
    const budget = created.data!;

    // Cancel first, then attempt direct acceptance -> must fail
    const canceled = await clinicService.updateBudgetStatus(budget.id, 'cancelado', {
      effectivePermissions: financePerms,
    });
    assert.equal(canceled.ok, true, canceled.error);

    const acceptCanceled = await clinicService.updateBudgetStatus(budget.id, 'aceito', {
      effectivePermissions: financePerms,
    });
    assert.equal(acceptCanceled.ok, false);
    assert.match(acceptCanceled.error ?? '', /cancelados, recusados ou expirados/i);

    // Create a fresh open budget, accept it, verify totals populated, then try reverting to rascunho -> must fail
    const created2 = await clinicService.createBudget(
      {
        patientId: patient.id,
        professionalId: professional.id,
        title: 'Orçamento Aceite Válido EST-002',
        status: 'em_negociacao',
        issueDate: today,
        items: [
          {
            nameSnapshot: 'Procedimento Demo',
            quantity: 2,
            unitPriceCents: 20000,
            discountCents: 0,
          },
        ],
        globalDiscountCents: 0,
      },
      { effectivePermissions: financePerms }
    );
    assert.equal(created2.ok, true, created2.error);
    const budget2 = created2.data!;

    const accepted = await clinicService.updateBudgetStatus(budget2.id, 'aceito', {
      effectivePermissions: financePerms,
    });
    assert.equal(accepted.ok, true, accepted.error);
    assert.equal(accepted.data!.acceptedTotalCents, 40000);
    assert.deepEqual(accepted.data!.acceptedItemIds, budget2.items.map((it) => it.id));

    const reverted = await clinicService.updateBudgetStatus(budget2.id, 'rascunho', {
      effectivePermissions: financePerms,
    });
    assert.equal(reverted.ok, false);
    assert.match(reverted.error ?? '', /já aceito não pode retornar/i);
  });

  it('F-07: blocks completing a stage of a canceled treatment plan', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const plan = (store.treatmentPlans ?? []).find(
      (p) =>
        p.organizationId === store.selectedOrganizationId &&
        p.status !== 'cancelado' &&
        p.stages.some((s) => s.status !== 'realizada' && s.status !== 'cancelada')
    );
    assert.ok(plan, 'Seed must contain an active treatment plan with an open stage');
    const openStage = plan.stages.find(
      (s) => s.status !== 'realizada' && s.status !== 'cancelada'
    )!;

    // Mark plan as cancelado in store
    const updatedStore = {
      ...store,
      treatmentPlans: (store.treatmentPlans ?? []).map((p) =>
        p.id === plan.id ? { ...p, status: 'cancelado' as const } : p
      ),
    };
    assert.equal((await clinicStoreRepository.saveStore(updatedStore)).ok, true);

    const completeRes = await treatmentService.completeTreatmentPlanStage(plan.id, openStage.id);
    assert.equal(completeRes.ok, false);
    assert.match(completeRes.error ?? '', /plano de tratamento cancelado/i);
  });

  it('F-08: validates cross-patient links and chronological dates in inventory execution and external withdrawals', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const [patientA, patientB] = store.patients;
    assert.ok(patientA && patientB && patientA.id !== patientB.id);
    const professional = store.professionals[0];
    const procedure = store.procedures[0];
    const today = getTodayIsoDate(store.clinics[0].timezone);
    const actor = { professionalId: professional.id, name: store.users[0].name };
    const invPerms: PermissionCode[] = ['inventory.manage'];

    // Appointment belonging to patientB
    const apptB = store.appointments.find((a) => a.patientId === patientB.id);
    assert.ok(apptB, 'Seed must have an appointment for patientB');

    const crossPatientExec = await inventoryService.confirmProcedureMaterialConsumption(
      {
        patientId: patientA.id,
        professionalId: professional.id,
        procedureId: procedure.id,
        appointmentId: apptB.id,
        executedAt: today,
        explicitConfirmation: true,
        items: [
          {
            ownership: 'clinica',
            descriptionSnapshot: 'Luva nitrílica demo',
            unit: 'unidade',
            actualQty: 2,
          },
        ],
      },
      actor,
      { effectivePermissions: invPerms }
    );
    assert.equal(crossPatientExec.ok, false);
    assert.match(crossPatientExec.error ?? '', /outro paciente/i);

    // External withdrawal: expectedReturnDate before withdrawalDate -> rejected
    const locations = (store.inventoryLocations ?? []).filter(
      (l) => l.organizationId === store.selectedOrganizationId && l.active
    );
    const product = (store.inventoryProducts ?? []).find(
      (p) => p.organizationId === store.selectedOrganizationId && p.active
    );
    assert.ok(locations.length >= 2 && product, 'Seed must have >=2 inventory locations and 1 product');

    const badReturnDate = await inventoryService.createExternalMaterialWithdrawal(
      {
        sourceLocationId: locations[0].id,
        externalLocationId: locations[1].id,
        professionalId: professional.id,
        withdrawalDate: today,
        expectedReturnDate: addDaysToIsoDate(today, -3),
        justification: 'Teste cronologia inversa',
        items: [{ productId: product.id, ownership: 'clinica', quantity: 1 }],
      },
      actor,
      { effectivePermissions: invPerms }
    );
    assert.equal(badReturnDate.ok, false);
    assert.match(badReturnDate.error ?? '', /anterior à data de retirada/i);

    // External withdrawal: cross-patient appointmentId -> rejected
    const crossPatientWithdrawal = await inventoryService.createExternalMaterialWithdrawal(
      {
        sourceLocationId: locations[0].id,
        externalLocationId: locations[1].id,
        professionalId: professional.id,
        patientId: patientA.id,
        appointmentId: apptB.id,
        withdrawalDate: today,
        expectedReturnDate: addDaysToIsoDate(today, 2),
        justification: 'Teste vínculo cruzado',
        items: [{ productId: product.id, ownership: 'clinica', quantity: 1 }],
      },
      actor,
      { effectivePermissions: invPerms }
    );
    assert.equal(crossPatientWithdrawal.ok, false);
    assert.match(crossPatientWithdrawal.error ?? '', /outro paciente/i);

    // Reconciling an existing open withdrawal with reconciledDate < withdrawalDate -> rejected
    const existingWithdrawal = (store.externalMaterialWithdrawals ?? []).find(
      (w) =>
        w.organizationId === store.selectedOrganizationId &&
        w.status !== 'conciliado' &&
        w.status !== 'cancelado'
    );
    if (existingWithdrawal) {
      const badReconcile = await inventoryService.reconcileExternalMaterialWithdrawal(
        existingWithdrawal.id,
        {
          reconciledDate: addDaysToIsoDate(existingWithdrawal.withdrawalDate, -1),
          items: existingWithdrawal.items.map((it) => ({
            withdrawalItemId: it.id,
            consumedQty: 0,
            returnedQty: it.withdrawnQty,
            lossQty: 0,
          })),
        },
        actor,
        { effectivePermissions: invPerms }
      );
      assert.equal(badReconcile.ok, false);
      assert.match(badReconcile.error ?? '', /anterior à data da retirada/i);
    }
  });

  it('F-09: blocks recording glosa on a canceled guide and blocks opening appeal on a closed glosa', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const guide = (store.insuranceGuides ?? []).find(
      (g) => g.organizationId === store.selectedOrganizationId && g.items.length > 0
    );
    assert.ok(guide, 'Seed must contain at least one insurance guide with items');
    const item = guide.items[0];
    const insPerms: PermissionCode[] = ['insurance.glosas.manage', 'insurance.appeals.manage'];

    // Set guide to cancelada and verify recordGlosa rejects without reviving it
    const storeWithCanceledGuide = {
      ...store,
      insuranceGuides: (store.insuranceGuides ?? []).map((g) =>
        g.id === guide.id ? { ...g, status: 'cancelada' as const } : g
      ),
    };
    assert.equal((await clinicStoreRepository.saveStore(storeWithCanceledGuide)).ok, true);

    const glosaOnCanceled = await insuranceBillingService.recordGlosa(
      {
        guideId: guide.id,
        guideItemId: item.id,
        approvedValueCents: 0,
        reasonDescription: 'Tentativa em guia cancelada',
        responsibleName: 'Faturamento Demo',
      },
      { effectivePermissions: insPerms }
    );
    assert.equal(glosaOnCanceled.ok, false);
    assert.match(glosaOnCanceled.error ?? '', /guia cancelada/i);

    const afterStore = (await clinicStoreRepository.getStore()).data!;
    const reloadedGuide = (afterStore.insuranceGuides ?? []).find((g) => g.id === guide.id)!;
    assert.equal(reloadedGuide.status, 'cancelada');

    // Closed glosa cannot receive new appeals
    const existingGlosa = (afterStore.glosaRecords ?? []).find(
      (gl) => gl.organizationId === afterStore.selectedOrganizationId
    );
    assert.ok(existingGlosa, 'Seed must contain at least one glosa record');

    const storeWithClosedGlosa = {
      ...afterStore,
      glosaRecords: (afterStore.glosaRecords ?? []).map((gl) =>
        gl.id === existingGlosa.id ? { ...gl, status: 'glosa_definitiva' as const } : gl
      ),
    };
    assert.equal((await clinicStoreRepository.saveStore(storeWithClosedGlosa)).ok, true);

    const appealOnClosed = await insuranceBillingService.createGlosaAppeal(
      {
        glosaId: existingGlosa.id,
        contestedValueCents: existingGlosa.glosaValueCents,
        documentationSummary: 'Recurso indevido após encerramento',
        responsibleName: 'Faturamento Demo',
      },
      { effectivePermissions: insPerms }
    );
    assert.equal(appealOnClosed.ok, false);
    assert.match(appealOnClosed.error ?? '', /glosa já encerrada/i);
  });

  it('F-10: enforces documents.finalize strictly without allowing documents.generate to finalize drafts', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const generateOnlyPerms: PermissionCode[] = ['documents.view', 'documents.generate'];
    const finalizePerms: PermissionCode[] = ['documents.view', 'documents.generate', 'documents.finalize'];

    const draftRes = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      category: 'clinical_document',
      documentType: 'declaracao_demo',
      title: 'Declaração de Comparecimento EST-002',
      content: 'Declaro para fins demonstrativos que o paciente compareceu.',
      finalize: false,
      effectivePermissions: generateOnlyPerms,
    });
    assert.equal(draftRes.ok, true, draftRes.error);
    const draft = draftRes.data!;
    assert.equal(draft.status, 'draft');

    // Trying to finalize with only documents.generate -> must fail
    const deniedFinalize = await documentCenterService.finalizeDraftDocument(
      draft.id,
      professional.name,
      generateOnlyPerms
    );
    assert.equal(deniedFinalize.ok, false);
    assert.match(deniedFinalize.error ?? '', /Permissão insuficiente/i);

    // Finalizing with documents.finalize -> must succeed
    const allowedFinalize = await documentCenterService.finalizeDraftDocument(
      draft.id,
      professional.name,
      finalizePerms
    );
    assert.equal(allowedFinalize.ok, true, allowedFinalize.error);
    assert.equal(allowedFinalize.data!.status, 'finalized');
  });
});
