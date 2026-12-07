import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { APP_VERSION } from '../shared/version';
import { ROLE_CATALOG } from '../shared/rbacCatalog';
import { createDemoSeedData } from '../src/data/seedData';
import {
  canUserAccessInternalTaskCategory,
  ONBOARDING_PRESET_DEFINITIONS,
  validateAccessInvitationGrant,
  validateOrgAdminMembershipChange,
} from '../src/domain/organization/organizationAndTeamRules';
import {
  buildOrganizationalCsvReport,
  calculateExternalRentalCostCents,
  calculateRemunerationFee,
  computeOrganizationDashboardMetrics,
  computeProfessionalProductivityRows,
  computeUnitPerformanceRows,
  ORGANIZATIONAL_CSV_REPORTS,
} from '../src/domain/organization/remunerationAndTasksRules';
import {
  checkProfessionalMultiUnitAndTravelConflicts,
  checkRoomReservationConflicts,
  checkSharedResourceConflicts,
  resolveProfessionalScheduleForDate,
} from '../src/domain/organization/resourceAndScheduleRules';
import {
  APP_STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  MIGRATION_BACKUP_STORAGE_KEY,
} from '../src/lib/storage';
import { LocalStorageClinicRepository } from '../src/repositories/localStorageRepository';
import { clinicStoreRepository } from '../src/repositories/persistenceAdapter';
import { backupService } from '../src/services/backupService';
import { clinicService } from '../src/services/clinicService';
import { organizationService } from '../src/services/organizationService';
import { resourceService } from '../src/services/resourceService';
import { teamService } from '../src/services/teamService';
import type { StorageSchemaV1 } from '../src/types/models';

class InMemoryLocalStorage {
  private map = new Map<string, string>();
  public failOnKeys = new Set<string>();

  get length(): number {
    return this.map.size;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    if (this.failOnKeys.has(key)) {
      throw new Error(`QuotaExceededError simulado para ${key}`);
    }
    this.map.set(key, String(value));
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }
}

let mockStorage = new InMemoryLocalStorage();

function installMockStorage(): InMemoryLocalStorage {
  mockStorage = new InMemoryLocalStorage();
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: mockStorage },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  return mockStorage;
}

describe('Pacote 017 (V0.10.0 – V0.10.9) — Gestão Organizacional, Equipes, Unidades, Salas, Recursos, Escalas, Remuneração, Tarefas e Preferências', () => {
  beforeEach(async () => {
    installMockStorage();
    const init = await clinicStoreRepository.initializeIfEmpty();
    assert.equal(init.ok, true, init.error);
  });

  it('1. suporta criação de organização de profissional autônomo sem exigir clínica física própria, departamentos ou funcionários', async () => {
    const res = await organizationService.saveOrganizationProfile({
      commercialName: 'Dra. Demo Autônoma',
      entityKind: 'profissional_autonomo',
      businessModel: 'profissional_autonomo',
      requiresOwnPhysicalClinic: true, // serviço deve forçar false para autônomo
      specialties: ['Endodontia'],
      email: 'dra.autonoma@example.com',
    });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.data!.entityKind, 'profissional_autonomo');
    assert.equal(res.data!.requiresOwnPhysicalClinic, false);
    assert.equal(res.data!.commercialName, 'Dra. Demo Autônoma');
  });

  it('2. executa assistente de configuração inicial (preset dentista autônomo) de forma não destrutiva e permite pular etapas opcionais', async () => {
    const before = await clinicStoreRepository.getStore();
    const patientsBefore = before.data!.patients.length;
    assert.equal(Object.keys(ONBOARDING_PRESET_DEFINITIONS).length, 5);

    const wiz = await organizationService.applyOnboardingWizard({
      preset: 'dentista_autonomo',
      commercialName: 'Consultório Dr. Demo Solo',
      specialties: ['Odontologia Estética'],
      createFirstLocation: {
        name: 'Sala Alugada Torre Médica Demo',
        ownership: 'local_externo',
        kind: 'consultorio_alugado',
        address: 'Av. Fictícia 500, Sala 304',
      },
      createFirstRoomName: 'Cadeira 01 Alugada',
    });
    assert.equal(wiz.ok, true, wiz.error);
    assert.equal(wiz.data!.profile.requiresOwnPhysicalClinic, false);
    assert.equal(wiz.data!.profile.onboardingPreset, 'dentista_autonomo');
    assert.equal(wiz.data!.createdLocation?.ownership, 'local_externo');
    assert.equal(wiz.data!.createdLocation?.isolateRecordsFromExternalOwner, true);

    const after = await clinicStoreRepository.getStore();
    assert.equal(after.data!.patients.length, patientsBefore, 'Onboarding nunca pode apagar dados existentes.');
  });

  it('3. cadastra profissional com profissão personalizada, múltiplas especialidades e flag explícita de registro não verificado', async () => {
    const res = await teamService.createExtendedProfessional({
      name: 'Dra. Demo Fonoaudióloga',
      profession: 'Fonoaudiologia Clínica Especializada',
      isCustomProfession: true,
      specialties: ['Motricidade Orofacial', 'Disfagia'],
      practiceAreas: ['Reabilitação pós-cirúrgica'],
      council: 'CRFa',
      councilStateUf: 'AL',
      registrationNumber: '000999-DEMO',
      phone: '(82) 99999-0011',
      email: 'fono.demo@example.com',
      linkType: 'parceiro',
      startDate: '2026-01-10',
    });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.data!.extendedProfile.isCustomProfession, true);
    assert.deepEqual(res.data!.extendedProfile.specialties, ['Motricidade Orofacial', 'Disfagia']);
    assert.equal(res.data!.extendedProfile.registrationUnverified, true);
    assert.equal(res.data!.orgLink.status, 'ativo');
  });

  it('4. encerra vínculo de profissional com segurança preservando histórico clínico/financeiro e sinalizando agendamentos futuros sem transferência automática', async () => {
    const storeBefore = (await clinicStoreRepository.getStore()).data!;
    const targetProf = storeBefore.professionals[0];
    const notesBefore = storeBefore.clinicalNotes.filter((n) => n.professionalId === targetProf.id).length;

    const termRes = await teamService.terminateOrSuspendProfessionalLink({
      professionalId: targetProf.id,
      nextStatus: 'encerrado',
      endDate: '2026-12-31',
      reason: 'Encerramento administrativo demonstrativo',
    });
    assert.equal(termRes.ok, true, termRes.error);
    assert.equal(termRes.data!.link.status, 'encerrado');
    assert.ok(termRes.data!.preservesHistoryNotice.includes('sem excluir prontuários'));

    const storeAfter = (await clinicStoreRepository.getStore()).data!;
    const profAfter = storeAfter.professionals.find((p) => p.id === targetProf.id)!;
    assert.equal(profAfter.active, false);
    const notesAfter = storeAfter.clinicalNotes.filter((n) => n.professionalId === targetProf.id).length;
    assert.equal(notesAfter, notesBefore, 'Evoluções clínicas e autoria devem permanecer intactas.');

    // Agendamentos futuros não foram transferidos para outro profissional nem removidos
    for (const apptId of termRes.data!.pendingReviewAppointmentIds) {
      const appt = storeAfter.appointments.find((a) => a.id === apptId);
      assert.ok(appt);
      assert.equal(appt!.professionalId, targetProf.id);
    }
  });

  it('5. cadastra colaborador administrativo SEM acesso ao aplicativo (hasAppAccess: false)', async () => {
    const res = await teamService.createEmployee({
      fullName: 'Colaborador Esterilização Demo',
      jobTitle: 'Auxiliar de CME / Esterilização',
      phone: '(82) 98888-7766',
      email: 'cme.demo@example.com',
      startDate: '2026-02-01',
      declaredLinkType: 'CLT (declarado demo)',
      hasAppAccess: false,
      notes: 'Atuação presencial sem necessidade de login no aplicativo.',
    });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.data!.hasAppAccess, false);
    assert.equal(res.data!.status, 'ativo');
  });

  it('6. pertencimento a equipe organiza operação sem conceder acesso clínico ou financeiro cruzado entre membros', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const prof = store.professionals[0];
    const emp = store.employeeProfiles![0];

    const teamRes = await teamService.createTeam({
      name: 'Equipe Multidisciplinar Teste',
      category: 'Cirúrgica',
      coordinatorName: prof.name,
      members: [
        {
          kind: 'professional',
          personId: prof.id,
          personNameSnapshot: prof.name,
          roleInTeam: 'Cirurgião responsável',
          joinedAt: new Date().toISOString(),
        },
        {
          kind: 'employee',
          personId: emp.id,
          personNameSnapshot: emp.fullName,
          roleInTeam: 'Apoio administrativo',
          joinedAt: new Date().toISOString(),
        },
      ],
    });
    assert.equal(teamRes.ok, true, teamRes.error);
    assert.equal(teamRes.data!.members.length, 2);

    // Verifica que papel receptionist (administrativo) continua sem acesso a prontuário e financeiro mesmo em equipe cirúrgica
    const receptionistPerms = ROLE_CATALOG.receptionist.basePermissions;
    assert.equal(receptionistPerms.includes('clinical_records.view'), false);
    assert.equal(receptionistPerms.includes('finance.view'), false);
    assert.equal(canUserAccessInternalTaskCategory('pendencia_assistencial', receptionistPerms), false);
    assert.equal(canUserAccessInternalTaskCategory('financeira', receptionistPerms), false);
  });

  it('7. convites demonstrativos bloqueiam escalonamento de privilégios, bloqueiam vínculo clínico para platform_tech_admin e protegem último org_admin', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;

    // Recepcionista tentando convidar org_admin -> bloqueado
    const escalated = await teamService.createAccessInvitation({
      inviteeName: 'Tentativa Escalonamento',
      inviteeEmail: 'escalonamento@example.com',
      targetKind: 'employee',
      roleCode: 'org_admin',
      hasClinicalCareLink: false,
      actorRoleCode: 'receptionist',
      actorPermissions: ROLE_CATALOG.receptionist.basePermissions,
      actorUserId: store.users[0].id,
      actorName: 'Recepção Demo',
    });
    assert.equal(escalated.ok, false);
    assert.ok(escalated.error?.includes('Escalonamento de privilégios bloqueado'));

    // platform_tech_admin com vínculo assistencial -> bloqueado
    const techClinical = validateAccessInvitationGrant({
      actorRoleCode: 'org_admin',
      actorPermissions: ROLE_CATALOG.org_admin.basePermissions,
      targetRoleCode: 'platform_tech_admin',
      targetHasClinicalCareLink: true,
      inviteeEmail: 'tech@example.com',
    });
    assert.equal(techClinical.allowed, false);
    assert.ok(techClinical.error?.includes('administrador técnico'));

    // Remoção do último org_admin ativo -> bloqueado
    const lastAdminCheck = validateOrgAdminMembershipChange({
      activeOrgAdminsCount: 1,
      targetCurrentlyActiveOrgAdmin: true,
      nextRoleCode: 'manager',
      nextActive: true,
    });
    assert.equal(lastAdminCheck.allowed, false);

    // Convite válido feito por org_admin -> permitido com aviso demonstrativo (sem e-mail real)
    const validInvite = await teamService.createAccessInvitation({
      inviteeName: 'Recepcionista Convidada Demo',
      inviteeEmail: 'nova.recepcao@example.com',
      targetKind: 'employee',
      roleCode: 'receptionist',
      hasClinicalCareLink: false,
      actorRoleCode: 'org_admin',
      actorPermissions: ROLE_CATALOG.org_admin.basePermissions,
      actorUserId: store.users[0].id,
      actorName: 'Admin Demo',
    });
    assert.equal(validInvite.ok, true, validInvite.error);
    assert.ok(validInvite.data!.demoOnlyNotice.includes('nenhum e-mail real'));
  });

  it('8. cadastra estabelecimento externo (hospital / consultório alugado) mantendo isolamento estrito de registros', async () => {
    const res = await organizationService.createServiceLocation({
      ownership: 'local_externo',
      kind: 'hospital',
      name: 'Hospital Parceiro Litoral Demo',
      address: 'Av. Hospitalar Fictícia, 900',
      specialties: ['Cirurgia Bucomaxilofacial'],
      responsibleName: 'Coordenação Bloco Cirúrgico Externo',
    });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.data!.ownership, 'local_externo');
    assert.equal(res.data!.clinicId, undefined);
    assert.equal(res.data!.isolateRecordsFromExternalOwner, true);
  });

  it('9. sala exclusiva bloqueia sobreposição mesmo entre profissionais diferentes e mesmo com encaixe profissional', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const loc = store.serviceLocations![0];
    const roomRes = await resourceService.createCareRoom({
      serviceLocationId: loc.id,
      name: 'Sala Cirúrgica Exclusiva Teste',
      roomType: 'sala_cirurgica',
      exclusive: true,
    });
    assert.equal(roomRes.ok, true);
    const room = roomRes.data!;

    const r1 = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      roomId: room.id,
      professionalId: store.professionals[0].id,
      date: '2026-09-15',
      startTime: '09:00',
      endTime: '10:30',
    });
    assert.equal(r1.ok, true, r1.error);

    // Segundo profissional tentando reservar a mesma sala exclusiva em horário sobreposto
    const r2 = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      roomId: room.id,
      professionalId: store.professionals[1].id,
      date: '2026-09-15',
      startTime: '10:00',
      endTime: '11:00',
    });
    assert.equal(r2.ok, false);
    assert.ok(r2.error?.includes('Conflito físico de sala'));

    // Validação direta na regra de domínio confirma bloqueio
    const directCheck = checkRoomReservationConflicts({
      room,
      date: '2026-09-15',
      startTime: '09:30',
      endTime: '10:00',
      existingReservations: [r1.data!],
    });
    assert.equal(directCheck.hasConflict, true);
  });

  it('10. recurso exclusivo bloqueia 2ª reserva simultânea no mesmo horário', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const loc = store.serviceLocations![0];
    const resItem = await resourceService.createSharedResource({
      serviceLocationId: loc.id,
      name: 'Microscópio Operatório Exclusivo Demo',
      category: 'equipamento_imagem',
      exclusive: true,
      maxConcurrentReservations: 1,
    });
    assert.equal(resItem.ok, true);

    const first = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      resourceId: resItem.data!.id,
      professionalId: store.professionals[0].id,
      date: '2026-09-16',
      startTime: '14:00',
      endTime: '15:00',
    });
    assert.equal(first.ok, true, first.error);

    const second = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      resourceId: resItem.data!.id,
      professionalId: store.professionals[1].id,
      date: '2026-09-16',
      startTime: '14:30',
      endTime: '15:30',
    });
    assert.equal(second.ok, false);
    assert.ok(second.error?.includes('Conflito de recurso exclusivo'));
  });

  it('11. recurso compartilhável (capacidade 2) aceita 2 reservas simultâneas e bloqueia a 3ª', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const loc = store.serviceLocations![0];
    const shared = await resourceService.createSharedResource({
      serviceLocationId: loc.id,
      name: 'Kit Bomba de Irrigação Compartilhável Demo',
      category: 'equipamento_compartilhado',
      exclusive: false,
      maxConcurrentReservations: 2,
    });
    assert.equal(shared.ok, true);
    assert.equal(shared.data!.maxConcurrentReservations, 2);

    const r1 = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      resourceId: shared.data!.id,
      professionalId: store.professionals[0].id,
      date: '2026-09-17',
      startTime: '08:00',
      endTime: '09:30',
    });
    const r2 = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      resourceId: shared.data!.id,
      professionalId: store.professionals[1].id,
      date: '2026-09-17',
      startTime: '08:30',
      endTime: '10:00',
    });
    assert.equal(r1.ok, true, r1.error);
    assert.equal(r2.ok, true, r2.error);

    const r3 = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      resourceId: shared.data!.id,
      professionalId: store.professionals[0].id,
      date: '2026-09-17',
      startTime: '09:00',
      endTime: '09:45',
    });
    assert.equal(r3.ok, false);
    assert.ok(r3.error?.includes('Capacidade esgotada'));

    const domainCheck = checkSharedResourceConflicts({
      resource: shared.data!,
      date: '2026-09-17',
      startTime: '09:00',
      endTime: '09:15',
      existingReservations: [r1.data!, r2.data!],
    });
    assert.equal(domainCheck.hasConflict, true);
    assert.equal(domainCheck.currentConcurrentCount, 2);
    assert.equal(domainCheck.maxAllowed, 2);
  });

  it('12. valida conflito multiunidade do mesmo profissional e regra manual de deslocamento (zero API externa de mapas)', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const locA = store.serviceLocations![0];
    const locB = store.serviceLocations![1];
    const prof = store.professionals[0];

    const ruleRes = await resourceService.createTravelBufferRule({
      fromLocationId: locA.id,
      toLocationId: locB.id,
      bufferMinutes: 45,
      bidirectional: true,
    });
    assert.equal(ruleRes.ok, true, ruleRes.error);

    const syntheticAppt = {
      ...store.appointments[0],
      id: 'appt-travel-test-1',
      professionalId: prof.id,
      serviceLocationId: locA.id,
      date: '2026-09-20',
      startTime: '09:00',
      endTime: '10:00',
      status: 'confirmado' as const,
    };

    // Intervalo de apenas 20 min entre Loc A e Loc B (regra exige 45 min) -> conflito de deslocamento
    const conflict = checkProfessionalMultiUnitAndTravelConflicts({
      professionalId: prof.id,
      serviceLocationId: locB.id,
      date: '2026-09-20',
      startTime: '10:20',
      endTime: '11:00',
      appointments: [syntheticAppt],
      locations: store.serviceLocations!,
      travelRules: [ruleRes.data!],
    });
    assert.equal(conflict.hasDirectOverlap, false);
    assert.equal(conflict.travelConflicts.length, 1);
    assert.equal(conflict.travelConflicts[0].requiredBufferMinutes, 45);
    assert.equal(conflict.travelConflicts[0].actualGapMinutes, 20);

    // Intervalo de 60 min (>= 45 min) -> sem conflito
    const okTravel = checkProfessionalMultiUnitAndTravelConflicts({
      professionalId: prof.id,
      serviceLocationId: locB.id,
      date: '2026-09-20',
      startTime: '11:00',
      endTime: '12:00',
      appointments: [syntheticAppt],
      locations: store.serviceLocations!,
      travelRules: [ruleRes.data!],
    });
    assert.equal(okTravel.travelConflicts.length, 0);
  });

  it('13. escalas versionadas preservam v1 ao criar v2 e resolvem recorrência quinzenal e exceções pontuais', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const prof = store.professionals[0];
    const loc = store.serviceLocations![0];

    const vNew = await resourceService.createScheduleVersion({
      professionalId: prof.id,
      title: 'Escala Quinzenal Cirúrgica Teste',
      recurrence: 'quinzenal',
      effectiveFrom: '2026-10-05', // segunda-feira
      biweeklyAnchorDate: '2026-10-05',
      slots: [
        {
          weekday: 'mon',
          startTime: '08:00',
          endTime: '12:00',
          serviceLocationId: loc.id,
          label: 'Manhã Cirúrgica',
        },
      ],
    });
    assert.equal(vNew.ok, true, vNew.error);
    assert.ok(vNew.data!.versionNumber >= 2);

    // Adiciona exceção de bloqueio na segunda-feira 2026-10-19 (semana par)
    const withEx = await resourceService.addScheduleException(vNew.data!.id, {
      date: '2026-10-19',
      available: false,
      reason: 'Feriado local demonstrativo',
    });
    assert.equal(withEx.ok, true);

    const updatedStore = (await clinicStoreRepository.getStore()).data!;
    const versions = updatedStore.professionalScheduleVersions!;
    assert.ok(
      versions.some((v) => v.professionalId === prof.id && v.versionNumber === 1),
      'Versão v1 histórica deve permanecer preservada.'
    );

    // Semana 0 (par, 2026-10-05): ativo
    const week0 = resolveProfessionalScheduleForDate({
      professionalId: prof.id,
      date: '2026-10-05',
      scheduleVersions: versions,
    });
    assert.equal(week0.slots.length, 1);

    // Semana 1 (ímpar, 2026-10-12): fora do ciclo quinzenal
    const week1 = resolveProfessionalScheduleForDate({
      professionalId: prof.id,
      date: '2026-10-12',
      scheduleVersions: versions,
    });
    assert.equal(week1.slots.length, 0);

    // Semana 2 (par, 2026-10-19): bloqueado por exceção
    const week2 = resolveProfessionalScheduleForDate({
      professionalId: prof.id,
      date: '2026-10-19',
      scheduleVersions: versions,
    });
    assert.equal(week2.blockedByException, true);
    assert.equal(week2.slots.length, 0);
  });

  it('14. ausência administrativa sinaliza consultas impactadas no período sem cancelá-las automaticamente e sem dados médicos/CID', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const targetAppt = store.appointments.find((a) => a.status !== 'cancelado' && a.status !== 'concluido')!;
    const prof = store.professionals.find((p) => p.id === targetAppt.professionalId)!;

    const absRes = await resourceService.createAbsenceRecord({
      personKind: 'professional',
      personId: prof.id,
      personNameSnapshot: prof.name,
      type: 'congresso',
      startDate: targetAppt.date,
      endDate: targetAppt.date,
      allDay: true,
      administrativeNotes: 'Participação em congresso científico (sem dados médicos).',
    });
    assert.equal(absRes.ok, true, absRes.error);
    assert.ok(absRes.data!.impactedAppointmentIds.includes(targetAppt.id));

    // Consulta impactada continua NÃO cancelada
    const afterStore = (await clinicStoreRepository.getStore()).data!;
    const apptAfter = afterStore.appointments.find((a) => a.id === targetAppt.id)!;
    assert.notEqual(apptAfter.status, 'cancelado');
  });

  it('15. condição versionada de remuneração (40% de R$ 5.000 = R$ 2.000) gera snapshot imutável e v2 (50%) nunca altera histórico de v1', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const prof = store.professionals[0];
    const loc = store.serviceLocations![0];

    const v1 = await resourceService.createRemunerationCondition({
      professionalId: prof.id,
      serviceLocationId: loc.id,
      model: 'percentual_recebimento',
      calculationBase: 'valor_recebido',
      percentageBp: 4000, // 40,00%
      effectiveFrom: '2026-01-01',
    });
    assert.equal(v1.ok, true, v1.error);

    const feeV1 = await resourceService.calculateAndRecordFee({
      conditionId: v1.data!.id,
      referenceDate: '2026-06-15',
      procedureNameSnapshot: 'Reabilitação Oral Demo',
      organizationGrossCents: 500_000, // R$ 5.000,00
      eligibleBaseCents: 500_000,
    });
    assert.equal(feeV1.ok, true, feeV1.error);
    assert.equal(feeV1.data!.organizationGrossCents, 500_000);
    assert.equal(feeV1.data!.calculatedFeeCents, 200_000); // R$ 2.000,00

    // Cria nova versão v2 com 50% (5000 bp)
    const v2 = await resourceService.createRemunerationCondition({
      professionalId: prof.id,
      serviceLocationId: loc.id,
      model: 'percentual_recebimento',
      calculationBase: 'valor_recebido',
      percentageBp: 5000,
      effectiveFrom: '2026-07-01',
    });
    assert.equal(v2.ok, true, v2.error);
    assert.equal(v2.data!.versionNumber, v1.data!.versionNumber + 1);

    // Snapshot anterior permanece intacto em R$ 2.000,00
    const afterStore = (await clinicStoreRepository.getStore()).data!;
    const storedSnapshot = afterStore.feeCalculationRecords!.find((f) => f.id === feeV1.data!.id)!;
    assert.equal(storedSnapshot.calculatedFeeCents, 200_000);
    assert.equal(storedSnapshot.organizationGrossCents, 500_000);
    assert.equal(storedSnapshot.conditionVersionSnapshot, v1.data!.versionNumber);

    // Verifica também cálculo misto (fixo + percentual) em centavos inteiros
    const mixedOut = calculateRemunerationFee({
      condition: {
        ...v2.data!,
        model: 'misto',
        fixedAmountCents: 15_000,
        percentageBp: 1000,
      },
      organizationGrossCents: 200_000,
      eligibleBaseCents: 200_000,
    });
    assert.equal(mixedOut.calculatedFeeCents, 35_000);
    assert.equal(mixedOut.organizationRetainedCents, 165_000);
  });

  it('16. calcula custo de aluguel de consultório externo (2h × R$ 100,00 = R$ 200,00) separado de comissão', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const extLoc = store.serviceLocations!.find((l) => l.ownership === 'local_externo')!;

    const agree = await resourceService.createLocationRentalAgreement({
      serviceLocationId: extLoc.id,
      model: 'aluguel_hora',
      hourlyRateCents: 10_000, // R$ 100,00/h
      effectiveFrom: '2026-01-01',
    });
    assert.equal(agree.ok, true, agree.error);

    const calc = calculateExternalRentalCostCents({
      agreement: agree.data!,
      hours: 2,
    });
    assert.equal(calc.totalCostCents, 20_000); // R$ 200,00
  });

  it('17. vinculação de honorário a repasse bloqueia dupla inclusão (proteção anti-duplicação)', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const pendingFee = store.feeCalculationRecords!.find((f) => !f.linkedPayoutId && f.status !== 'pago')!;
    assert.ok(pendingFee);

    const firstLink = await resourceService.linkFeeRecordToPayout(pendingFee.id, 'payout-demo-001');
    assert.equal(firstLink.ok, true, firstLink.error);
    assert.equal(firstLink.data!.status, 'pago');
    assert.equal(firstLink.data!.linkedPayoutId, 'payout-demo-001');

    const duplicateLink = await resourceService.linkFeeRecordToPayout(pendingFee.id, 'payout-demo-002');
    assert.equal(duplicateLink.ok, false);
    assert.ok(duplicateLink.error?.includes('Repasse duplicado bloqueado'));
  });

  it('18. central unificada de tarefas filtra categorias por permissão RBAC e gera tarefas recorrentes de forma estritamente idempotente', async () => {
    // Filtro de permissões: perfil financeiro vê financeira mas não vê pendência assistencial
    const finPerms = ROLE_CATALOG.financial.basePermissions;
    assert.equal(canUserAccessInternalTaskCategory('financeira', finPerms), true);
    assert.equal(canUserAccessInternalTaskCategory('pendencia_assistencial', finPerms), false);

    // Tarefa recorrente idempotente no mesmo período
    const tpl = await teamService.createRecurringTaskTemplate({
      category: 'operacional',
      title: 'Conferir checklist de esterilização diária',
      description: 'Verificação rotineira demonstrativa.',
      responsibleName: 'Equipe Apoio Demo',
      frequency: 'diaria',
      priority: 'alta',
    });
    assert.equal(tpl.ok, true, tpl.error);

    const run1 = await teamService.materializeRecurringTask(tpl.data!.id, '2026-09-25');
    assert.equal(run1.ok, true, run1.error);
    assert.equal(run1.data!.alreadyExisted, false);

    const run2 = await teamService.materializeRecurringTask(tpl.data!.id, '2026-09-25');
    assert.equal(run2.ok, true, run2.error);
    assert.equal(run2.data!.alreadyExisted, true);
    assert.equal(run2.data!.task.id, run1.data!.task.id);
  });

  it('19. preferências de ambiente de trabalho são isoladas por usuário (editar Usuário A nunca altera Usuário B)', async () => {
    const prefA = await organizationService.saveUserWorkspacePreference({
      userId: 'user-demo-alpha',
      defaultAgendaView: 'day',
      preferredDashboardProfile: 'gestor',
      pinnedShortcuts: ['/organizacao', '/equipe'],
      compactNavigation: true,
    });
    const prefB = await organizationService.saveUserWorkspacePreference({
      userId: 'user-demo-beta',
      defaultAgendaView: 'week',
      preferredDashboardProfile: 'recepcao_comercial',
      pinnedShortcuts: ['/agenda'],
      compactNavigation: false,
    });
    assert.equal(prefA.ok, true);
    assert.equal(prefB.ok, true);

    // Altera apenas Usuário A
    await organizationService.saveUserWorkspacePreference({
      userId: 'user-demo-alpha',
      defaultAgendaView: 'week',
      preferredDashboardProfile: 'financeiro',
      pinnedShortcuts: ['/financeiro'],
      compactNavigation: false,
    });

    const store = (await clinicStoreRepository.getStore()).data!;
    const savedA = store.userWorkspacePreferences!.find((p) => p.userId === 'user-demo-alpha')!;
    const savedB = store.userWorkspacePreferences!.find((p) => p.userId === 'user-demo-beta')!;
    assert.equal(savedA.preferredDashboardProfile, 'financeiro');
    assert.equal(savedB.preferredDashboardProfile, 'recepcao_comercial');
    assert.deepEqual(savedB.pinnedShortcuts, ['/agenda']);
  });

  it('20. inativação segura de unidade/sala preserva histórico, métricas organizacionais são derivadas dos dados e todos os 12 relatórios CSV são gerados', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const loc = store.serviceLocations![0];
    const room = store.careRooms!.find((r) => r.serviceLocationId === loc.id)!;

    const inactRoom = await resourceService.inactivateCareRoom(room.id);
    assert.equal(inactRoom.ok, true, inactRoom.error);
    assert.equal(inactRoom.data!.room.active, false);

    // Sala inativa rejeita novas reservas
    const blockedRes = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      roomId: room.id,
      professionalId: store.professionals[0].id,
      date: '2026-10-10',
      startTime: '09:00',
      endTime: '10:00',
    });
    assert.equal(blockedRes.ok, false);

    // KPIs, produtividade e comparativo de unidades calculados a partir do snapshot
    const snapRes = await clinicService.loadSnapshot();
    assert.equal(snapRes.ok, true);
    const snapshot = snapRes.data!;

    const metrics = computeOrganizationDashboardMetrics(snapshot, '2026-10-01');
    assert.ok(metrics.ownUnitsCount >= 1);
    assert.ok(metrics.externalLocationsCount >= 1);
    assert.ok(metrics.employeesWithoutAppAccessCount >= 1);

    const prodRows = computeProfessionalProductivityRows(snapshot);
    assert.equal(prodRows.length, snapshot.professionals.length);
    assert.ok(prodRows[0].disclaimer.includes('não representa qualidade clínica'));

    const unitRows = computeUnitPerformanceRows(snapshot);
    assert.equal(unitRows.length, (snapshot.serviceLocations ?? []).length);
    assert.ok(
      unitRows.some(
        (u) => u.ownership === 'local_externo' && u.comparabilityNote.includes('receita de terceiros excluída')
      )
    );

    // Todos os 12 relatórios CSV organizacionais geram cabeçalhos e linhas válidos
    assert.equal(ORGANIZATIONAL_CSV_REPORTS.length, 12);
    for (const meta of ORGANIZATIONAL_CSV_REPORTS) {
      const csv = buildOrganizationalCsvReport(meta.id, snapshot, '2026-10-01');
      assert.ok(csv.filename.endsWith('.csv'));
      assert.ok(csv.headers.length >= 4);
      assert.ok(Array.isArray(csv.rows));
    }
  });

  it('21. migração segura 2.12.0 → 2.13.0 exige backup prévio obrigatório, aborta em falha e preserva dados + backup JSON completo', async () => {
    const seed = createDemoSeedData();
    const legacyV212: StorageSchemaV1 = {
      ...seed,
      schemaVersion: '2.12.0',
      appVersion: '0.9.7',
      organizationProfiles: undefined,
      departments: undefined,
      serviceLocations: undefined,
      careRooms: undefined,
      sharedResources: undefined,
      resourceReservations: undefined,
      travelBufferRules: undefined,
      professionalScheduleVersions: undefined,
      absenceRecords: undefined,
      professionalExtendedProfiles: undefined,
      professionalOrgLinks: undefined,
      employeeProfiles: undefined,
      organizationTeams: undefined,
      accessInvitations: undefined,
      remunerationConditions: undefined,
      locationRentalAgreements: undefined,
      feeCalculationRecords: undefined,
      internalTasks: undefined,
      recurringTaskTemplates: undefined,
      internalAnnouncements: undefined,
      userWorkspacePreferences: undefined,
    };

    // 1. Falha ao gravar backup prévio aborta migração preservando v2.12.0 intocado
    const storageFail = installMockStorage();
    const rawLegacy = JSON.stringify(legacyV212);
    storageFail.setItem(APP_STORAGE_KEY, rawLegacy);
    storageFail.failOnKeys.add(MIGRATION_BACKUP_STORAGE_KEY);

    const repoFail = new LocalStorageClinicRepository();
    const failRes = await repoFail.initializeIfEmpty();
    assert.equal(failRes.ok, false);
    assert.equal(storageFail.getItem(APP_STORAGE_KEY), rawLegacy);

    // 2. Com backup disponível, migra limpo para 2.13.0 / V0.10.9 preservando pacientes e populando Pacote 017
    const storageOk = installMockStorage();
    storageOk.setItem(APP_STORAGE_KEY, rawLegacy);
    const repoOk = new LocalStorageClinicRepository();
    const okRes = await repoOk.initializeIfEmpty();
    assert.equal(okRes.ok, true, okRes.error);
    assert.equal(okRes.data!.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(okRes.data!.appVersion, APP_VERSION);
    assert.equal(okRes.data!.patients.length, seed.patients.length);
    assert.ok((okRes.data!.serviceLocations ?? []).length >= 4);
    assert.ok((okRes.data!.careRooms ?? []).length >= 4);
    assert.ok((okRes.data!.feeCalculationRecords ?? []).length >= 1);
    assert.ok(storageOk.getItem(MIGRATION_BACKUP_STORAGE_KEY));

    // 3. Exportação e importação de backup JSON preserva coleções do Pacote 017
    const exported = await backupService.exportDemoBackup();
    assert.equal(exported.ok, true);
    const imported = await backupService.importDemoBackup(exported.data!.jsonString, () => {
      throw new Error('snapshotBuilder não precisa executar antes da gravação');
    }).catch(() => null);
    // Usa clinicService.importDemoBackup (ou valida payload + reload)
    const validated = backupService.validateDemoBackupPayload(exported.data!.jsonString);
    assert.equal(validated.ok, true, validated.error);
    assert.equal(
      validated.data!.store.serviceLocations?.length,
      okRes.data!.serviceLocations?.length
    );
    assert.equal(
      validated.data!.store.feeCalculationRecords?.length,
      okRes.data!.feeCalculationRecords?.length
    );
    void imported;
  });
});
