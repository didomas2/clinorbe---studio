import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { APP_VERSION } from '../shared/version';
import { createDemoSeedData } from '../src/data/seedData';
import {
  calculateActualSurgeryDurationMinutes,
  compareSurgeryDurations,
} from '../src/domain/surgery/operativeRecordRules';
import {
  buildPainEvolutionSeries,
  computeComplicationIndicators,
} from '../src/domain/surgery/postOpRules';
import { computePreOpPendingSummary } from '../src/domain/surgery/preOpRules';
import {
  computeManagerialSurgicalIndicators,
  computeSurgicalCaseFinancialSummary,
} from '../src/domain/surgery/surgicalCostAndIndicatorsRules';
import { validateSurgicalStatusTransition } from '../src/domain/surgery/surgicalCaseRules';
import { summarizeSurgicalMaterials } from '../src/domain/surgery/traceabilityRules';
import { validateStoreReferentialIntegrity } from '../src/domain/storeIntegrityRules';
import { APP_STORAGE_KEY, MIGRATION_BACKUP_STORAGE_KEY } from '../src/lib/storage';
import { clinicStoreRepository } from '../src/repositories/localStorageRepository';
import { clinicService } from '../src/services/clinicService';
import { surgeryService } from '../src/services/surgeryService';
import type { PostOpEvolutionEntry, StorageSchemaV1 } from '../src/types/models';

// ---------------------------------------------------------------------------
// In-memory Storage mock (isolated for localStorageRepository / surgeryService)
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
      throw new Error(`Simulated quota error on ${key}`);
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
// 1. 011-A — Criação de caso cirúrgico e transições controladas de status
// ===========================================================================
describe('Pacote 011-A: Ciclo de vida do caso cirúrgico e transições controladas', () => {
  it('cria caso cirúrgico com código sequencial e exige confirmação explícita para encerramento', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];

    const created = await surgeryService.createSurgicalCase({
      patientId: patient.id,
      responsibleProfessionalId: professional.id,
      specialty: 'Cirurgia Bucomaxilofacial',
      primaryProcedureNameSnapshot: 'Exodontia de terceiro molar incluso (Demo)',
      locationType: 'consultorio_odontologico',
      locationName: 'Sala Cirúrgica 01 (Demo)',
      plannedDate: '2026-06-15',
      plannedStartTime: '09:00',
      plannedDurationMinutes: 60,
      description: 'Caso cirúrgico de teste automatizado',
    });

    assert.equal(created.ok, true, created.error);
    assert.ok(created.data);
    assert.match(created.data.code, /^CIR-\d{3,}$/);
    assert.equal(created.data.status, 'em_planejamento');
    assert.ok(created.data.preOpChecklist.length > 0);
    // Todos os itens de checklist iniciam pendentes (nunca marcados automaticamente)
    assert.equal(
      created.data.preOpChecklist.every((item) => item.status === 'pendente'),
      true
    );

    // Transição inválida direta (em_planejamento -> encerrada) deve ser rejeitada
    const invalidTransition = validateSurgicalStatusTransition({
      currentStatus: 'em_planejamento',
      nextStatus: 'encerrada',
    });
    assert.equal(invalidTransition.valid, false);

    // Avança de forma controlada até realizada
    const t1 = await surgeryService.transitionSurgicalCaseStatus({
      caseId: created.data.id,
      nextStatus: 'programada',
      changedByProfessionalId: professional.id,
    });
    assert.equal(t1.ok, true, t1.error);

    const t2 = await surgeryService.transitionSurgicalCaseStatus({
      caseId: created.data.id,
      nextStatus: 'realizada',
      changedByProfessionalId: professional.id,
    });
    assert.equal(t2.ok, true, t2.error);

    // Encerramento SEM confirmação explícita deve ser rejeitado
    const blockedClose = await surgeryService.transitionSurgicalCaseStatus({
      caseId: created.data.id,
      nextStatus: 'encerrada',
      changedByProfessionalId: professional.id,
      explicitClosureConfirmed: false,
    });
    assert.equal(blockedClose.ok, false);
    assert.match(blockedClose.error ?? '', /confirmação explícita/i);

    // Encerramento COM confirmação explícita deve ser aceito
    const okClose = await surgeryService.transitionSurgicalCaseStatus({
      caseId: created.data.id,
      nextStatus: 'encerrada',
      changedByProfessionalId: professional.id,
      explicitClosureConfirmed: true,
      closureSummary: 'Alta administrativa e pós-operatória registrada pelo cirurgião.',
    });
    assert.equal(okClose.ok, true, okClose.error);
    assert.equal(okClose.data?.status, 'encerrada');
    assert.ok(okClose.data?.closedAt);
  });

  it('nunca gera movimentação financeira automática ao marcar cirurgia como realizada', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const storeBefore = init.data!;
    const movsBefore = (storeBefore.financialMovements ?? []).length;
    const recBefore = (storeBefore.receivableTitles ?? []).length;
    const payBefore = (storeBefore.payableTitles ?? []).length;

    const plannedCase = (storeBefore.surgicalCases ?? []).find((c) => c.status === 'programada');
    assert.ok(plannedCase);

    const realized = await surgeryService.transitionSurgicalCaseStatus({
      caseId: plannedCase.id,
      nextStatus: 'realizada',
      changedByProfessionalId: plannedCase.responsibleProfessionalId,
    });
    assert.equal(realized.ok, true, realized.error);

    const storeAfter = (await clinicStoreRepository.getStore()).data!;
    assert.equal((storeAfter.financialMovements ?? []).length, movsBefore);
    assert.equal((storeAfter.receivableTitles ?? []).length, recBefore);
    assert.equal((storeAfter.payableTitles ?? []).length, payBefore);
  });
});

// ===========================================================================
// 2. 011-B — Consistência entre Agenda e Caso Cirúrgico
// ===========================================================================
describe('Pacote 011-B: Consistência de agendamento com caso cirúrgico', () => {
  it('sincroniza data/hora prevista ao reagendar caso não realizado e preserva histórico de caso já realizado', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;

    // Caso ainda programado com agendamento vinculado
    const openCase = (store.surgicalCases ?? []).find(
      (c) => c.status === 'programada' && Boolean(c.linkedAppointmentId)
    );
    assert.ok(openCase && openCase.linkedAppointmentId);
    const linkedAppt = store.appointments.find((a) => a.id === openCase.linkedAppointmentId);
    assert.ok(linkedAppt);

    const newDate = '2026-07-22';
    const updateOpen = await clinicService.updateAppointment(linkedAppt.id, {
      patientId: linkedAppt.patientId,
      professionalId: linkedAppt.professionalId,
      date: newDate,
      startTime: '14:00',
      endTime: '16:00',
      type: linkedAppt.type,
      status: linkedAppt.status,
      notes: linkedAppt.notes,
      procedureId: linkedAppt.procedureId,
      treatmentPlanId: linkedAppt.treatmentPlanId,
      treatmentStageId: linkedAppt.treatmentStageId,
    });
    assert.equal(updateOpen.ok, true, updateOpen.error);

    const storeAfterOpen = (await clinicStoreRepository.getStore()).data!;
    const updatedOpenCase = (storeAfterOpen.surgicalCases ?? []).find(
      (c) => c.id === openCase.id
    )!;
    assert.equal(updatedOpenCase.plannedDate, newDate);
    assert.equal(updatedOpenCase.plannedStartTime, '14:00');

    // Marca caso como realizada e tenta editar o agendamento vinculado:
    // o caso cirúrgico já realizado NÃO pode ter seu histórico sobrescrito
    const markDone = await surgeryService.transitionSurgicalCaseStatus({
      caseId: openCase.id,
      nextStatus: 'realizada',
      changedByProfessionalId: openCase.responsibleProfessionalId,
    });
    assert.equal(markDone.ok, true, markDone.error);

    const updAfterRealized = await clinicService.updateAppointment(linkedAppt.id, {
      patientId: linkedAppt.patientId,
      professionalId: linkedAppt.professionalId,
      date: '2026-08-19',
      startTime: '10:00',
      endTime: '11:30',
      type: linkedAppt.type,
      status: linkedAppt.status,
      notes: linkedAppt.notes,
    });
    assert.equal(updAfterRealized.ok, true, updAfterRealized.error);

    const reloaded = (await clinicStoreRepository.getStore()).data!;
    const afterDoneCase = (reloaded.surgicalCases ?? []).find((c) => c.id === openCase.id)!;
    assert.equal(afterDoneCase.plannedDate, newDate);
    assert.equal(afterDoneCase.plannedStartTime, '14:00');
  });
});

// ===========================================================================
// 3. 011-C — Checklist Pré-Operatório e Resumo Neutro
// ===========================================================================
describe('Pacote 011-C: Checklist pré-operatório sem liberação automática', () => {
  it('exige justificativa para Não aplicável e retorna resumo neutro de pendências', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;
    const targetCase = (store.surgicalCases ?? []).find((c) => c.preOpChecklist.length > 0)!;
    const item = targetCase.preOpChecklist[0];
    const prof = store.professionals[0];

    // Sem justificativa -> erro
    const missingJust = await surgeryService.updateChecklistItem({
      caseId: targetCase.id,
      itemId: item.id,
      status: 'nao_aplicavel',
      checkedByProfessionalId: prof.id,
      notApplicableJustification: '',
    });
    assert.equal(missingJust.ok, false);
    assert.match(missingJust.error ?? '', /justificativa/i);

    // Com justificativa -> sucesso
    const okNa = await surgeryService.updateChecklistItem({
      caseId: targetCase.id,
      itemId: item.id,
      status: 'nao_aplicavel',
      checkedByProfessionalId: prof.id,
      notApplicableJustification:
        'Procedimento ambulatorial sob anestesia local sem necessidade de reserva hospitalar.',
    });
    assert.equal(okNa.ok, true, okNa.error);

    const summary = computePreOpPendingSummary(okNa.data!);
    assert.equal(typeof summary.pendingChecklistItems, 'number');
    assert.equal(typeof summary.examsPendingCount, 'number');
    assert.equal(typeof summary.hasProfessionalAssessment, 'boolean');
    // Garante que o resumo nunca produz campo de liberação automática clínica
    assert.equal('isClinicallyCleared' in (summary as unknown as Record<string, unknown>), false);
  });
});

// ===========================================================================
// 4. 011-D — Duração Transoperatória (meia-noite) e Imutabilidade Pós-Finalização
// ===========================================================================
describe('Pacote 011-D: Duração através da meia-noite e imutabilidade de registro finalizado', () => {
  it('calcula corretamente duração atravessando meia-noite (22:30 -> 01:15 = 165 min) e rejeita término <= início', async () => {
    const overnight = calculateActualSurgeryDurationMinutes(
      '2026-05-10T22:30',
      '2026-05-11T01:15'
    );
    assert.equal(overnight.valid, true);
    assert.equal(overnight.durationMinutes, 165);
    assert.equal(overnight.crossesMidnight, true);

    const invalidSame = calculateActualSurgeryDurationMinutes(
      '2026-05-10T10:00',
      '2026-05-10T10:00'
    );
    assert.equal(invalidSame.valid, false);

    const invalidReversed = calculateActualSurgeryDurationMinutes(
      '2026-05-10T14:00',
      '2026-05-10T13:00'
    );
    assert.equal(invalidReversed.valid, false);

    // Verifica comparação planejada vs agendada vs real no caso hospitalar da semente
    const seed = createDemoSeedData();
    const hospCase = (seed.surgicalCases ?? []).find((c) => c.locationType === 'hospital')!;
    const hospRecs = (seed.surgicalOperativeRecords ?? []).filter(
      (r) => r.surgicalCaseId === hospCase.id
    );
    const comparison = compareSurgeryDurations({
      surgicalCase: hospCase,
      operativeRecords: hospRecs,
    });
    assert.equal(comparison.plannedMinutes, hospCase.plannedDurationMinutes);
    assert.equal(comparison.actualMinutes, 165);
    assert.equal(
      comparison.actualVsPlannedDeltaMinutes,
      165 - hospCase.plannedDurationMinutes
    );
  });

  it('impede sobrescrita/exclusão de registro finalizado e permite retificação vinculada preservando original', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;
    const targetCase = (store.surgicalCases ?? []).find(
      (c) =>
        !(store.surgicalOperativeRecords ?? []).some(
          (r) => r.surgicalCaseId === c.id && r.status === 'finalizado'
        )
    )!;
    const prof = store.professionals[0];

    const originalDescription =
      'Descrição cirúrgica original registrada no prontuário demonstrativo (v1).';

    const finalized = await surgeryService.saveOperativeRecord({
      surgicalCaseId: targetCase.id,
      responsibleProfessionalId: prof.id,
      participatingTeamSnapshot: prof.name,
      locationNameSnapshot: targetCase.locationName,
      startDateTimeIso: '2026-05-18T22:30',
      endDateTimeIso: '2026-05-19T01:15',
      proceduresPerformed: targetCase.primaryProcedureNameSnapshot,
      anatomicalRegion: 'Região posterior direita',
      anesthesiaTypeRecorded: 'Anestesia geral hospitalar (demo)',
      surgicalDescription: originalDescription,
      intraoperativeFindings: 'Sem achados inesperados.',
      materialsUsedSummary: 'Fios absorvíveis e biomaterial.',
      complications: 'Nenhuma intercorrência transoperatória.',
      conductAdopted: 'Hemostasia e sutura por planos.',
      endCondition: 'Paciente estável ao término.',
      postOpOrientations: 'Orientações entregues por escrito (demo).',
      finalize: true,
    });
    assert.equal(finalized.ok, true, finalized.error);
    assert.equal(finalized.data?.status, 'finalizado');
    assert.equal(finalized.data?.actualDurationMinutes, 165);

    // Tentativa de sobrescrita direta deve ser bloqueada
    const overwriteAttempt = await surgeryService.saveOperativeRecord(
      {
        surgicalCaseId: targetCase.id,
        responsibleProfessionalId: prof.id,
        participatingTeamSnapshot: prof.name,
        locationNameSnapshot: targetCase.locationName,
        startDateTimeIso: '2026-05-18T22:30',
        endDateTimeIso: '2026-05-19T01:15',
        proceduresPerformed: targetCase.primaryProcedureNameSnapshot,
        anatomicalRegion: 'Alterado',
        anesthesiaTypeRecorded: 'Alterado',
        surgicalDescription: 'Tentativa de sobrescrita indevida',
        intraoperativeFindings: 'Alterado',
        materialsUsedSummary: 'Alterado',
        complications: 'Alterado',
        conductAdopted: 'Alterado',
        endCondition: 'Alterado',
        postOpOrientations: 'Alterado',
        finalize: false,
      },
      finalized.data!.id
    );
    assert.equal(overwriteAttempt.ok, false);
    assert.match(overwriteAttempt.error ?? '', /finalizado|imutável|retificação/i);

    // Tentativa de exclusão de registro finalizado deve ser bloqueada
    const deleteAttempt = await surgeryService.deleteOperativeDraft(finalized.data!.id);
    assert.equal(deleteAttempt.ok, false);

    // Retificação vinculada deve preservar o conteúdo original
    const amended = await surgeryService.addOperativeRecordAmendment({
      recordId: finalized.data!.id,
      authorProfessionalId: prof.id,
      reason: 'Complementação de observação sobre dreno cirúrgico',
      content: 'Registrada revisão de curativo compressivo antes da saída da sala.',
    });
    assert.equal(amended.ok, true, amended.error);
    assert.equal(amended.data?.surgicalDescription, originalDescription);
    assert.equal(amended.data?.amendments.length, 1);
    assert.equal(
      amended.data?.amendments[0].reason,
      'Complementação de observação sobre dreno cirúrgico'
    );
  });
});

// ===========================================================================
// 5. 011-E — Rastreabilidade de Implantes, Frações e Odontograma Append-Only
// ===========================================================================
describe('Pacote 011-E: Rastreabilidade de implantes/biomateriais e odontograma', () => {
  it('suporta quantidades fracionárias, separa planejado/utilizado/terceiros e preserva histórico prévio do odontograma', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;
    const targetCase = store.surgicalCases![0];
    const prof = store.professionals[0];

    // Salva biomaterial com quantidade fracionária 0.5 g
    const bioRes = await surgeryService.saveSurgicalMaterial({
      surgicalCaseId: targetCase.id,
      category: 'biomaterial',
      usageStage: 'utilizado',
      productName: 'Enxerto ósseo sintético granulado (Demo)',
      manufacturer: 'BioDemo Labs',
      lotNumber: 'LOT-BIO-05G',
      unit: 'g',
      quantity: 0.5,
      unitCostCents: 40000,
      responsibleProfessionalId: prof.id,
    });
    assert.equal(bioRes.ok, true, bioRes.error);
    assert.equal(bioRes.data?.quantity, 0.5);
    assert.equal(bioRes.data?.totalCostCents, 20000);

    // Salva implante dentário pago diretamente pelo paciente ao fornecedor (OPME terceiro)
    const impRes = await surgeryService.saveSurgicalMaterial({
      surgicalCaseId: targetCase.id,
      category: 'implante_dentario',
      usageStage: 'utilizado',
      productName: 'Implante Cone Morse 3.75 x 11.5mm (Demo)',
      manufacturer: 'ImplanteDemo',
      brandOrSystem: 'Linha CM Demo',
      lotNumber: 'LOT-IMP-36',
      diameter: '3.75mm',
      length: '11.5mm',
      toothFdi: '36',
      unit: 'unidade',
      quantity: 1,
      unitCostCents: 90000,
      paidDirectlyByPatientToThirdParty: true,
      responsibleProfessionalId: prof.id,
    });
    assert.equal(impRes.ok, true, impRes.error);

    // Verifica resumo separando custo próprio da clínica x terceiros
    const summary = summarizeSurgicalMaterials([bioRes.data!, impRes.data!]);
    assert.equal(summary.usedCount, 2);
    assert.equal(summary.usedOwnCostCents, 20000);
    assert.equal(summary.usedThirdPartyPatientPaidCents, 90000);

    // Cria registro prévio no odontograma no dente 36 para garantir preservação (append-only)
    const priorOdoRes = await clinicService.saveOdontogramRecord({
      input: {
        patientId: targetCase.patientId,
        professionalId: prof.id,
        dentitionMode: 'permanent',
        teeth: ['36'],
        surfaces: ['whole'],
        kind: 'ausencia',
        category: 'condicao',
        description: 'Ausência dentária prévia registrada em exame inicial.',
        recordedAt: '2026-04-01T10:00',
      },
      finalize: true,
    });
    assert.equal(priorOdoRes.ok, true, priorOdoRes.error);

    const odoCountBefore = (await clinicStoreRepository.getStore()).data!.odontogramRecords.length;

    // Sem confirmação explícita do usuário, deve rejeitar
    const unconfirmedOdo = await surgeryService.registerImplantInOdontogram({
      materialId: impRes.data!.id,
      professionalId: prof.id,
      explicitUserConfirmed: false,
    });
    assert.equal(unconfirmedOdo.ok, false);

    // Registro explícito do implante no odontograma
    const linkOdo = await surgeryService.registerImplantInOdontogram({
      materialId: impRes.data!.id,
      professionalId: prof.id,
      explicitUserConfirmed: true,
    });
    assert.equal(linkOdo.ok, true, linkOdo.error);
    assert.equal(linkOdo.data?.odontogramRecord.surgicalCaseId, targetCase.id);
    assert.deepEqual(linkOdo.data?.odontogramRecord.teeth, ['36']);
    assert.equal(linkOdo.data?.material.linkedOdontogramRecordId, linkOdo.data?.odontogramRecord.id);

    const storeAfter = (await clinicStoreRepository.getStore()).data!;
    assert.equal(storeAfter.odontogramRecords.length, odoCountBefore + 1);
    // Garante que o registro anterior no dente 36 permanece intacto
    const priorStillExists = storeAfter.odontogramRecords.find(
      (r) => r.id === priorOdoRes.data!.id
    );
    assert.ok(priorStillExists);
    assert.equal(
      priorStillExists.description,
      'Ausência dentária prévia registrada em exame inicial.'
    );
  });
});

// ===========================================================================
// 6. 011-F — Dor Pós-Operatória (null/undefined nunca vira 0) e Indicadores
// ===========================================================================
describe('Pacote 011-F: Escala de dor pós-operatória e intercorrências', () => {
  it('omite registros com dor não informada (null/undefined) sem convertê-los em zero', () => {
    const entries: PostOpEvolutionEntry[] = [
      {
        id: 'ev-1',
        organizationId: 'org-1',
        surgicalCaseId: 'case-1',
        followUpPlanId: 'plan-1',
        patientId: 'pat-1',
        createdAt: '2026-05-02T09:00:00Z',
        updatedAt: '2026-05-02T09:00:00Z',
        recordedAt: '2026-05-02T09:00',
        professionalId: 'prof-1',
        professionalNameSnapshot: 'Dr. Demo',
        sourceOfInfo: 'observacao_profissional',
        complaints: 'Dor leve',
        painScale0To10: 4,
        edema: 'presente',
        bleeding: 'negado',
        sensoryAlteration: 'negado',
        woundCondition: 'Boa',
        hygiene: 'Adequada',
        diet: 'Pastosa',
        adherenceToOrientations: 'Sim',
        reportedMedications: 'Conforme prescrição',
        clinicalFindings: 'Sem sinais infecciosos',
        professionalConduct: 'Manter seguimento',
        orientations: 'Higiene local',
        customFields: [],
      },
      {
        id: 'ev-2',
        organizationId: 'org-1',
        surgicalCaseId: 'case-1',
        followUpPlanId: 'plan-1',
        patientId: 'pat-1',
        createdAt: '2026-05-05T10:00:00Z',
        updatedAt: '2026-05-05T10:00:00Z',
        recordedAt: '2026-05-05T10:00',
        professionalId: 'prof-1',
        professionalNameSnapshot: 'Dr. Demo',
        sourceOfInfo: 'relato_paciente',
        complaints: 'Sem avaliação numérica de dor neste contato',
        painScale0To10: null,
        edema: 'nao_avaliado',
        bleeding: 'negado',
        sensoryAlteration: 'desconhecido',
        woundCondition: 'Não avaliada',
        hygiene: 'Relatada',
        diet: 'Normal',
        adherenceToOrientations: 'Sim',
        reportedMedications: '—',
        clinicalFindings: 'Contato remoto',
        professionalConduct: 'Agendar retorno',
        orientations: 'Retornar em 7 dias',
        customFields: [],
      },
      {
        id: 'ev-3',
        organizationId: 'org-1',
        surgicalCaseId: 'case-1',
        followUpPlanId: 'plan-1',
        patientId: 'pat-1',
        createdAt: '2026-05-09T11:00:00Z',
        updatedAt: '2026-05-09T11:00:00Z',
        recordedAt: '2026-05-09T11:00',
        professionalId: 'prof-1',
        professionalNameSnapshot: 'Dr. Demo',
        sourceOfInfo: 'observacao_profissional',
        complaints: 'Assintomático',
        painScale0To10: 0,
        edema: 'negado',
        bleeding: 'negado',
        sensoryAlteration: 'negado',
        woundCondition: 'Cicatrização adequada',
        hygiene: 'Boa',
        diet: 'Livre',
        adherenceToOrientations: 'Sim',
        reportedMedications: 'Nenhum',
        clinicalFindings: 'Sem alterações',
        professionalConduct: 'Alta de suturas',
        orientations: 'Revisão final',
        customFields: [],
      },
    ];

    const series = buildPainEvolutionSeries(entries);
    assert.equal(series.points.length, 2);
    assert.equal(series.omittedUninformedCount, 1);
    assert.equal(series.points[0].painValue, 4);
    assert.equal(series.points[1].painValue, 0);
  });

  it('calcula indicadores de intercorrências com numerador, denominador e aviso de completude (sem rankings)', () => {
    const seed = createDemoSeedData();
    const indicators = computeComplicationIndicators({
      cases: seed.surgicalCases ?? [],
      complications: seed.postOpComplications ?? [],
      dateFrom: '2025-01-01',
      dateTo: '2027-12-31',
    });

    assert.ok(indicators.denominatorRealizedCasesCount >= 1);
    assert.equal(
      indicators.numeratorCasesWithComplicationCount <= indicators.denominatorRealizedCasesCount,
      true
    );
    assert.ok(indicators.inclusionCriteria.length > 10);
    assert.ok(indicators.completenessDisclaimer.length > 10);
  });
});

// ===========================================================================
// 7. 011-G — Versionamento Imutável de Modelos Cirúrgicos
// ===========================================================================
describe('Pacote 011-G: Modelos cirúrgicos estruturais com versionamento imutável', () => {
  it('cria versão v2 preservando referência v1 em casos anteriores e bloqueia exclusão de modelo utilizado', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;
    const patient = store.patients[0];
    const prof = store.professionals[0];

    const tplV1 = await surgeryService.createProtocolTemplate({
      name: 'Protocolo Teste Enxerto (Demo)',
      specialty: 'Implantodontia',
      defaultLocationType: 'consultorio_odontologico',
      defaultEstimatedDurationMinutes: 90,
      planningPrompts: ['Avaliar altura óssea residual'],
      checklistTemplateItems: [
        { category: 'exames_complementares', description: 'Conferir tomografia recente' },
      ],
      suggestedDocumentTitles: ['Termo informativo cirúrgico (demo)'],
      plannedMaterialsBlueprint: [
        { category: 'biomaterial', productName: 'Biomaterial Demo', unit: 'g', quantity: 0.5 },
      ],
      operativeRecordSectionPrompts: ['Descrever preparo do leito receptor'],
      followUpDayOffsets: [{ dayOffset: 7, label: 'Remoção de sutura' }],
    });
    assert.equal(tplV1.ok, true, tplV1.error);
    assert.equal(tplV1.data?.versionNumber, 1);

    // Vincula a um caso cirúrgico
    const caseUsingV1 = await surgeryService.createSurgicalCase({
      patientId: patient.id,
      responsibleProfessionalId: prof.id,
      specialty: 'Implantodontia',
      primaryProcedureNameSnapshot: 'Enxerto ósseo localizado (Demo)',
      locationType: 'consultorio_odontologico',
      locationName: 'Sala 01',
      plannedDurationMinutes: 90,
      protocolTemplateId: tplV1.data!.id,
      description: 'Caso vinculado ao modelo v1',
    });
    assert.equal(caseUsingV1.ok, true, caseUsingV1.error);
    assert.equal(caseUsingV1.data?.protocolTemplateVersionSnapshot, 1);

    // Exclusão de modelo utilizado deve ser bloqueada
    const blockedDel = await surgeryService.deleteProtocolTemplateIfUnused(tplV1.data!.id);
    assert.equal(blockedDel.ok, false);
    assert.match(blockedDel.error ?? '', /utilizado|inativ/i);

    // Cria nova versão v2
    const tplV2 = await surgeryService.createNewProtocolTemplateVersion(tplV1.data!.id, {
      name: 'Protocolo Teste Enxerto (Demo)',
      specialty: 'Implantodontia',
      defaultLocationType: 'consultorio_odontologico',
      defaultEstimatedDurationMinutes: 105,
      planningPrompts: ['Avaliar altura óssea residual', 'Confirmar membrana de colágeno'],
      checklistTemplateItems: [
        { category: 'exames_complementares', description: 'Conferir tomografia recente' },
      ],
      suggestedDocumentTitles: ['Termo informativo cirúrgico (demo)'],
      plannedMaterialsBlueprint: [],
      operativeRecordSectionPrompts: ['Descrever enxerto e membrana'],
      followUpDayOffsets: [{ dayOffset: 7, label: 'Revisão 7 dias' }],
    });
    assert.equal(tplV2.ok, true, tplV2.error);
    assert.equal(tplV2.data?.versionNumber, 2);
    assert.equal(tplV2.data?.previousVersionId, tplV1.data!.id);

    // Caso existente continua apontando intacto para v1
    const reloaded = (await clinicStoreRepository.getStore()).data!;
    const preservedCase = (reloaded.surgicalCases ?? []).find(
      (c) => c.id === caseUsingV1.data!.id
    )!;
    assert.equal(preservedCase.protocolTemplateId, tplV1.data!.id);
    assert.equal(preservedCase.protocolTemplateVersionSnapshot, 1);

    // Novo modelo sem uso pode ser excluído normalmente
    const deletedUnused = await surgeryService.deleteProtocolTemplateIfUnused(tplV2.data!.id);
    assert.equal(deletedUnused.ok, true, deletedUnused.error);
  });
});

// ===========================================================================
// 8. 011-H — Custos Cirúrgicos (Anti-duplicação & Terceiros) e Arquivamento
// ===========================================================================
describe('Pacote 011-H: Custos sem dupla contagem, indicadores gerenciais e arquivamento', () => {
  it('evita dupla contagem de extraCost vinculado a PayableTitle e exclui item pago pelo paciente a terceiro do custo próprio', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;

    // Caso com extraCost vinculado a PayableTitle
    const caseWithLinkedPayable = (store.surgicalCases ?? []).find((c) =>
      c.extraCosts.some((ec) => Boolean(ec.linkedPayableId))
    );
    assert.ok(caseWithLinkedPayable);

    const careProfile =
      (store.careStructureProfiles ?? []).find(
        (cp) => cp.id === caseWithLinkedPayable.careStructureProfileId
      ) ?? null;
    const capacityConfig = careProfile
      ? (store.productiveCapacityConfigs ?? []).find((cc) => cc.profileId === careProfile.id) ??
        null
      : null;

    const summary = computeSurgicalCaseFinancialSummary({
      surgicalCase: caseWithLinkedPayable,
      materials: (store.surgicalMaterialItems ?? []).filter(
        (m) => m.surgicalCaseId === caseWithLinkedPayable.id
      ),
      operativeRecords: (store.surgicalOperativeRecords ?? []).filter(
        (r) => r.surgicalCaseId === caseWithLinkedPayable.id
      ),
      linkedAppointment: caseWithLinkedPayable.linkedAppointmentId
        ? store.appointments.find((a) => a.id === caseWithLinkedPayable.linkedAppointmentId) ?? null
        : null,
      careProfile,
      capacityConfig,
      pricingCostItems: store.pricingCostItems ?? [],
      budgets: store.budgets ?? [],
      receivables: store.receivableTitles ?? [],
      receipts: store.receiptRecords ?? [],
      payables: store.payableTitles ?? [],
    });

    assert.ok(summary.linkedPayablesAlreadyAccountedCents > 0);
    assert.ok(summary.antiDoubleCountingNotes.length >= 1);

    // Verifica caso hospitalar com OPME paga pelo paciente a terceiros
    const hospCase = (store.surgicalCases ?? []).find((c) => c.locationType === 'hospital')!;
    const hospSummary = computeSurgicalCaseFinancialSummary({
      surgicalCase: hospCase,
      materials: (store.surgicalMaterialItems ?? []).filter(
        (m) => m.surgicalCaseId === hospCase.id
      ),
      operativeRecords: (store.surgicalOperativeRecords ?? []).filter(
        (r) => r.surgicalCaseId === hospCase.id
      ),
      pricingCostItems: store.pricingCostItems ?? [],
      budgets: store.budgets ?? [],
      receivables: store.receivableTitles ?? [],
      receipts: store.receiptRecords ?? [],
      payables: store.payableTitles ?? [],
    });
    assert.ok(hospSummary.thirdPartyPatientPaidMaterialsCents > 0);
    assert.equal(hospSummary.usedMaterialsOwnCostCents, 0);

    const managerial = computeManagerialSurgicalIndicators({
      cases: store.surgicalCases ?? [],
      operativeRecords: store.surgicalOperativeRecords ?? [],
      materials: store.surgicalMaterialItems ?? [],
      dateFrom: '2025-01-01',
      dateTo: '2027-12-31',
    });
    assert.ok(managerial.totalCasesInFilter >= 1);
  });

  it('bloqueia exclusão física de caso com registro clínico e permite arquivamento preservando histórico', async () => {
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true);
    const store = init.data!;

    const caseWithClinicalHistory = (store.surgicalCases ?? []).find((c) =>
      (store.surgicalOperativeRecords ?? []).some((r) => r.surgicalCaseId === c.id)
    );
    assert.ok(caseWithClinicalHistory);

    const delRes = await surgeryService.deleteSurgicalCaseIfAllowed(caseWithClinicalHistory.id);
    assert.equal(delRes.ok, false);
    assert.match(delRes.error ?? '', /arquiv|registro/i);

    const archRes = await surgeryService.archiveSurgicalCase(
      caseWithClinicalHistory.id,
      'Arquivamento administrativo após conferência (demo).'
    );
    assert.equal(archRes.ok, true, archRes.error);
    assert.equal(archRes.data?.archived, true);
  });
});

// ===========================================================================
// 9. Migração 2.8.0 -> 2.9.0 e Validação de Integridade de Backup
// ===========================================================================
describe('Migração 2.8.0 -> 2.9.0 e integridade referencial de backup cirúrgico', () => {
  it('migra v2.8.0 (V0.4.6) para v2.9.0 (V0.5.7) com cópia de segurança prévia e aborta se backup falhar', async () => {
    const seed = createDemoSeedData();
    const v28Store: StorageSchemaV1 = {
      ...seed,
      schemaVersion: '2.8.0',
      appVersion: '0.4.6',
      surgicalProtocolTemplates: undefined,
      surgicalCases: undefined,
      surgicalOperativeRecords: undefined,
      surgicalMaterialItems: undefined,
      postOpFollowUpPlans: undefined,
      postOpEvolutions: undefined,
      postOpComplications: undefined,
      postOpContacts: undefined,
    };

    const rawV28 = JSON.stringify(v28Store);
    mockStorage.setItem(APP_STORAGE_KEY, rawV28);

    // 1. Falha de backup prévio deve abortar sem corromper store v2.8.0
    mockStorage.failOnKeys.add(MIGRATION_BACKUP_STORAGE_KEY);
    const failRes = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(failRes.ok, false);
    assert.equal(mockStorage.getItem(APP_STORAGE_KEY), rawV28);

    // 2. Com backup disponível, migra preservando todos os dados anteriores e inicializando Cirurgias
    mockStorage.failOnKeys.clear();
    const okRes = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(okRes.ok, true, okRes.error);
    assert.equal(okRes.data!.schemaVersion, '2.16.0');
    assert.equal(okRes.data!.appVersion, APP_VERSION);
    assert.equal(okRes.data!.patients.length, v28Store.patients.length);
    assert.ok((okRes.data!.surgicalProtocolTemplates ?? []).length >= 7);
    assert.ok((okRes.data!.surgicalCases ?? []).length >= 5);
    assert.ok(mockStorage.getItem(MIGRATION_BACKUP_STORAGE_KEY));
  });

  it('rejeita backup JSON com registro transoperatório órfão ou paciente divergente do caso', async () => {
    const seed = createDemoSeedData();
    const clean = validateStoreReferentialIntegrity(seed);
    assert.equal(clean.valid, true, clean.errors.join(' | '));

    // Corrompe patientId de um registro transoperatório (mistura de pacientes)
    const crossPatientStore = structuredClone(seed);
    const opRec = crossPatientStore.surgicalOperativeRecords![0];
    const otherPatient = crossPatientStore.patients.find((p) => p.id !== opRec.patientId)!;
    opRec.patientId = otherPatient.id;

    const integrity = validateStoreReferentialIntegrity(crossPatientStore);
    assert.equal(integrity.valid, false);
    assert.ok(integrity.errors.some((e) => /paciente|diverg/i.test(e)));

    const backupCheck = clinicService.validateDemoBackupPayload(JSON.stringify(crossPatientStore));
    assert.equal(backupCheck.ok, false);
    assert.match(backupCheck.error ?? '', /integridade/i);
  });
});
