import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { resolveEffectivePermissions } from '@/shared/rbacCatalog';
import { SessionProvider } from '@/src/app/SessionContext';
import { ToastProvider } from '@/src/app/ToastContext';
import { createDemoSeedData } from '@/src/data/seedData';
import {
  NEUTRAL_CLINICAL_NOTE_TEMPLATES,
  buildConsultationRecordUrl,
  buildEncounterWorkspaceUrl,
  evaluateAppointmentEncounterActions,
  evaluateEncounterDocumentationCompleteness,
  findExistingEncounterDraftNote,
  resolveEncounterPermissions,
} from '@/src/domain/encounterWorkflowRules';
import { ClinicDataProvider } from '@/src/hooks/useClinicData';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { AppointmentDetailModal } from '@/src/modules/appointments/AppointmentDetailModal';
import { SharedClinicalWorkspace } from '@/src/modules/clinical-records/SharedClinicalWorkspace';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import { clinicService } from '@/src/services/clinicService';
import { Appointment, StorageSchemaV1 } from '@/src/types/models';

const TEST_ORG_B_ID = '00000000-0000-4000-8000-00000000b901';
const TEST_CLINIC_B_ID = '00000000-0000-4000-8000-00000000b902';

function createMemoryStorageHarness() {
  let store: StorageSchemaV1 = createDemoSeedData();
  let failNextSaveMessage: string | null = null;

  const originalGetStore = clinicStoreRepository.getStore.bind(clinicStoreRepository);
  const originalInitializeIfEmpty =
    clinicStoreRepository.initializeIfEmpty.bind(clinicStoreRepository);
  const originalSaveStore = clinicStoreRepository.saveStore.bind(clinicStoreRepository);

  clinicStoreRepository.getStore = async () => ({
    ok: true,
    data: structuredClone(store),
  });

  clinicStoreRepository.initializeIfEmpty = async () => ({
    ok: true,
    data: structuredClone(store),
  });

  clinicStoreRepository.saveStore = async (next: StorageSchemaV1) => {
    if (failNextSaveMessage) {
      const msg = failNextSaveMessage;
      failNextSaveMessage = null;
      return { ok: false, error: msg };
    }
    store = structuredClone(next);
    return { ok: true, data: structuredClone(store) };
  };

  return {
    getRawStore: () => store,
    setRawStore: (next: StorageSchemaV1) => {
      store = structuredClone(next);
    },
    failNextSaveWith: (message: string) => {
      failNextSaveMessage = message;
    },
    restore: () => {
      clinicStoreRepository.getStore = originalGetStore;
      clinicStoreRepository.initializeIfEmpty = originalInitializeIfEmpty;
      clinicStoreRepository.saveStore = originalSaveStore;
    },
  };
}

describe('Clinorbe — HT-DEV-CZ-I004: Fluxo Agenda -> Prontuário -> Evolução -> Conclusão (v0.12.14)', () => {
  let harness: ReturnType<typeof createMemoryStorageHarness>;

  beforeEach(() => {
    setPersistenceModeOverrideForTests('demo_local');
    harness = createMemoryStorageHarness();
  });

  afterEach(() => {
    setPersistenceModeOverrideForTests(null);
    harness.restore();
  });

  it('1. inicia atendimento válido (agendado/confirmado -> em_atendimento), é idempotente quando já em_atendimento e Abrir prontuário nunca altera status', async () => {
    const raw = harness.getRawStore();
    const targetAppt = raw.appointments.find(
      (a) =>
        a.organizationId === raw.selectedOrganizationId &&
        a.clinicId === raw.selectedClinicId &&
        (a.status === 'agendado' || a.status === 'confirmado')
    );
    assert.ok(targetAppt, 'Deve existir agendamento agendado/confirmado na seed');

    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });

    // Abrir prontuário apenas monta URL de consulta sem alterar status do agendamento
    const consultUrl = buildConsultationRecordUrl({
      patientId: targetAppt.patientId,
      from: 'agenda',
    });
    assert.equal(consultUrl, `/pacientes/${targetAppt.patientId}?tab=prontuario&from=agenda`);
    const beforeStart = harness.getRawStore().appointments.find((a) => a.id === targetAppt.id)!;
    assert.equal(beforeStart.status, targetAppt.status);

    const actionsBefore = evaluateAppointmentEncounterActions(
      beforeStart,
      resolveEncounterPermissions(clinicianPerms)
    );
    assert.equal(actionsBefore.canStartEncounter, true);
    assert.equal(actionsBefore.canContinueEncounter, false);
    assert.equal(actionsBefore.canCompleteEncounter, false);
    assert.equal(actionsBefore.canOpenClinicalRecord, true);

    // Iniciar atendimento transita para em_atendimento
    const startRes = await clinicService.startEncounter(targetAppt.id, {
      actorProfessionalId: targetAppt.professionalId,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(startRes.ok, true);
    assert.equal(startRes.data?.status, 'em_atendimento');
    assert.ok(startRes.data?.encounterStartedAt);
    assert.equal(startRes.data?.encounterHistory?.length, 1);
    assert.equal(startRes.data?.encounterHistory?.[0].action, 'started');

    // Chamada repetida em atendimento já iniciado é idempotente e não duplica histórico
    const repeatStartRes = await clinicService.startEncounter(targetAppt.id, {
      actorProfessionalId: targetAppt.professionalId,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(repeatStartRes.ok, true);
    assert.equal(repeatStartRes.data?.status, 'em_atendimento');
    assert.equal(repeatStartRes.data?.encounterHistory?.length, 1);

    const actionsInProgress = evaluateAppointmentEncounterActions(
      repeatStartRes.data!,
      resolveEncounterPermissions(clinicianPerms)
    );
    assert.equal(actionsInProgress.canStartEncounter, false);
    assert.equal(actionsInProgress.canContinueEncounter, true);
    assert.equal(actionsInProgress.canCompleteEncounter, true);

    const encounterUrl = buildEncounterWorkspaceUrl({
      patientId: targetAppt.patientId,
      appointmentId: targetAppt.id,
      area: 'evolucoes',
      from: 'agenda',
    });
    assert.match(encounterUrl, new RegExp(`appointmentId=${targetAppt.id}`));
  });

  it('2. rejeita início/conclusão para cancelado, não compareceu, já concluído, outro tenant e perfis sem permissão clínica', async () => {
    const raw = harness.getRawStore();
    const baseAppt = raw.appointments[0];
    assert.ok(baseAppt);

    const canceledAppt: Appointment = {
      ...baseAppt,
      id: '00000000-0000-4000-8000-00000000e101',
      status: 'cancelado',
    };
    const noShowAppt: Appointment = {
      ...baseAppt,
      id: '00000000-0000-4000-8000-00000000e102',
      status: 'nao_compareceu',
    };
    const completedAppt: Appointment = {
      ...baseAppt,
      id: '00000000-0000-4000-8000-00000000e103',
      status: 'concluido',
    };
    const crossOrgAppt: Appointment = {
      ...baseAppt,
      id: '00000000-0000-4000-8000-00000000e104',
      organizationId: TEST_ORG_B_ID,
      clinicId: TEST_CLINIC_B_ID,
      status: 'confirmado',
    };

    harness.setRawStore({
      ...raw,
      appointments: [...raw.appointments, canceledAppt, noShowAppt, completedAppt, crossOrgAppt],
    });

    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });
    const receptionistPerms = resolveEffectivePermissions({
      roleCode: 'receptionist',
      hasClinicalCareLink: false,
    });
    const adminNoClinicalPerms = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: false,
    });

    const resCanceled = await clinicService.startEncounter(canceledAppt.id, {
      effectivePermissions: clinicianPerms,
    });
    assert.equal(resCanceled.ok, false);
    assert.match(resCanceled.error ?? '', /cancelado/i);

    const resNoShow = await clinicService.startEncounter(noShowAppt.id, {
      effectivePermissions: clinicianPerms,
    });
    assert.equal(resNoShow.ok, false);

    const resCompletedStart = await clinicService.startEncounter(completedAppt.id, {
      effectivePermissions: clinicianPerms,
    });
    assert.equal(resCompletedStart.ok, false);

    const resCrossOrg = await clinicService.startEncounter(crossOrgAppt.id, {
      effectivePermissions: clinicianPerms,
    });
    assert.equal(resCrossOrg.ok, false);
    assert.match(resCrossOrg.error ?? '', /organização\/clínica ativa/i);

    const resReceptionist = await clinicService.startEncounter(baseAppt.id, {
      effectivePermissions: receptionistPerms,
    });
    assert.equal(resReceptionist.ok, false);
    assert.match(resReceptionist.error ?? '', /permissão assistencial/i);

    const resAdminNoClinical = await clinicService.startEncounter(baseAppt.id, {
      effectivePermissions: adminNoClinicalPerms,
    });
    assert.equal(resAdminNoClinical.ok, false);

    // Avaliador de ações UI também bloqueia recepção e cancelado
    assert.equal(
      evaluateAppointmentEncounterActions(
        baseAppt,
        resolveEncounterPermissions(receptionistPerms)
      ).canOpenClinicalRecord,
      false
    );
    assert.equal(
      evaluateAppointmentEncounterActions(
        canceledAppt,
        resolveEncounterPermissions(clinicianPerms)
      ).canStartEncounter,
      false
    );
  });

  it('3. vincula evolução ao atendimento (livre e SOAP), oferece modelos neutros sem achados inventados, previne rascunho duplicado e preserva evoluções avulsas/imutabilidade/retificações', async () => {
    const raw = harness.getRawStore();
    const appt = raw.appointments.find(
      (a) => a.status === 'agendado' || a.status === 'confirmado'
    )!;
    const otherPatient = raw.patients.find((p) => p.id !== appt.patientId)!;
    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });

    // Verifica modelos neutros: 5 modelos obrigatórios e nenhum achado clínico fabricado
    assert.equal(NEUTRAL_CLINICAL_NOTE_TEMPLATES.length, 5);
    const keys = NEUTRAL_CLINICAL_NOTE_TEMPLATES.map((t) => t.key);
    assert.deepEqual(keys, ['consulta_rotina', 'retorno_clinico', 'cirurgia', 'implantodontia', 'dtm']);
    for (const tpl of NEUTRAL_CLINICAL_NOTE_TEMPLATES) {
      assert.doesNotMatch(
        `${tpl.freeText.evolutionDescription} ${tpl.soap.objective}`,
        /(sem alterações|normocorad|normalidade|ausência de dor|afebril)/i,
        'Modelos neutros nunca devem conter achados clínicos inventados ou presunção de normalidade'
      );
    }

    await clinicService.startEncounter(appt.id, {
      actorProfessionalId: appt.professionalId,
      effectivePermissions: clinicianPerms,
    });

    // Primeiro clique salva rascunho vinculado ao atendimento
    const firstDraft = await clinicService.saveClinicalNote({
      input: {
        patientId: appt.patientId,
        professionalId: appt.professionalId,
        appointmentId: appt.id,
        dateTime: '2026-06-15T10:05',
        reason: 'Consulta de avaliação',
        evolutionFormat: 'soap',
        soap: {
          subjective: 'Relato sintético de sensibilidade',
          objective: 'Exame clínico registrado',
          assessment: 'Impressão descritiva inicial',
          plan: 'Acompanhamento planejado',
        },
        evolutionDescription: '',
        conduct: '',
        guidance: 'Orientações de higiene',
        complementaryNotes: '',
        templateKey: 'consulta_rotina',
      },
      finalize: false,
      preventDuplicateDraftForAppointment: true,
    });
    assert.equal(firstDraft.ok, true);
    assert.equal(firstDraft.data?.appointmentId, appt.id);
    assert.equal(firstDraft.data?.status, 'draft');

    // Clique repetido com preventDuplicateDraftForAppointment: true retoma o mesmo rascunho em vez de duplicar
    const secondClickDraft = await clinicService.saveClinicalNote({
      input: {
        patientId: appt.patientId,
        professionalId: appt.professionalId,
        appointmentId: appt.id,
        dateTime: '2026-06-15T10:12',
        reason: 'Consulta de avaliação (atualizado)',
        evolutionFormat: 'soap',
        soap: {
          subjective: 'Relato atualizado pelo profissional',
          objective: 'Exame clínico complementado',
          assessment: 'Impressão descritiva atualizada',
          plan: 'Plano revisado',
        },
        evolutionDescription: '',
        conduct: '',
        guidance: 'Orientações de higiene',
        complementaryNotes: '',
        templateKey: 'consulta_rotina',
      },
      finalize: false,
      preventDuplicateDraftForAppointment: true,
    });
    assert.equal(secondClickDraft.ok, true);
    assert.equal(secondClickDraft.data?.id, firstDraft.data?.id);

    const linkedDrafts = harness
      .getRawStore()
      .clinicalNotes.filter((n) => n.appointmentId === appt.id && n.status === 'draft');
    assert.equal(linkedDrafts.length, 1);

    // Helper findExistingEncounterDraftNote localiza exatamente esse rascunho
    const foundDraft = findExistingEncounterDraftNote(harness.getRawStore().clinicalNotes, {
      organizationId: raw.selectedOrganizationId,
      clinicId: raw.selectedClinicId,
      patientId: appt.patientId,
      appointmentId: appt.id,
    });
    assert.equal(foundDraft?.id, firstDraft.data?.id);

    // Evolução avulsa (sem appointmentId) continua funcionando e preservando histórico distinto
    const standaloneNote = await clinicService.saveClinicalNote({
      input: {
        patientId: appt.patientId,
        professionalId: appt.professionalId,
        dateTime: '2026-06-15T11:00',
        reason: 'Registro clínico avulso',
        evolutionFormat: 'livre',
        evolutionDescription: 'Contato telefônico pós-consulta registrado.',
        conduct: 'Reforçadas orientações prévias.',
        guidance: '',
        complementaryNotes: '',
      },
      finalize: true,
    });
    assert.equal(standaloneNote.ok, true);
    assert.equal(standaloneNote.data?.appointmentId, undefined);

    // Impede reatribuição de paciente no rascunho existente
    const reassignRes = await clinicService.saveClinicalNote({
      noteId: firstDraft.data!.id,
      input: {
        patientId: otherPatient.id,
        professionalId: appt.professionalId,
        appointmentId: appt.id,
        dateTime: '2026-06-15T10:15',
        reason: 'Tentativa de reatribuição',
        evolutionFormat: 'livre',
        evolutionDescription: 'Texto',
        conduct: 'Conduta',
        guidance: '',
        complementaryNotes: '',
      },
      finalize: false,
    });
    assert.equal(reassignRes.ok, false);
    assert.match(reassignRes.error ?? '', /reatribuir/i);

    // Finaliza evolução vinculada, bloqueia sobrescrita e permite retificação vinculada
    const finalizedRes = await clinicService.saveClinicalNote({
      noteId: firstDraft.data!.id,
      input: {
        patientId: appt.patientId,
        professionalId: appt.professionalId,
        appointmentId: appt.id,
        dateTime: '2026-06-15T10:20',
        reason: 'Consulta finalizada',
        evolutionFormat: 'soap',
        soap: {
          subjective: 'Relato final',
          objective: 'Achados finais',
          assessment: 'Síntese final',
          plan: 'Conduta final',
        },
        evolutionDescription: '',
        conduct: '',
        guidance: 'Orientações finais',
        complementaryNotes: '',
      },
      finalize: true,
    });
    assert.equal(finalizedRes.ok, true);
    assert.equal(finalizedRes.data?.status, 'finalized');
    assert.equal(finalizedRes.data?.professionalId, appt.professionalId);

    const overwriteRes = await clinicService.saveClinicalNote({
      noteId: finalizedRes.data!.id,
      input: {
        patientId: appt.patientId,
        professionalId: appt.professionalId,
        appointmentId: appt.id,
        dateTime: '2026-06-15T10:25',
        reason: 'Tentativa sobrescrita',
        evolutionFormat: 'livre',
        evolutionDescription: 'Alteração indevida',
        conduct: 'Conduta',
        guidance: '',
        complementaryNotes: '',
      },
      finalize: true,
    });
    assert.equal(overwriteRes.ok, false);

    const amendRes = await clinicService.saveClinicalNote({
      parentNoteId: finalizedRes.data!.id,
      input: {
        patientId: appt.patientId,
        professionalId: appt.professionalId,
        appointmentId: appt.id,
        dateTime: '2026-06-15T10:30',
        reason: 'Retificação — complemento de conduta',
        evolutionFormat: 'livre',
        evolutionDescription: 'Complemento registrado preservando o original.',
        conduct: 'Mantida conduta principal com esclarecimento adicional.',
        guidance: '',
        complementaryNotes: '',
      },
      finalize: true,
    });
    assert.equal(amendRes.ok, true);
    assert.equal(amendRes.data?.isRectification, true);
    assert.equal(amendRes.data?.parentNoteId, finalizedRes.data!.id);
  });

  it('4. conclusão de atendimento avisa documentação incompleta, mantém rascunhos separados, não gera financeiro/estoque/consentimento/procedimentos e bloqueia conclusão duplicada', async () => {
    const raw = harness.getRawStore();
    const appt = raw.appointments.find(
      (a) => a.status === 'agendado' || a.status === 'confirmado'
    )!;
    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });

    // Não permite concluir antes de iniciar
    const prematureComplete = await clinicService.completeEncounter(appt.id, {
      effectivePermissions: clinicianPerms,
    });
    assert.equal(prematureComplete.ok, false);
    assert.match(prematureComplete.error ?? '', /Em atendimento/i);

    // Inicia atendimento
    const started = await clinicService.startEncounter(appt.id, {
      actorProfessionalId: appt.professionalId,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(started.ok, true);

    // Cria rascunho de evolução NÃO finalizado
    const draftNote = await clinicService.saveClinicalNote({
      input: {
        patientId: appt.patientId,
        professionalId: appt.professionalId,
        appointmentId: appt.id,
        dateTime: '2026-06-16T09:10',
        reason: 'Rascunho em andamento',
        evolutionFormat: 'livre',
        evolutionDescription: 'Anotação parcial',
        conduct: '',
        guidance: '',
        complementaryNotes: '',
      },
      finalize: false,
    });
    assert.equal(draftNote.ok, true);

    // Avaliador de completude emite aviso claro sobre rascunho não finalizado
    const docSummary = evaluateEncounterDocumentationCompleteness({
      appointment: started.data!,
      notes: harness.getRawStore().clinicalNotes,
      formRecords: harness.getRawStore().clinicalFormRecords,
      medicalHistory: harness
        .getRawStore()
        .medicalHistories.find((m) => m.patientId === appt.patientId),
    });
    assert.equal(docSummary.draftLinkedNotesCount, 1);
    assert.ok(
      docSummary.warnings.some((w) => /rascunho/i.test(w)),
      'Deve alertar sobre rascunho não finalizado'
    );

    const beforeComplete = harness.getRawStore();
    const receivablesBefore = (beforeComplete.receivableTitles ?? []).length;
    const movementsBefore = (beforeComplete.financialMovements ?? []).length;
    const invMovementsBefore = (beforeComplete.inventoryMovements ?? []).length;
    const invPendingsBefore = (beforeComplete.inventoryConsumptionPendings ?? []).length;
    const docsBefore = (beforeComplete.clinicalDocuments ?? []).length;
    const plansSnapshotBefore = JSON.stringify(beforeComplete.treatmentPlans ?? []);

    // Concluir atendimento
    const completed = await clinicService.completeEncounter(appt.id, {
      actorProfessionalId: appt.professionalId,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(completed.ok, true);
    assert.equal(completed.data?.status, 'concluido');
    assert.ok(completed.data?.encounterCompletedAt);
    assert.equal(completed.data?.encounterHistory?.length, 2);
    assert.equal(completed.data?.encounterHistory?.[1].action, 'completed');

    const afterComplete = harness.getRawStore();
    // Rascunho NÃO foi finalizado automaticamente
    const persistedDraft = afterComplete.clinicalNotes.find((n) => n.id === draftNote.data!.id)!;
    assert.equal(persistedDraft.status, 'draft');
    // Zero efeitos colaterais indevidos
    assert.equal((afterComplete.receivableTitles ?? []).length, receivablesBefore);
    assert.equal((afterComplete.financialMovements ?? []).length, movementsBefore);
    assert.equal((afterComplete.inventoryMovements ?? []).length, invMovementsBefore);
    assert.equal((afterComplete.inventoryConsumptionPendings ?? []).length, invPendingsBefore);
    assert.equal((afterComplete.clinicalDocuments ?? []).length, docsBefore);
    assert.equal(JSON.stringify(afterComplete.treatmentPlans ?? []), plansSnapshotBefore);

    // Segunda tentativa de conclusão é bloqueada (previne eventos duplicados)
    const duplicateComplete = await clinicService.completeEncounter(appt.id, {
      actorProfessionalId: appt.professionalId,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(duplicateComplete.ok, false);
    assert.match(duplicateComplete.error ?? '', /concluído anteriormente/i);
    assert.equal(
      harness.getRawStore().appointments.find((a) => a.id === appt.id)?.encounterHistory?.length,
      2
    );
  });

  it('5. falha de persistência nunca retorna sucesso falso e modo backend retorna erro explícito sem fallback para LocalStorage', async () => {
    const raw = harness.getRawStore();
    const appt = raw.appointments.find(
      (a) => a.status === 'agendado' || a.status === 'confirmado'
    )!;
    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });

    harness.failNextSaveWith('QuotaExceededError simulado (startEncounter)');
    const failedStart = await clinicService.startEncounter(appt.id, {
      effectivePermissions: clinicianPerms,
    });
    assert.equal(failedStart.ok, false);
    assert.match(failedStart.error ?? '', /QuotaExceededError/i);
    assert.equal(
      harness.getRawStore().appointments.find((a) => a.id === appt.id)?.status,
      appt.status
    );

    // Em modo backend_dev, startEncounter e completeEncounter falham explicitamente sem tocar no LocalStorage
    setPersistenceModeOverrideForTests('backend_dev');
    const backendStart = await clinicService.startEncounter(appt.id, {
      effectivePermissions: clinicianPerms,
    });
    assert.equal(backendStart.ok, false);
    assert.match(backendStart.error ?? '', /backend|LocalStorage|incompatível/i);

    const backendComplete = await clinicService.completeEncounter(appt.id, {
      effectivePermissions: clinicianPerms,
    });
    assert.equal(backendComplete.ok, false);
    assert.match(backendComplete.error ?? '', /backend|LocalStorage|incompatível/i);
  });

  it('6. UI SSR: AppointmentDetailModal e SharedClinicalWorkspace exibem ações do fluxo clínico, cabeçalho compacto do atendimento e botão Voltar para agenda', async () => {
    const raw = harness.getRawStore();
    const appt = raw.appointments.find(
      (a) => a.status === 'agendado' || a.status === 'confirmado'
    )!;
    const inProgressAppt: Appointment = {
      ...appt,
      status: 'em_atendimento',
      encounterStartedAt: '2026-06-15T10:00:00.000Z',
    };
    const patient = raw.patients.find((p) => p.id === appt.patientId)!;

    const snapshot = (await clinicService.loadSnapshot()).data!;
    const snapshotWithInProgress = {
      ...snapshot,
      appointments: snapshot.appointments.map((a) => (a.id === appt.id ? inProgressAppt : a)),
    };

    const modalHtmlScheduled = renderToStaticMarkup(
      React.createElement(MemoryRouter, {
        children: React.createElement(ClinicDataProvider, {
          initialSnapshot: snapshot,
          children: React.createElement(SessionProvider, {
            children: React.createElement(ToastProvider, {
              children: React.createElement(AppointmentDetailModal, {
                appointment: appt,
                onClose: () => {},
                onEdit: () => {},
              }),
            }),
          }),
        }),
      })
    );
    assert.match(modalHtmlScheduled, /Iniciar atendimento/);
    assert.match(modalHtmlScheduled, /Abrir prontuário/);

    const modalHtmlInProgress = renderToStaticMarkup(
      React.createElement(MemoryRouter, {
        children: React.createElement(ClinicDataProvider, {
          initialSnapshot: snapshotWithInProgress,
          children: React.createElement(SessionProvider, {
            children: React.createElement(ToastProvider, {
              children: React.createElement(AppointmentDetailModal, {
                appointment: inProgressAppt,
                onClose: () => {},
                onEdit: () => {},
              }),
            }),
          }),
        }),
      })
    );
    assert.match(modalHtmlInProgress, /Continuar atendimento/);
    assert.match(modalHtmlInProgress, /Abrir prontuário/);

    const workspaceHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, {
        children: React.createElement(ClinicDataProvider, {
          initialSnapshot: snapshotWithInProgress,
          children: React.createElement(SessionProvider, {
            children: React.createElement(ToastProvider, {
              children: React.createElement(SharedClinicalWorkspace, {
                patient,
                initialArea: 'evolucoes',
                encounterAppointment: inProgressAppt,
                returnToAgendaUrl: '/agenda',
              }),
            }),
          }),
        }),
      })
    );
    assert.match(workspaceHtml, /data-testid="encounter-context-header"/);
    assert.match(workspaceHtml, /Concluir atendimento/);
    assert.match(workspaceHtml, /Voltar para agenda/);
    assert.match(workspaceHtml, /Nova evolução do atendimento/);
    assert.match(workspaceHtml, new RegExp(patient.internalCode));
  });
});
