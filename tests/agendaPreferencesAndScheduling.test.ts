import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  AGENDA_PALETTE,
  APPOINTMENT_STATUS_NON_COLOR_META,
  CLINIC_DEFAULT_LOCATION_COLOR_KEY,
  calendarViewModeToPreference,
  filterAppointmentsByLocation,
  findUserWorkspacePreference,
  normalizeAgendaVisibleFields,
  resolveAgendaCalendarViewMode,
  resolveAgendaDisplayPreferences,
  resolveAppointmentCardVisual,
  resolveAppointmentLocationName,
  resolveAuthorizedServiceLocations,
} from '@/src/domain/agendaPreferencesRules';
import { createDemoSeedData } from '@/src/data/seedData';
import type { ClinicStoreRepository } from '@/src/repositories/contracts';
import {
  configurePersistenceAdapters,
  resetPersistenceAdapters,
} from '@/src/repositories/persistenceAdapter';
import { clinicService } from '@/src/services/clinicService';
import { organizationService } from '@/src/services/organizationService';
import type {
  Appointment,
  AppointmentStatus,
  Clinic,
  Organization,
  RepositoryResult,
  ServiceLocation,
  StorageSchemaV1,
} from '@/src/types/models';

function createMemoryStoreRepository(initialStore: StorageSchemaV1) {
  let currentStore: StorageSchemaV1 = structuredClone(initialStore);

  const repository: ClinicStoreRepository = {
    async initializeIfEmpty(): Promise<RepositoryResult<StorageSchemaV1>> {
      return { ok: true, data: structuredClone(currentStore) };
    },
    async getStore(): Promise<RepositoryResult<StorageSchemaV1>> {
      return { ok: true, data: structuredClone(currentStore) };
    },
    async saveStore(store: StorageSchemaV1): Promise<RepositoryResult<StorageSchemaV1>> {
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
    getCurrentStore: () => currentStore,
    setCurrentStore: (next: StorageSchemaV1) => {
      currentStore = structuredClone(next);
    },
  };
}

function buildSchedulingFixture() {
  const seed = createDemoSeedData();
  const orgAId = seed.selectedOrganizationId;
  const clinicA1Id = seed.selectedClinicId;
  const nowIso = '2026-07-10T09:00:00.000Z';

  // Segunda clínica dentro da mesma Org A (para validar escopo de clínica sem ampliar acesso)
  const clinicA2Id = '22222222-2222-4222-8222-222222222222';
  const clinicA2: Clinic = {
    ...seed.clinics[0],
    id: clinicA2Id,
    organizationId: orgAId,
    name: 'Clinorbe Demo — Filial Sul',
    tradeName: 'Clinorbe Demo Filial Sul',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // Segunda organização isolada (Org B)
  const orgBId = '33333333-3333-4333-8333-333333333333';
  const orgB: Organization = {
    id: orgBId,
    name: 'Organização Demo B',
    slug: 'org-demo-b',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const clinicBId = '44444444-4444-4444-8444-444444444444';
  const clinicB: Clinic = {
    ...seed.clinics[0],
    id: clinicBId,
    organizationId: orgBId,
    name: 'Clínica B Demo',
    tradeName: 'Clínica B Demo',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const locClinicA2Id = '55555555-5555-4555-8555-555555555555';
  const locClinicA2: ServiceLocation = {
    id: locClinicA2Id,
    organizationId: orgAId,
    clinicId: clinicA2Id,
    ownership: 'unidade_propria',
    kind: 'unidade_propria',
    internalCode: 'LOC-FILIAL-SUL',
    name: 'Unidade Filial Sul (Outra Clínica)',
    address: 'Av. Demo Sul, 400',
    specialties: ['Odontologia'],
    linkedProfessionalIds: [],
    isolateRecordsFromExternalOwner: false,
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const locInactiveA1Id = '66666666-6666-4666-8666-666666666666';
  const locInactiveA1: ServiceLocation = {
    id: locInactiveA1Id,
    organizationId: orgAId,
    clinicId: clinicA1Id,
    ownership: 'unidade_propria',
    kind: 'unidade_propria',
    internalCode: 'LOC-INAT-01',
    name: 'Consultório Inativo Histórico',
    address: 'Rua Demo Antiga, 10',
    specialties: ['Odontologia'],
    linkedProfessionalIds: [],
    isolateRecordsFromExternalOwner: false,
    active: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const locOrgBId = '77777777-7777-4777-8777-777777777777';
  const locOrgB: ServiceLocation = {
    id: locOrgBId,
    organizationId: orgBId,
    clinicId: clinicBId,
    ownership: 'unidade_propria',
    kind: 'unidade_propria',
    internalCode: 'LOC-ORG-B',
    name: 'Unidade Organização B',
    address: 'Rua Org B, 99',
    specialties: ['Pediatria'],
    linkedProfessionalIds: [],
    isolateRecordsFromExternalOwner: false,
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const store: StorageSchemaV1 = {
    ...seed,
    organizations: [...seed.organizations, orgB],
    clinics: [...seed.clinics, clinicA2, clinicB],
    serviceLocations: [
      ...(seed.serviceLocations ?? []),
      locClinicA2,
      locInactiveA1,
      locOrgB,
    ],
    // Limpa preferências semeadas para testar comportamento sem preferência explícita inicialmente
    userWorkspacePreferences: [],
  };

  const activeA1Locations = resolveAuthorizedServiceLocations({
    serviceLocations: store.serviceLocations,
    organizationId: orgAId,
    clinicId: clinicA1Id,
    includeInactive: false,
  });

  const ownLocA1 = activeA1Locations.find((l) => l.clinicId === clinicA1Id)!;
  const externalLocA1 = activeA1Locations.find((l) => !l.clinicId)!;
  const prof1 = store.professionals[0];
  const prof2 = store.professionals[1];
  const patient1 = store.patients[0];
  const patient2 = store.patients[1];

  return {
    store,
    orgAId,
    orgBId,
    clinicA1Id,
    clinicA2Id,
    clinicBId,
    ownLocA1,
    externalLocA1,
    locClinicA2,
    locInactiveA1,
    locOrgB,
    prof1,
    prof2,
    patient1,
    patient2,
  };
}

describe('Clinorbe HT-DEV-CZ-I002 — Preferências da Agenda, Locais Autorizados, Cores, Cartões e Conflitos', () => {
  let memRepo: ReturnType<typeof createMemoryStoreRepository>;
  let fx: ReturnType<typeof buildSchedulingFixture>;

  beforeEach(() => {
    fx = buildSchedulingFixture();
    memRepo = createMemoryStoreRepository(fx.store);
    configurePersistenceAdapters({
      storeRepository: memRepo.repository,
    });
  });

  afterEach(() => {
    resetPersistenceAdapters();
  });

  it('1. usa visualização semanal por padrão quando não existe preferência explícita e restaura preferências diária, semanal e mensal', async () => {
    // Sem preferência explícita -> semanal por padrão
    assert.equal(resolveAgendaCalendarViewMode(undefined), 'weekly_calendar');
    assert.equal(resolveAgendaCalendarViewMode(null), 'weekly_calendar');
    assert.equal(calendarViewModeToPreference('weekly_calendar'), 'week');
    assert.equal(calendarViewModeToPreference('daily_calendar'), 'day');
    assert.equal(calendarViewModeToPreference('monthly_calendar'), 'month');

    const userId = fx.store.users[0].id;

    // Salva preferência mensal e verifica restauração após nova leitura do snapshot
    const monthRes = await organizationService.saveAgendaPreferences({
      userId,
      defaultAgendaView: 'month',
    });
    assert.equal(monthRes.ok, true, monthRes.error);
    assert.equal(monthRes.data?.defaultAgendaView, 'month');

    let snap = await clinicService.loadSnapshot();
    assert.equal(snap.ok, true);
    let savedPref = findUserWorkspacePreference(
      snap.data?.userWorkspacePreferences,
      fx.orgAId,
      userId
    );
    assert.equal(resolveAgendaCalendarViewMode(savedPref), 'monthly_calendar');

    // Altera para diária e confirma restauração
    const dayRes = await organizationService.saveAgendaPreferences({
      userId,
      defaultAgendaView: 'day',
    });
    assert.equal(dayRes.ok, true, dayRes.error);
    snap = await clinicService.loadSnapshot();
    savedPref = findUserWorkspacePreference(
      snap.data?.userWorkspacePreferences,
      fx.orgAId,
      userId
    );
    assert.equal(resolveAgendaCalendarViewMode(savedPref), 'daily_calendar');

    // Retorna para semanal e confirma restauração
    const weekRes = await organizationService.saveAgendaPreferences({
      userId,
      defaultAgendaView: 'week',
    });
    assert.equal(weekRes.ok, true, weekRes.error);
    snap = await clinicService.loadSnapshot();
    savedPref = findUserWorkspacePreference(
      snap.data?.userWorkspacePreferences,
      fx.orgAId,
      userId
    );
    assert.equal(resolveAgendaCalendarViewMode(savedPref), 'weekly_calendar');
  });

  it('2. persiste preferências por usuário e organização com isolamento estrito e sem sobrescrever configurações não relacionadas', async () => {
    const userA = fx.store.users[0].id;
    const userB = fx.store.users[1]?.id ?? '99999999-9999-4999-8999-999999999999';

    // 2.1. Configura preferências gerais do workspace para userA (Configurações)
    const generalRes = await organizationService.saveUserWorkspacePreference({
      userId: userA,
      defaultUnitId: fx.clinicA1Id,
      defaultServiceLocationId: fx.ownLocA1.id,
      defaultAgendaView: 'week',
      preferredDashboardProfile: 'profissional_autonomo',
      pinnedShortcuts: ['/pacientes', '/agenda', '/prontuarios'],
      compactNavigation: true,
    });
    assert.equal(generalRes.ok, true, generalRes.error);

    // 2.2. Salva preferências da agenda para userA -> NÃO pode sobrescrever configurações não relacionadas
    const agendaResA = await organizationService.saveAgendaPreferences({
      userId: userA,
      defaultAgendaView: 'month',
      selectedLocationId: fx.externalLocA1.id,
      colorBy: 'location',
      colorOverrides: { [`location:${fx.externalLocA1.id}`]: 'indigo' },
      visibleFields: { professional: false, procedure: true },
    });
    assert.equal(agendaResA.ok, true, agendaResA.error);
    assert.equal(agendaResA.data?.defaultUnitId, fx.clinicA1Id);
    assert.equal(agendaResA.data?.defaultServiceLocationId, fx.ownLocA1.id);
    assert.equal(agendaResA.data?.preferredDashboardProfile, 'profissional_autonomo');
    assert.deepEqual(agendaResA.data?.pinnedShortcuts, ['/pacientes', '/agenda', '/prontuarios']);
    assert.equal(agendaResA.data?.compactNavigation, true);
    assert.equal(agendaResA.data?.agendaPreferences?.colorBy, 'location');
    assert.equal(agendaResA.data?.agendaPreferences?.selectedLocationId, fx.externalLocA1.id);

    // 2.3. Atualizar configurações gerais sem passar agendaPreferences deve PRESERVAR agendaPreferences
    const generalUpdateRes = await organizationService.saveUserWorkspacePreference({
      userId: userA,
      defaultUnitId: fx.clinicA1Id,
      defaultServiceLocationId: fx.ownLocA1.id,
      defaultAgendaView: 'month',
      preferredDashboardProfile: 'gestor',
      pinnedShortcuts: ['/dashboard'],
      compactNavigation: false,
    });
    assert.equal(generalUpdateRes.ok, true, generalUpdateRes.error);
    assert.equal(generalUpdateRes.data?.preferredDashboardProfile, 'gestor');
    assert.equal(generalUpdateRes.data?.agendaPreferences?.colorBy, 'location');
    assert.equal(generalUpdateRes.data?.agendaPreferences?.selectedLocationId, fx.externalLocA1.id);
    assert.equal(generalUpdateRes.data?.agendaPreferences?.visibleFields.professional, false);

    // 2.4. Salva preferência diferente para userB na mesma organização -> isola userA
    const agendaResB = await organizationService.saveAgendaPreferences({
      userId: userB,
      defaultAgendaView: 'day',
      colorBy: 'professional',
    });
    assert.equal(agendaResB.ok, true, agendaResB.error);

    const storeAfterUsers = memRepo.getCurrentStore();
    const prefAOrgA = findUserWorkspacePreference(storeAfterUsers.userWorkspacePreferences, fx.orgAId, userA);
    const prefBOrgA = findUserWorkspacePreference(storeAfterUsers.userWorkspacePreferences, fx.orgAId, userB);
    assert.equal(prefAOrgA?.defaultAgendaView, 'month');
    assert.equal(prefAOrgA?.agendaPreferences?.colorBy, 'location');
    assert.equal(prefBOrgA?.defaultAgendaView, 'day');
    assert.equal(prefBOrgA?.agendaPreferences?.colorBy, 'professional');

    // 2.5. Muda organização ativa para Org B e salva preferência para o mesmo userA -> não sobrescreve Org A
    memRepo.setCurrentStore({
      ...storeAfterUsers,
      selectedOrganizationId: fx.orgBId,
      selectedClinicId: fx.clinicBId,
    });

    const agendaResOrgB = await organizationService.saveAgendaPreferences({
      userId: userA,
      defaultAgendaView: 'day',
      selectedLocationId: fx.locOrgB.id,
      colorBy: 'type',
    });
    assert.equal(agendaResOrgB.ok, true, agendaResOrgB.error);

    const finalStore = memRepo.getCurrentStore();
    const finalPrefAOrgA = findUserWorkspacePreference(finalStore.userWorkspacePreferences, fx.orgAId, userA);
    const finalPrefAOrgB = findUserWorkspacePreference(finalStore.userWorkspacePreferences, fx.orgBId, userA);
    assert.equal(finalPrefAOrgA?.defaultAgendaView, 'month');
    assert.equal(finalPrefAOrgA?.agendaPreferences?.colorBy, 'location');
    assert.equal(finalPrefAOrgA?.agendaPreferences?.selectedLocationId, fx.externalLocA1.id);
    assert.equal(finalPrefAOrgB?.defaultAgendaView, 'day');
    assert.equal(finalPrefAOrgB?.agendaPreferences?.colorBy, 'type');
    assert.equal(finalPrefAOrgB?.agendaPreferences?.selectedLocationId, fx.locOrgB.id);
  });

  it('3. filtra agenda por locais autorizados sem ampliar escopos e resolve o nome do local abaixo do paciente', () => {
    const authorizedA1 = resolveAuthorizedServiceLocations({
      serviceLocations: fx.store.serviceLocations,
      organizationId: fx.orgAId,
      clinicId: fx.clinicA1Id,
      includeInactive: false,
    });

    const authorizedIds = new Set(authorizedA1.map((l) => l.id));
    // Inclui local próprio da clínica A1 e local externo da organização A
    assert.equal(authorizedIds.has(fx.ownLocA1.id), true);
    assert.equal(authorizedIds.has(fx.externalLocA1.id), true);
    // Exclui local próprio de outra clínica (Filial Sul), local inativo e local de outra organização (Org B)
    assert.equal(authorizedIds.has(fx.locClinicA2.id), false);
    assert.equal(authorizedIds.has(fx.locInactiveA1.id), false);
    assert.equal(authorizedIds.has(fx.locOrgB.id), false);

    const baseAppt: Omit<Appointment, 'id' | 'serviceLocationId'> = {
      organizationId: fx.orgAId,
      clinicId: fx.clinicA1Id,
      patientId: fx.patient1.id,
      professionalId: fx.prof1.id,
      date: '2026-07-15',
      startTime: '09:00',
      endTime: '09:30',
      type: 'consulta',
      status: 'confirmado',
      notes: '',
      createdAt: '2026-07-10T09:00:00.000Z',
      updatedAt: '2026-07-10T09:00:00.000Z',
    };

    const sampleAppointments: Appointment[] = [
      { ...baseAppt, id: 'a1', serviceLocationId: fx.ownLocA1.id },
      { ...baseAppt, id: 'a2', serviceLocationId: fx.externalLocA1.id },
      { ...baseAppt, id: 'a3', serviceLocationId: undefined }, // padrão da clínica
      { ...baseAppt, id: 'a4', serviceLocationId: fx.locClinicA2.id }, // fora do escopo autorizado
      { ...baseAppt, id: 'a5', serviceLocationId: fx.locOrgB.id }, // outra organização
    ];

    // Filtro "Todos os locais autorizados" inclui autorizados + padrão da clínica, excluindo não autorizados
    const allFiltered = filterAppointmentsByLocation({
      appointments: sampleAppointments,
      locationFilter: 'all',
      authorizedLocations: authorizedA1,
    });
    assert.deepEqual(
      allFiltered.map((a) => a.id),
      ['a1', 'a2', 'a3']
    );

    // Filtro por local específico autorizado
    const extFiltered = filterAppointmentsByLocation({
      appointments: sampleAppointments,
      locationFilter: fx.externalLocA1.id,
      authorizedLocations: authorizedA1,
    });
    assert.deepEqual(
      extFiltered.map((a) => a.id),
      ['a2']
    );

    // Filtro por local NÃO autorizado (outra clínica ou outra organização) retorna lista vazia
    assert.deepEqual(
      filterAppointmentsByLocation({
        appointments: sampleAppointments,
        locationFilter: fx.locClinicA2.id,
        authorizedLocations: authorizedA1,
      }),
      []
    );
    assert.deepEqual(
      filterAppointmentsByLocation({
        appointments: sampleAppointments,
        locationFilter: fx.locOrgB.id,
        authorizedLocations: authorizedA1,
      }),
      []
    );

    // Resolução do nome do local exibido abaixo do nome do paciente nos cartões
    const clinicA1 = fx.store.clinics.find((c) => c.id === fx.clinicA1Id)!;
    assert.equal(
      resolveAppointmentLocationName({
        appointment: sampleAppointments[0],
        serviceLocations: fx.store.serviceLocations,
        clinic: clinicA1,
      }),
      fx.ownLocA1.name
    );
    assert.equal(
      resolveAppointmentLocationName({
        appointment: sampleAppointments[1],
        serviceLocations: fx.store.serviceLocations,
        clinic: clinicA1,
      }),
      fx.externalLocA1.name
    );
    assert.equal(
      resolveAppointmentLocationName({
        appointment: sampleAppointments[2],
        serviceLocations: fx.store.serviceLocations,
        clinic: clinicA1,
      }),
      clinicA1.tradeName
    );
    // Local de outra organização não vaza o nome — cai para fallback da clínica ativa
    assert.equal(
      resolveAppointmentLocationName({
        appointment: sampleAppointments[4],
        serviceLocations: fx.store.serviceLocations,
        clinic: clinicA1,
      }),
      clinicA1.tradeName
    );
  });

  it('4. respeita locais autorizados ao criar agendamentos e salvar filtros, rejeitando locais inativos, de outra clínica ou de outra organização', async () => {
    const userId = fx.store.users[0].id;
    // Segunda-feira dentro do expediente padrão (08:00–18:00)
    const futureDate = '2026-08-10';

    // Permite criar agendamento em local próprio autorizado
    const okOwnRes = await clinicService.createAppointment({
      patientId: fx.patient1.id,
      professionalId: fx.prof1.id,
      date: futureDate,
      startTime: '08:00',
      endTime: '08:30',
      type: 'consulta',
      status: 'agendado',
      notes: '',
      serviceLocationId: fx.ownLocA1.id,
    });
    assert.equal(okOwnRes.ok, true, okOwnRes.error);
    assert.equal(okOwnRes.data?.serviceLocationId, fx.ownLocA1.id);

    // Permite criar agendamento em local externo autorizado da organização (com intervalo de deslocamento seguro)
    const okExtRes = await clinicService.createAppointment({
      patientId: fx.patient2.id,
      professionalId: fx.prof1.id,
      date: futureDate,
      startTime: '10:00',
      endTime: '10:30',
      type: 'avaliacao',
      status: 'confirmado',
      notes: '',
      serviceLocationId: fx.externalLocA1.id,
    });
    assert.equal(okExtRes.ok, true, okExtRes.error);
    assert.equal(okExtRes.data?.serviceLocationId, fx.externalLocA1.id);

    // Rejeita criação com local de outra clínica (Filial Sul)
    const crossClinicRes = await clinicService.createAppointment({
      patientId: fx.patient1.id,
      professionalId: fx.prof2.id,
      date: futureDate,
      startTime: '11:00',
      endTime: '11:30',
      type: 'consulta',
      status: 'agendado',
      notes: '',
      serviceLocationId: fx.locClinicA2.id,
    });
    assert.equal(crossClinicRes.ok, false);
    assert.match(crossClinicRes.error ?? '', /autorizado|clínica/i);

    // Rejeita criação com local de outra organização (Org B)
    const crossOrgRes = await clinicService.createAppointment({
      patientId: fx.patient1.id,
      professionalId: fx.prof2.id,
      date: futureDate,
      startTime: '11:00',
      endTime: '11:30',
      type: 'consulta',
      status: 'agendado',
      notes: '',
      serviceLocationId: fx.locOrgB.id,
    });
    assert.equal(crossOrgRes.ok, false);

    // Rejeita criação com local inativo
    const inactiveRes = await clinicService.createAppointment({
      patientId: fx.patient1.id,
      professionalId: fx.prof2.id,
      date: futureDate,
      startTime: '11:00',
      endTime: '11:30',
      type: 'consulta',
      status: 'agendado',
      notes: '',
      serviceLocationId: fx.locInactiveA1.id,
    });
    assert.equal(inactiveRes.ok, false);
    assert.match(inactiveRes.error ?? '', /inativo/i);

    // Rejeita salvar filtro ou local padrão não autorizado nas preferências
    const badPrefRes = await organizationService.saveAgendaPreferences({
      userId,
      selectedLocationId: fx.locClinicA2.id,
    });
    assert.equal(badPrefRes.ok, false);

    const badOrgPrefRes = await organizationService.saveAgendaPreferences({
      userId,
      selectedLocationId: fx.locOrgB.id,
    });
    assert.equal(badOrgPrefRes.ok, false);
  });

  it('5. personaliza campos visíveis dos cartões preservando identificação essencial (horário e paciente sempre ativos)', async () => {
    // Mesmo tentando desativar `time` e `patient`, normalização mantém ambos verdadeiros
    const normalized = normalizeAgendaVisibleFields({
      time: false,
      patient: false,
      location: false,
      procedure: false,
      professional: true,
      status: false,
    });
    assert.equal(normalized.time, true);
    assert.equal(normalized.patient, true);
    assert.equal(normalized.location, false);
    assert.equal(normalized.procedure, false);
    assert.equal(normalized.professional, true);
    assert.equal(normalized.status, false);

    // Persistência pelo serviço também preserva identificação essencial
    const userId = fx.store.users[0].id;
    const res = await organizationService.saveAgendaPreferences({
      userId,
      visibleFields: {
        time: false,
        patient: false,
        location: true,
        procedure: false,
        professional: false,
        status: true,
      },
    });
    assert.equal(res.ok, true, res.error);
    assert.deepEqual(res.data?.agendaPreferences?.visibleFields, {
      time: true,
      patient: true,
      location: true,
      procedure: false,
      professional: false,
      status: true,
    });

    // Fallback de resolução de preferências sanitiza filtro inválido sem perder campos visíveis salvos
    const resolved = resolveAgendaDisplayPreferences(res.data, [fx.ownLocA1]);
    assert.equal(resolved.visibleFields.time, true);
    assert.equal(resolved.visibleFields.patient, true);
    assert.equal(resolved.visibleFields.procedure, false);
    assert.equal(resolved.visibleFields.professional, false);
  });

  it('6. aplica coloração configurável por situação, local, tipo e profissional mantendo situação identificável sem depender somente de cor', async () => {
    const locations = [fx.ownLocA1, fx.externalLocA1];
    const professionals = [fx.prof1, fx.prof2];
    const sample: Pick<Appointment, 'status' | 'type' | 'professionalId' | 'serviceLocationId'> = {
      status: 'confirmado',
      type: 'cirurgia',
      professionalId: fx.prof1.id,
      serviceLocationId: fx.ownLocA1.id,
    };

    // Todos os 6 estados possuem símbolo não cromático distinto e rótulo descritivo
    const statuses: AppointmentStatus[] = [
      'agendado',
      'confirmado',
      'em_atendimento',
      'concluido',
      'cancelado',
      'nao_compareceu',
    ];
    const symbols = new Set<string>();
    for (const status of statuses) {
      const meta = APPOINTMENT_STATUS_NON_COLOR_META[status];
      assert.ok(meta.symbol.trim().length > 0);
      assert.ok(meta.fullLabel.trim().length > 0);
      symbols.add(meta.symbol);
    }
    assert.equal(symbols.size, statuses.length);

    // 6.1. Modo 'status' padrão e com override
    const byStatusDefault = resolveAppointmentCardVisual({
      appointment: sample,
      colorBy: 'status',
      locations,
      professionals,
    });
    assert.equal(byStatusDefault.statusMeta.symbol, '✓');
    assert.equal(byStatusDefault.statusMeta.fullLabel, 'Confirmado');

    const byStatusOverride = resolveAppointmentCardVisual({
      appointment: sample,
      colorBy: 'status',
      colorOverrides: { 'status:confirmado': 'violet' },
      locations,
      professionals,
    });
    assert.equal(byStatusOverride.paletteKey, 'violet');
    assert.equal(byStatusOverride.cardClasses, AGENDA_PALETTE.violet.cardClass);
    assert.equal(byStatusOverride.statusMeta.symbol, '✓');

    // 6.2. Modo 'location' diferencia locais e suporta override + fallback de clínica padrão
    const byLoc1 = resolveAppointmentCardVisual({
      appointment: sample,
      colorBy: 'location',
      locations,
      professionals,
    });
    const byLoc2 = resolveAppointmentCardVisual({
      appointment: { ...sample, serviceLocationId: fx.externalLocA1.id },
      colorBy: 'location',
      locations,
      professionals,
    });
    assert.notEqual(byLoc1.paletteKey, byLoc2.paletteKey);
    assert.equal(byLoc2.statusMeta.fullLabel, 'Confirmado');

    const byLocDefaultClinic = resolveAppointmentCardVisual({
      appointment: { ...sample, serviceLocationId: undefined },
      colorBy: 'location',
      colorOverrides: { [`location:${CLINIC_DEFAULT_LOCATION_COLOR_KEY}`]: 'amber' },
      locations,
      professionals,
    });
    assert.equal(byLocDefaultClinic.paletteKey, 'amber');

    // 6.3. Modo 'type'
    const byType = resolveAppointmentCardVisual({
      appointment: sample,
      colorBy: 'type',
      locations,
      professionals,
    });
    assert.equal(byType.paletteKey, 'rose'); // cirurgia -> rose por padrão
    assert.equal(byType.statusMeta.symbol, '✓');

    // 6.4. Modo 'professional' diferencia profissionais e preserva indicador de cancelamento
    const byProf1 = resolveAppointmentCardVisual({
      appointment: { ...sample, status: 'cancelado' },
      colorBy: 'professional',
      locations,
      professionals,
    });
    const byProf2 = resolveAppointmentCardVisual({
      appointment: { ...sample, professionalId: fx.prof2.id, status: 'cancelado' },
      colorBy: 'professional',
      locations,
      professionals,
    });
    assert.notEqual(byProf1.paletteKey, byProf2.paletteKey);
    assert.equal(byProf1.isCancelled, true);
    assert.equal(byProf1.statusMeta.symbol, '✕');
    assert.match(byProf1.cardClasses, /opacity-75/);

    // 6.5. Persistência de colorBy e colorOverrides rejeitando chaves inválidas de paleta
    const userId = fx.store.users[0].id;
    const savedColor = await organizationService.saveAgendaPreferences({
      userId,
      colorBy: 'type',
      colorOverrides: {
        'type:cirurgia': 'indigo',
        // chave inválida deve ser ignorada silenciosamente na normalização
        'type:consulta': 'cor_inexistente' as unknown as 'teal',
      },
    });
    assert.equal(savedColor.ok, true, savedColor.error);
    assert.equal(savedColor.data?.agendaPreferences?.colorBy, 'type');
    assert.deepEqual(savedColor.data?.agendaPreferences?.colorOverrides, {
      'type:cirurgia': 'indigo',
    });
  });

  it('7. preserva validação de conflitos (profissional, sala exclusiva, deslocamento, bloqueio restritivo, encaixe autorizado e drag-and-drop)', async () => {
    const testDate = '2026-08-12'; // Quarta-feira dentro do expediente padrão
    const userId = fx.store.users[0].id;
    const exclusiveRoom = (fx.store.careRooms ?? []).find(
      (r) =>
        r.organizationId === fx.orgAId &&
        r.active &&
        r.exclusive &&
        r.serviceLocationId === fx.ownLocA1.id
    );

    // Agendamento base às 09:00-10:00 no local próprio
    const baseRes = await clinicService.createAppointment({
      patientId: fx.patient1.id,
      professionalId: fx.prof1.id,
      date: testDate,
      startTime: '09:00',
      endTime: '10:00',
      type: 'consulta',
      status: 'confirmado',
      notes: '',
      serviceLocationId: fx.ownLocA1.id,
      roomId: exclusiveRoom?.id,
    });
    assert.equal(baseRes.ok, true, baseRes.error);

    // 7.1. Conflito de profissional sem encaixe autorizado -> rejeitado
    const profConflictRes = await clinicService.createAppointment({
      patientId: fx.patient2.id,
      professionalId: fx.prof1.id,
      date: testDate,
      startTime: '09:30',
      endTime: '10:30',
      type: 'retorno',
      status: 'agendado',
      notes: '',
      serviceLocationId: fx.ownLocA1.id,
    });
    assert.equal(profConflictRes.ok, false);
    assert.match(profConflictRes.error ?? '', /conflito/i);

    // 7.2. Encaixe autorizado (overbooking) continua permitido com confirmação explícita
    const overbookRes = await clinicService.createAppointment({
      patientId: fx.patient2.id,
      professionalId: fx.prof1.id,
      date: testDate,
      startTime: '09:30',
      endTime: '10:00',
      type: 'retorno',
      status: 'agendado',
      notes: 'Encaixe demonstrativo',
      serviceLocationId: fx.ownLocA1.id,
      overbookingConfirmation: {
        confirmed: true,
        reason: 'urgencia_emergencia',
        justification: 'Urgência clínica sintética',
        acknowledgedConflictIds: [baseRes.data!.id],
        authorizedByUserId: userId,
        authorizedByName: 'Usuário Demo',
      },
    });
    assert.equal(overbookRes.ok, true, overbookRes.error);
    assert.equal(Boolean(overbookRes.data?.overbooking?.authorizedAt), true);

    // 7.3. Conflito de sala exclusiva para outro profissional no mesmo horário -> rejeitado
    if (exclusiveRoom) {
      const roomConflictRes = await clinicService.createAppointment({
        patientId: fx.store.patients[2].id,
        professionalId: fx.prof2.id,
        date: testDate,
        startTime: '09:15',
        endTime: '09:45',
        type: 'procedimento',
        status: 'agendado',
        notes: '',
        serviceLocationId: fx.ownLocA1.id,
        roomId: exclusiveRoom.id,
      });
      assert.equal(roomConflictRes.ok, false);
      assert.match(roomConflictRes.error ?? '', /sala|exclusiv|reservad|conflito/i);
    }

    // 7.4. Conflito de tempo de deslocamento entre locais diferentes para o mesmo profissional -> rejeitado
    const travelConflictRes = await clinicService.createAppointment({
      patientId: fx.store.patients[2].id,
      professionalId: fx.prof1.id,
      date: testDate,
      startTime: '10:05',
      endTime: '10:35',
      type: 'consulta',
      status: 'agendado',
      notes: '',
      serviceLocationId: fx.externalLocA1.id,
    });
    assert.equal(travelConflictRes.ok, false);
    assert.match(travelConflictRes.error ?? '', /deslocamento|intervalo/i);

    // 7.5. Bloqueio restritivo de agenda continua impedindo agendamento
    const blockRes = await clinicService.createScheduleBlock({
      professionalId: fx.prof2.id,
      title: 'Reunião clínica demonstrativa',
      type: 'reuniao',
      modality: 'restritivo',
      startDate: testDate,
      endDate: testDate,
      allDay: false,
      startTime: '14:00',
      endTime: '16:00',
      recurrence: 'none',
      reason: 'Reunião de equipe sintética',
    });
    assert.equal(blockRes.ok, true, blockRes.error);

    const blockedApptRes = await clinicService.createAppointment({
      patientId: fx.patient2.id,
      professionalId: fx.prof2.id,
      date: testDate,
      startTime: '14:30',
      endTime: '15:00',
      type: 'consulta',
      status: 'agendado',
      notes: '',
      serviceLocationId: fx.ownLocA1.id,
    });
    assert.equal(blockedApptRes.ok, false);
    assert.match(blockedApptRes.error ?? '', /bloqueio|bloquead/i);

    // 7.6. Drag-and-drop (reagendamento rápido) continua validando bloqueios e funcionando em horário livre
    const dragConflict = await clinicService.rescheduleAppointmentViaDragDrop({
      appointmentId: baseRes.data!.id,
      newDate: testDate,
      newStartTime: '14:30',
      newEndTime: '15:30',
      newProfessionalId: fx.prof2.id,
      professionalChangeConfirmed: true,
      changedByUserId: userId,
    });
    assert.equal(dragConflict.ok, false);
    assert.match(dragConflict.error ?? '', /bloqueio|bloquead/i);

    const dragSuccess = await clinicService.rescheduleAppointmentViaDragDrop({
      appointmentId: baseRes.data!.id,
      newDate: testDate,
      newStartTime: '16:30',
      newEndTime: '17:30',
      newProfessionalId: fx.prof2.id,
      professionalChangeConfirmed: true,
      changedByUserId: userId,
    });
    assert.equal(dragSuccess.ok, true, dragSuccess.error);
    assert.equal(dragSuccess.data?.startTime, '16:30');
    assert.equal(dragSuccess.data?.professionalId, fx.prof2.id);
  });
});
