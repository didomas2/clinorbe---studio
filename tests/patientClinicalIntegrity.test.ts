import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  BRAND_CONFIG,
  buildBrandExportFilename,
  formatBrandBrowserTitle,
} from '@/shared/brand';
import { APP_VERSION } from '@/shared/version';
import {
  ClinicalNoteInput,
  MedicalHistoryInput,
  isValidClinicalDate,
  isValidClinicalDateTime,
  validateClinicalDateTime,
  validateClinicalNoteInput,
} from '@/src/domain/clinicalRecordRules';
import { PatientInput } from '@/src/domain/patientValidation';
import { createDocumentTemplatesSeed } from '@/src/data/documentTemplatesSeedData';
import { createDemoSeedData } from '@/src/data/seedData';
import { APP_STORAGE_KEY, SESSION_STORAGE_KEY } from '@/src/lib/storage';
import type { ClinicStoreRepository } from '@/src/repositories/contracts';
import {
  configurePersistenceAdapters,
  resetPersistenceAdapters,
} from '@/src/repositories/persistenceAdapter';
import { backupService } from '@/src/services/backupService';
import { clinicService } from '@/src/services/clinicService';
import { patientService } from '@/src/services/patientService';
import type {
  Appointment,
  Clinic,
  ClinicalNote,
  MedicalHistory,
  Organization,
  Patient,
  Professional,
  RepositoryResult,
  StorageSchemaV1,
} from '@/src/types/models';

function createInstrumentedStoreRepository(initialStore: StorageSchemaV1) {
  let currentStore: StorageSchemaV1 = structuredClone(initialStore);
  let saveCalls = 0;
  let failNextGet: string | null = null;
  let failNextSave: string | null = null;

  const repository: ClinicStoreRepository = {
    async initializeIfEmpty(): Promise<RepositoryResult<StorageSchemaV1>> {
      return { ok: true, data: structuredClone(currentStore) };
    },
    async getStore(): Promise<RepositoryResult<StorageSchemaV1>> {
      if (failNextGet !== null) {
        const msg = failNextGet;
        failNextGet = null;
        return { ok: false, error: msg };
      }
      return { ok: true, data: structuredClone(currentStore) };
    },
    async saveStore(store: StorageSchemaV1): Promise<RepositoryResult<StorageSchemaV1>> {
      saveCalls += 1;
      if (failNextSave !== null) {
        const msg = failNextSave;
        failNextSave = null;
        return { ok: false, error: msg };
      }
      currentStore = structuredClone(store);
      return { ok: true, data: structuredClone(currentStore) };
    },
    async resetDemoStore(): Promise<RepositoryResult<StorageSchemaV1>> {
      currentStore = createDemoSeedData();
      return { ok: true, data: structuredClone(currentStore) };
    },
  };

  return {
    repository,
    getStoreSnapshot: () => structuredClone(currentStore),
    setStoreSnapshot: (next: StorageSchemaV1) => {
      currentStore = structuredClone(next);
    },
    getSaveCalls: () => saveCalls,
    resetSaveCalls: () => {
      saveCalls = 0;
    },
    failNextGetWith: (error: string) => {
      failNextGet = error;
    },
    failNextSaveWith: (error: string) => {
      failNextSave = error;
    },
  };
}

function buildValidPatientInput(overrides: Partial<PatientInput> = {}): PatientInput {
  return {
    fullName: 'Paciente Demo Atualizado',
    birthDate: '1990-05-15',
    sex: 'feminino',
    phone: '(82) 99999-1111',
    email: 'paciente.demo@example.com',
    cpf: '',
    address: 'Rua Fictícia, 100',
    administrativeNotes: 'Registro sintético de teste',
    status: 'active',
    ...overrides,
  };
}

function buildValidMedicalHistoryInput(
  overrides: Partial<MedicalHistoryInput> = {}
): MedicalHistoryInput {
  return {
    chiefComplaint: { status: 'informed', details: 'Sensibilidade dentária sintética' },
    medicalHistory: { status: 'denied', details: '' },
    preexistingConditions: { status: 'unknown', details: '' },
    allergies: { status: 'denied', details: '' },
    currentMedications: { status: 'denied', details: '' },
    surgicalHistory: { status: 'unknown', details: '' },
    clinicalObservations: 'Observação sintética de teste',
    ...overrides,
  };
}

function buildValidNoteInput(
  patientId: string,
  professionalId: string,
  overrides: Partial<ClinicalNoteInput> = {}
): ClinicalNoteInput {
  return {
    patientId,
    professionalId,
    dateTime: '2026-06-15T10:30',
    reason: 'Consulta de avaliação demonstrativa',
    evolutionFormat: 'livre',
    evolutionDescription: 'Evolução clínica demonstrativa registrada para teste de integridade.',
    conduct: 'Conduta demonstrativa padrão.',
    guidance: 'Orientações demonstrativas.',
    complementaryNotes: '',
    ...overrides,
  };
}

function buildMultiTenantTestFixture() {
  const seed = createDemoSeedData();
  const now = '2026-06-10T12:00:00.000Z';

  const orgAId = seed.selectedOrganizationId;
  const clinicA1Id = seed.selectedClinicId;
  const clinicA2Id = 'clinic-demo-a2';
  const orgBId = 'org-demo-b';
  const clinicB1Id = 'clinic-demo-b1';

  const orgB: Organization = {
    id: orgBId,
    name: 'Organização Demo B',
    slug: 'org-demo-b',
    createdAt: now,
    updatedAt: now,
  };
  const clinicA2: Clinic = {
    ...seed.clinics[0],
    id: clinicA2Id,
    organizationId: orgAId,
    name: 'Unidade Secundária Demo A2',
    tradeName: 'Clínica Demo A2',
  };
  const clinicB1: Clinic = {
    ...seed.clinics[0],
    id: clinicB1Id,
    organizationId: orgBId,
    name: 'Clínica Demo B1',
    tradeName: 'Clínica Demo B1',
  };

  const profA1 = seed.professionals[0];
  const profA1Alt = seed.professionals[1];
  const profA2: Professional = {
    ...profA1,
    id: 'prof-demo-a2',
    organizationId: orgAId,
    clinicId: clinicA2Id,
    name: 'Dra. Demo Unidade A2',
  };
  const profB1: Professional = {
    ...profA1,
    id: 'prof-demo-b1',
    organizationId: orgBId,
    clinicId: clinicB1Id,
    name: 'Dr. Demo Organização B',
  };

  const patientA1 = seed.patients[0];
  const patientA1Other = seed.patients[1];
  const patientA2: Patient = {
    ...patientA1,
    id: 'pat-demo-a2',
    organizationId: orgAId,
    clinicId: clinicA2Id,
    internalCode: 'PAC-9001',
    fullName: 'Paciente Demo Unidade A2',
  };
  const patientB1: Patient = {
    ...patientA1,
    id: 'pat-demo-b1',
    organizationId: orgBId,
    clinicId: clinicB1Id,
    internalCode: 'PAC-9002',
    fullName: 'Paciente Demo Organização B',
  };

  const apptA1Patient1: Appointment = {
    id: 'appt-demo-a1-p1',
    organizationId: orgAId,
    clinicId: clinicA1Id,
    patientId: patientA1.id,
    professionalId: profA1.id,
    date: '2026-06-15',
    startTime: '10:00',
    endTime: '10:45',
    type: 'consulta',
    status: 'confirmado',
    notes: 'Agendamento sintético paciente A1',
    createdAt: now,
    updatedAt: now,
  };
  const apptA1Patient2: Appointment = {
    ...apptA1Patient1,
    id: 'appt-demo-a1-p2',
    patientId: patientA1Other.id,
  };
  const apptB1: Appointment = {
    ...apptA1Patient1,
    id: 'appt-demo-b1',
    organizationId: orgBId,
    clinicId: clinicB1Id,
    patientId: patientB1.id,
    professionalId: profB1.id,
  };

  const draftNoteB1: ClinicalNote = {
    id: 'note-draft-org-b',
    organizationId: orgBId,
    clinicId: clinicB1Id,
    patientId: patientB1.id,
    professionalId: profB1.id,
    dateTime: '2026-06-14T09:00',
    reason: 'Rascunho Organização B',
    evolutionDescription: 'Texto confidencial Organização B.',
    conduct: 'Conduta B.',
    guidance: '',
    complementaryNotes: '',
    status: 'draft',
    isRectification: false,
    createdAt: now,
    updatedAt: now,
  };
  const finalizedNoteB1: ClinicalNote = {
    ...draftNoteB1,
    id: 'note-final-org-b',
    status: 'finalized',
    finalizedAt: now,
  };
  const draftNoteA2: ClinicalNote = {
    ...draftNoteB1,
    id: 'note-draft-clinic-a2',
    organizationId: orgAId,
    clinicId: clinicA2Id,
    patientId: patientA2.id,
    professionalId: profA2.id,
    reason: 'Rascunho Unidade A2',
  };
  const foreignHistoryB1: MedicalHistory = {
    id: 'mh-org-b',
    organizationId: orgBId,
    clinicId: clinicB1Id,
    patientId: patientB1.id,
    ...buildValidMedicalHistoryInput(),
    updatedByProfessionalId: profB1.id,
    createdAt: now,
    updatedAt: now,
  };

  const store: StorageSchemaV1 = {
    ...seed,
    organizations: [...seed.organizations, orgB],
    clinics: [...seed.clinics, clinicA2, clinicB1],
    professionals: [...seed.professionals, profA2, profB1],
    patients: [...seed.patients, patientA2, patientB1],
    appointments: [...seed.appointments, apptA1Patient1, apptA1Patient2, apptB1],
    medicalHistories: [...seed.medicalHistories, foreignHistoryB1],
    clinicalNotes: [...seed.clinicalNotes, draftNoteB1, finalizedNoteB1, draftNoteA2],
  };

  return {
    store,
    orgAId,
    clinicA1Id,
    clinicA2Id,
    orgBId,
    clinicB1Id,
    profA1,
    profA1Alt,
    profA2,
    profB1,
    patientA1,
    patientA1Other,
    patientA2,
    patientB1,
    apptA1Patient1,
    apptA1Patient2,
    apptB1,
    draftNoteB1,
    finalizedNoteB1,
    draftNoteA2,
  };
}

describe('HT-DEV-CZ-I001 — Integridade de Pacientes e Prontuário Clínico (V0.12.10)', () => {
  let harness: ReturnType<typeof createInstrumentedStoreRepository>;
  let fx: ReturnType<typeof buildMultiTenantTestFixture>;

  beforeEach(() => {
    fx = buildMultiTenantTestFixture();
    harness = createInstrumentedStoreRepository(fx.store);
    configurePersistenceAdapters({ storeRepository: harness.repository });
  });

  afterEach(() => {
    resetPersistenceAdapters();
  });

  it('1. rejeita identificadores inválidos ou inexistentes em pacientes, anamnese e evoluções antes da persistência', async () => {
    const badPatientUpdate = await patientService.updatePatient('   ', buildValidPatientInput());
    assert.equal(badPatientUpdate.ok, false);

    const badPatientToggle = await patientService.togglePatientStatus('id com espaco', 'inactive');
    assert.equal(badPatientToggle.ok, false);

    const badHistoryPatient = await clinicService.saveMedicalHistory(
      'pat-inexistente-999',
      fx.profA1.id,
      buildValidMedicalHistoryInput()
    );
    assert.equal(badHistoryPatient.ok, false);

    const badHistoryProf = await clinicService.saveMedicalHistory(
      fx.patientA1.id,
      '   ',
      buildValidMedicalHistoryInput()
    );
    assert.equal(badHistoryProf.ok, false);

    const badNoteId = await clinicService.saveClinicalNote({
      noteId: 'nota invalida com espaco',
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id),
    });
    assert.equal(badNoteId.ok, false);

    const missingPatientNote = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput('pat-inexistente-999', fx.profA1.id),
    });
    assert.equal(missingPatientNote.ok, false);

    const missingProfNote = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, 'prof-inexistente-999'),
    });
    assert.equal(missingProfNote.ok, false);

    assert.equal(harness.getSaveCalls(), 0, 'Nenhuma operação inválida deve alcançar saveStore.');
  });

  it('2. bloqueia updatePatient() e togglePatientStatus() para pacientes de outra organização ou outra clínica (mantendo restrição de escopo)', async () => {
    const crossOrgUpdate = await patientService.updatePatient(
      fx.patientB1.id,
      buildValidPatientInput({ fullName: 'Tentativa Adulteração Org B' })
    );
    assert.equal(crossOrgUpdate.ok, false);

    const crossOrgToggle = await patientService.togglePatientStatus(fx.patientB1.id, 'inactive');
    assert.equal(crossOrgToggle.ok, false);

    const crossClinicUpdate = await patientService.updatePatient(
      fx.patientA2.id,
      buildValidPatientInput({ fullName: 'Tentativa Adulteração Clínica A2' })
    );
    assert.equal(crossClinicUpdate.ok, false);

    const crossClinicToggle = await patientService.togglePatientStatus(fx.patientA2.id, 'inactive');
    assert.equal(crossClinicToggle.ok, false);

    const crossOrgRefProf = await patientService.updatePatient(
      fx.patientA1.id,
      buildValidPatientInput({ referenceProfessionalId: fx.profB1.id })
    );
    assert.equal(crossOrgRefProf.ok, false);

    assert.equal(harness.getSaveCalls(), 0);

    // Verifica que os registros fora do escopo permaneceram intactos
    const snap = harness.getStoreSnapshot();
    assert.equal(
      snap.patients.find((p) => p.id === fx.patientB1.id)?.fullName,
      'Paciente Demo Organização B'
    );
    assert.equal(
      snap.patients.find((p) => p.id === fx.patientA2.id)?.fullName,
      'Paciente Demo Unidade A2'
    );

    // Contexto organizacional/clínico corrompido também deve ser rejeitado
    harness.setStoreSnapshot({
      ...snap,
      selectedClinicId: fx.clinicB1Id, // clínica de outra organização
    });
    const invalidScopeUpdate = await patientService.updatePatient(
      fx.patientB1.id,
      buildValidPatientInput()
    );
    assert.equal(invalidScopeUpdate.ok, false);
    assert.equal(harness.getSaveCalls(), 0);
  });

  it('3. bloqueia escritas clínicas cross-organization e cross-clinic em saveMedicalHistory() e saveClinicalNote()', async () => {
    const mhCrossOrgPatient = await clinicService.saveMedicalHistory(
      fx.patientB1.id,
      fx.profA1.id,
      buildValidMedicalHistoryInput()
    );
    assert.equal(mhCrossOrgPatient.ok, false);

    const mhCrossClinicPatient = await clinicService.saveMedicalHistory(
      fx.patientA2.id,
      fx.profA1.id,
      buildValidMedicalHistoryInput()
    );
    assert.equal(mhCrossClinicPatient.ok, false);

    const mhCrossOrgProf = await clinicService.saveMedicalHistory(
      fx.patientA1.id,
      fx.profB1.id,
      buildValidMedicalHistoryInput()
    );
    assert.equal(mhCrossOrgProf.ok, false);

    const noteCrossOrgPatient = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientB1.id, fx.profA1.id),
    });
    assert.equal(noteCrossOrgPatient.ok, false);

    const noteCrossOrgProf = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profB1.id),
    });
    assert.equal(noteCrossOrgProf.ok, false);

    const noteCrossClinicProf = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA2.id),
    });
    assert.equal(noteCrossClinicProf.ok, false);

    // Edição de rascunho pertencente a outra organização ou outra clínica deve ser rejeitada
    const editNoteOrgB = await clinicService.saveClinicalNote({
      noteId: fx.draftNoteB1.id,
      finalize: false,
      input: buildValidNoteInput(fx.patientB1.id, fx.profA1.id, {
        reason: 'Tentativa cross-org',
      }),
    });
    assert.equal(editNoteOrgB.ok, false);

    const editNoteClinicA2 = await clinicService.saveClinicalNote({
      noteId: fx.draftNoteA2.id,
      finalize: false,
      input: buildValidNoteInput(fx.patientA2.id, fx.profA1.id, {
        reason: 'Tentativa cross-clinic',
      }),
    });
    assert.equal(editNoteClinicA2.ok, false);

    assert.equal(harness.getSaveCalls(), 0);
  });

  it('4. rejeita agendamentos incompatíveis (outro paciente, outra organização, inexistente ou malformado) e preserva vínculo histórico válido', async () => {
    const wrongPatientAppt = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        appointmentId: fx.apptA1Patient2.id,
      }),
    });
    assert.equal(wrongPatientAppt.ok, false);
    assert.match(wrongPatientAppt.error ?? '', /outro paciente/i);

    const crossOrgAppt = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        appointmentId: fx.apptB1.id,
      }),
    });
    assert.equal(crossOrgAppt.ok, false);

    const nonexistentAppt = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        appointmentId: 'appt-inexistente-999',
      }),
    });
    assert.equal(nonexistentAppt.ok, false);

    const whitespaceAppt = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        appointmentId: '   ',
      }),
    });
    assert.equal(whitespaceAppt.ok, false);

    assert.equal(harness.getSaveCalls(), 0);

    // Agendamento compatível é aceito e preservado ao editar rascunho sem reenviar appointmentId
    const validDraft = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        appointmentId: fx.apptA1Patient1.id,
      }),
    });
    assert.equal(validDraft.ok, true, validDraft.error);
    assert.equal(validDraft.data!.appointmentId, fx.apptA1Patient1.id);

    const editedDraft = await clinicService.saveClinicalNote({
      noteId: validDraft.data!.id,
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        reason: 'Rascunho editado preservando vínculo',
      }),
    });
    assert.equal(editedDraft.ok, true, editedDraft.error);
    assert.equal(editedDraft.data!.appointmentId, fx.apptA1Patient1.id);
  });

  it('5. rejeita retificações inválidas (pai inexistente, rascunho não finalizado, outro paciente, outra org e reatribuição de pai)', async () => {
    // Criar rascunho e nota finalizada no escopo autorizado
    const draftRes = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        reason: 'Rascunho não finalizado',
      }),
    });
    assert.equal(draftRes.ok, true, draftRes.error);

    const otherPatientFinalRes = await clinicService.saveClinicalNote({
      finalize: true,
      input: buildValidNoteInput(fx.patientA1Other.id, fx.profA1.id, {
        reason: 'Finalizada de outro paciente',
      }),
    });
    assert.equal(otherPatientFinalRes.ok, true, otherPatientFinalRes.error);

    const ownFinalRes = await clinicService.saveClinicalNote({
      finalize: true,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        appointmentId: fx.apptA1Patient1.id,
        reason: 'Evolução original finalizada',
        evolutionDescription: 'Descrição original imutável.',
      }),
    });
    assert.equal(ownFinalRes.ok, true, ownFinalRes.error);

    harness.resetSaveCalls();

    // Pai inexistente
    const nonexistentParent = await clinicService.saveClinicalNote({
      parentNoteId: 'note-inexistente-999',
      finalize: true,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id),
    });
    assert.equal(nonexistentParent.ok, false);

    // Pai vazio / malformado
    const malformedParent = await clinicService.saveClinicalNote({
      parentNoteId: '   ',
      finalize: true,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id),
    });
    assert.equal(malformedParent.ok, false);

    // Pai não finalizado (rascunho)
    const nonFinalizedParent = await clinicService.saveClinicalNote({
      parentNoteId: draftRes.data!.id,
      finalize: true,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id),
    });
    assert.equal(nonFinalizedParent.ok, false);
    assert.match(nonFinalizedParent.error ?? '', /finalizadas/i);

    // Pai pertencente a outro paciente
    const crossPatientParent = await clinicService.saveClinicalNote({
      parentNoteId: otherPatientFinalRes.data!.id,
      finalize: true,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id),
    });
    assert.equal(crossPatientParent.ok, false);
    assert.match(crossPatientParent.error ?? '', /outro paciente/i);

    // Pai pertencente a outra organização
    const crossOrgParent = await clinicService.saveClinicalNote({
      parentNoteId: fx.finalizedNoteB1.id,
      finalize: true,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id),
    });
    assert.equal(crossOrgParent.ok, false);

    // Tentar injetar parentNoteId ao editar um rascunho comum existente
    const reparentDraft = await clinicService.saveClinicalNote({
      noteId: draftRes.data!.id,
      parentNoteId: ownFinalRes.data!.id,
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id),
    });
    assert.equal(reparentDraft.ok, false);

    assert.equal(harness.getSaveCalls(), 0);

    // Retificação válida (rascunho -> finalizada) preserva autoria, vínculo e histórico originais
    const validAmendDraft = await clinicService.saveClinicalNote({
      parentNoteId: ownFinalRes.data!.id,
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1Alt.id, {
        dateTime: '2026-06-15T11:15',
        reason: 'Retificação em rascunho',
      }),
    });
    assert.equal(validAmendDraft.ok, true, validAmendDraft.error);
    assert.equal(validAmendDraft.data!.parentNoteId, ownFinalRes.data!.id);
    assert.equal(validAmendDraft.data!.isRectification, true);

    const finalizedAmend = await clinicService.saveClinicalNote({
      noteId: validAmendDraft.data!.id,
      finalize: true,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1Alt.id, {
        dateTime: '2026-06-15T11:20',
        reason: 'Retificação finalizada',
      }),
    });
    assert.equal(finalizedAmend.ok, true, finalizedAmend.error);
    assert.equal(finalizedAmend.data!.parentNoteId, ownFinalRes.data!.id);
    assert.equal(finalizedAmend.data!.isRectification, true);
    assert.equal(finalizedAmend.data!.professionalId, fx.profA1Alt.id);

    const originalAfter = harness
      .getStoreSnapshot()
      .clinicalNotes.find((n) => n.id === ownFinalRes.data!.id)!;
    assert.equal(originalAfter.professionalId, fx.profA1.id);
    assert.equal(originalAfter.appointmentId, fx.apptA1Patient1.id);
    assert.equal(originalAfter.evolutionDescription, 'Descrição original imutável.');
    assert.equal(originalAfter.status, 'finalized');
  });

  it('6. bloqueia reatribuição de paciente, sobrescrita de nota finalizada e preserva autoria original em edições de rascunho', async () => {
    const draftRes = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        appointmentId: fx.apptA1Patient1.id,
      }),
    });
    assert.equal(draftRes.ok, true, draftRes.error);
    const draft = draftRes.data!;

    harness.resetSaveCalls();

    // Tentar reatribuir paciente em nota existente deve ser bloqueado
    const reassignRes = await clinicService.saveClinicalNote({
      noteId: draft.id,
      finalize: false,
      input: buildValidNoteInput(fx.patientA1Other.id, fx.profA1.id),
    });
    assert.equal(reassignRes.ok, false);
    assert.match(reassignRes.error ?? '', /reatribuir o paciente/i);
    assert.equal(harness.getSaveCalls(), 0);

    // Editar rascunho preserva autoria original (profA1), patientId, createdAt e appointmentId
    const editRes = await clinicService.saveClinicalNote({
      noteId: draft.id,
      finalize: true,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1Alt.id, {
        reason: 'Finalização preservando autoria original',
      }),
    });
    assert.equal(editRes.ok, true, editRes.error);
    assert.equal(editRes.data!.professionalId, fx.profA1.id);
    assert.equal(editRes.data!.patientId, fx.patientA1.id);
    assert.equal(editRes.data!.appointmentId, fx.apptA1Patient1.id);
    assert.equal(editRes.data!.createdAt, draft.createdAt);
    assert.equal(editRes.data!.status, 'finalized');

    harness.resetSaveCalls();

    // Nota finalizada é estritamente imutável (inclusive tentando reverter para rascunho)
    const overwriteFinalized = await clinicService.saveClinicalNote({
      noteId: draft.id,
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        reason: 'Tentativa de sobrescrever nota finalizada',
      }),
    });
    assert.equal(overwriteFinalized.ok, false);
    assert.match(overwriteFinalized.error ?? '', /finalizados não podem ser sobrescritos/i);
    assert.equal(harness.getSaveCalls(), 0);
  });

  it('7. valida datas civis e timestamps clínicos reais em clinicalRecordRules.ts e bloqueia datas inexistentes em saveClinicalNote()', async () => {
    // Validação direta de datas civis
    assert.equal(isValidClinicalDate('2024-02-29'), true);
    assert.equal(isValidClinicalDate('2026-02-29'), false);
    assert.equal(isValidClinicalDate('2026-04-31'), false);
    assert.equal(isValidClinicalDate(' 2026-06-15 '), false);

    // Validação direta de timestamps clínicos
    assert.equal(isValidClinicalDateTime('2026-06-15T09:30'), true);
    assert.equal(isValidClinicalDateTime('2024-02-29T23:59'), true);
    assert.equal(isValidClinicalDateTime('2026-10-25T10:15:00.000Z'), true);
    assert.equal(isValidClinicalDateTime('2026-06-15T09:30:00-03:00'), true);

    const invalidDateTimes = [
      '',
      '   ',
      'data-invalida',
      '2026-06-15',
      '2026-02-29T10:00', // 2026 não é bissexto
      '2026-02-30T10:00',
      '2026-04-31T08:00',
      '2026-13-01T08:00',
      '2026-06-15T24:00',
      '2026-06-15T25:30',
      '2026-06-15T10:60',
      '2026-06-15T10:30+15:00',
      '1899-12-31T10:00',
      ' 2026-06-15T10:00',
    ];

    for (const badDt of invalidDateTimes) {
      assert.equal(isValidClinicalDateTime(badDt), false, `Esperava rejeição para "${badDt}"`);
      assert.equal(validateClinicalDateTime(badDt).valid, false);
      const errs = validateClinicalNoteInput(
        buildValidNoteInput(fx.patientA1.id, fx.profA1.id, { dateTime: badDt }),
        false
      );
      assert.ok(errs.dateTime, `validateClinicalNoteInput deve acusar erro para "${badDt}"`);
    }

    // Integração com saveClinicalNote: rejeita antes de persistir
    const impossibleDateRes = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id, {
        dateTime: '2026-02-30T10:00',
      }),
    });
    assert.equal(impossibleDateRes.ok, false);
    assert.equal(harness.getSaveCalls(), 0);
  });

  it('8. falhas de persistência ou leitura nunca retornam sucesso em patientService e clinicService', async () => {
    harness.failNextSaveWith('QuotaExceededError simulado (updatePatient)');
    const updateFail = await patientService.updatePatient(
      fx.patientA1.id,
      buildValidPatientInput({ fullName: 'Não Deve Persistir' })
    );
    assert.equal(updateFail.ok, false);
    assert.match(updateFail.error ?? '', /QuotaExceededError/);

    harness.failNextSaveWith('QuotaExceededError simulado (togglePatientStatus)');
    const toggleFail = await patientService.togglePatientStatus(fx.patientA1.id, 'inactive');
    assert.equal(toggleFail.ok, false);
    assert.match(toggleFail.error ?? '', /QuotaExceededError/);

    harness.failNextSaveWith('QuotaExceededError simulado (saveMedicalHistory)');
    const mhFail = await clinicService.saveMedicalHistory(
      fx.patientA1.id,
      fx.profA1.id,
      buildValidMedicalHistoryInput()
    );
    assert.equal(mhFail.ok, false);
    assert.match(mhFail.error ?? '', /QuotaExceededError/);

    harness.failNextSaveWith('QuotaExceededError simulado (saveClinicalNote)');
    const noteFail = await clinicService.saveClinicalNote({
      finalize: true,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id),
    });
    assert.equal(noteFail.ok, false);
    assert.match(noteFail.error ?? '', /QuotaExceededError/);

    harness.failNextGetWith('Falha simulada de leitura');
    const getFail = await clinicService.saveClinicalNote({
      finalize: false,
      input: buildValidNoteInput(fx.patientA1.id, fx.profA1.id),
    });
    assert.equal(getFail.ok, false);
    assert.match(getFail.error ?? '', /Falha simulada de leitura/);

    // Estado persistido deve permanecer sem alterações parciais
    const snap = harness.getStoreSnapshot();
    assert.equal(
      snap.patients.find((p) => p.id === fx.patientA1.id)?.fullName,
      fx.patientA1.fullName
    );
    assert.equal(snap.patients.find((p) => p.id === fx.patientA1.id)?.status, fx.patientA1.status);
  });

  it('9. centraliza a identidade de marca Clinorbe em configuração global, documentos demonstrativos e exportações preservando identificadores internos', async () => {
    assert.equal(BRAND_CONFIG.productName, 'Clinorbe');
    assert.equal(BRAND_CONFIG.descriptor, 'Sistema de Gestão em Saúde');
    assert.equal(BRAND_CONFIG.tagline, 'Gerencie melhor. Cuide mais.');
    assert.equal(BRAND_CONFIG.slug, 'clinorbe');
    assert.equal(BRAND_CONFIG.monogram, 'CL');
    assert.equal(BRAND_CONFIG.demoLabel, 'Clinorbe Demo');
    assert.equal(
      formatBrandBrowserTitle('V0.12.10'),
      'Clinorbe V0.12.10 — Sistema de Gestão em Saúde'
    );
    assert.equal(
      buildBrandExportFilename('receivables-2026-06-01', 'csv'),
      'clinorbe-receivables-2026-06-01.csv'
    );

    // Modelos ilustrativos de documentos devem utilizar o rótulo Clinorbe Demo
    const templates = createDocumentTemplatesSeed({
      organizationId: fx.orgAId,
      clinicId: fx.clinicA1Id,
      createdAt: '2026-06-15T10:00:00.000Z',
    });
    assert.ok(templates.length > 0);
    for (const tpl of templates) {
      assert.equal(tpl.logoLabel, 'Clinorbe Demo');
      assert.doesNotMatch(tpl.bodyHtml, /healthtech/i);
      assert.doesNotMatch(tpl.headerHtml, /healthtech/i);
      assert.doesNotMatch(tpl.footerHtml, /healthtech/i);
    }

    // Exportação de backup usa prefixo clinorbe-, mas preserva backupFormat interno retrocompatível
    const backupRes = await backupService.exportDemoBackup({ includeAttachmentBinaries: false });
    assert.equal(backupRes.ok, true, backupRes.error);
    assert.match(backupRes.data!.filename, /^clinorbe-demo-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const parsedBackup = JSON.parse(backupRes.data!.jsonString) as { backupFormat: string };
    assert.equal(parsedBackup.backupFormat, 'healthtech-demo-backup-v1');

    // Chaves internas de armazenamento permanecem preservadas (sem limpeza ou quebra de dados)
    assert.equal(APP_STORAGE_KEY, 'healthtech.demo.v0_1_0.store');
    assert.equal(SESSION_STORAGE_KEY, 'healthtech.demo.v0_1_0.session');
  });

  it('10. garante ausência do nome anterior nas interfaces voltadas ao usuário e preservação de identificadores internos', () => {
    const repoRoot = process.cwd();
    const userFacingFiles = [
      'index.html',
      'src/App.tsx',
      'src/app/AppRouter.tsx',
      'src/components/layout/AppShell.tsx',
      'src/components/layout/Sidebar.tsx',
      'src/components/layout/TopBar.tsx',
      'src/modules/auth/DemoLoginPage.tsx',
      'src/modules/dashboard/DashboardPage.tsx',
      'src/modules/settings/SettingsPage.tsx',
      'src/modules/documents/SafeDocumentRenderer.tsx',
      'src/modules/documents/RichDocumentEditor.tsx',
      'src/modules/documents/SharingAndControlTab.tsx',
      'src/modules/planned/PlannedModulePage.tsx',
      'src/modules/finance/FinanceReportsTab.tsx',
      'src/modules/analytics/AnalyticsReportsTab.tsx',
      'src/modules/inventory/InventoryReportsTab.tsx',
      'src/modules/crm/CrmReportsTab.tsx',
    ];

    for (const relPath of userFacingFiles) {
      const content = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
      assert.doesNotMatch(
        content,
        /healthtech/i,
        `Interface voltada ao usuário não deve exibir a marca anterior: ${relPath}`
      );
    }

    const indexHtml = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
    assert.match(indexHtml, /Clinorbe/);
    assert.match(indexHtml, /Sistema de Gestão em Saúde/);
    assert.match(indexHtml, /Gerencie melhor\. Cuide mais\./);

    // Identificadores internos críticos devem permanecer preservados
    const pkgJson = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')
    ) as { name: string; version: string };
    assert.equal(pkgJson.name, 'healthtech-demo');
    assert.equal(pkgJson.version, APP_VERSION);

    const apiClientSource = fs.readFileSync(
      path.join(repoRoot, 'src/lib/apiClient.ts'),
      'utf8'
    );
    assert.match(apiClientSource, /'X-Requested-With': 'HealthTechClient'/);
  });
});
