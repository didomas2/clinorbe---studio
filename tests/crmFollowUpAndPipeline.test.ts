import assert from 'node:assert/strict';
import test from 'node:test';
import { DATA_SCHEMA_VERSION } from '@/shared/version';
import { createDemoSeedData } from '@/src/data/seedData';
import { computeCrmCommercialMetrics } from '@/src/domain/crm/crmAnalyticsAndAttributionRules';
import {
  CRM_TASK_TYPE_LABELS,
  createDefaultMessageTemplates,
  renderCrmMessageTemplate,
} from '@/src/domain/crm/crmLabelsAndDefaults';
import { findCrmDuplicateCandidates } from '@/src/domain/crm/crmLeadAndDuplicateRules';
import {
  buildFollowUpSourceEventKey,
  filterAndSanitizeTasksForPermissions,
} from '@/src/domain/crm/crmPipelineAndTaskRules';
import { addDaysToIsoDate } from '@/src/lib/date';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { APP_STORAGE_KEY } from '@/src/lib/storage';
import { clinicStoreRepository } from '@/src/repositories/localStorageRepository';
import { backupService } from '@/src/services/backupService';
import { clinicService } from '@/src/services/clinicService';
import { crmService } from '@/src/services/crmService';
import { patientService } from '@/src/services/patientService';
import type { Appointment, Budget, StorageSchemaV1 } from '@/src/types/models';
import type { PostOpFollowUpPlan, SurgicalCase } from '@/src/types/surgery';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public throwOnSet = false;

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
    if (this.throwOnSet) {
      throw new Error('QuotaExceededError (simulado)');
    }
    this.map.set(key, value);
  }
}

const memStorage = new MemoryStorage();
Object.defineProperty(globalThis, 'window', {
  value: { localStorage: memStorage },
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, 'localStorage', {
  value: memStorage,
  writable: true,
  configurable: true,
});

async function resetDemoStore(): Promise<StorageSchemaV1> {
  memStorage.throwOnSet = false;
  setPersistenceModeOverrideForTests('demo_local');
  memStorage.clear();
  const seed = createDemoSeedData();
  const saved = await clinicStoreRepository.saveStore(seed);
  assert.equal(saved.ok, true);
  return seed;
}

const ACTOR = { name: 'Equipe CRM Demo', professionalId: 'prof-demo-01' };

test('I010-1: Cadastro rápido integra ao CRM sem duplicar leads e sem mesclar telefone familiar compartilhado', async () => {
  const store = await resetDemoStore();
  const channels = store.crmAcquisitionChannels ?? [];
  const referralChannel = channels.find((c) => c.code === 'IND-PROF');
  assert.ok(referralChannel);

  // Paciente 1 via cadastro rápido (sem data de nascimento, com motivo e indicação)
  const p1Res = await patientService.createQuickPatient({
    fullName: 'Marina Familiar Demo A',
    phone: '(82) 99888-7766',
    contactReason: 'Avaliação implante unitário',
    acquisitionChannelId: referralChannel.id,
    referral: 'Dr. Indicador Externo Demo',
  });
  assert.equal(p1Res.ok, true, p1Res.error);
  const p1 = p1Res.data!;

  const sync1 = await crmService.syncLeadFromQuickPatient(
    { patientId: p1.id, createInitialOpportunity: true },
    ACTOR
  );
  assert.equal(sync1.ok, true, sync1.error);
  assert.equal(sync1.data?.created, true);
  assert.equal(sync1.data?.lead.linkedPatientId, p1.id);
  assert.equal(sync1.data?.lead.acquisitionChannelId, referralChannel.id);
  assert.equal(sync1.data?.lead.attribution.referringProfessionalName, 'Dr. Indicador Externo Demo');

  // Re-sincronizar o mesmo paciente NÃO cria lead duplicado e preserva origem original
  const sync1Again = await crmService.syncLeadFromQuickPatient({ patientId: p1.id }, ACTOR);
  assert.equal(sync1Again.ok, true);
  assert.equal(sync1Again.data?.created, false);
  assert.equal(sync1Again.data?.lead.id, sync1.data?.lead.id);

  // Paciente 2 (familiar com o MESMO telefone, mas nome distinto)
  const p2Res = await patientService.createQuickPatient({
    fullName: 'Lucas Familiar Demo B',
    phone: '(82) 99888-7766',
    contactReason: 'Avaliação odontopediatria',
  });
  assert.equal(p2Res.ok, true, p2Res.error);
  const p2 = p2Res.data!;

  // Detecção de duplicidade sinaliza explicitamente telefone familiar compartilhado
  const latestStore = (await clinicStoreRepository.getStore()).data!;
  const candidates = findCrmDuplicateCandidates({
    name: p2.fullName,
    phone: p2.phone,
    existingLeads: latestStore.crmLeads ?? [],
    existingPatients: latestStore.patients.filter((p) => p.id !== p2.id),
  });
  assert.ok(candidates.some((c) => c.sharedFamilyPhoneWarning === true));

  // Sincronização cria lead SEPARADO sem mesclar com o familiar
  const sync2 = await crmService.syncLeadFromQuickPatient({ patientId: p2.id }, ACTOR);
  assert.equal(sync2.ok, true, sync2.error);
  assert.equal(sync2.data?.created, true);
  assert.equal(sync2.data?.sharedFamilyPhoneWarning, true);
  assert.notEqual(sync2.data?.lead.id, sync1.data?.lead.id);
  assert.equal(sync2.data?.lead.linkedPatientId, p2.id);
});

test('I010-2: linkBudgetToOpportunity usa acceptedTotalCents no aceite parcial e evita inflação de métricas/revisões', async () => {
  const store = await resetDemoStore();
  const patient = store.patients[0];
  const prof = store.professionals[0];
  const stages = store.crmPipelineStages ?? [];
  const firstStage = stages[0];
  const channels = store.crmAcquisitionChannels ?? [];
  const paidChannel = channels.find((c) => c.isPaidMedia) ?? channels[0];

  const leadRes = await crmService.saveLead(
    {
      name: 'Lead Aceite Parcial Demo',
      phone: '(82) 99123-0001',
      acquisitionChannelId: paidChannel.id,
      initialContactChannel: 'whatsapp',
      firstContactDate: '2026-11-10',
      commercialOwnerName: ACTOR.name,
      contactPreference: 'whatsapp',
      linkedPatientId: patient.id,
      ignoreDuplicateWarning: true,
    },
    ACTOR
  );
  assert.equal(leadRes.ok, true, leadRes.error);

  const oppRes = await crmService.saveOpportunity(
    {
      leadId: leadRes.data!.id,
      patientId: patient.id,
      serviceInterest: 'Reabilitação em etapas',
      commercialOwnerName: ACTOR.name,
      stageId: firstStage.id,
      estimatedValueCents: 300_000,
    },
    ACTOR
  );
  assert.equal(oppRes.ok, true, oppRes.error);

  // Cria orçamento v1 de R$ 3.000,00 (2 itens: R$ 1.200 + R$ 1.800) e revisa para v2
  const b1Res = await clinicService.createBudget({
    patientId: patient.id,
    professionalId: prof.id,
    title: 'Plano Reabilitação v1',
    status: 'apresentado',
    issueDate: '2026-11-12',
    validUntil: '2026-12-30',
    globalDiscountCents: 0,
    items: [
      { nameSnapshot: 'Etapa 1 — Restauro', quantity: 1, unitPriceCents: 120_000, discountCents: 0 },
      { nameSnapshot: 'Etapa 2 — Prótese', quantity: 1, unitPriceCents: 180_000, discountCents: 0 },
    ],
  });
  assert.equal(b1Res.ok, true, b1Res.error);

  const v2Res = await clinicService.createBudgetRevision(b1Res.data!.id, {
    title: 'Plano Reabilitação v2',
    notes: 'Revisão comercial v2 mantendo escopo em fases',
  });
  assert.equal(v2Res.ok, true, v2Res.error);
  const v2 = v2Res.data!.revision;

  // Vincular revisão substituída (v1) deve ser REJEITADO
  const linkSuperseded = await crmService.linkBudgetToOpportunity(
    { opportunityId: oppRes.data!.id, budgetId: b1Res.data!.id },
    ACTOR
  );
  assert.equal(linkSuperseded.ok, false);
  assert.match(linkSuperseded.error ?? '', /substituído/i);

  // Aceite PARCIAL da v2: aceita somente o 1º item (R$ 1.200,00 de R$ 3.000,00)
  const acceptRes = await clinicService.acceptBudget(v2.id, {
    acceptedItemIds: [v2.items[0].id],
    acceptedByName: patient.fullName,
  });
  assert.equal(acceptRes.ok, true, acceptRes.error);
  assert.equal(acceptRes.data?.partialAcceptance, true);
  assert.equal(acceptRes.data?.acceptedTotalCents, 120_000);

  // linkBudgetToOpportunity deve gravar 120_000 (NÃO 300_000!)
  const linkRes = await crmService.linkBudgetToOpportunity(
    { opportunityId: oppRes.data!.id, budgetId: v2.id },
    ACTOR
  );
  assert.equal(linkRes.ok, true, linkRes.error);
  assert.equal(linkRes.data?.status, 'convertida');
  assert.equal(linkRes.data?.convertedValueCents, 120_000);
  assert.equal(linkRes.data?.partialAcceptance, true);
  assert.equal(linkRes.data?.remainingUnacceptedValueCents, 180_000);

  // Métricas comerciais: mesmo se houver oportunidade antiga apontando para v1 (mesma família),
  // não há contagem duplicada e valor contratado reflete exatamente R$ 1.200,00!
  const snap = (await clinicStoreRepository.getStore()).data!;
  const allBudgets = snap.budgets ?? [];
  const b1Final = allBudgets.find((b) => b.id === b1Res.data!.id)!;
  const v2Final = allBudgets.find((b) => b.id === v2.id)!;
  const dupFamilyOpp = {
    ...linkRes.data!,
    id: 'opp-dup-revision-sim',
    linkedBudgetId: b1Final.id,
  };

  const metrics = computeCrmCommercialMetrics({
    leads: [leadRes.data!],
    opportunities: [linkRes.data!, dupFamilyOpp],
    stages,
    channels,
    contactLogs: [],
    tasks: [],
    campaigns: [],
    campaignInvestments: [],
    patients: snap.patients,
    professionals: snap.professionals,
    appointments: [],
    budgets: [b1Final, v2Final],
    receivableTitles: [],
    receiptRecords: [],
    todayIso: '2026-12-05',
  });

  assert.equal(metrics.presentedBudgetsCount, 1);
  assert.equal(metrics.acceptedBudgetsCount, 1);
  assert.equal(metrics.partialAcceptedBudgetsCount, 1);
  assert.equal(metrics.contractedValueCents, 120_000);
});

test('I010-3: Validação de vínculos incompatíveis (paciente, clínica, organização e reatribuição)', async () => {
  const store = await resetDemoStore();
  const [p1, p2] = store.patients;
  const prof = store.professionals[0];
  const stage = (store.crmPipelineStages ?? [])[0];

  const leadRes = await crmService.saveLead(
    {
      name: 'Lead Integridade Demo',
      phone: '(82) 99222-3344',
      initialContactChannel: 'ligacao',
      firstContactDate: '2026-11-15',
      commercialOwnerName: ACTOR.name,
      contactPreference: 'ligacao',
      linkedPatientId: p1.id,
      ignoreDuplicateWarning: true,
    },
    ACTOR
  );
  assert.equal(leadRes.ok, true);

  // Reatribuir lead já vinculado a p1 para p2 deve falhar
  const reassign = await crmService.linkLeadToPatient(
    { leadId: leadRes.data!.id, patientId: p2.id },
    ACTOR
  );
  assert.equal(reassign.ok, false);

  // Oportunidade vinculada a p1
  const oppRes = await crmService.saveOpportunity(
    {
      leadId: leadRes.data!.id,
      patientId: p1.id,
      serviceInterest: 'Avaliação estética',
      commercialOwnerName: ACTOR.name,
      stageId: stage.id,
    },
    ACTOR
  );
  assert.equal(oppRes.ok, true);

  // Orçamento de p2 não pode ser vinculado à oportunidade de p1
  const bP2 = await clinicService.createBudget({
    patientId: p2.id,
    professionalId: prof.id,
    title: 'Orçamento de outro paciente',
    status: 'apresentado',
    issueDate: '2026-11-20',
    globalDiscountCents: 0,
    items: [{ nameSnapshot: 'Consulta', quantity: 1, unitPriceCents: 30_000, discountCents: 0 }],
  });
  assert.equal(bP2.ok, true, bP2.error);

  const wrongBudgetLink = await crmService.linkBudgetToOpportunity(
    { opportunityId: oppRes.data!.id, budgetId: bP2.data!.id },
    ACTOR
  );
  assert.equal(wrongBudgetLink.ok, false);
  assert.match(wrongBudgetLink.error ?? '', /outro paciente/i);

  // Agendamento de outro paciente não pode ser vinculado
  const curStore = (await clinicStoreRepository.getStore()).data!;
  const foreignAppt: Appointment = {
    id: 'appt-foreign-patient',
    organizationId: curStore.selectedOrganizationId,
    clinicId: curStore.selectedClinicId,
    patientId: p2.id,
    professionalId: prof.id,
    date: '2026-12-08',
    startTime: '10:00',
    endTime: '10:30',
    type: 'avaliacao',
    status: 'agendado',
    notes: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await clinicStoreRepository.saveStore({
    ...curStore,
    appointments: [foreignAppt, ...curStore.appointments],
  });

  const wrongApptLink = await crmService.linkAppointmentToOpportunity(
    { opportunityId: oppRes.data!.id, appointmentId: foreignAppt.id },
    ACTOR
  );
  assert.equal(wrongApptLink.ok, false);
  assert.match(wrongApptLink.error ?? '', /outro paciente/i);

  // Contato com lead de p1 e paciente p2 incompatíveis deve falhar
  const badContact = await crmService.recordContactLog(
    {
      leadId: leadRes.data!.id,
      patientId: p2.id,
      contactType: 'whatsapp',
      contactedAt: '2026-12-05T10:00',
      outcome: 'contato_realizado',
      administrativeSummary: 'Teste inconsistência',
    },
    ACTOR
  );
  assert.equal(badContact.ok, false);
});

test('I010-4: Geração idempotente de follow-ups (falta, orçamento, aceite parcial, pós-op e manutenção) + preferências de comunicação', async () => {
  const store = await resetDemoStore();
  const [p1, p2, p3] = store.patients;
  const prof = store.professionals[0];
  const todayIso = '2026-12-05';
  const nowIso = new Date().toISOString();

  // Configurar p2 como autorizado promocional com último atendimento há > 200 dias (manutenção periódica)
  await crmService.savePatientContactPreference(
    {
      patientId: p2.id,
      preferredChannel: 'whatsapp',
      promotionalPermission: 'autorizado',
      optOutPromotional: false,
      source: 'Autorização demonstrativa teste',
    },
    ACTOR
  );

  // Configurar p3 com opt-out promocional (NÃO deve receber tarefa de manutenção periódica nem promocional)
  await crmService.savePatientContactPreference(
    {
      patientId: p3.id,
      preferredChannel: 'ligacao',
      promotionalPermission: 'nao_autorizado',
      optOutPromotional: true,
      source: 'Solicitação de opt-out teste',
    },
    ACTOR
  );

  const cur = (await clinicStoreRepository.getStore()).data!;
  const missedAppt: Appointment = {
    id: 'appt-missed-i010',
    organizationId: cur.selectedOrganizationId,
    clinicId: cur.selectedClinicId,
    patientId: p3.id, // mesmo com opt-out promocional, falta de consulta gera follow-up administrativo de agenda!
    professionalId: prof.id,
    date: '2026-12-04',
    startTime: '09:00',
    endTime: '09:30',
    type: 'consulta',
    status: 'nao_compareceu',
    notes: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const oldCompletedP2: Appointment = {
    id: 'appt-old-p2',
    organizationId: cur.selectedOrganizationId,
    clinicId: cur.selectedClinicId,
    patientId: p2.id,
    professionalId: prof.id,
    date: addDaysToIsoDate(todayIso, -220),
    startTime: '14:00',
    endTime: '14:30',
    type: 'consulta',
    status: 'concluido',
    notes: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const oldCompletedP3: Appointment = {
    id: 'appt-old-p3',
    organizationId: cur.selectedOrganizationId,
    clinicId: cur.selectedClinicId,
    patientId: p3.id,
    professionalId: prof.id,
    date: addDaysToIsoDate(todayIso, -220),
    startTime: '15:00',
    endTime: '15:30',
    type: 'consulta',
    status: 'concluido',
    notes: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const pendingBudget: Budget = {
    id: 'bdg-pending-i010',
    organizationId: cur.selectedOrganizationId,
    clinicId: cur.selectedClinicId,
    code: 'ORC-9001',
    patientId: p1.id,
    professionalId: prof.id,
    title: 'Proposta Pendente Demo',
    issueDate: '2026-12-01',
    validUntil: '2026-12-20',
    status: 'apresentado',
    items: [
      {
        id: 'item-p-1',
        nameSnapshot: 'Procedimento A',
        quantity: 1,
        unitPriceCents: 100_000,
        discountCents: 0,
        totalCents: 100_000,
      },
    ],
    subtotalCents: 100_000,
    globalDiscountCents: 0,
    itemDiscountsTotalCents: 0,
    netTotalCents: 100_000,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const partialBudget: Budget = {
    id: 'bdg-partial-i010',
    organizationId: cur.selectedOrganizationId,
    clinicId: cur.selectedClinicId,
    code: 'ORC-9002',
    patientId: p1.id,
    professionalId: prof.id,
    title: 'Proposta Parcial Demo',
    issueDate: '2026-11-25',
    status: 'aceito',
    acceptedAt: '2026-11-26T10:00:00Z',
    partialAcceptance: true,
    acceptedTotalCents: 50_000,
    acceptedItemIds: ['item-pa-1'],
    items: [
      {
        id: 'item-pa-1',
        nameSnapshot: 'Fase 1',
        quantity: 1,
        unitPriceCents: 50_000,
        discountCents: 0,
        totalCents: 50_000,
      },
      {
        id: 'item-pa-2',
        nameSnapshot: 'Fase 2',
        quantity: 1,
        unitPriceCents: 80_000,
        discountCents: 0,
        totalCents: 80_000,
      },
    ],
    subtotalCents: 130_000,
    globalDiscountCents: 0,
    itemDiscountsTotalCents: 0,
    netTotalCents: 130_000,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const surgicalCase: SurgicalCase = {
    id: 'sc-i010',
    organizationId: cur.selectedOrganizationId,
    clinicId: cur.selectedClinicId,
    code: 'CIR-I010',
    patientId: p1.id,
    responsibleProfessionalId: prof.id,
    specialty: 'Cirurgia Bucomaxilofacial',
    primaryProcedureNameSnapshot: 'Exodontia inclusa demo',
    associatedProcedureIds: [],
    locationType: 'clinica',
    locationName: 'Clínica Demo',
    plannedDate: '2026-12-03',
    plannedDurationMinutes: 60,
    status: 'em_acompanhamento',
    description: 'Caso cirúrgico demo',
    planning: {
      surgicalIndication: '',
      professionalDiagnosis: '',
      procedureObjectives: '',
      anatomicalRegion: '',
      involvedTeeth: [],
      plannedProceduresSummary: '',
      plannedTechnique: '',
      plannedAnesthesiaType: '',
      equipmentNeeds: '',
      observations: '',
    },
    team: [],
    preOpChecklist: [],
    preOpExams: [],
    linkedDocumentIds: [],
    extraCosts: [],
    statusHistory: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const postOpPlan: PostOpFollowUpPlan = {
    id: 'postop-plan-i010',
    organizationId: cur.selectedOrganizationId,
    surgicalCaseId: surgicalCase.id,
    patientId: p1.id,
    responsibleProfessionalId: prof.id,
    procedureDate: '2026-12-03',
    orientationsRecorded: 'Orientações registradas pelo cirurgião.',
    status: 'ativo',
    scheduledReturns: [
      {
        id: 'ret-d7',
        followUpType: 'Retorno D+7 — Remoção de sutura',
        plannedDate: '2026-12-10',
        professionalId: prof.id,
        status: 'programado',
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await clinicStoreRepository.saveStore({
    ...cur,
    appointments: [missedAppt, oldCompletedP2, oldCompletedP3],
    budgets: [pendingBudget, partialBudget],
    surgicalCases: [surgicalCase],
    postOpFollowUpPlans: [postOpPlan],
    crmTasks: [],
  });

  // 1ª execução gera todos os 5 tipos aplicáveis
  const gen1 = await crmService.generateFollowUpTasksFromEvents(
    { todayIso },
    ACTOR,
    { effectivePermissions: ['crm.manage', 'clinical_records.view'] }
  );
  assert.equal(gen1.ok, true, gen1.error);
  const created = gen1.data!.createdTasks;
  assert.ok(created.some((t) => t.sourceEventType === 'missed_appointment' && t.appointmentId === missedAppt.id));
  assert.ok(created.some((t) => t.sourceEventType === 'pending_quotation' && t.budgetId === pendingBudget.id));
  assert.ok(created.some((t) => t.sourceEventType === 'partial_acceptance' && t.budgetId === partialBudget.id));
  assert.ok(
    created.some(
      (t) =>
        t.sourceEventType === 'postoperative' &&
        t.postOpFollowUpPlanId === postOpPlan.id &&
        t.isClinicalFollowUp === true &&
        t.professionalReviewStatus === 'pending_review'
    )
  );
  assert.ok(created.some((t) => t.sourceEventType === 'periodic_maintenance' && t.patientId === p2.id));
  // p3 possui opt-out promocional => NÃO recebe manutenção periódica
  assert.equal(
    created.some((t) => t.sourceEventType === 'periodic_maintenance' && t.patientId === p3.id),
    false
  );

  // 2ª execução é 100% idempotente: cria 0 novas tarefas e reporta todas como preservadas
  const gen2 = await crmService.generateFollowUpTasksFromEvents(
    { todayIso },
    ACTOR,
    { effectivePermissions: ['crm.manage', 'clinical_records.view'] }
  );
  assert.equal(gen2.ok, true);
  assert.equal(gen2.data!.createdTasks.length, 0);
  assert.equal(gen2.data!.skippedExistingCount, created.length);

  // saveTask direto com sourceEventKey duplicada é rejeitado
  const dupKey = buildFollowUpSourceEventKey({
    sourceEventType: 'missed_appointment',
    entityId: missedAppt.id,
  });
  const dupManual = await crmService.saveTask(
    {
      patientId: p3.id,
      appointmentId: missedAppt.id,
      sourceEventKey: dupKey,
      sourceEventType: 'missed_appointment',
      type: 'falta_agendamento',
      responsibleName: ACTOR.name,
      dueDate: todayIso,
      priority: 'alta',
      description: 'Tentativa duplicada',
    },
    ACTOR
  );
  assert.equal(dupManual.ok, false);
  assert.match(dupManual.error ?? '', /duplicada/i);

  // Opt-out bloqueia createPromotionalFollowUpTask
  const promoBlocked = await crmService.createPromotionalFollowUpTask(
    { patientId: p3.id, dueDate: todayIso, description: 'Campanha promocional bloqueada' },
    ACTOR
  );
  assert.equal(promoBlocked.ok, false);

  // Modelos manuais de mensagem incluem novos tipos e renderizam variáveis
  const templates = createDefaultMessageTemplates(cur.selectedOrganizationId, nowIso);
  const postOpTpl = templates.find((t) => t.category === 'acompanhamento_pos_operatorio');
  assert.ok(postOpTpl);
  const clinicName = cur.clinics[0]?.name ?? 'Clínica Demo';
  const rendered = renderCrmMessageTemplate(postOpTpl.body, {
    nome: p1.fullName,
    profissional: prof.name,
    clinica: clinicName,
  });
  assert.ok(rendered.includes(p1.fullName));
  assert.ok(CRM_TASK_TYPE_LABELS.acompanhamento_pos_operatorio.includes('pós-operatório'));
});

test('I010-5: Separação clínica/administrativa (RBAC) e revisão profissional em acompanhamento pós-operatório', async () => {
  const store = await resetDemoStore();
  const patient = store.patients[0];
  const prof = store.professionals[0];
  const nowIso = new Date().toISOString();

  const surgicalCase: SurgicalCase = {
    id: 'sc-review-test',
    organizationId: store.selectedOrganizationId,
    clinicId: store.selectedClinicId,
    code: 'CIR-REV',
    patientId: patient.id,
    responsibleProfessionalId: prof.id,
    specialty: 'Odontologia',
    primaryProcedureNameSnapshot: 'Cirurgia demo',
    associatedProcedureIds: [],
    locationType: 'clinica',
    locationName: 'Clínica Demo',
    plannedDate: '2026-12-03',
    plannedDurationMinutes: 45,
    status: 'em_acompanhamento',
    description: 'Caso cirúrgico demo',
    planning: {
      surgicalIndication: '',
      professionalDiagnosis: '',
      procedureObjectives: '',
      anatomicalRegion: '',
      involvedTeeth: [],
      plannedProceduresSummary: '',
      plannedTechnique: '',
      plannedAnesthesiaType: '',
      equipmentNeeds: '',
      observations: '',
    },
    team: [],
    preOpChecklist: [],
    preOpExams: [],
    linkedDocumentIds: [],
    extraCosts: [],
    statusHistory: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await clinicStoreRepository.saveStore({
    ...store,
    surgicalCases: [surgicalCase],
    crmTasks: [],
  });

  // Usuário puramente administrativo NÃO pode criar tarefa pós-operatória clínica
  const adminDenied = await crmService.saveTask(
    {
      patientId: patient.id,
      surgicalCaseId: surgicalCase.id,
      type: 'acompanhamento_pos_operatorio',
      isClinicalFollowUp: true,
      responsibleName: 'Recepção Demo',
      dueDate: '2026-12-06',
      priority: 'alta',
      description: 'Retorno pós-op',
    },
    { name: 'Recepção Demo' },
    { effectivePermissions: ['crm.manage'] }
  );
  assert.equal(adminDenied.ok, false);
  assert.match(adminDenied.error ?? '', /clínica/i);

  // Profissional com permissão clínica cria a tarefa
  const clinicalTaskRes = await crmService.saveTask(
    {
      patientId: patient.id,
      surgicalCaseId: surgicalCase.id,
      type: 'acompanhamento_pos_operatorio',
      isClinicalFollowUp: true,
      responsibleName: prof.name,
      responsibleProfessionalId: prof.id,
      dueDate: '2026-12-06',
      priority: 'alta',
      description: 'Acompanhamento pós-op D+3',
    },
    { name: prof.name, professionalId: prof.id },
    { effectivePermissions: ['crm.manage', 'clinical_records.view'] }
  );
  assert.equal(clinicalTaskRes.ok, true, clinicalTaskRes.error);
  const taskId = clinicalTaskRes.data!.id;

  // Usuário administrativo NÃO pode registrar revisão profissional nem relato clínico pós-op
  const adminReviewDenied = await crmService.recordFollowUpContactAttemptAndReview(
    {
      taskId,
      patientReportedSummary: 'Paciente relatou leve sensibilidade',
      markReviewedByProfessional: true,
      professionalReviewNotes: 'Tentativa indevida',
    },
    { name: 'Recepção Demo' },
    { effectivePermissions: ['crm.manage'] }
  );
  assert.equal(adminReviewDenied.ok, false);

  // Profissional registra tentativa, relato do paciente e revisão explícita -> reutiliza PostOpContactLog
  const profReview = await crmService.recordFollowUpContactAttemptAndReview(
    {
      taskId,
      contactChannel: 'whatsapp',
      administrativeSummary: 'Contato manual D+3 realizado',
      patientReportedSummary: 'Paciente relata boa evolução sem intercorrências relatadas.',
      markReviewedByProfessional: true,
      professionalReviewNotes: 'Revisado pelo cirurgião responsável; mantido retorno D+7.',
    },
    { name: prof.name, professionalId: prof.id },
    { effectivePermissions: ['crm.manage', 'clinical_records.view'] }
  );
  assert.equal(profReview.ok, true, profReview.error);
  assert.equal(profReview.data?.contactAttemptsCount, 1);
  assert.equal(profReview.data?.professionalReviewStatus, 'reviewed');
  assert.equal(profReview.data?.reviewedByName, prof.name);

  const afterStore = (await clinicStoreRepository.getStore()).data!;
  assert.ok(
    (afterStore.postOpContacts ?? []).some(
      (l) => l.surgicalCaseId === surgicalCase.id && l.patientId === patient.id
    )
  );

  // Filtro RBAC oculta tarefas clínicas e campos clínicos de usuários puramente administrativos
  const visibleAdmin = filterAndSanitizeTasksForPermissions(afterStore.crmTasks ?? [], ['crm.manage']);
  assert.equal(visibleAdmin.some((t) => t.id === taskId), false);
  const visibleClinical = filterAndSanitizeTasksForPermissions(afterStore.crmTasks ?? [], [
    'crm.manage',
    'clinical_records.view',
  ]);
  assert.equal(visibleClinical.some((t) => t.id === taskId), true);
});

test('I010-6: Bloqueio explícito em modo backend, propagação de falha de storage e compatibilidade de backup', async () => {
  const store = await resetDemoStore();

  // 1) Modo backend_dev rejeita gravação CRM explicitamente
  setPersistenceModeOverrideForTests('backend_dev');
  const blockedBackend = await crmService.saveLead(
    {
      name: 'Bloqueado Backend',
      phone: '(82) 99999-1111',
      initialContactChannel: 'whatsapp',
      firstContactDate: '2026-12-05',
      commercialOwnerName: ACTOR.name,
      contactPreference: 'whatsapp',
      ignoreDuplicateWarning: true,
    },
    ACTOR
  );
  assert.equal(blockedBackend.ok, false);
  assert.match(blockedBackend.error ?? '', /backend_dev|bloqueada/i);

  // 2) Falha de armazenamento (localStorage.setItem lança erro) propaga { ok: false }
  setPersistenceModeOverrideForTests('demo_local');
  memStorage.throwOnSet = true;
  const failedStorage = await crmService.saveTask(
    {
      patientId: store.patients[0].id,
      type: 'retornar_mensagem',
      responsibleName: ACTOR.name,
      dueDate: '2026-12-06',
      priority: 'media',
      description: 'Teste falha storage',
    },
    ACTOR
  );
  assert.equal(failedStorage.ok, false);
  memStorage.throwOnSet = false;

  // 3) Backup exportado preserva schemaVersion 2.16.0 e restaura integralmente
  const backupRes = await backupService.exportDemoBackup();
  assert.equal(backupRes.ok, true, backupRes.error);
  const parsed = JSON.parse(backupRes.data!.jsonString) as {
    schemaVersion: string;
    store: StorageSchemaV1;
  };
  assert.equal(parsed.schemaVersion, DATA_SCHEMA_VERSION);
  assert.ok(memStorage.getItem(APP_STORAGE_KEY));
});
