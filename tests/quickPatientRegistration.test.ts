import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createHealthTechApp } from '../server/src/app';
import { loadServerConfig } from '../server/src/config/env';
import { InMemoryRelationalBackend } from '../server/src/repositories/memory/inMemoryBackend';
import { runDemoBackupImportPipeline } from '../server/src/services/backupImportService';
import { deterministicUuidV5 } from '@/shared/deterministicUuid';
import { APP_VERSION } from '@/shared/version';
import { SessionProvider } from '@/src/app/SessionContext';
import { ToastProvider } from '@/src/app/ToastContext';
import { Modal } from '@/src/components/ui/Modal';
import { createDemoSeedData } from '@/src/data/seedData';
import {
  classifyPatientAge,
  evaluatePatientRegistrationCompleteness,
  findPossibleDuplicatePatients,
  getMinorLegalGuardianNotice,
  matchesPatientSearch,
  PatientInput,
  validatePatientInput,
} from '@/src/domain/patientValidation';
import { validateStoreReferentialIntegrity } from '@/src/domain/storeIntegrityRules';
import { ClinicDataProvider } from '@/src/hooks/useClinicData';
import { calculateAgeFromBirthDate, formatIsoDatePtBr, getTodayIsoDate } from '@/src/lib/date';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { AppointmentFormModal } from '@/src/modules/appointments/AppointmentFormModal';
import { PatientFormModal } from '@/src/modules/patients/PatientFormModal';
import type { ClinicStoreRepository } from '@/src/repositories/contracts';
import {
  configurePersistenceAdapters,
  resetPersistenceAdapters,
} from '@/src/repositories/persistenceAdapter';
import { createBackendVerticalSliceClient } from '@/src/services/backendVerticalSliceClient';
import { backupService } from '@/src/services/backupService';
import { clinicService } from '@/src/services/clinicService';
import { patientService } from '@/src/services/patientService';
import {
  setVerticalSliceClientOverrideForTests,
  verticalSliceAdapter,
} from '@/src/services/verticalSliceAdapter';
import type {
  Clinic,
  CrmAcquisitionChannel,
  Organization,
  Patient,
  RepositoryResult,
  StorageSchemaV1,
} from '@/src/types/models';

function createInMemoryStoreRepository(initialStore: StorageSchemaV1) {
  let currentStore: StorageSchemaV1 = structuredClone(initialStore);
  let saveCalls = 0;

  const repository: ClinicStoreRepository = {
    async initializeIfEmpty(): Promise<RepositoryResult<StorageSchemaV1>> {
      return { ok: true, data: structuredClone(currentStore) };
    },
    async getStore(): Promise<RepositoryResult<StorageSchemaV1>> {
      return { ok: true, data: structuredClone(currentStore) };
    },
    async saveStore(store: StorageSchemaV1): Promise<RepositoryResult<StorageSchemaV1>> {
      saveCalls += 1;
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
  };
}

function createApiBackendHarness() {
  const now = '2026-06-01T10:00:00.000Z';
  const orgA = deterministicUuidV5('quick-patient:org-a');
  const clinicA = deterministicUuidV5('quick-patient:clinic-a');
  const profA = deterministicUuidV5('quick-patient:prof-a');

  const backend = new InMemoryRelationalBackend({
    organizations: [
      {
        id: orgA,
        name: 'Clinorbe Org A',
        slug: 'clinorbe-org-a',
        status: 'active',
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    clinics: [
      {
        id: clinicA,
        organizationId: orgA,
        name: 'Clinorbe Unidade A',
        tradeName: 'Clinorbe Unidade A',
        phone: '(82) 99999-0001',
        email: 'unidade.a@example.com',
        address: 'Rua Demo A, 100',
        businessHours: '08:00-18:00',
        timezone: 'America/Maceio',
        locale: 'pt-BR',
        currency: 'BRL',
        active: true,
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    professionals: [
      {
        id: profA,
        organizationId: orgA,
        clinicId: clinicA,
        name: 'Dra. Demo Teste',
        category: 'Cirurgião-Dentista',
        specialty: 'Implantodontia',
        council: 'CRO-AL',
        registrationNumber: '00001',
        phone: '(82) 99999-0010',
        email: 'dra.demo@example.com',
        active: true,
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
  });

  return { backend, orgA, clinicA, profA };
}

async function withLoopbackApiServer<T>(
  fn: (ctx: { baseUrl: string; orgA: string; clinicA: string }) => Promise<T>
): Promise<T> {
  const { backend, orgA, clinicA } = createApiBackendHarness();
  const baseConfig = loadServerConfig({
    NODE_ENV: 'test',
    APP_PERSISTENCE_MODE: 'backend_dev',
    API_HOST: '127.0.0.1',
    LOG_LEVEL: 'error',
  });
  const { app } = createHealthTechApp({
    config: { ...baseConfig, dataApiEnabled: true },
    backend,
    testContextResolver: () => ({
      organizationId: orgA,
      clinicId: clinicA,
      source: 'server_test_harness',
    }),
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

  try {
    return await fn({ baseUrl, orgA, clinicA });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Clinorbe — HT-DEV-CZ-I003: Cadastro Rápido de Pacientes (CZ-010, CZ-011)', () => {
  let harness: ReturnType<typeof createInMemoryStoreRepository>;

  beforeEach(() => {
    setPersistenceModeOverrideForTests('demo_local');
    setVerticalSliceClientOverrideForTests(null);
    harness = createInMemoryStoreRepository(createDemoSeedData());
    configurePersistenceAdapters({
      storeRepository: harness.repository,
    });
  });

  afterEach(() => {
    setPersistenceModeOverrideForTests(null);
    setVerticalSliceClientOverrideForTests(null);
    resetPersistenceAdapters();
  });

  it('1. Cadastro mínimo exige apenas nome completo e telefone válido, sem fabricar data de nascimento, com completude separada de status ativo/inativo', async () => {
    const storeBefore = harness.getStoreSnapshot();
    const channel = (storeBefore.crmAcquisitionChannels ?? []).find(
      (c) => c.organizationId === storeBefore.selectedOrganizationId && c.active
    );
    assert(channel, 'Seed deve conter ao menos um canal de aquisição CRM ativo');

    // Rejeita nome curto ou telefone inválido
    const invalidNameRes = await patientService.createQuickPatient({
      fullName: 'Al',
      phone: '(82) 99123-4567',
    });
    assert.equal(invalidNameRes.ok, false);

    const invalidPhoneRes = await patientService.createQuickPatient({
      fullName: 'Paciente Rápido Inválido',
      phone: '12345',
    });
    assert.equal(invalidPhoneRes.ok, false);

    // Cadastro rápido válido apenas com nome + telefone + campos opcionais
    const createdRes = await clinicService.createQuickPatient({
      fullName: 'Paciente Rápido Demo 01',
      phone: '(82) 99876-5432',
      contactReason: 'Avaliação inicial odontológica',
      acquisitionChannelId: channel.id,
      referral: 'Indicação de Paciente Demo 001',
    });
    assert.equal(createdRes.ok, true, createdRes.error);
    assert(createdRes.data);

    const created = createdRes.data;
    assert.equal(created.fullName, 'Paciente Rápido Demo 01');
    assert.equal(created.phone, '(82) 99876-5432');
    assert.equal(created.birthDate, undefined, 'Data de nascimento ausente nunca deve ser fabricada');
    assert.equal(created.email, '');
    assert.equal(created.cpf, '');
    assert.equal(created.address, '');
    assert.equal(created.contactReason, 'Avaliação inicial odontológica');
    assert.equal(created.acquisitionChannelId, channel.id);
    assert.equal(created.origin, channel.name);
    assert.equal(created.referral, 'Indicação de Paciente Demo 001');
    assert.equal(created.status, 'active');
    assert.equal(created.registrationCompleteness, 'incomplete');

    // Status ativo/inativo é independente de completude cadastral
    const inactivated = await patientService.togglePatientStatus(created.id, 'inactive');
    assert.equal(inactivated.ok, true);
    assert.equal(inactivated.data?.status, 'inactive');
    assert.equal(inactivated.data?.registrationCompleteness, 'incomplete');

    const reactivated = await patientService.togglePatientStatus(created.id, 'active');
    assert.equal(reactivated.ok, true);
    assert.equal(reactivated.data?.status, 'active');
    assert.equal(reactivated.data?.registrationCompleteness, 'incomplete');

    // Filtro por completude encontra o registro incompleto separadamente
    const incompletePage = await patientService.queryPatients({
      completeness: 'incomplete',
      pageSize: 50,
    });
    assert.equal(incompletePage.ok, true);
    assert(incompletePage.data?.items.some((p) => p.id === created.id));
    assert(
      incompletePage.data?.items.every(
        (p) => evaluatePatientRegistrationCompleteness(p).status === 'incomplete'
      )
    );
  });

  it('2. Alerta possíveis duplicidades por nome normalizado, telefone e CPF; telefone familiar compartilhado nunca faz merge automático', async () => {
    const first = await patientService.createQuickPatient({
      fullName: 'José Ávila Demo',
      phone: '(82) 99444-3322',
    });
    assert.equal(first.ok, true);
    assert(first.data);

    const patientsAfterFirst = harness.getStoreSnapshot().patients;

    // 2a. Nome normalizado (acentos, maiúsculas, múltiplos espaços) mesmo sem birthDate
    const nameMatch = findPossibleDuplicatePatients(
      { fullName: '  jose   avila  demo ', phone: '(82) 99111-0000' },
      patientsAfterFirst,
      undefined,
      { organizationId: first.data.organizationId, clinicId: first.data.clinicId }
    );
    assert.equal(nameMatch.length, 1);
    assert.equal(nameMatch[0].patient.id, first.data.id);
    assert(nameMatch[0].reasons.some((r) => r.includes('Mesmo nome completo')));

    // 2b. Telefone compartilhado por familiar gera alerta explicativo e NÃO impede nem mescla
    const phoneMatch = findPossibleDuplicatePatients(
      { fullName: 'Maria Ávila Demo', phone: '82994443322' },
      patientsAfterFirst,
      undefined,
      { organizationId: first.data.organizationId, clinicId: first.data.clinicId }
    );
    assert.equal(phoneMatch.length, 1);
    assert.equal(phoneMatch[0].sharedPhoneWarning, true);
    assert(phoneMatch[0].reasons.some((r) => r.includes('sem mesclagem automática')));

    const secondFamilyMember = await patientService.createQuickPatient({
      fullName: 'Maria Ávila Demo',
      phone: '(82) 99444-3322',
    });
    assert.equal(secondFamilyMember.ok, true);
    assert(secondFamilyMember.data);
    assert.notEqual(
      secondFamilyMember.data.id,
      first.data.id,
      'Familiares com o mesmo telefone devem permanecer registros distintos sem merge automático'
    );
    const storeNow = harness.getStoreSnapshot();
    assert(storeNow.patients.some((p) => p.id === first.data!.id));
    assert(storeNow.patients.some((p) => p.id === secondFamilyMember.data!.id));

    // 2c. Alerta por CPF de 11 dígitos quando disponível
    const existingWithCpf = storeNow.patients.find(
      (p) => p.organizationId === storeNow.selectedOrganizationId && (p.cpf ?? '').replace(/\D/g, '').length === 11
    );
    if (existingWithCpf) {
      const cpfMatch = findPossibleDuplicatePatients(
        { fullName: 'Nome Diferente Demo', phone: '(82) 99777-8888', cpf: existingWithCpf.cpf },
        storeNow.patients,
        undefined,
        { organizationId: existingWithCpf.organizationId, clinicId: existingWithCpf.clinicId }
      );
      assert(cpfMatch.some((m) => m.patient.id === existingWithCpf.id && m.reasons.includes('Mesmo CPF informado')));
    }
  });

  it('3. Trata data de nascimento ausente sem assumir maioridade e rejeita datas civis inválidas ou futuras', async () => {
    const unknownAge = classifyPatientAge(undefined);
    assert.equal(unknownAge.status, 'unknown');
    assert.equal(unknownAge.isKnownAdult, false);
    assert.equal(unknownAge.isKnownMinor, false);
    assert.equal(unknownAge.isAgeUnknown, true);
    assert.equal(unknownAge.label, 'Idade não informada');
    assert.equal(calculateAgeFromBirthDate(undefined), null);
    assert.equal(formatIsoDatePtBr(undefined), '—');

    const unknownNotice = getMinorLegalGuardianNotice(undefined);
    assert(typeof unknownNotice === 'string' && unknownNotice.length > 0);
    assert(unknownNotice.includes('não é presumida como maioridade'));

    const invalidDateErrors = validatePatientInput({
      fullName: 'Paciente Data Inválida',
      birthDate: '2026-02-29',
      sex: 'nao_informar',
      phone: '(82) 99123-4567',
      email: '',
      status: 'active',
    });
    assert(invalidDateErrors.birthDate, 'Deve rejeitar 2026-02-29 como data civil inválida');

    const futureDateErrors = validatePatientInput({
      fullName: 'Paciente Data Futura',
      birthDate: '2099-01-01',
      sex: 'nao_informar',
      phone: '(82) 99123-4567',
      email: '',
      status: 'active',
    });
    assert(futureDateErrors.birthDate, 'Deve rejeitar data futura');

    const rejectedCreate = await patientService.createPatient({
      fullName: 'Paciente Data Futura Serviço',
      birthDate: '2099-05-10',
      sex: 'nao_informar',
      phone: '(82) 99123-4567',
      email: '',
      status: 'active',
    });
    assert.equal(rejectedCreate.ok, false);
  });

  it('4. Completar cadastro posteriormente preserva ID, código interno, histórico e agendamentos sem duplicação', async () => {
    const storeBefore = harness.getStoreSnapshot();
    const initialCount = storeBefore.patients.length;

    const quickRes = await patientService.createQuickPatient({
      fullName: 'Paciente Rápido Completar',
      phone: '(82) 99555-1212',
      contactReason: 'Retorno de avaliação',
    });
    assert.equal(quickRes.ok, true);
    const quickPatient = quickRes.data!;
    assert.equal(quickPatient.registrationCompleteness, 'incomplete');
    assert.equal(harness.getStoreSnapshot().patients.length, initialCount + 1);

    // Vincula agendamento ao paciente ainda incompleto
    const prof = storeBefore.professionals.find(
      (p) => p.organizationId === storeBefore.selectedOrganizationId && p.active
    )!;
    const todayIso = getTodayIsoDate(storeBefore.clinics[0].timezone);
    const [yy, mm, dd] = todayIso.split('-').map(Number);
    const probe = new Date(Date.UTC(yy, mm - 1, dd));
    while (probe.getUTCDay() === 0 || probe.getUTCDay() === 6) {
      probe.setUTCDate(probe.getUTCDate() + 1);
    }
    const weekdayIso = probe.toISOString().slice(0, 10);
    const apptRes = await clinicService.createAppointment({
      patientId: quickPatient.id,
      professionalId: prof.id,
      date: weekdayIso,
      startTime: '17:30',
      endTime: '18:00',
      type: 'avaliacao',
      status: 'agendado',
      notes: 'Agendado após cadastro rápido',
    });
    assert.equal(apptRes.ok, true, apptRes.error);
    assert.equal(apptRes.data?.patientId, quickPatient.id);

    // Completa o mesmo cadastro com data de nascimento e dados demográficos
    const completeInput: PatientInput = {
      fullName: quickPatient.fullName,
      birthDate: '1991-08-20',
      sex: 'feminino',
      phone: quickPatient.phone,
      email: 'paciente.completado@example.com',
      address: 'Rua Exemplo Demo, 45',
      contactReason: quickPatient.contactReason,
      status: 'active',
    };
    const updatedRes = await patientService.updatePatient(quickPatient.id, completeInput);
    assert.equal(updatedRes.ok, true, updatedRes.error);
    const completed = updatedRes.data!;

    assert.equal(completed.id, quickPatient.id);
    assert.equal(completed.internalCode, quickPatient.internalCode);
    assert.equal(completed.createdAt, quickPatient.createdAt);
    assert.equal(completed.birthDate, '1991-08-20');
    assert.equal(completed.registrationCompleteness, 'complete');
    assert.equal(
      harness.getStoreSnapshot().patients.length,
      initialCount + 1,
      'Completar cadastro não pode duplicar paciente'
    );

    const linkedAppt = harness
      .getStoreSnapshot()
      .appointments.find((a) => a.id === apptRes.data!.id);
    assert(linkedAppt);
    assert.equal(linkedAppt.patientId, completed.id);
  });

  it('5. Validação pediátrica: informar nascimento de menor exige responsável legal ao completar cadastro', async () => {
    const quickChild = await patientService.createQuickPatient({
      fullName: 'Paciente Pediátrico Rápido',
      phone: '(82) 99666-7788',
    });
    assert.equal(quickChild.ok, true);
    const child = quickChild.data!;

    // Data de nascimento de 8 anos atrás sem responsável legal deve ser rejeitada
    const minorYear = new Date().getFullYear() - 8;
    const minorBirthDate = `${minorYear}-03-15`;

    const rejectedWithoutGuardian = await patientService.updatePatient(child.id, {
      fullName: child.fullName,
      birthDate: minorBirthDate,
      sex: 'masculino',
      phone: child.phone,
      email: '',
      status: 'active',
    });
    assert.equal(rejectedWithoutGuardian.ok, false);
    assert(rejectedWithoutGuardian.error?.includes('responsável legal'));

    // Com responsável legal informado deve concluir com sucesso
    const acceptedWithGuardian = await patientService.updatePatient(child.id, {
      fullName: child.fullName,
      birthDate: minorBirthDate,
      sex: 'masculino',
      phone: child.phone,
      email: '',
      guardianName: 'Responsável Demo Legal',
      guardianContact: '(82) 99666-7788',
      status: 'active',
    });
    assert.equal(acceptedWithGuardian.ok, true, acceptedWithGuardian.error);
    assert.equal(acceptedWithGuardian.data?.registrationCompleteness, 'complete');
    assert.equal(classifyPatientAge(acceptedWithGuardian.data?.birthDate).isKnownMinor, true);
  });

  it('6. Isolamento multi-organização e clínica: bloqueia canal CRM de outra organização e atualizações fora do escopo', async () => {
    const store = harness.getStoreSnapshot();
    const otherOrgId = deterministicUuidV5('quick-patient:other-org');
    const otherClinicId = deterministicUuidV5('quick-patient:other-clinic');
    const otherChannelId = deterministicUuidV5('quick-patient:other-channel');
    const now = new Date().toISOString();

    const otherOrg: Organization = {
      id: otherOrgId,
      name: 'Outra Org Demo',
      slug: 'outra-org-demo',
      createdAt: now,
      updatedAt: now,
    };
    const otherClinic: Clinic = {
      id: otherClinicId,
      organizationId: otherOrgId,
      name: 'Outra Clínica',
      tradeName: 'Outra Clínica',
      phone: '(11) 98888-0000',
      email: 'outra@example.com',
      address: 'Av. Outra, 1',
      businessHours: '08:00-18:00',
      timezone: 'America/Maceio',
      locale: 'pt-BR',
      currency: 'BRL',
      createdAt: now,
      updatedAt: now,
    };
    const otherChannel: CrmAcquisitionChannel = {
      id: otherChannelId,
      organizationId: otherOrgId,
      code: 'CHN-OUTRA',
      name: 'Canal Secreto Outra Org',
      category: 'indicacao',
      isPaidMedia: false,
      isSystemDefault: false,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    const foreignPatient: Patient = {
      id: deterministicUuidV5('quick-patient:foreign-patient'),
      organizationId: otherOrgId,
      clinicId: otherClinicId,
      internalCode: 'PAC-9999',
      fullName: 'Paciente Outra Organização',
      sex: 'nao_informar',
      phone: '(82) 99333-4444',
      email: '',
      status: 'active',
      registrationCompleteness: 'incomplete',
      createdAt: now,
      updatedAt: now,
    };

    harness.setStoreSnapshot({
      ...store,
      organizations: [...store.organizations, otherOrg],
      clinics: [...store.clinics, otherClinic],
      crmAcquisitionChannels: [...(store.crmAcquisitionChannels ?? []), otherChannel],
      patients: [...store.patients, foreignPatient],
    });

    // Rejeita canal de aquisição de outra organização
    const crossOrgChannelRes = await patientService.createQuickPatient({
      fullName: 'Paciente Canal Cruzado',
      phone: '(82) 99222-3333',
      acquisitionChannelId: otherChannelId,
    });
    assert.equal(crossOrgChannelRes.ok, false);
    assert(crossOrgChannelRes.error?.includes('organização ativa'));

    // Rejeita completar/atualizar paciente de outra organização
    const crossOrgUpdateRes = await patientService.updatePatient(foreignPatient.id, {
      fullName: 'Tentativa Invasão',
      birthDate: '1985-05-05',
      sex: 'nao_informar',
      phone: '(82) 99333-4444',
      email: '',
      status: 'active',
    });
    assert.equal(crossOrgUpdateRes.ok, false);

    // Duplicidade respeita escopo da organização ativa (não vaza paciente de outra org)
    const scopedDup = findPossibleDuplicatePatients(
      { fullName: foreignPatient.fullName, phone: foreignPatient.phone },
      harness.getStoreSnapshot().patients,
      undefined,
      { organizationId: store.selectedOrganizationId, clinicId: store.selectedClinicId }
    );
    assert.equal(scopedDup.length, 0);
  });

  it('7. Contrato API v1, operação backend não suportada explícita (sem fallback LocalStorage) e migração SQL 015', async () => {
    // 7a. Verifica migração SQL 015 preparada
    const migrationPath = path.resolve(
      process.cwd(),
      'database/migrations/015_quick_patient_registration.sql'
    );
    assert.equal(fs.existsSync(migrationPath), true);
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    assert(migrationSql.includes('ALTER COLUMN birth_date DROP NOT NULL'));
    assert(migrationSql.includes('contact_reason'));
    assert(migrationSql.includes('acquisition_channel_id'));
    assert(migrationSql.includes('registration_completeness'));
    assert(migrationSql.includes('patients_org_acquisition_channel_fk'));

    // 7b. API v1 loopback: criação sem birthDate, rejeições e conclusão preservando ID
    await withLoopbackApiServer(async ({ baseUrl }) => {
      const client = createBackendVerticalSliceClient({ baseUrl });
      setPersistenceModeOverrideForTests('backend_dev');
      setVerticalSliceClientOverrideForTests(client);

      // Cria cadastro rápido via verticalSliceAdapter (sem birthDate)
      const createdRes = await verticalSliceAdapter.createPatient({
        fullName: 'Paciente API Rápido',
        sex: 'nao_informar',
        phone: '(82) 99123-9876',
        email: '',
        contactReason: 'Consulta inicial',
        origin: 'Instagram',
        referral: 'Indicação direta',
        status: 'active',
      });
      assert.equal(createdRes.ok, true, createdRes.error);
      const created = createdRes.data!;
      assert.equal(created.birthDate, undefined);
      assert.equal(created.registrationCompleteness, 'incomplete');
      assert.equal(created.status, 'active');
      assert.equal(created.rowVersion, 1);

      // Rejeita data civil inválida no servidor (422)
      const invalidDateRes = await client.createPatient({
        fullName: 'Paciente API Data Inválida',
        birthDate: '2026-02-29',
        sex: 'nao_informar',
        phone: '(82) 99123-9876',
      });
      assert.equal(invalidDateRes.ok, false);
      assert.equal(invalidDateRes.status, 422);

      // Rejeita conclusão com nascimento de menor sem responsável legal (422)
      const minorYear = new Date().getFullYear() - 10;
      const minorReject = await client.updatePatient(created.id, {
        birthDate: `${minorYear}-06-10`,
        expectedRowVersion: 1,
      });
      assert.equal(minorReject.ok, false);
      assert.equal(minorReject.status, 422);

      // Completa o mesmo cadastro com birthDate adulta -> preserva ID e incrementa rowVersion
      const completedRes = await verticalSliceAdapter.updatePatient(
        created.id,
        {
          fullName: created.fullName,
          birthDate: '1989-11-04',
          sex: 'masculino',
          phone: created.phone,
          email: 'api.completo@example.com',
          contactReason: created.contactReason,
          origin: created.origin,
          referral: created.referral,
          status: 'active',
        },
        1
      );
      assert.equal(completedRes.ok, true, completedRes.error);
      assert.equal(completedRes.data?.id, created.id);
      assert.equal(completedRes.data?.internalCode, created.internalCode);
      assert.equal(completedRes.data?.birthDate, '1989-11-04');
      assert.equal(completedRes.data?.registrationCompleteness, 'complete');
      assert.equal(completedRes.data?.rowVersion, 2);

      // Operações não suportadas no backend atual falham explicitamente sem fallback silencioso
      const unsupportedChannelRes = await verticalSliceAdapter.createPatient({
        fullName: 'Paciente Com Canal CRM',
        sex: 'nao_informar',
        phone: '(82) 99123-9876',
        email: '',
        acquisitionChannelId: deterministicUuidV5('quick-patient:channel'),
        status: 'active',
      });
      assert.equal(unsupportedChannelRes.ok, false);
      assert(unsupportedChannelRes.error?.includes('sem fallback para armazenamento local'));

      const unsupportedFilterRes = await verticalSliceAdapter.queryPatients({
        completeness: 'incomplete',
      });
      assert.equal(unsupportedFilterRes.ok, false);
      assert(unsupportedFilterRes.error?.includes('sem fallback para armazenamento local'));
    });
  });

  it('8. Backup/restore preserva pacientes incompletos sem birthDate e rejeita datas inválidas/futuras', async () => {
    const quickRes = await patientService.createQuickPatient({
      fullName: 'Paciente Backup Incompleto',
      phone: '(82) 99888-7766',
      contactReason: 'Contato telefônico inicial',
    });
    assert.equal(quickRes.ok, true);
    const created = quickRes.data!;

    // Exporta e valida integridade do store com paciente sem birthDate
    const exported = await backupService.exportDemoBackup({ includeAttachmentBinaries: false });
    assert.equal(exported.ok, true, exported.error);
    const validated = backupService.validateDemoBackupPayload(exported.data!.jsonString);
    assert.equal(validated.ok, true, validated.error);

    const restoredPat = validated.data!.store.patients.find((p) => p.id === created.id);
    assert(restoredPat);
    assert.equal(restoredPat.birthDate, undefined);
    assert.equal(restoredPat.contactReason, 'Contato telefônico inicial');
    assert.equal(restoredPat.registrationCompleteness, 'incomplete');

    // Dry-run do pipeline de importação backend também aceita paciente sem birthDate
    const dryRun = await runDemoBackupImportPipeline({
      rawPayload: validated.data!.store as unknown as Record<string, unknown>,
      confirmImport: false,
    });
    assert.equal(dryRun.ok, true);

    // Store corrompido com data de nascimento civil inválida deve ser rejeitado
    const badStore = structuredClone(validated.data!.store);
    const badTarget = badStore.patients.find((p) => p.id === created.id)!;
    badTarget.birthDate = '2026-02-30';
    const integrity = validateStoreReferentialIntegrity(badStore);
    assert.equal(integrity.valid, false);
    assert(integrity.errors.some((e) => e.includes('data de nascimento civil inválida')));

    // Versão sincronizada com package.json
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { version: string };
    assert.equal(APP_VERSION, pkg.version);
  });

  it('9. UI SSR (Estágio 1): PatientFormModal e AppointmentFormModal expõem cadastro rápido, busca por nome/telefone/CPF/código, nascimento opcional e sem auto-seleção de paciente não relacionado', async () => {
    const snapRes = await clinicService.loadSnapshot();
    assert.equal(snapRes.ok, true);
    const snapshot = snapRes.data!;

    // 9a. PatientFormModal no modo rápido: exige apenas nome e telefone, sem data de nascimento obrigatória
    const quickModalHtml = renderToStaticMarkup(
      React.createElement(ToastProvider, {
        children: React.createElement(ClinicDataProvider, {
          initialSnapshot: snapshot,
          children: React.createElement(PatientFormModal, {
            open: true,
            onClose: () => {},
            initialMode: 'quick',
          }),
        }),
      })
    );
    assert(quickModalHtml.includes('Cadastro rápido de paciente'));
    assert(quickModalHtml.includes('id="quick-patient-fullName"'));
    assert(quickModalHtml.includes('id="quick-patient-phone"'));
    assert(!quickModalHtml.includes('id="patient-birthDate"'), 'Modo rápido não deve exibir data de nascimento');

    // 9b. PatientFormModal no modo completo: data de nascimento é opcional (sem atributo required)
    const fullModalHtml = renderToStaticMarkup(
      React.createElement(ToastProvider, {
        children: React.createElement(ClinicDataProvider, {
          initialSnapshot: snapshot,
          children: React.createElement(PatientFormModal, {
            open: true,
            onClose: () => {},
            initialMode: 'full',
          }),
        }),
      })
    );
    assert(fullModalHtml.includes('id="patient-birthDate"'));
    const birthDateInputMatch = fullModalHtml.match(/<input[^>]*id="patient-birthDate"[^>]*>/);
    assert(birthDateInputMatch, 'Campo patient-birthDate deve estar presente no modo completo');
    assert(
      !birthDateInputMatch[0].includes('required'),
      'Campo patient-birthDate nunca pode ser obrigatório'
    );

    // 9c. AppointmentFormModal: busca por nome/telefone/CPF/código, botão Cadastro rápido visível e sem auto-seleção
    const apptModalHtml = renderToStaticMarkup(
      React.createElement(ToastProvider, {
        children: React.createElement(ClinicDataProvider, {
          initialSnapshot: snapshot,
          children: React.createElement(SessionProvider, {
            children: React.createElement(AppointmentFormModal, {
              open: true,
              onClose: () => {},
            }),
          }),
        }),
      })
    );
    assert(apptModalHtml.includes('id="appt-patient-search"'));
    assert(apptModalHtml.includes('Cadastro rápido'));
    assert(apptModalHtml.includes('Selecione um paciente...'));
    assert(
      apptModalHtml.includes('<option value="" selected="">Selecione um paciente...</option>'),
      'Novo agendamento sem defaultPatientId não deve auto-selecionar paciente não relacionado'
    );

    // 9d. Modais aninhados possuem aria-labelledby único e altura segura para mobile
    const nestedModalsHtml = renderToStaticMarkup(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(Modal, {
          open: true,
          onClose: () => {},
          title: 'Modal Agendamento',
          children: React.createElement('div', null, 'Conteúdo 1'),
        }),
        React.createElement(Modal, {
          open: true,
          onClose: () => {},
          title: 'Modal Cadastro Rápido',
          children: React.createElement('div', null, 'Conteúdo 2'),
        })
      )
    );
    const labelledByMatches = [...nestedModalsHtml.matchAll(/aria-labelledby="([^"]+)"/g)].map(
      (m) => m[1]
    );
    assert.equal(labelledByMatches.length, 2);
    assert.notEqual(
      labelledByMatches[0],
      labelledByMatches[1],
      'Modais aninhados devem ter IDs únicos de aria-labelledby'
    );
    assert(nestedModalsHtml.includes('max-h-[92dvh]'));
  });

  it('10. Busca de paciente por nome, telefone, CPF e código interno + prevenção de submissão duplicada em conflito de horário', async () => {
    const createdRes = await patientService.createPatient({
      fullName: 'Paciente Busca Unificada Demo',
      birthDate: '1987-04-19',
      sex: 'feminino',
      phone: '(82) 99712-3456',
      email: 'busca.unificada@example.com',
      cpf: '111.222.333-44',
      status: 'active',
    });
    assert.equal(createdRes.ok, true, createdRes.error);
    const patient = createdRes.data!;

    // Busca por nome normalizado, telefone com/sem máscara, CPF com/sem máscara e código interno
    assert.equal(matchesPatientSearch(patient, 'busca unificada'), true);
    assert.equal(matchesPatientSearch(patient, '82997123456'), true);
    assert.equal(matchesPatientSearch(patient, '11122233344'), true);
    assert.equal(matchesPatientSearch(patient, '111.222.333-44'), true);
    assert.equal(matchesPatientSearch(patient, patient.internalCode), true);

    const byCpfQuery = await patientService.queryPatients({ search: '11122233344' });
    assert.equal(byCpfQuery.ok, true);
    assert(byCpfQuery.data?.items.some((p) => p.id === patient.id));

    const byCodeQuery = await patientService.queryPatients({ search: patient.internalCode });
    assert.equal(byCodeQuery.ok, true);
    assert(byCodeQuery.data?.items.some((p) => p.id === patient.id));

    // Duplo agendamento no mesmo horário é bloqueado pela validação de conflito sem criar duplicata
    const store = harness.getStoreSnapshot();
    const prof = store.professionals.find(
      (p) => p.organizationId === store.selectedOrganizationId && p.active
    )!;
    const todayIso = getTodayIsoDate(store.clinics[0].timezone);
    const [y0, m0, d0] = todayIso.split('-').map(Number);
    const probe = new Date(Date.UTC(y0, m0 - 1, d0));
    while (probe.getUTCDay() === 0 || probe.getUTCDay() === 6) {
      probe.setUTCDate(probe.getUTCDate() + 1);
    }
    const targetIso = probe.toISOString().slice(0, 10);

    const firstAppt = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: prof.id,
      date: targetIso,
      startTime: '17:00',
      endTime: '17:30',
      type: 'consulta',
      status: 'agendado',
      notes: 'Primeiro envio',
      outOfScheduleConfirmation: {
        confirmed: true,
        reason: 'atendimento_extraordinario',
        justification: 'Teste determinístico',
        authorizedByUserId: prof.id,
        authorizedByProfessionalId: prof.id,
        authorizedByName: prof.name,
      },
    });
    assert.equal(firstAppt.ok, true, firstAppt.error);

    const duplicateAppt = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: prof.id,
      date: targetIso,
      startTime: '17:00',
      endTime: '17:30',
      type: 'consulta',
      status: 'agendado',
      notes: 'Segundo clique acidental',
      outOfScheduleConfirmation: {
        confirmed: true,
        reason: 'atendimento_extraordinario',
        justification: 'Teste determinístico',
        authorizedByUserId: prof.id,
        authorizedByProfessionalId: prof.id,
        authorizedByName: prof.name,
      },
    });
    assert.equal(duplicateAppt.ok, false);
    assert(
      (duplicateAppt.conflictDetails?.length ?? 0) > 0 ||
        (duplicateAppt.patientConflictDetails?.length ?? 0) > 0
    );
  });

  it('11. Falha de persistência no cadastro rápido nunca retorna sucesso falso e preserva o armazenamento intacto', async () => {
    const initialCount = harness.getStoreSnapshot().patients.length;
    const failingRepo: ClinicStoreRepository = {
      ...harness.repository,
      async saveStore() {
        return { ok: false, error: 'Erro simulado de cota no armazenamento local.' };
      },
    };
    configurePersistenceAdapters({ storeRepository: failingRepo });

    const failedCreate = await patientService.createQuickPatient({
      fullName: 'Paciente Falha Persistência',
      phone: '(82) 99111-2233',
    });
    assert.equal(failedCreate.ok, false);
    assert(failedCreate.error?.includes('armazenamento'));
    assert.equal(harness.getStoreSnapshot().patients.length, initialCount);
  });
});
