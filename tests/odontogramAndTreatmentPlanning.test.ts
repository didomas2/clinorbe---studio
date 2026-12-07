import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  classifyOdontogramRecordState,
  getOdontogramLifecycleCounts,
  isToothCompatibleWithDentitionMode,
  summarizeToothRecords,
  validateOdontogramRecordInput,
} from '@/src/domain/odontogramRules';
import {
  detectTreatmentStageDependencyCycle,
  findDuplicateTreatmentStages,
  validateTreatmentPlanInput,
} from '@/src/domain/treatmentPlanRules';
import { createDemoSeedData } from '@/src/data/seedData';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import { clinicService } from '@/src/services/clinicService';
import { treatmentService } from '@/src/services/treatmentService';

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

describe('I006 — Odontograma e Planejamento de Tratamento (v0.12.16)', () => {
  beforeEach(async () => {
    const memStorage = createMemoryLocalStorage();
    (globalThis as unknown as { localStorage: Storage }).localStorage = memStorage;
    (globalThis as unknown as { window: { localStorage: Storage } }).window = {
      localStorage: memStorage,
    };
    setPersistenceModeOverrideForTests('demo_local');
    await clinicStoreRepository.saveStore(createDemoSeedData());
  });

  it('valida notação FDI, compatibilidade de dentição, faces anatômicas e data/hora clínica real', () => {
    const store = createDemoSeedData();
    const patient = store.patients[0];
    const prof = store.professionals[0];

    assert.equal(isToothCompatibleWithDentitionMode('16', 'permanent'), true);
    assert.equal(isToothCompatibleWithDentitionMode('55', 'permanent'), false);
    assert.equal(isToothCompatibleWithDentitionMode('55', 'deciduous'), true);
    assert.equal(isToothCompatibleWithDentitionMode('16', 'deciduous'), false);
    assert.equal(isToothCompatibleWithDentitionMode('55', 'mixed'), true);
    assert.equal(isToothCompatibleWithDentitionMode('16', 'mixed'), true);

    // Dente inválido na notação FDI
    const badFdi = validateOdontogramRecordInput(
      {
        patientId: patient.id,
        professionalId: prof.id,
        dentitionMode: 'permanent',
        teeth: ['99'],
        surfaces: ['O'],
        kind: 'carie',
        description: 'Lesão cariosa',
        recordedAt: '2026-06-15T10:00',
      },
      true
    );
    assert.ok(badFdi.teeth);

    // Dente decíduo em modo permanente
    const badDentition = validateOdontogramRecordInput(
      {
        patientId: patient.id,
        professionalId: prof.id,
        dentitionMode: 'permanent',
        teeth: ['55'],
        surfaces: ['O'],
        kind: 'carie',
        description: 'Lesão cariosa em decíduo',
        recordedAt: '2026-06-15T10:00',
      },
      true
    );
    assert.ok(badDentition.teeth?.includes('incompatível'));

    // Combinação inválida de 'whole' + face individual
    const badSurfaces = validateOdontogramRecordInput(
      {
        patientId: patient.id,
        professionalId: prof.id,
        dentitionMode: 'permanent',
        teeth: ['16'],
        surfaces: ['whole', 'O'],
        kind: 'restauracao',
        description: 'Restauração',
        recordedAt: '2026-06-15T10:00',
      },
      true
    );
    assert.ok(badSurfaces.surfaces);

    // Data civil impossível
    const badDate = validateOdontogramRecordInput(
      {
        patientId: patient.id,
        professionalId: prof.id,
        dentitionMode: 'permanent',
        teeth: ['16'],
        surfaces: ['O'],
        kind: 'carie',
        description: 'Lesão cariosa',
        recordedAt: '2026-02-30T10:00',
      },
      true
    );
    assert.ok(badDate.recordedAt);
  });

  it('distingue achados atuais, procedimentos planejados, tratamentos realizados e registros históricos preservando finalizados e autoria', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const profA = store.professionals[0];
    const profB = store.professionals[1] ?? store.professionals[0];

    // 1. Cria rascunho de achado e impede alteração de autoria original
    const draftRes = await clinicService.saveOdontogramRecord({
      input: {
        patientId: patient.id,
        professionalId: profA.id,
        dentitionMode: 'permanent',
        teeth: ['26'],
        surfaces: ['O', 'M'],
        kind: 'carie',
        description: 'Cárie ocluso-mesial em elemento 26.',
        recordedAt: '2026-06-15T09:00',
        anatomicalRegion: 'Quadrante superior esquerdo',
      },
      finalize: false,
    });
    assert.equal(draftRes.ok, true, draftRes.error);
    const draft = draftRes.data!;

    if (profB.id !== profA.id) {
      const changeAuthorRes = await clinicService.saveOdontogramRecord({
        recordId: draft.id,
        input: {
          patientId: patient.id,
          professionalId: profB.id,
          dentitionMode: 'permanent',
          teeth: ['26'],
          surfaces: ['O', 'M'],
          kind: 'carie',
          description: 'Tentativa de alterar autoria.',
          recordedAt: '2026-06-15T09:05',
        },
        finalize: false,
      });
      assert.equal(changeAuthorRes.ok, false);
      assert.match(changeAuthorRes.error ?? '', /autoria/i);
    }

    // Não permite retificar rascunho ainda não finalizado
    const rectDraftRes = await clinicService.saveOdontogramRecord({
      parentRecordId: draft.id,
      input: {
        patientId: patient.id,
        professionalId: profA.id,
        dentitionMode: 'permanent',
        teeth: ['26'],
        surfaces: ['O'],
        kind: 'carie',
        description: 'Retificação indevida de rascunho.',
        recordedAt: '2026-06-15T09:10',
      },
      finalize: true,
    });
    assert.equal(rectDraftRes.ok, false);
    assert.match(rectDraftRes.error ?? '', /finalizados/i);

    // 2. Finaliza o achado
    const finalizedRes = await clinicService.saveOdontogramRecord({
      recordId: draft.id,
      input: {
        patientId: patient.id,
        professionalId: profA.id,
        dentitionMode: 'permanent',
        teeth: ['26'],
        surfaces: ['O', 'M'],
        kind: 'carie',
        description: 'Cárie ocluso-mesial confirmada em 26.',
        recordedAt: '2026-06-15T09:15',
      },
      finalize: true,
    });
    assert.equal(finalizedRes.ok, true, finalizedRes.error);
    const finalizedFinding = finalizedRes.data!;

    // Sobrescrita de registro finalizado deve ser bloqueada
    const overwriteRes = await clinicService.saveOdontogramRecord({
      recordId: finalizedFinding.id,
      input: {
        patientId: patient.id,
        professionalId: profA.id,
        dentitionMode: 'permanent',
        teeth: ['26'],
        surfaces: ['O'],
        kind: 'sem_alteracao',
        description: 'Tentativa de sobrescrita.',
        recordedAt: '2026-06-15T09:20',
      },
      finalize: true,
    });
    assert.equal(overwriteRes.ok, false);
    assert.match(overwriteRes.error ?? '', /sobrescritos/i);

    // 3. Retificação vinculada preserva o original e o classifica como histórico
    const rectRes = await clinicService.saveOdontogramRecord({
      parentRecordId: finalizedFinding.id,
      input: {
        patientId: patient.id,
        professionalId: profA.id,
        dentitionMode: 'permanent',
        teeth: ['26'],
        surfaces: ['O', 'M', 'D'],
        kind: 'carie',
        description: 'Retificação: extensão confirmada também na face distal.',
        recordedAt: '2026-06-15T09:30',
      },
      finalize: true,
    });
    assert.equal(rectRes.ok, true, rectRes.error);
    const rectification = rectRes.data!;
    assert.equal(rectification.isRectification, true);
    assert.equal(rectification.parentRecordId, finalizedFinding.id);

    // 4. Procedimento planejado e tratamento realizado
    const plannedRes = await clinicService.saveOdontogramRecord({
      input: {
        patientId: patient.id,
        professionalId: profA.id,
        dentitionMode: 'permanent',
        teeth: ['26'],
        surfaces: ['O', 'M', 'D'],
        kind: 'procedimento_planejado',
        description: 'Planejada restauração MOD em resina.',
        recordedAt: '2026-06-15T09:35',
      },
      finalize: true,
    });
    assert.equal(plannedRes.ok, true, plannedRes.error);

    const completedRes = await clinicService.saveOdontogramRecord({
      input: {
        patientId: patient.id,
        professionalId: profA.id,
        dentitionMode: 'permanent',
        teeth: ['14'],
        surfaces: ['O'],
        kind: 'procedimento_realizado',
        description: 'Restauração oclusal concluída.',
        recordedAt: '2026-06-15T09:40',
      },
      finalize: true,
    });
    assert.equal(completedRes.ok, true, completedRes.error);

    const records = [
      finalizedFinding,
      rectification,
      plannedRes.data!,
      completedRes.data!,
    ];
    assert.equal(classifyOdontogramRecordState(finalizedFinding, records), 'historical_record');
    assert.equal(classifyOdontogramRecordState(rectification, records), 'current_finding');
    assert.equal(classifyOdontogramRecordState(plannedRes.data!, records), 'planned_procedure');
    assert.equal(classifyOdontogramRecordState(completedRes.data!, records), 'completed_treatment');

    const counts = getOdontogramLifecycleCounts(records);
    assert.equal(counts.historical_record, 1);
    assert.equal(counts.current_finding, 1);
    assert.equal(counts.planned_procedure, 1);
    assert.equal(counts.completed_treatment, 1);

    const tooth26 = summarizeToothRecords('26', records);
    assert.equal(tooth26.historicalCount, 1);
    assert.equal(tooth26.currentFindingsCount, 1);
    assert.equal(tooth26.hasPlannedProcedure, true);
  });

  it('cria etapa de plano diretamente a partir de achado confirmado, rejeita rascunhos, impede duplicidade e preserva independência clínica/comercial', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const prof = store.professionals[0];
    const proc = store.procedures[0];

    // Achado em rascunho não pode gerar etapa
    const unconfirmedFinding = await clinicService.saveOdontogramRecord({
      input: {
        patientId: patient.id,
        professionalId: prof.id,
        dentitionMode: 'permanent',
        teeth: ['36'],
        surfaces: ['O'],
        kind: 'carie',
        description: 'Achado ainda em rascunho.',
        recordedAt: '2026-06-16T08:00',
      },
      finalize: false,
    });
    assert.equal(unconfirmedFinding.ok, true);

    const fromDraftRes = await clinicService.createTreatmentStageFromOdontogramFinding({
      sourceOdontogramRecordId: unconfirmedFinding.data!.id,
      procedureId: proc.id,
      recordedAt: '2026-06-16T08:10',
    });
    assert.equal(fromDraftRes.ok, false);
    assert.match(fromDraftRes.error ?? '', /confirmados|finalizados/i);

    // Finaliza achado e cria plano com 2 alternativas terapêuticas
    const confirmedFinding = await clinicService.saveOdontogramRecord({
      recordId: unconfirmedFinding.data!.id,
      input: {
        patientId: patient.id,
        professionalId: prof.id,
        dentitionMode: 'permanent',
        teeth: ['36'],
        surfaces: ['O'],
        kind: 'carie',
        description: 'Cárie oclusal confirmada em 36.',
        recordedAt: '2026-06-16T08:05',
        anatomicalRegion: 'Quadrante inferior esquerdo',
      },
      finalize: true,
    });
    assert.equal(confirmedFinding.ok, true);

    const altAId = generateUuid();
    const altBId = generateUuid();
    const initialStageId = generateUuid();
    const planRes = await treatmentService.createTreatmentPlan({
      patientId: patient.id,
      responsibleProfessionalId: prof.id,
      title: 'Plano Reabilitador 36',
      objective: 'Comparar opções terapêuticas',
      specialty: 'Odontologia Clínica',
      status: 'proposto',
      alternatives: [
        { id: altAId, label: 'Alternativa Conservadora', isRecommendedByClinician: true },
        { id: altBId, label: 'Alternativa Protética' },
      ],
      stages: [
        {
          id: initialStageId,
          procedureNameSnapshot: 'Adequação inicial',
          title: 'Adequação inicial do meio',
          status: 'planejada',
          alternativeId: altAId,
          phaseName: 'Fase 1 — Adequação',
          phaseOrder: 1,
        },
      ],
    });
    assert.equal(planRes.ok, true, planRes.error);
    const plan = planRes.data!;
    assert.equal(plan.acceptedAt, undefined);
    assert.ok(plan.clinicalIndicationAt);

    // Cria etapa a partir do achado confirmado na Alternativa A
    const stageFromFindingRes = await clinicService.createTreatmentStageFromOdontogramFinding({
      sourceOdontogramRecordId: confirmedFinding.data!.id,
      existingPlanId: plan.id,
      alternativeId: altAId,
      phaseName: 'Fase 2 — Restauradora',
      phaseOrder: 2,
      procedureId: proc.id,
      dependsOnStageIds: [initialStageId],
      recordedAt: '2026-06-16T08:15',
    });
    assert.equal(stageFromFindingRes.ok, true, stageFromFindingRes.error);
    const createdStage = stageFromFindingRes.data!.stage;
    assert.equal(createdStage.status, 'planejada');
    assert.equal(createdStage.sourceOdontogramRecordId, confirmedFinding.data!.id);
    assert.deepEqual(createdStage.teeth, ['36']);
    assert.deepEqual(createdStage.dependsOnStageIds, [initialStageId]);
    assert.equal(stageFromFindingRes.data!.plan.acceptedAt, undefined);

    // Tentativa de duplicar o mesmo achado na mesma alternativa deve falhar
    const duplicateRes = await clinicService.createTreatmentStageFromOdontogramFinding({
      sourceOdontogramRecordId: confirmedFinding.data!.id,
      existingPlanId: plan.id,
      alternativeId: altAId,
      phaseName: 'Fase 2 — Restauradora',
      phaseOrder: 2,
      procedureId: proc.id,
      recordedAt: '2026-06-16T08:20',
    });
    assert.equal(duplicateRes.ok, false);
    assert.match(duplicateRes.error ?? '', /duplicada/i);

    // Na Alternativa B (terapêutica distinta), o mesmo achado pode originar uma etapa própria
    const altBStageRes = await clinicService.createTreatmentStageFromOdontogramFinding({
      sourceOdontogramRecordId: confirmedFinding.data!.id,
      existingPlanId: plan.id,
      alternativeId: altBId,
      phaseName: 'Fase 1 — Reabilitação',
      phaseOrder: 1,
      customTitle: 'Coroa cerâmica elemento 36',
      recordedAt: '2026-06-16T08:25',
    });
    assert.equal(altBStageRes.ok, true, altBStageRes.error);

    // Dependência: não permite concluir etapa dependente antes do pré-requisito
    const prematureComplete = await treatmentService.completeTreatmentPlanStage(
      plan.id,
      createdStage.id
    );
    assert.equal(prematureComplete.ok, false);
    assert.match(prematureComplete.error ?? '', /depende da conclusão/i);

    // Concluir pré-requisito e depois a etapa dependente -> não gera aceite comercial automaticamente
    const compPre = await treatmentService.completeTreatmentPlanStage(plan.id, initialStageId);
    assert.equal(compPre.ok, true, compPre.error);
    const compDep = await treatmentService.completeTreatmentPlanStage(plan.id, createdStage.id);
    assert.equal(compDep.ok, true, compDep.error);
    assert.equal(compDep.data!.acceptedAt, undefined);
    assert.notEqual(compDep.data!.status, 'aceito');

    // Achado finalizado original no odontograma permanece intacto
    const latestStore = (await clinicStoreRepository.getStore()).data!;
    const preservedFinding = latestStore.odontogramRecords.find(
      (r) => r.id === confirmedFinding.data!.id
    );
    assert.ok(preservedFinding);
    assert.equal(preservedFinding!.description, 'Cárie oclusal confirmada em 36.');
    assert.equal(preservedFinding!.status, 'finalized');
  });

  it('rejeita dependências circulares, etapas duplicadas e vínculos incompatíveis de paciente/organização/RBAC/armazenamento', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patientA = store.patients[0];
    const patientB = store.patients[1];
    const prof = store.professionals[0];
    const proc = store.procedures[0];

    // Ciclo A -> B -> A detectado
    const s1 = generateUuid();
    const s2 = generateUuid();
    const cycle = detectTreatmentStageDependencyCycle([
      { id: s1, dependsOnStageIds: [s2] },
      { id: s2, dependsOnStageIds: [s1] },
    ]);
    assert.ok(cycle && cycle.length >= 3);

    const dupFindings = findDuplicateTreatmentStages([
      {
        procedureId: proc.id,
        procedureNameSnapshot: proc.name,
        title: proc.name,
        status: 'planejada',
        teeth: ['16'],
        surfaces: ['O'],
      },
      {
        procedureId: proc.id,
        procedureNameSnapshot: proc.name,
        title: proc.name,
        status: 'planejada',
        teeth: ['16'],
        surfaces: ['O'],
      },
    ]);
    assert.equal(dupFindings.length, 1);

    const cycleValidation = validateTreatmentPlanInput({
      patientId: patientA.id,
      responsibleProfessionalId: prof.id,
      title: 'Plano com ciclo',
      objective: 'Teste',
      specialty: 'Odontologia',
      status: 'rascunho',
      stages: [
        {
          id: s1,
          procedureNameSnapshot: 'Etapa 1',
          title: 'Etapa 1',
          status: 'planejada',
          dependsOnStageIds: [s2],
        },
        {
          id: s2,
          procedureNameSnapshot: 'Etapa 2',
          title: 'Etapa 2',
          status: 'planejada',
          dependsOnStageIds: [s1],
        },
      ],
    });
    assert.ok(cycleValidation.stages?.includes('circular'));

    // Vínculo cross-paciente (achado do paciente B em plano do paciente A)
    const findingB = await clinicService.saveOdontogramRecord({
      input: {
        patientId: patientB.id,
        professionalId: prof.id,
        dentitionMode: 'permanent',
        teeth: ['11'],
        surfaces: ['V'],
        kind: 'fratura',
        description: 'Fratura incisal paciente B.',
        recordedAt: '2026-06-16T10:00',
      },
      finalize: true,
    });
    assert.equal(findingB.ok, true);

    const crossPatientPlan = await treatmentService.createTreatmentPlan({
      patientId: patientA.id,
      responsibleProfessionalId: prof.id,
      title: 'Plano incompatível',
      objective: 'Teste cross-patient',
      specialty: 'Odontologia',
      status: 'rascunho',
      stages: [
        {
          procedureNameSnapshot: 'Restauração',
          title: 'Restauração 11',
          status: 'planejada',
          sourceOdontogramRecordId: findingB.data!.id,
        },
      ],
    });
    assert.equal(crossPatientPlan.ok, false);
    assert.match(crossPatientPlan.error ?? '', /outro paciente/i);

    // Vínculo cross-organização
    const foreignOrgId = generateUuid();
    const foreignPatientId = generateUuid();
    await clinicStoreRepository.saveStore({
      ...((await clinicStoreRepository.getStore()).data!),
      patients: [
        ...((await clinicStoreRepository.getStore()).data!.patients),
        {
          ...patientA,
          id: foreignPatientId,
          organizationId: foreignOrgId,
          clinicId: generateUuid(),
          internalCode: 'PAC-FOREIGN-I006',
          fullName: 'Paciente Outra Organização',
        },
      ],
    });

    const crossOrgPlan = await treatmentService.createTreatmentPlan({
      patientId: foreignPatientId,
      responsibleProfessionalId: prof.id,
      title: 'Plano cross-org',
      objective: 'Teste isolamento',
      specialty: 'Odontologia',
      status: 'rascunho',
      stages: [
        {
          procedureNameSnapshot: 'Avaliação',
          title: 'Avaliação',
          status: 'planejada',
        },
      ],
    });
    assert.equal(crossOrgPlan.ok, false);
    assert.match(crossOrgPlan.error ?? '', /organização\/clínica ativa/i);

    // RBAC: sem permissão clinical_records.finalize deve bloquear finalização no odontograma
    const noFinalizePerm = await clinicService.saveOdontogramRecord({
      input: {
        patientId: patientA.id,
        professionalId: prof.id,
        dentitionMode: 'permanent',
        teeth: ['16'],
        surfaces: ['O'],
        kind: 'carie',
        description: 'Teste RBAC',
        recordedAt: '2026-06-16T11:00',
      },
      finalize: true,
      effectivePermissions: ['clinical_records.view', 'clinical_records.create'],
    });
    assert.equal(noFinalizePerm.ok, false);
    assert.match(noFinalizePerm.error ?? '', /clinical_records\.finalize/);

    // Modo backend deve retornar erro explícito sem fallback em LocalStorage
    setPersistenceModeOverrideForTests('backend_dev');
    const backendWrite = await treatmentService.createTreatmentPlan({
      patientId: patientA.id,
      responsibleProfessionalId: prof.id,
      title: 'Plano backend',
      objective: 'Teste',
      specialty: 'Odontologia',
      status: 'rascunho',
      stages: [
        {
          procedureNameSnapshot: 'Avaliação',
          title: 'Avaliação',
          status: 'planejada',
        },
      ],
    });
    assert.equal(backendWrite.ok, false);
    setPersistenceModeOverrideForTests('demo_local');

    // Falha de armazenamento (quota/write error) não retorna ok: true
    const originalStorage = globalThis.localStorage;
    const failingStorage: Storage = {
      get length() {
        return originalStorage.length;
      },
      getItem: (k: string) => originalStorage.getItem(k),
      key: (i: number) => originalStorage.key(i),
      removeItem: (k: string) => originalStorage.removeItem(k),
      clear: () => originalStorage.clear(),
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    (globalThis as unknown as { localStorage: Storage }).localStorage = failingStorage;
    (globalThis as unknown as { window: { localStorage: Storage } }).window = {
      localStorage: failingStorage,
    };
    const storageFail = await clinicService.saveOdontogramRecord({
      input: {
        patientId: patientA.id,
        professionalId: prof.id,
        dentitionMode: 'permanent',
        teeth: ['15'],
        surfaces: ['O'],
        kind: 'carie',
        description: 'Teste falha de disco',
        recordedAt: '2026-06-16T12:00',
      },
      finalize: false,
    });
    assert.equal(storageFail.ok, false);
    (globalThis as unknown as { localStorage: Storage }).localStorage = originalStorage;
    (globalThis as unknown as { window: { localStorage: Storage } }).window = {
      localStorage: originalStorage,
    };

    // Persistência mantém schemaVersion 2.16.0
    const persisted = (await clinicStoreRepository.getStore()).data!;
    assert.equal(persisted.schemaVersion, '2.16.0');
  });
});
