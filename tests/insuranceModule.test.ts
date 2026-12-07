import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { ROLE_CATALOG } from '../shared/rbacCatalog';
import { APP_VERSION } from '../shared/version';
import { createDemoSeedData } from '../src/data/seedData';
import { computeRealizedCashFlow } from '../src/domain/cashFlowRules';
import {
  DEMO_GUIDE_PRINT_DISCLAIMER,
  buildSafeInsuranceCsv,
  computeInsuranceDashboardMetrics,
  computeOperatorProfitabilityRows,
  mapGuideFlowToTissFutureType,
  parseContractualTableCsvPreview,
  resolveActiveContractualPrice,
} from '../src/domain/insurance/insuranceRules';
import { calculatePeakSimultaneousReservations } from '../src/domain/organization/resourceAndScheduleRules';
import {
  APP_STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  MIGRATION_BACKUP_STORAGE_KEY,
} from '../src/lib/storage';
import { LocalStorageClinicRepository } from '../src/repositories/localStorageRepository';
import { backupService } from '../src/services/backupService';
import { clinicService } from '../src/services/clinicService';
import {
  insuranceBillingService,
  type InsuranceReportKind,
} from '../src/services/insuranceBillingService';
import { insuranceService } from '../src/services/insuranceService';
import { resourceService } from '../src/services/resourceService';
import type { GuideFlowType, StorageSchemaV1 } from '../src/types/models';

const OFFICIAL_ANS_TISS_URL =
  'https://www.gov.br/ans/pt-br/assuntos/prestadores/padrao-para-troca-de-informacao-de-saude-suplementar-2013-tiss/';

class MockStorage implements Storage {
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
      throw new Error(`Simulated quota/write failure for key: ${key}`);
    }
    this.map.set(key, String(value));
  }
}

function installMockStorage(): MockStorage {
  const storage = new MockStorage();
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
  return storage;
}

describe('Pacote 018 (V0.11.0 – V0.11.9) — 27 Testes Obrigatórios + Cenários Matemáticos A–F', () => {
  beforeEach(async () => {
    installMockStorage();
    const res = await clinicService.loadSnapshot();
    assert.equal(res.ok, true, res.error);
  });

  // --------------------------------------------------------------------------
  // 018-A: CORREÇÕES DA AUDITORIA (HT-BUG-008, HT-BUG-009, HT-BUG-010)
  // --------------------------------------------------------------------------

  it('1. [HT-BUG-008] criação, edição e cancelamento de agendamento sincronizam reserva de sala atomicamente sem órfãs e bloqueiam sala exclusiva mesmo em encaixe', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patient1 = snap.patients.find((p) => p.status === 'active')!;
    const patient2 = snap.patients.find((p) => p.status === 'active' && p.id !== patient1.id)!;
    const prof1 = snap.professionals[0]!;
    const prof2 = snap.professionals[1] ?? prof1;
    const exclusiveRoom = (snap.careRooms ?? []).find((r) => r.active && r.exclusive)!;

    const targetDate = '2026-10-14';
    const created1 = await clinicService.createAppointment({
      patientId: patient1.id,
      professionalId: prof1.id,
      date: targetDate,
      startTime: '14:00',
      endTime: '15:00',
      type: 'consulta',
      status: 'agendado',
      notes: 'Teste reserva atômica',
      serviceLocationId: exclusiveRoom.serviceLocationId,
      roomId: exclusiveRoom.id,
      outOfScheduleConfirmation: {
        confirmed: true,
        reason: 'atendimento_extraordinario',
        justification: 'Teste 018-A',
        authorizedByUserId: prof1.id,
        authorizedByName: prof1.name,
      },
    });
    assert.equal(created1.ok, true, created1.error);

    const afterCreate = (await clinicService.loadSnapshot()).data!;
    const linkedRes1 = (afterCreate.resourceReservations ?? []).filter(
      (r) => r.appointmentId === created1.data!.id && r.status === 'reservado'
    );
    assert.equal(linkedRes1.length, 1);
    assert.equal(linkedRes1[0]!.roomId, exclusiveRoom.id);

    // Conflito de sala exclusiva deve ser bloqueado mesmo com encaixe autorizado de profissional
    const blockedConflict = await clinicService.createAppointment({
      patientId: patient2.id,
      professionalId: prof2.id,
      date: targetDate,
      startTime: '14:30',
      endTime: '15:30',
      type: 'consulta',
      status: 'agendado',
      notes: 'Tentativa conflito sala',
      serviceLocationId: exclusiveRoom.serviceLocationId,
      roomId: exclusiveRoom.id,
      overbookingConfirmation: {
        confirmed: true,
        reason: 'urgencia_emergencia',
        justification: 'Tentativa encaixe',
        acknowledgedConflictIds: [],
        authorizedByUserId: prof2.id,
        authorizedByName: prof2.name,
      },
      outOfScheduleConfirmation: {
        confirmed: true,
        reason: 'atendimento_extraordinario',
        justification: 'Teste conflito',
        authorizedByUserId: prof2.id,
        authorizedByName: prof2.name,
      },
    });
    assert.equal(blockedConflict.ok, false);
    assert.match(blockedConflict.error ?? '', /sala|conflit|exclusiv|reserv/i);

    // Edição altera horário e atualiza reserva vinculada sem deixar reserva antiga órfã
    const updated = await clinicService.updateAppointment(created1.data!.id, {
      patientId: patient1.id,
      professionalId: prof1.id,
      date: targetDate,
      startTime: '15:00',
      endTime: '16:00',
      type: 'consulta',
      status: 'confirmado',
      notes: 'Horário alterado',
      serviceLocationId: exclusiveRoom.serviceLocationId,
      roomId: exclusiveRoom.id,
      outOfScheduleConfirmation: {
        confirmed: true,
        reason: 'atendimento_extraordinario',
        justification: 'Reagendamento',
        authorizedByUserId: prof1.id,
        authorizedByName: prof1.name,
      },
    });
    assert.equal(updated.ok, true, updated.error);
    const afterUpdate = (await clinicService.loadSnapshot()).data!;
    const activeForAppt = (afterUpdate.resourceReservations ?? []).filter(
      (r) => r.appointmentId === created1.data!.id && r.status === 'reservado'
    );
    assert.equal(activeForAppt.length, 1);
    assert.equal(activeForAppt[0]!.startTime, '15:00');
    assert.equal(activeForAppt[0]!.endTime, '16:00');

    // Cancelamento libera a sala e permite novo agendamento no mesmo horário
    const cancelled = await clinicService.updateAppointment(created1.data!.id, {
      patientId: patient1.id,
      professionalId: prof1.id,
      date: targetDate,
      startTime: '15:00',
      endTime: '16:00',
      type: 'consulta',
      status: 'cancelado',
      notes: 'Cancelado pelo paciente',
      serviceLocationId: exclusiveRoom.serviceLocationId,
      roomId: exclusiveRoom.id,
    });
    assert.equal(cancelled.ok, true, cancelled.error);
    const afterCancel = (await clinicService.loadSnapshot()).data!;
    const activeAfterCancel = (afterCancel.resourceReservations ?? []).filter(
      (r) => r.appointmentId === created1.data!.id && r.status === 'reservado'
    );
    assert.equal(activeAfterCancel.length, 0);

    const created2 = await clinicService.createAppointment({
      patientId: patient2.id,
      professionalId: prof2.id,
      date: targetDate,
      startTime: '15:00',
      endTime: '16:00',
      type: 'consulta',
      status: 'agendado',
      notes: 'Sala liberada após cancelamento',
      serviceLocationId: exclusiveRoom.serviceLocationId,
      roomId: exclusiveRoom.id,
      outOfScheduleConfirmation: {
        confirmed: true,
        reason: 'atendimento_extraordinario',
        justification: 'Sala livre',
        authorizedByUserId: prof2.id,
        authorizedByName: prof2.name,
      },
    });
    assert.equal(created2.ok, true, created2.error);
  });

  it('2. [HT-BUG-008] reagendamento via drag-and-drop move a reserva de sala vinculada sem duplicar ou deixar órfãs', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patient = snap.patients.find((p) => p.status === 'active')!;
    const prof = snap.professionals[0]!;
    const room = (snap.careRooms ?? []).find((r) => r.active && r.exclusive)!;

    const created = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: prof.id,
      date: '2026-10-16',
      startTime: '09:00',
      endTime: '09:45',
      type: 'consulta',
      status: 'agendado',
      notes: 'Drag-and-drop room sync',
      serviceLocationId: room.serviceLocationId,
      roomId: room.id,
      outOfScheduleConfirmation: {
        confirmed: true,
        reason: 'atendimento_extraordinario',
        justification: 'Teste DnD',
        authorizedByUserId: prof.id,
        authorizedByName: prof.name,
      },
    });
    assert.equal(created.ok, true, created.error);

    const moved = await clinicService.rescheduleAppointmentViaDragDrop({
      appointmentId: created.data!.id,
      newDate: '2026-10-16',
      newStartTime: '11:00',
      newEndTime: '11:45',
      newProfessionalId: prof.id,
      changedByUserId: prof.id,
      changedByName: prof.name,
      outOfScheduleConfirmation: {
        confirmed: true,
        reason: 'atendimento_extraordinario',
        justification: 'Movido via DnD',
        authorizedByUserId: prof.id,
        authorizedByName: prof.name,
      },
    });
    assert.equal(moved.ok, true, moved.error);

    const after = (await clinicService.loadSnapshot()).data!;
    const activeRes = (after.resourceReservations ?? []).filter(
      (r) => r.appointmentId === created.data!.id && r.status === 'reservado'
    );
    assert.equal(activeRes.length, 1);
    assert.equal(activeRes[0]!.startTime, '11:00');
    assert.equal(activeRes[0]!.endTime, '11:45');
  });

  it('3. [HT-BUG-009 / Cenário E] capacidade máxima simultânea por sweep-line diferencia intervalos adjacentes e bloqueia pico acima da capacidade', async () => {
    // Intervalos adjacentes [08:00,09:00) e [09:00,10:00) -> pico simultâneo = 1
    const adjacent = calculatePeakSimultaneousReservations(
      { startTime: '09:00', endTime: '10:00' },
      [{ startTime: '08:00', endTime: '09:00' }]
    );
    assert.equal(adjacent.peakWithCandidate, 1);

    // 3 intervalos sobrepostos simultaneamente em 09:00-09:30 -> pico = 3
    const peak3 = calculatePeakSimultaneousReservations(
      { startTime: '09:00', endTime: '11:00' },
      [
        { startTime: '08:00', endTime: '10:00' },
        { startTime: '08:30', endTime: '09:30' },
      ]
    );
    assert.equal(peak3.peakWithCandidate, 3);

    // 2 reservas disjuntas (08:00-09:00 e 10:00-11:00) + nova cobrindo 08:30-10:30 -> pico = 2 (permitido para capacidade 2!)
    const nonSimultaneous = calculatePeakSimultaneousReservations(
      { startTime: '08:30', endTime: '10:30' },
      [
        { startTime: '08:00', endTime: '09:00' },
        { startTime: '10:00', endTime: '11:00' },
      ]
    );
    assert.equal(nonSimultaneous.peakWithCandidate, 2);

    // Validação ponta a ponta no resourceService com recurso compartilhado de capacidade 2
    const snap = (await clinicService.loadSnapshot()).data!;
    const loc = (snap.serviceLocations ?? [])[0]!;
    const prof = snap.professionals[0]!;
    const createdRes = await resourceService.createSharedResource({
      serviceLocationId: loc.id,
      name: 'Equipamento Compartilhado Capacidade 2',
      category: 'equipamento_compartilhado',
      exclusive: false,
      maxConcurrentReservations: 2,
    });
    assert.equal(createdRes.ok, true, createdRes.error);
    const resId = createdRes.data!.id;

    const r1 = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      resourceId: resId,
      professionalId: prof.id,
      date: '2026-10-20',
      startTime: '08:00',
      endTime: '09:00',
    });
    const r2 = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      resourceId: resId,
      professionalId: prof.id,
      date: '2026-10-20',
      startTime: '10:00',
      endTime: '11:00',
    });
    assert.equal(r1.ok, true, r1.error);
    assert.equal(r2.ok, true, r2.error);

    // 08:30-10:30 sobrepõe ambos, mas o pico simultâneo é 2 (permitido!)
    const r3 = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      resourceId: resId,
      professionalId: prof.id,
      date: '2026-10-20',
      startTime: '08:30',
      endTime: '10:30',
    });
    assert.equal(r3.ok, true, r3.error);

    // 08:40-08:55 eleva o pico para 3 -> deve bloquear!
    const r4 = await resourceService.createResourceReservation({
      serviceLocationId: loc.id,
      resourceId: resId,
      professionalId: prof.id,
      date: '2026-10-20',
      startTime: '08:40',
      endTime: '08:55',
    });
    assert.equal(r4.ok, false);
  });

  it('4. [HT-BUG-010] reativação de reserva cancelada revalida conflito de sala/recurso antes de voltar a reservado', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const room = (snap.careRooms ?? []).find((r) => r.active && r.exclusive)!;
    const prof = snap.professionals[0]!;

    const first = await resourceService.createResourceReservation({
      serviceLocationId: room.serviceLocationId,
      roomId: room.id,
      professionalId: prof.id,
      date: '2026-10-21',
      startTime: '09:00',
      endTime: '10:00',
    });
    assert.equal(first.ok, true, first.error);

    const cancelFirst = await resourceService.updateResourceReservationStatus(
      first.data!.id,
      'cancelado'
    );
    assert.equal(cancelFirst.ok, true);

    const second = await resourceService.createResourceReservation({
      serviceLocationId: room.serviceLocationId,
      roomId: room.id,
      professionalId: prof.id,
      date: '2026-10-21',
      startTime: '09:00',
      endTime: '10:00',
    });
    assert.equal(second.ok, true, second.error);

    // Tentar reativar a primeira reserva deve falhar por conflito!
    const reactivateBlocked = await resourceService.updateResourceReservationStatus(
      first.data!.id,
      'reservado'
    );
    assert.equal(reactivateBlocked.ok, false);
    assert.match(reactivateBlocked.error ?? '', /conflit|exclusiv|reserv|ocup/i);
  });

  // --------------------------------------------------------------------------
  // 018-B: OPERADORAS, PLANOS E CONTRATOS DE PRESTADOR
  // --------------------------------------------------------------------------

  it('5. cadastro de operadora fictícia (ANS nunca marcada como oficialmente verificada) e múltiplos planos por operadora', async () => {
    const opRes = await insuranceService.createOperator({
      tradeName: 'SulFictícia Saúde',
      legalName: 'SulFictícia Assistência Médica Demo S.A.',
      ansRegistrationNumber: '998877',
      category: 'mista',
      paymentTermDays: 35,
      submissionDeadlineDays: 25,
    });
    assert.equal(opRes.ok, true, opRes.error);
    assert.equal(opRes.data!.ansRegistrationVerified, false);

    const plan1 = await insuranceService.createPlan({
      operatorId: opRes.data!.id,
      name: 'Plano Executivo Demo',
      category: 'medica',
      requiresAuthorization: true,
      hasCopayment: true,
      defaultCopaymentPercentBp: 2000,
      effectiveFrom: '2026-01-01',
    });
    const plan2 = await insuranceService.createPlan({
      operatorId: opRes.data!.id,
      name: 'Plano Odontológico Plus Demo',
      category: 'odontologica',
      requiresAuthorization: true,
      hasCopayment: false,
      effectiveFrom: '2026-01-01',
    });
    assert.equal(plan1.ok, true, plan1.error);
    assert.equal(plan2.ok, true, plan2.error);
    assert.notEqual(plan1.data!.id, plan2.data!.id);
  });

  it('6. inativação/suspensão de operadora preserva histórico sem exclusão destrutiva', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const op = snap.insuranceOperators![0]!;
    const upd = await insuranceService.updateOperatorStatus(op.id, 'suspensa');
    assert.equal(upd.ok, true, upd.error);
    assert.equal(upd.data!.status, 'suspensa');

    const after = (await clinicService.loadSnapshot()).data!;
    assert.ok(after.insuranceOperators!.some((o) => o.id === op.id && o.status === 'suspensa'));
  });

  it('7. contrato de credenciamento (profissional autônomo/clínica/organização/unidade) mantém histórico versionado', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const op = snap.insuranceOperators![0]!;
    const prof = snap.professionals[0]!;

    const cRes = await insuranceService.createProviderContract({
      operatorId: op.id,
      holderKind: 'profissional_autonomo',
      professionalId: prof.id,
      providerCodeAtOperator: 'PREST-AUT-001',
      commercialRules: 'Tabela Demo 2026 — repasse em 30 dias.',
      effectiveFrom: '2026-01-01',
      changedByName: 'Admin Demo',
    });
    assert.equal(cRes.ok, true, cRes.error);
    assert.equal(cRes.data!.versionNumber, 1);
    assert.equal(cRes.data!.history.length, 1);

    const updRes = await insuranceService.updateProviderContractVersion({
      contractId: cRes.data!.id,
      commercialRules: 'Tabela Demo 2026 Rev.2 — reajuste 5% e repasse em 28 dias.',
      effectiveFrom: '2026-07-01',
      summary: 'Aditivo contratual semestral',
      changedByName: 'Gestor Demo',
    });
    assert.equal(updRes.ok, true, updRes.error);
    assert.equal(updRes.data!.versionNumber, 2);
    assert.equal(updRes.data!.history.length, 2);
  });

  // --------------------------------------------------------------------------
  // 018-C: TISS/TUSS, MAPEAMENTOS, TABELAS CONTRATUAIS E IMPORTAÇÃO CSV
  // --------------------------------------------------------------------------

  it('8. terminologias distinguem exemplo sintético vs oficial verificado e mapeamento preserva versões históricas', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    assert.equal(snap.insuranceSettings?.tissReferenceUrl, OFFICIAL_ANS_TISS_URL);
    assert.equal(snap.insuranceSettings?.tissComponentVersions.length, 5);
    assert.equal(snap.insuranceSettings?.tissOfficialComplianceClaimed, false);
    assert.equal(snap.insuranceSettings?.xmlOfficialTransmissionEnabled, false);

    const t1 = await insuranceService.createTerminologyEntry({
      code: '90010101',
      description: 'Consulta Sintética Demo v1',
      sourceTable: 'TUSS_22_PROCEDIMENTOS',
      tableVersion: '2026.01-DEMO',
      effectiveFrom: '2026-01-01',
      sourceReference: 'Tabela sintética demonstrativa',
      verificationStatus: 'exemplo_sintetico_nao_oficial',
    });
    const t2 = await insuranceService.createTerminologyEntry({
      code: '90010102',
      description: 'Consulta Revisada Demo v2',
      sourceTable: 'TUSS_22_PROCEDIMENTOS',
      tableVersion: '2026.06-DEMO',
      effectiveFrom: '2026-06-01',
      sourceReference: 'Conferência manual demo',
      verificationStatus: 'oficial_verificado',
    });
    assert.equal(t1.ok, true, t1.error);
    assert.equal(t2.ok, true, t2.error);

    const proc = snap.procedures[0]!;
    const m1 = await insuranceService.mapProcedureToTerminology({
      procedureId: proc.id,
      terminologyEntryId: t1.data!.id,
      effectiveFrom: '2026-01-01',
    });
    const m2 = await insuranceService.mapProcedureToTerminology({
      procedureId: proc.id,
      terminologyEntryId: t2.data!.id,
      effectiveFrom: '2026-06-01',
    });
    assert.equal(m1.ok, true);
    assert.equal(m2.ok, true);

    const refreshed = (await clinicService.loadSnapshot()).data!;
    const historyForProc = (refreshed.procedureTerminologyMappings ?? []).filter(
      (m) => m.procedureId === proc.id
    );
    assert.ok(historyForProc.length >= 2);
    assert.equal(historyForProc.filter((m) => m.active).length, 1);
  });

  it('9. importação CSV de tabela contratual exige prévia e confirmação explícita antes de persistir', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const op = snap.insuranceOperators![0]!;
    const proc = snap.procedures[0]!;
    // Colunas suportadas pelo parser: procedimento;valor_unitario;coparticipacao;exige_autorizacao;vigencia_inicio
    const csvText = [
      'procedimento;valor_unitario;coparticipacao;exige_autorizacao;vigencia_inicio',
      `${proc.name};350,00;70,00;sim;2026-05-01`,
    ].join('\n');

    const preview = parseContractualTableCsvPreview(csvText, snap.procedures, '2026-05-01');
    assert.equal(preview.validCount, 1);
    assert.equal(preview.rows[0]!.unitValueCents, 35_000);
    assert.equal(preview.rows[0]!.operatorShareCents, 28_000);
    assert.equal(preview.rows[0]!.patientCopaymentCents, 7_000);

    const unconfirmed = await insuranceService.importContractualPricesCsv({
      operatorId: op.id,
      csvText,
      confirmed: false,
    });
    assert.equal(unconfirmed.ok, false);

    const confirmed = await insuranceService.importContractualPricesCsv({
      operatorId: op.id,
      csvText,
      confirmed: true,
    });
    assert.equal(confirmed.ok, true, confirmed.error);
    assert.equal(confirmed.data!.importedCount, 1);
  });

  // --------------------------------------------------------------------------
  // 018-D: MÚLTIPLOS CONVÊNIOS POR PACIENTE, PEDIATRIA, ELEGIBILIDADE E AGENDA
  // --------------------------------------------------------------------------

  it('10. múltiplos convênios vinculados ao mesmo paciente sem duplicar cadastro e suporte pediátrico com responsável legal', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const pediatricPatient = snap.patients.find((p) => Boolean(p.guardianName)) ?? snap.patients[0]!;
    const op1 = snap.insuranceOperators![0]!;
    const op2 = snap.insuranceOperators![1] ?? op1;
    const plan1 = snap.insurancePlans!.find((p) => p.operatorId === op1.id)!;
    const plan2 = snap.insurancePlans!.find((p) => p.operatorId === op2.id)!;

    const link1 = await insuranceService.addPatientInsurance({
      patientId: pediatricPatient.id,
      operatorId: op1.id,
      planId: plan1.id,
      beneficiaryNumber: 'BEN-PED-001',
      cardNumber: 'CART-PED-001',
      holderName: pediatricPatient.guardianName ?? 'Responsável Legal Demo',
      holderRelationship: 'dependente',
      effectiveFrom: '2026-01-01',
      isPrimary: true,
    });
    const link2 = await insuranceService.addPatientInsurance({
      patientId: pediatricPatient.id,
      operatorId: op2.id,
      planId: plan2.id,
      beneficiaryNumber: 'BEN-PED-002',
      cardNumber: 'CART-PED-002',
      holderName: pediatricPatient.guardianName ?? 'Responsável Legal Demo',
      holderRelationship: 'dependente',
      effectiveFrom: '2026-01-01',
      isPrimary: false,
    });
    assert.equal(link1.ok, true, link1.error);
    assert.equal(link2.ok, true, link2.error);

    const after = (await clinicService.loadSnapshot()).data!;
    const linksForPatient = (after.patientInsurances ?? []).filter(
      (pi) => pi.patientId === pediatricPatient.id
    );
    assert.ok(linksForPatient.length >= 2);
    assert.equal(after.patients.filter((p) => p.id === pediatricPatient.id).length, 1);
  });

  it('11. elegibilidade manual detecta expiração por data e nunca bloqueia agendamento ou prontuário clínico', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;

    const vRes = await insuranceService.recordEligibilityVerification({
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      verifiedAt: '2026-01-10',
      source: 'portal_operadora',
      responsibleName: 'Recepção Demo',
      protocolNumber: 'ELIG-EXP-01',
      result: 'elegivel_conforme_resposta',
      validUntil: '2026-02-01',
    });
    assert.equal(vRes.ok, true, vRes.error);

    const evalExpired = insuranceService.evaluateLatestEligibility(
      [vRes.data!],
      patIns.id,
      '2026-03-01'
    );
    assert.equal(evalExpired.evaluation.status, 'expirada');
    assert.equal(evalExpired.evaluation.expired, true);

    const prof = snap.professionals[0]!;
    const appt = await clinicService.createAppointment({
      patientId: patIns.patientId,
      professionalId: prof.id,
      date: '2026-10-25',
      startTime: '10:00',
      endTime: '10:45',
      type: 'consulta',
      status: 'agendado',
      notes: 'Atendimento convênio mesmo com pendência administrativa',
      billingType: 'convenio',
      patientInsuranceId: patIns.id,
      outOfScheduleConfirmation: {
        confirmed: true,
        reason: 'atendimento_extraordinario',
        justification: 'Atendimento clínico soberano',
        authorizedByUserId: prof.id,
        authorizedByName: prof.name,
      },
    });
    assert.equal(appt.ok, true, appt.error);
    assert.equal(appt.data!.billingType, 'convenio');

    const note = await clinicService.saveClinicalNote({
      finalize: false,
      input: {
        patientId: patIns.patientId,
        professionalId: prof.id,
        dateTime: '2026-10-25T10:15:00.000Z',
        reason: 'Consulta de rotina',
        evolutionDescription:
          'Atendimento clínico registrado livremente independentemente da elegibilidade.',
        conduct: 'Conduta padrão.',
        guidance: 'Retorno em 30 dias.',
        complementaryNotes: '',
      },
    });
    assert.equal(note.ok, true, note.error);
  });

  // --------------------------------------------------------------------------
  // 018-E: AUTORIZAÇÕES PARCIAIS, SALDO E BLOQUEIO ANTI-DUPLICIDADE
  // --------------------------------------------------------------------------

  it('12. autorização suporta resposta parcial por item, controla saldo e bloqueia uso duplicado, excedente ou vencido', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc1 = snap.procedures[0]!;
    const proc2 = snap.procedures[1] ?? proc1;

    const reqRes = await insuranceService.createAuthorizationRequest({
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      professionalId: prof.id,
      requestProtocol: 'REQ-PARCIAL-01',
      items: [
        { procedureId: proc1.id, requestedQuantity: 2 },
        { procedureId: proc2.id, requestedQuantity: 1 },
      ],
    });
    assert.equal(reqRes.ok, true, reqRes.error);

    const item1 = reqRes.data!.items[0]!;
    const item2 = reqRes.data!.items[1]!;

    const respRes = await insuranceService.recordAuthorizationResponse({
      authorizationId: reqRes.data!.id,
      authorizationPassword: 'SENHA-PARC-99',
      validUntil: '2026-12-31',
      itemDecisions: [
        { itemId: item1.id, authorizedQuantity: 1, status: 'parcialmente_autorizado' },
        {
          itemId: item2.id,
          authorizedQuantity: 0,
          status: 'negado',
          denialReason: 'Sem cobertura no plano demo',
        },
      ],
    });
    assert.equal(respRes.ok, true, respRes.error);
    assert.equal(respRes.data!.status, 'parcialmente_autorizada');

    // Consumo 1/1 permitido
    const use1 = await insuranceService.consumeAuthorizationItem({
      authorizationId: reqRes.data!.id,
      authorizationItemId: item1.id,
      quantityToUse: 1,
      usageKey: 'USO-UNICO-001',
      referenceDate: '2026-06-15',
    });
    assert.equal(use1.ok, true, use1.error);

    // Reutilização com mesma usageKey bloqueada
    const dupKey = await insuranceService.consumeAuthorizationItem({
      authorizationId: reqRes.data!.id,
      authorizationItemId: item1.id,
      quantityToUse: 1,
      usageKey: 'USO-UNICO-001',
      referenceDate: '2026-06-15',
    });
    assert.equal(dupKey.ok, false);

    // Consumo excedendo saldo disponível bloqueado
    const exceed = await insuranceService.consumeAuthorizationItem({
      authorizationId: reqRes.data!.id,
      authorizationItemId: item1.id,
      quantityToUse: 1,
      usageKey: 'USO-EXCEDENTE-002',
      referenceDate: '2026-06-15',
    });
    assert.equal(exceed.ok, false);

    // Consumo com autorização vencida bloqueado
    const expiredReq = await insuranceService.createAuthorizationRequest({
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      professionalId: prof.id,
      items: [{ procedureId: proc1.id, requestedQuantity: 1 }],
    });
    await insuranceService.recordAuthorizationResponse({
      authorizationId: expiredReq.data!.id,
      authorizationPassword: 'SENHA-VENCIDA',
      validUntil: '2026-01-15',
      itemDecisions: [
        { itemId: expiredReq.data!.items[0]!.id, authorizedQuantity: 1, status: 'autorizado' },
      ],
    });
    const expiredUse = await insuranceService.consumeAuthorizationItem({
      authorizationId: expiredReq.data!.id,
      authorizationItemId: expiredReq.data!.items[0]!.id,
      quantityToUse: 1,
      usageKey: 'USO-VENCIDO',
      referenceDate: '2026-06-15',
    });
    assert.equal(expiredUse.ok, false);
  });

  // --------------------------------------------------------------------------
  // 018-F: GUIAS MÉDICAS E ODONTOLÓGICAS, SNAPSHOT CONGELADO (CENÁRIO F) E IMPRESSÃO
  // --------------------------------------------------------------------------

  it('13. [Cenário F] guia odontológica registra dente FDI/faces, imprime aviso obrigatório e preserva valores congelados após reajuste futuro', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const pV1 = await insuranceService.createContractualPriceEntry({
      operatorId: patIns.operatorId,
      planId: patIns.planId,
      procedureId: proc.id,
      unitValueCents: 20_000,
      operatorShareCents: 20_000,
      patientCopaymentCents: 0,
      requiresAuthorization: false,
      effectiveFrom: '2026-06-01',
    });
    assert.equal(pV1.ok, true, pV1.error);

    const gRes = await insuranceBillingService.createGuide({
      flowType: 'tratamento_odontologico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-06-10',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-06-10',
          servicePerformed: true,
          quantity: 1,
          toothFdi: '16',
          dentalRegion: 'Quadrante superior direito',
          dentalFaces: ['O', 'M'],
          billableItemKey: 'SCENARIO-F-FDI-16',
        },
      ],
    });
    assert.equal(gRes.ok, true, gRes.error);
    assert.equal(gRes.data!.totalGuideCents, 20_000);
    assert.equal(gRes.data!.items[0]!.toothFdi, '16');

    const pV2 = await insuranceService.createContractualPriceEntry({
      operatorId: patIns.operatorId,
      planId: patIns.planId,
      procedureId: proc.id,
      unitValueCents: 28_000,
      operatorShareCents: 28_000,
      patientCopaymentCents: 0,
      requiresAuthorization: false,
      effectiveFrom: '2026-07-01',
    });
    assert.equal(pV2.ok, true, pV2.error);

    const afterSnap = (await clinicService.loadSnapshot()).data!;
    const resolvedJuly = resolveActiveContractualPrice({
      entries: afterSnap.contractualPriceEntries ?? [],
      organizationId: afterSnap.selectedOrganizationId,
      operatorId: patIns.operatorId,
      planId: patIns.planId,
      procedureId: proc.id,
      executionDate: '2026-07-15',
    });
    assert.equal(resolvedJuly?.unitValueCents, 28_000);

    const historicalGuide = (afterSnap.insuranceGuides ?? []).find((g) => g.id === gRes.data!.id)!;
    assert.equal(historicalGuide.totalGuideCents, 20_000);
    assert.equal(historicalGuide.items[0]!.unitContractualValueCents, 20_000);

    const summary = insuranceBillingService.buildPrintableGuideSummary({
      guide: historicalGuide,
      operatorName: 'Operadora Demo',
      planName: 'Plano Demo',
      patientName: 'Paciente Demo',
      professionalName: prof.name,
    });
    assert.ok(summary.includes(DEMO_GUIDE_PRINT_DISCLAIMER));
    assert.ok(summary.includes('Dente FDI: 16'));
  });

  it('14. todos os 7 fluxos internos de guia possuem mapeamento TISS futuro explícito', () => {
    const flows: GuideFlowType[] = [
      'consulta_medica',
      'procedimento_ambulatorial',
      'tratamento_odontologico',
      'exame',
      'procedimento_cirurgico',
      'honorario_profissional',
      'materiais_medicamentos',
    ];
    for (const f of flows) {
      const mapped = mapGuideFlowToTissFutureType(f);
      assert.ok(mapped.startsWith('TISS_'));
    }
  });

  it('15. bloqueia duplicidade de item faturável entre guias ativas e impede inclusão em lote de guia não realizada', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const g1 = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-01',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-01',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 18_000,
          billableItemKey: 'UNIQUE-ITEM-KEY-01',
        },
      ],
    });
    assert.equal(g1.ok, true, g1.error);

    const gDup = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-01',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-01',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 18_000,
          billableItemKey: 'UNIQUE-ITEM-KEY-01',
        },
      ],
    });
    assert.equal(gDup.ok, false);

    const gUnperformed = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-12',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-12',
          servicePerformed: false,
          quantity: 1,
          manualUnitValueCents: 18_000,
          billableItemKey: 'UNPERFORMED-ITEM-01',
        },
      ],
    });
    assert.equal(gUnperformed.ok, true, gUnperformed.error);
    assert.equal(gUnperformed.data!.status, 'rascunho');

    const promoteBlocked = await insuranceBillingService.transitionGuideStatus({
      guideId: gUnperformed.data!.id,
      nextStatus: 'pronta_para_faturamento',
      changedByName: 'Faturamento Demo',
    });
    assert.equal(promoteBlocked.ok, false);

    const batchBlocked = await insuranceBillingService.createBillingBatch({
      operatorId: patIns.operatorId,
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
      guideIds: [gUnperformed.data!.id],
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(batchBlocked.ok, false);
  });

  // --------------------------------------------------------------------------
  // 018-G: LOTES ANTI-DUPLICIDADE, ENVIO/RETORNO MANUAL E PREPARAÇÃO XML
  // --------------------------------------------------------------------------

  it('16. lote bloqueia inclusão duplicada de guia, registra envio/retorno manual e gera prévia XML sem habilitar transmissão oficial', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const gRes = await insuranceBillingService.createGuide({
      flowType: 'procedimento_ambulatorial',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-05',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-05',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 40_000,
          explicitOperatorShareCents: 40_000,
          explicitPatientCopaymentCents: 0,
          billableItemKey: 'BATCH-TEST-GUIDE-01',
        },
      ],
    });
    assert.equal(gRes.ok, true, gRes.error);

    if (gRes.data!.status !== 'pronta_para_faturamento') {
      const tr = await insuranceBillingService.transitionGuideStatus({
        guideId: gRes.data!.id,
        nextStatus: 'pronta_para_faturamento',
        changedByName: 'Faturamento Demo',
      });
      assert.equal(tr.ok, true, tr.error);
    }

    const batch1 = await insuranceBillingService.createBillingBatch({
      operatorId: patIns.operatorId,
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
      guideIds: [gRes.data!.id],
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(batch1.ok, true, batch1.error);

    const batchDup = await insuranceBillingService.createBillingBatch({
      operatorId: patIns.operatorId,
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
      guideIds: [gRes.data!.id],
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(batchDup.ok, false);

    const subRes = await insuranceBillingService.registerBatchManualSubmission({
      batchId: batch1.data!.id,
      submissionDate: '2026-08-10',
      submissionProtocol: 'PROT-LOTE-2026-08',
      submissionChannel: 'Portal da operadora (manual)',
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(subRes.ok, true, subRes.error);
    assert.equal(subRes.data!.status, 'envio_informado');

    const retRes = await insuranceBillingService.registerBatchManualReturn({
      batchId: batch1.data!.id,
      responseDate: '2026-08-20',
      totalApprovedCents: 40_000,
      totalGlosaCents: 0,
      status: 'retorno_completo',
      operatorResponseSummary: 'Lote integralmente aprovado.',
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(retRes.ok, true, retRes.error);

    const afterSnap = (await clinicService.loadSnapshot()).data!;
    const xmlPreview = insuranceBillingService.buildBatchXmlPreparationPreview(
      afterSnap,
      batch1.data!.id
    );
    assert.ok(xmlPreview);
    assert.equal(xmlPreview.officialTransmissionEnabled, false);
    assert.equal(xmlPreview.officialXsdAvailable, false);
    assert.ok(xmlPreview.xmlPreview.includes(OFFICIAL_ANS_TISS_URL));
  });

  it('17. lote rejeita mistura de operadoras distintas e geração de título consolidado por lote bloqueia título duplicado em guia filha', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns1 = snap.patientInsurances![0]!;
    const otherOp = snap.insuranceOperators!.find((o) => o.id !== patIns1.operatorId)!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const g1 = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns1.patientId,
      patientInsuranceId: patIns1.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-08',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-08',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 30_000,
          explicitOperatorShareCents: 30_000,
          explicitPatientCopaymentCents: 0,
          billableItemKey: 'BATCH-OP-GUARD-01',
        },
      ],
    });
    assert.equal(g1.ok, true, g1.error);
    if (g1.data!.status !== 'pronta_para_faturamento') {
      await insuranceBillingService.transitionGuideStatus({
        guideId: g1.data!.id,
        nextStatus: 'pronta_para_faturamento',
        changedByName: 'Faturamento Demo',
      });
    }

    // Lote para outra operadora com guia da operadora 1 deve falhar
    const wrongOpBatch = await insuranceBillingService.createBillingBatch({
      operatorId: otherOp.id,
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
      guideIds: [g1.data!.id],
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(wrongOpBatch.ok, false);

    // Lote na operadora correta + título consolidado do lote
    const okBatch = await insuranceBillingService.createBillingBatch({
      operatorId: patIns1.operatorId,
      periodStart: '2026-08-01',
      periodEnd: '2026-08-31',
      guideIds: [g1.data!.id],
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(okBatch.ok, true, okBatch.error);

    const batchTitle = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'lote',
      targetId: okBatch.data!.id,
      confirmed: true,
    });
    assert.equal(batchTitle.ok, true, batchTitle.error);
    assert.equal(batchTitle.data!.origin, 'convenio_lote');

    // Tentar gerar título individual para guia já contemplada no lote consolidado deve ser bloqueado!
    const dupGuideTitle = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: g1.data!.id,
      confirmed: true,
    });
    assert.equal(dupGuideTitle.ok, false);
  });

  // --------------------------------------------------------------------------
  // 018-I / CENÁRIO A: DIVISÃO OPERADORA × COPARTICIPAÇÃO E CONTAS A RECEBER
  // --------------------------------------------------------------------------

  it('18. [Cenário A] guia de R$ 500,00 (R$ 400,00 operadora + R$ 100,00 coparticipação) gera títulos separados sem duplicar receita', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const gRes = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-15',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-15',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 50_000,
          explicitOperatorShareCents: 40_000,
          explicitPatientCopaymentCents: 10_000,
          billableItemKey: 'SCENARIO-A-SPLIT',
        },
      ],
    });
    assert.equal(gRes.ok, true, gRes.error);
    assert.equal(gRes.data!.totalGuideCents, 50_000);
    assert.equal(gRes.data!.totalOperatorShareCents, 40_000);
    assert.equal(gRes.data!.totalPatientCopaymentCents, 10_000);

    const unconfOp = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: gRes.data!.id,
      confirmed: false,
    });
    assert.equal(unconfOp.ok, false);

    const opRec = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: gRes.data!.id,
      confirmed: true,
    });
    assert.equal(opRec.ok, true, opRec.error);
    assert.equal(opRec.data!.origin, 'convenio_guia');
    assert.equal(opRec.data!.netAmountCents, 40_000);

    const dupOpRec = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: gRes.data!.id,
      confirmed: true,
    });
    assert.equal(dupOpRec.ok, false);

    const copayNoBasis = await insuranceBillingService.generatePatientCopaymentReceivable({
      guideId: gRes.data!.id,
      contractualBasis: '',
      confirmed: true,
    });
    assert.equal(copayNoBasis.ok, false);

    const copayRec = await insuranceBillingService.generatePatientCopaymentReceivable({
      guideId: gRes.data!.id,
      contractualBasis: 'Cláusula 4.2 — coparticipação fixa de R$ 100,00 do plano demo.',
      confirmed: true,
    });
    assert.equal(copayRec.ok, true, copayRec.error);
    assert.equal(copayRec.data!.origin, 'convenio_coparticipacao');
    assert.equal(copayRec.data!.netAmountCents, 10_000);
    assert.equal(opRec.data!.netAmountCents + copayRec.data!.netAmountCents, 50_000);
  });

  // --------------------------------------------------------------------------
  // 018-H / CENÁRIO B: GLOSA PARCIAL + RECURSO PARCIAL (NUNCA TRANSFERE AO PACIENTE)
  // --------------------------------------------------------------------------

  it('19. [Cenário B] glosa parcial de R$ 300,00 sobre R$ 1.000,00 e recurso recuperando R$ 200,00 resultam em R$ 100,00 de perda definitiva, taxa glosa 30% e recuperação 66,67%', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const gRes = await insuranceBillingService.createGuide({
      flowType: 'honorario_profissional',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-18',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-18',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 100_000,
          explicitOperatorShareCents: 100_000,
          explicitPatientCopaymentCents: 0,
          billableItemKey: 'SCENARIO-B-GLOSA',
        },
      ],
    });
    assert.equal(gRes.ok, true, gRes.error);

    const glosaRes = await insuranceBillingService.recordGlosa({
      guideId: gRes.data!.id,
      guideItemId: gRes.data!.items[0]!.id,
      approvedValueCents: 70_000,
      reasonDescription: 'Divergência administrativa na documentação de apoio (demo).',
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(glosaRes.ok, true, glosaRes.error);
    assert.equal(glosaRes.data!.glosaValueCents, 30_000);
    assert.equal(glosaRes.data!.transferredToPatient, false);
    assert.equal(glosaRes.data!.glosaCodeVerified, false);

    // Tentativa de repassar glosa ao paciente bloqueada (coparticipação = 0)
    const blockTransfer = await insuranceBillingService.generatePatientCopaymentReceivable({
      guideId: gRes.data!.id,
      contractualBasis: 'Tentativa indevida de repasse de glosa',
      confirmed: true,
    });
    assert.equal(blockTransfer.ok, false);

    const appealRes = await insuranceBillingService.createGlosaAppeal({
      glosaId: glosaRes.data!.id,
      contestedValueCents: 30_000,
      documentationSummary: 'Laudo técnico e comprovante de execução anexados.',
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(appealRes.ok, true, appealRes.error);

    const decided = await insuranceBillingService.updateGlosaAppealOutcome({
      appealId: appealRes.data!.id,
      status: 'aceito_parcialmente',
      recoveredValueCents: 20_000,
      protocolNumber: 'REC-SCENARIO-B',
      operatorDecisionNotes: 'Deferimento parcial de R$ 200,00.',
      responsibleName: 'Faturamento Demo',
    });
    assert.equal(decided.ok, true, decided.error);
    assert.equal(decided.data!.glosa.recoveredValueCents, 20_000);
    assert.equal(decided.data!.glosa.definitiveGlosaCents, 10_000);
    assert.equal(decided.data!.glosa.presentedValueCents, 100_000);

    const isolatedMetrics = computeInsuranceDashboardMetrics({
      todayIso: '2026-08-25',
      operators: snap.insuranceOperators ?? [],
      patientInsurances: snap.patientInsurances ?? [],
      authorizations: [],
      guides: [{ ...gRes.data!, status: 'parcialmente_glosada' }],
      batches: [],
      glosas: [decided.data!.glosa],
      appeals: [decided.data!.appeal],
      reconciliations: [],
    });
    assert.equal(isolatedMetrics.glosaRateByValue.available, true);
    assert.equal(isolatedMetrics.glosaRateByValue.ratePercent, 30);
    assert.equal(isolatedMetrics.recoveryRate.available, true);
    assert.equal(isolatedMetrics.recoveryRate.ratePercent, 66.67);
  });

  // --------------------------------------------------------------------------
  // 018-I / CENÁRIO C + CONCILIAÇÃO COMPLETA
  // --------------------------------------------------------------------------

  it('20. [Cenário C] conciliação de R$ 700,00 aprovado com R$ 665,00 depositado + R$ 35,00 retenção documentada quita saldo sem contar retenção como glosa', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const gRes = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-08-19',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-08-19',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 70_000,
          explicitOperatorShareCents: 70_000,
          explicitPatientCopaymentCents: 0,
          billableItemKey: 'SCENARIO-C-RETENTION',
        },
      ],
    });
    assert.equal(gRes.ok, true, gRes.error);

    const recTitle = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: gRes.data!.id,
      confirmed: true,
    });
    assert.equal(recTitle.ok, true, recTitle.error);

    const missingJust = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: gRes.data!.id,
      receivableTitleId: recTitle.data!.id,
      financialAccountId: snap.financialAccounts[0]!.id,
      expectedValueCents: 70_000,
      approvedValueCents: 70_000,
      depositedValueCents: 66_500,
      retentionCents: 3_500,
      divergenceType: 'retencao_tributaria',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(missingJust.ok, false);

    const reconciled = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: gRes.data!.id,
      receivableTitleId: recTitle.data!.id,
      financialAccountId: snap.financialAccounts[0]!.id,
      expectedValueCents: 70_000,
      approvedValueCents: 70_000,
      depositedValueCents: 66_500,
      retentionCents: 3_500,
      glosaCents: 0,
      divergenceType: 'retencao_tributaria',
      retentionJustification: 'Retenção IRRF/ISS conforme demonstrativo fictício da operadora.',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(reconciled.ok, true, reconciled.error);
    assert.equal(reconciled.data!.outstandingBalanceCents, 0);
    assert.equal(reconciled.data!.glosaCents, 0);
    assert.equal(reconciled.data!.retentionCents, 3_500);

    const afterSnap = (await clinicService.loadSnapshot()).data!;
    const updatedTitle = afterSnap.receivableTitles.find((t) => t.id === recTitle.data!.id)!;
    assert.equal(updatedTitle.status, 'recebida');
  });

  it('21. conciliação distingue excedente, desconto contratual, valor não identificado e estorno posterior', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const op = snap.insuranceOperators![0]!;
    const account = snap.financialAccounts[0]!;

    const surplusRec = await insuranceBillingService.recordReconciliation({
      operatorId: op.id,
      targetKind: 'lote',
      financialAccountId: account.id,
      expectedValueCents: 50_000,
      approvedValueCents: 50_000,
      depositedValueCents: 55_000,
      divergenceType: 'valor_excedente',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(surplusRec.ok, true, surplusRec.error);
    assert.equal(surplusRec.data!.surplusCents, 5_000);
    assert.equal(surplusRec.data!.outstandingBalanceCents, 0);

    const reversalRec = await insuranceBillingService.recordReconciliation({
      operatorId: op.id,
      targetKind: 'lote',
      financialAccountId: account.id,
      expectedValueCents: 50_000,
      approvedValueCents: 50_000,
      depositedValueCents: 50_000,
      reversalCents: 10_000,
      contractualDiscountCents: 2_000,
      unidentifiedValueCents: 1_500,
      divergenceType: 'estorno',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(reversalRec.ok, true, reversalRec.error);
    assert.equal(reversalRec.data!.reversalCents, 10_000);
    assert.equal(reversalRec.data!.outstandingBalanceCents, 8_000);
  });

  // --------------------------------------------------------------------------
  // 018-J / CENÁRIO D, RENTABILIDADE E 14 RELATÓRIOS CSV SEGUROS
  // --------------------------------------------------------------------------

  it('22. [Cenário D] indicadores com denominador zero retornam indisponível (available: false, ratePercent: null) sem NaN/Infinity', () => {
    const emptyMetrics = computeInsuranceDashboardMetrics({
      todayIso: '2026-08-25',
      operators: [],
      patientInsurances: [],
      authorizations: [],
      guides: [],
      batches: [],
      glosas: [],
      appeals: [],
      reconciliations: [],
    });

    assert.equal(emptyMetrics.glosaRateByValue.available, false);
    assert.equal(emptyMetrics.glosaRateByValue.ratePercent, null);
    assert.equal(emptyMetrics.glosaRateByGuide.available, false);
    assert.equal(emptyMetrics.glosaRateByGuide.ratePercent, null);
    assert.equal(emptyMetrics.recoveryRate.available, false);
    assert.equal(emptyMetrics.recoveryRate.ratePercent, null);
    assert.equal(emptyMetrics.receiptRate.available, false);
    assert.equal(emptyMetrics.receiptRate.ratePercent, null);
  });

  it('23. rentabilidade por operadora rotula custos estimados e separa receita própria vs honorários', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const profRows = computeOperatorProfitabilityRows({
      operators: snap.insuranceOperators ?? [],
      guides: snap.insuranceGuides ?? [],
      batches: snap.billingBatches ?? [],
      glosas: snap.glosaRecords ?? [],
      reconciliations: snap.insuranceReconciliations ?? [],
      pricingSnapshots: snap.pricingSnapshots ?? [],
      feeCalculationRecords: snap.feeCalculationRecords ?? [],
    });
    assert.ok(profRows.length >= 3);
    assert.ok(profRows.every((r) => r.costBasisDisclaimer.toLowerCase().includes('estim')));
  });

  it('24. todos os 14 relatórios CSV exportam com UTF-8 BOM e neutralizam injeção de fórmulas (=, +, -, @)', async () => {
    const maliciousOp = await insuranceService.createOperator({
      tradeName: '=CMD("calc") Operadora Maliciosa',
      legalName: '+SUM(A1:A2) Razão Demo',
      category: 'medica',
      paymentTermDays: 30,
      submissionDeadlineDays: 30,
    });
    assert.equal(maliciousOp.ok, true, maliciousOp.error);

    const snap = (await clinicService.loadSnapshot()).data!;
    const all14Kinds: InsuranceReportKind[] = [
      'operadoras',
      'planos',
      'beneficiarios',
      'autorizacoes',
      'guias',
      'lotes',
      'faturamento',
      'glosas',
      'recursos',
      'recebimentos',
      'conciliacao',
      'rentabilidade',
      'tabelas_contratuais',
      'prazos',
    ];
    for (const kind of all14Kinds) {
      const exported = insuranceBillingService.exportInsuranceReportCsv(snap, kind);
      assert.ok(exported.filename.endsWith('.csv'));
      assert.ok(exported.csvContent.startsWith('\uFEFF'));
    }

    const opCsv = insuranceBillingService.exportInsuranceReportCsv(snap, 'operadoras').csvContent;
    assert.ok(opCsv.includes("'=CMD"));
    assert.ok(opCsv.includes("'+SUM"));

    const directCsv = buildSafeInsuranceCsv(['Col'], [['=1+1'], ['-2+2'], ['@SUM(A1)']]);
    assert.ok(directCsv.includes("'=1+1"));
    assert.ok(directCsv.includes("'-2+2"));
    assert.ok(directCsv.includes("'@SUM(A1)"));
  });

  // --------------------------------------------------------------------------
  // RBAC, MULTI-TENANCY, CONFIGURAÇÕES E MIGRAÇÃO 2.13.0 -> 2.14.0
  // --------------------------------------------------------------------------

  it('25. RBAC isola equipe financeira/faturamento impedindo acesso irrestrito a prontuários clínicos', () => {
    const financialPerms = ROLE_CATALOG.financial.basePermissions;
    assert.ok(financialPerms.includes('insurance.billing.manage'));
    assert.ok(financialPerms.includes('insurance.glosas.manage'));
    assert.ok(financialPerms.includes('insurance.reconciliation.manage'));
    assert.ok(financialPerms.includes('insurance.reports.view'));
    assert.equal(
      financialPerms.some((p) => p.startsWith('clinical_records.')),
      false,
      'Papel financeiro/faturamento NÃO pode ter permissão de prontuário clínico.'
    );
  });

  it('26. isolamento multi-tenant bloqueia vínculos com IDs de outra organização e configurações mantêm conformidade/transmissão oficial travadas em false', async () => {
    const fakeForeignOpId = '00000000-0000-4000-8000-999999999999';
    const crossPlan = await insuranceService.createPlan({
      operatorId: fakeForeignOpId,
      name: 'Plano Cross-Tenant Indevido',
      category: 'medica',
      requiresAuthorization: false,
      hasCopayment: false,
      effectiveFrom: '2026-01-01',
    });
    assert.equal(crossPlan.ok, false);

    const updSettings = await insuranceService.updateInsuranceSettings({
      defaultEligibilityAlertDays: 20,
      defaultAuthorizationAlertDays: 12,
      defaultAppealAlertDays: 10,
    });
    assert.equal(updSettings.ok, true, updSettings.error);
    assert.equal(updSettings.data!.defaultEligibilityAlertDays, 20);
    assert.equal(updSettings.data!.tissOfficialComplianceClaimed, false);
    assert.equal(updSettings.data!.xmlOfficialTransmissionEnabled, false);
  });

  it('27. migração segura 2.13.0 → 2.14.0 exige backup prévio obrigatório, aborta em falha, preserva dados anteriores e conclui roundtrip de backup JSON', async () => {
    const seed = createDemoSeedData();
    const legacyV213: StorageSchemaV1 = {
      ...seed,
      schemaVersion: '2.13.0',
      appVersion: '0.10.9',
      insuranceOperators: undefined,
      insurancePlans: undefined,
      insuranceProviderContracts: undefined,
      terminologyEntries: undefined,
      procedureTerminologyMappings: undefined,
      contractualPriceEntries: undefined,
      patientInsurances: undefined,
      eligibilityVerifications: undefined,
      authorizationRequests: undefined,
      insuranceGuides: undefined,
      billingBatches: undefined,
      glosaRecords: undefined,
      glosaAppeals: undefined,
      insuranceReconciliations: undefined,
      insuranceSettings: undefined,
    };

    // 1. Falha ao gravar backup prévio aborta migração preservando v2.13.0 intocado
    const storageFail = installMockStorage();
    const rawLegacy = JSON.stringify(legacyV213);
    storageFail.setItem(APP_STORAGE_KEY, rawLegacy);
    storageFail.failOnKeys.add(MIGRATION_BACKUP_STORAGE_KEY);

    const repoFail = new LocalStorageClinicRepository();
    const failRes = await repoFail.initializeIfEmpty();
    assert.equal(failRes.ok, false);
    assert.equal(storageFail.getItem(APP_STORAGE_KEY), rawLegacy);

    // 2. Com backup disponível, migra limpo para 2.14.0 / V0.11.9 preservando pacientes e hidratando Pacote 018
    const storageOk = installMockStorage();
    storageOk.setItem(APP_STORAGE_KEY, rawLegacy);
    const repoOk = new LocalStorageClinicRepository();
    const okRes = await repoOk.initializeIfEmpty();
    assert.equal(okRes.ok, true, okRes.error);
    assert.equal(okRes.data!.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(okRes.data!.appVersion, APP_VERSION);
    assert.equal(okRes.data!.patients.length, seed.patients.length);
    assert.ok((okRes.data!.insuranceOperators ?? []).length >= 3);
    assert.ok((okRes.data!.insuranceGuides ?? []).length >= 2);
    assert.ok(storageOk.getItem(MIGRATION_BACKUP_STORAGE_KEY));

    // 3. Exportação e validação de backup JSON preserva coleções do Pacote 018
    const exported = await backupService.exportDemoBackup();
    assert.equal(exported.ok, true, exported.error);
    const validated = backupService.validateDemoBackupPayload(exported.data!.jsonString);
    assert.equal(validated.ok, true, validated.error);
    assert.equal(
      validated.data!.store.insuranceOperators?.length,
      okRes.data!.insuranceOperators?.length
    );
    assert.equal(
      validated.data!.store.insuranceGuides?.length,
      okRes.data!.insuranceGuides?.length
    );
  });

  // ==========================================================================
  // HT-DEV-PRM-018-AD01 — 14 TESTES PERMANENTES DE ESTABILIZAÇÃO (V0.11.10)
  // ==========================================================================

  it('28. [AD01 #1 / HT-BUG-011] rejeita tentativa de marcar guia em rascunho diretamente como paga, enviada, aprovada ou conciliada e impede cancelamento inconsistente', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const draftGuide = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-01',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-01',
          servicePerformed: false,
          quantity: 1,
          manualUnitValueCents: 25_000,
        },
      ],
    });
    assert.equal(draftGuide.ok, true, draftGuide.error);
    assert.equal(draftGuide.data!.status, 'rascunho');

    for (const forbidden of ['paga', 'conciliada', 'envio_informado', 'aprovada', 'incluida_em_lote'] as const) {
      const res = await insuranceBillingService.transitionGuideStatus({
        guideId: draftGuide.data!.id,
        nextStatus: forbidden,
        changedByName: 'Faturamento Demo',
        reason: 'Tentativa indevida de salto manual',
      });
      assert.equal(res.ok, false, `Transição rascunho -> ${forbidden} deveria ser rejeitada.`);
    }

    // Guia pronta com título ativo não pode ser cancelada
    const readyGuide = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-02',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-02',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 30_000,
          explicitOperatorShareCents: 30_000,
          explicitPatientCopaymentCents: 0,
        },
      ],
    });
    assert.equal(readyGuide.ok, true, readyGuide.error);

    const rec = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: readyGuide.data!.id,
      confirmed: true,
    });
    assert.equal(rec.ok, true, rec.error);

    const cancelWithReceivable = await insuranceBillingService.transitionGuideStatus({
      guideId: readyGuide.data!.id,
      nextStatus: 'cancelada',
      changedByName: 'Faturamento Demo',
      reason: 'Tentativa de cancelamento com título ativo',
    });
    assert.equal(cancelWithReceivable.ok, false);
  });

  it('29. [AD01 #2 / HT-BUG-013] rejeita geração de conta a receber para guia ainda não realizada (rascunho / servicePerformed = false)', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const unperformed = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-03',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-03',
          servicePerformed: false,
          quantity: 1,
          manualUnitValueCents: 40_000,
          explicitOperatorShareCents: 40_000,
          explicitPatientCopaymentCents: 0,
        },
      ],
    });
    assert.equal(unperformed.ok, true, unperformed.error);
    assert.equal(unperformed.data!.status, 'rascunho');

    const recBlocked = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: unperformed.data!.id,
      confirmed: true,
    });
    assert.equal(recBlocked.ok, false);
  });

  it('30. [AD01 #3 / HT-BUG-013] rejeita geração de título de coparticipação para guia cancelada', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const guide = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-04',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-04',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 50_000,
          explicitOperatorShareCents: 40_000,
          explicitPatientCopaymentCents: 10_000,
        },
      ],
    });
    assert.equal(guide.ok, true, guide.error);

    const canceled = await insuranceBillingService.transitionGuideStatus({
      guideId: guide.data!.id,
      nextStatus: 'cancelada',
      changedByName: 'Faturamento Demo',
      reason: 'Cancelamento antes de faturamento',
    });
    assert.equal(canceled.ok, true, canceled.error);

    const copayBlocked = await insuranceBillingService.generatePatientCopaymentReceivable({
      guideId: guide.data!.id,
      contractualBasis: 'Cláusula contratual de coparticipação demo.',
      confirmed: true,
    });
    assert.equal(copayBlocked.ok, false);
  });

  it('31. [AD01 #4 / HT-BUG-014] rejeita uso de autorização pertencente a outro convênio/vínculo do paciente', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns1 = snap.patientInsurances![0]!;
    const otherPlan = snap.insurancePlans!.find((pl) => pl.operatorId !== patIns1.operatorId)!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    // Cria segundo vínculo de convênio para o mesmo paciente em outra operadora
    const patIns2Res = await insuranceService.addPatientInsurance({
      patientId: patIns1.patientId,
      operatorId: otherPlan.operatorId,
      planId: otherPlan.id,
      beneficiaryNumber: 'BEN-OTHER-OP-999',
      cardNumber: 'CART-OTHER-OP-999',
      holderName: 'Titular Demo AD01',
      holderRelationship: 'titular',
      effectiveFrom: '2026-01-01',
      status: 'ativo',
    });
    assert.equal(patIns2Res.ok, true, patIns2Res.error);

    const authOnIns2 = await insuranceService.createAuthorizationRequest({
      patientId: patIns1.patientId,
      patientInsuranceId: patIns2Res.data!.id,
      professionalId: prof.id,
      items: [{ procedureId: proc.id, requestedQuantity: 2 }],
    });
    assert.equal(authOnIns2.ok, true, authOnIns2.error);
    const authResp = await insuranceService.recordAuthorizationResponse({
      authorizationId: authOnIns2.data!.id,
      authorizationPassword: 'SENHA-OUTRO-CONVENIO',
      validUntil: '2026-12-31',
      itemDecisions: [
        { itemId: authOnIns2.data!.items[0]!.id, authorizedQuantity: 2, status: 'autorizado' },
      ],
    });
    assert.equal(authResp.ok, true, authResp.error);

    // Tenta emitir guia no convênio 1 usando autorização do convênio 2 -> rejeitar
    const guideWrongAuth = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns1.patientId,
      patientInsuranceId: patIns1.id,
      executingProfessionalId: prof.id,
      authorizationRequestId: authOnIns2.data!.id,
      executionDate: '2026-09-05',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          authorizationItemId: authOnIns2.data!.items[0]!.id,
          executionDate: '2026-09-05',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 20_000,
        },
      ],
    });
    assert.equal(guideWrongAuth.ok, false);

    // Também rejeita diretamente em consumeAuthorizationItem quando patientInsuranceId diverge
    const consumeWrong = await insuranceService.consumeAuthorizationItem({
      authorizationId: authOnIns2.data!.id,
      authorizationItemId: authOnIns2.data!.items[0]!.id,
      quantityToUse: 1,
      usageKey: 'CROSS-COVERAGE-BLOCK',
      patientId: patIns1.patientId,
      patientInsuranceId: patIns1.id,
      operatorId: patIns1.operatorId,
      planId: patIns1.planId,
      procedureId: proc.id,
      servicePerformed: true,
    });
    assert.equal(consumeWrong.ok, false);
  });

  it('32. [AD01 #5 / HT-BUG-014] rejeita vinculação de item autorizado para procedimento diferente do item da guia', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const procA = snap.procedures[0]!;
    const procB = snap.procedures.find((p) => p.id !== procA.id)!;

    const authReq = await insuranceService.createAuthorizationRequest({
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      professionalId: prof.id,
      items: [{ procedureId: procA.id, requestedQuantity: 1 }],
    });
    assert.equal(authReq.ok, true, authReq.error);
    await insuranceService.recordAuthorizationResponse({
      authorizationId: authReq.data!.id,
      authorizationPassword: 'SENHA-PROC-A',
      validUntil: '2026-12-31',
      itemDecisions: [
        { itemId: authReq.data!.items[0]!.id, authorizedQuantity: 1, status: 'autorizado' },
      ],
    });

    // Tenta usar item autorizado de procA para faturar procB -> rejeitar
    const guideWrongProc = await insuranceBillingService.createGuide({
      flowType: 'procedimento_ambulatorial',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      authorizationRequestId: authReq.data!.id,
      executionDate: '2026-09-06',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: procB.id,
          authorizationItemId: authReq.data!.items[0]!.id,
          executionDate: '2026-09-06',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 25_000,
        },
      ],
    });
    assert.equal(guideWrongProc.ok, false);
  });

  it('33. [AD01 #6 / HT-BUG-014] guia de procedimento ainda não realizado (servicePerformed = false) NÃO consome saldo de autorização', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const authReq = await insuranceService.createAuthorizationRequest({
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      professionalId: prof.id,
      items: [{ procedureId: proc.id, requestedQuantity: 2 }],
    });
    assert.equal(authReq.ok, true, authReq.error);
    const authItemId = authReq.data!.items[0]!.id;
    await insuranceService.recordAuthorizationResponse({
      authorizationId: authReq.data!.id,
      authorizationPassword: 'SENHA-UNPERF',
      validUntil: '2026-12-31',
      itemDecisions: [{ itemId: authItemId, authorizedQuantity: 2, status: 'autorizado' }],
    });

    const unperformedGuide = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      authorizationRequestId: authReq.data!.id,
      executionDate: '2026-09-07',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          authorizationItemId: authItemId,
          executionDate: '2026-09-07',
          servicePerformed: false,
          quantity: 1,
          manualUnitValueCents: 22_000,
        },
      ],
    });
    assert.equal(unperformedGuide.ok, true, unperformedGuide.error);
    assert.equal(unperformedGuide.data!.status, 'rascunho');

    const afterSnap = (await clinicService.loadSnapshot()).data!;
    const refreshedAuth = afterSnap.authorizationRequests!.find((a) => a.id === authReq.data!.id)!;
    assert.equal(refreshedAuth.items[0]!.usedQuantity, 0);
    assert.equal(refreshedAuth.usageRecords.length, 0);
  });

  it('34. [AD01 #7 / HT-TEC-010] bloqueia duplicidade do mesmo evento faturável mesmo com chaves billableItemKey arbitrárias diferentes, permitindo execuções distintas', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;

    const appt1 = await clinicService.createAppointment({
      patientId: patIns.patientId,
      professionalId: prof.id,
      date: '2026-09-08',
      startTime: '09:00',
      endTime: '09:30',
      type: 'consulta',
      status: 'concluido',
      notes: 'Atendimento 1 teste HT-TEC-010',
    });
    assert.equal(appt1.ok, true, appt1.error);

    const appt2 = await clinicService.createAppointment({
      patientId: patIns.patientId,
      professionalId: prof.id,
      date: '2026-09-08',
      startTime: '14:00',
      endTime: '14:30',
      type: 'retorno',
      status: 'concluido',
      notes: 'Atendimento 2 teste HT-TEC-010',
    });
    assert.equal(appt2.ok, true, appt2.error);

    const g1 = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      appointmentId: appt1.data!.id,
      executionDate: '2026-09-08',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          appointmentId: appt1.data!.id,
          executionDate: '2026-09-08',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 20_000,
          billableItemKey: 'ARBITRARY-FRONTEND-KEY-AAA',
        },
      ],
    });
    assert.equal(g1.ok, true, g1.error);

    // Mesmo evento (appt1 + proc), mas com outra billableItemKey arbitrária -> BLOQUEAR!
    const gDupDifferentKey = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      appointmentId: appt1.data!.id,
      executionDate: '2026-09-08',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          appointmentId: appt1.data!.id,
          executionDate: '2026-09-08',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 20_000,
          billableItemKey: 'ARBITRARY-FRONTEND-KEY-BBB',
        },
      ],
    });
    assert.equal(gDupDifferentKey.ok, false);

    // Procedimento repetido legitimamente em outro atendimento (appt2) -> PERMITIR!
    const gSecondExecution = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      appointmentId: appt2.data!.id,
      executionDate: '2026-09-08',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          appointmentId: appt2.data!.id,
          executionDate: '2026-09-08',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 20_000,
        },
      ],
    });
    assert.equal(gSecondExecution.ok, true, gSecondExecution.error);
  });

  it('35. [AD01 #8 / HT-BUG-012] recebimento de R$ 900 com retenção documentada de R$ 100 em título de R$ 1.000 quita título e registra SOMENTE R$ 900 como entrada de caixa', async () => {
    const snapBefore = (await clinicService.loadSnapshot()).data!;
    const patIns = snapBefore.patientInsurances![0]!;
    const prof = snapBefore.professionals[0]!;
    const proc = snapBefore.procedures[0]!;
    const account = snapBefore.financialAccounts[0]!;

    const guide = await insuranceBillingService.createGuide({
      flowType: 'procedimento_ambulatorial',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-09',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-09',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 100_000,
          explicitOperatorShareCents: 100_000,
          explicitPatientCopaymentCents: 0,
        },
      ],
    });
    assert.equal(guide.ok, true, guide.error);

    const titleRes = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: guide.data!.id,
      confirmed: true,
    });
    assert.equal(titleRes.ok, true, titleRes.error);

    // Sem conta financeira deve rejeitar
    const missingAccount = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      expectedValueCents: 100_000,
      approvedValueCents: 100_000,
      depositedValueCents: 90_000,
      retentionCents: 10_000,
      divergenceType: 'retencao_tributaria',
      retentionJustification: 'Retenção IRRF/ISS retida na fonte.',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(missingAccount.ok, false);

    const recon = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'AD01-TEST8-900-100',
      expectedValueCents: 100_000,
      approvedValueCents: 100_000,
      depositedValueCents: 90_000,
      retentionCents: 10_000,
      divergenceType: 'retencao_tributaria',
      retentionJustification: 'Retenção IRRF/ISS retida na fonte conforme demonstrativo.',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(recon.ok, true, recon.error);
    assert.equal(recon.data!.outstandingBalanceCents, 0);

    const snapAfter = (await clinicService.loadSnapshot()).data!;
    const updatedTitle = snapAfter.receivableTitles.find((t) => t.id === titleRes.data!.id)!;
    assert.equal(updatedTitle.status, 'recebida');
    assert.equal(updatedTitle.installments[0]!.paidAmountCents, 100_000);

    // Somente R$ 900,00 entra em FinancialMovement e ReceiptRecord (nunca os R$ 100 de retenção!)
    const createdMovs = snapAfter.financialMovements.filter((m) =>
      recon.data!.financialMovementIds?.includes(m.id)
    );
    assert.equal(createdMovs.length, 1);
    assert.equal(createdMovs[0]!.direction, 'in');
    assert.equal(createdMovs[0]!.amountCents, 90_000);
    assert.equal(createdMovs[0]!.accountId, account.id);

    const createdReceipts = snapAfter.receiptRecords.filter((r) =>
      recon.data!.receiptRecordIds?.includes(r.id)
    );
    assert.equal(createdReceipts.length, 1);
    assert.equal(createdReceipts[0]!.netAmountCents, 90_000);
  });

  it('36. [AD01 #9 / HT-BUG-012] repetir a mesma conciliação (idempotência) bloqueia duplicidade sem duplicar caixa ou liquidação', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;
    const account = snap.financialAccounts[0]!;

    const guide = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-10',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-10',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 60_000,
          explicitOperatorShareCents: 60_000,
          explicitPatientCopaymentCents: 0,
        },
      ],
    });
    const titleRes = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: guide.data!.id,
      confirmed: true,
    });

    const first = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'IDEM-RECON-001',
      expectedValueCents: 60_000,
      approvedValueCents: 60_000,
      depositedValueCents: 30_000,
      divergenceType: 'pagamento_parcial',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(first.ok, true, first.error);

    const replayBlocked = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'IDEM-RECON-001',
      expectedValueCents: 60_000,
      approvedValueCents: 60_000,
      depositedValueCents: 30_000,
      divergenceType: 'pagamento_parcial',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(replayBlocked.ok, false);

    const afterSnap = (await clinicService.loadSnapshot()).data!;
    const titleAfter = afterSnap.receivableTitles.find((t) => t.id === titleRes.data!.id)!;
    assert.equal(titleAfter.installments[0]!.paidAmountCents, 30_000);
  });

  it('37. [AD01 #10 / HT-BUG-012] recebimentos sucessivos de R$ 300 e R$ 200 no mesmo título totalizam R$ 500 sem duplicar valores anteriores', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;
    const account = snap.financialAccounts[0]!;

    const guide = await insuranceBillingService.createGuide({
      flowType: 'procedimento_ambulatorial',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-11',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-11',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 100_000,
          explicitOperatorShareCents: 100_000,
          explicitPatientCopaymentCents: 0,
        },
      ],
    });
    const titleRes = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: guide.data!.id,
      confirmed: true,
    });

    const r1 = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'SUCC-300',
      expectedValueCents: 100_000,
      approvedValueCents: 100_000,
      depositedValueCents: 30_000,
      divergenceType: 'pagamento_parcial',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(r1.ok, true, r1.error);
    assert.equal(r1.data!.outstandingBalanceCents, 70_000);

    const r2 = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'SUCC-200',
      expectedValueCents: 100_000,
      approvedValueCents: 100_000,
      depositedValueCents: 20_000,
      divergenceType: 'pagamento_parcial',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(r2.ok, true, r2.error);
    assert.equal(r2.data!.outstandingBalanceCents, 50_000);

    const afterSnap = (await clinicService.loadSnapshot()).data!;
    const titleAfter = afterSnap.receivableTitles.find((t) => t.id === titleRes.data!.id)!;
    assert.equal(titleAfter.status, 'parcial');
    const totalPaid = titleAfter.installments.reduce((s, i) => s + i.paidAmountCents, 0);
    assert.equal(totalPaid, 50_000);

    const receipts = afterSnap.receiptRecords.filter((r) => r.receivableTitleId === titleRes.data!.id);
    assert.equal(receipts.length, 2);
    assert.equal(
      receipts.reduce((s, r) => s + r.netAmountCents, 0),
      50_000
    );
  });

  it('38. [AD01 #11 / HT-BUG-012] rejeita conciliação vinculada a título financeiro de outra operadora', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const otherOp = snap.insuranceOperators!.find((o) => o.id !== patIns.operatorId)!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;
    const account = snap.financialAccounts[0]!;

    const guide = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-12',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-12',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 35_000,
          explicitOperatorShareCents: 35_000,
          explicitPatientCopaymentCents: 0,
        },
      ],
    });
    const titleRes = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: guide.data!.id,
      confirmed: true,
    });

    const wrongOpRecon = await insuranceBillingService.recordReconciliation({
      operatorId: otherOp.id,
      targetKind: 'titulo',
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      expectedValueCents: 35_000,
      approvedValueCents: 35_000,
      depositedValueCents: 35_000,
      divergenceType: 'pagamento_integral',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(wrongOpRecon.ok, false);
  });

  it('39. [AD01 #12 / HT-BUG-012] estorno preserva histórico de recebimento e ajusta corretamente movimentações de caixa, saldo do título e situação da guia', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;
    const account = snap.financialAccounts[0]!;

    const guide = await insuranceBillingService.createGuide({
      flowType: 'consulta_medica',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-13',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-13',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 80_000,
          explicitOperatorShareCents: 80_000,
          explicitPatientCopaymentCents: 0,
        },
      ],
    });
    const titleRes = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: guide.data!.id,
      confirmed: true,
    });

    const paid = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'REV-FLOW-IN-800',
      expectedValueCents: 80_000,
      approvedValueCents: 80_000,
      depositedValueCents: 80_000,
      divergenceType: 'pagamento_integral',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(paid.ok, true, paid.error);

    const rev = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      reversedReconciliationId: paid.data!.id,
      idempotencyKey: 'REV-FLOW-OUT-300',
      expectedValueCents: 80_000,
      approvedValueCents: 80_000,
      depositedValueCents: 0,
      reversalCents: 30_000,
      divergenceType: 'estorno',
      notes: 'Estorno parcial de R$ 300,00 por ajuste bancário da operadora.',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(rev.ok, true, rev.error);
    assert.equal(rev.data!.outstandingBalanceCents, 30_000);
    assert.ok(rev.data!.financialReversalId);

    const afterSnap = (await clinicService.loadSnapshot()).data!;
    // Histórico preservado: recebimento original + movimento de entrada + movimento de saída + FinancialReversal
    const originalReceipts = afterSnap.receiptRecords.filter(
      (r) => r.receivableTitleId === titleRes.data!.id
    );
    assert.equal(originalReceipts.length, 1);
    assert.equal(originalReceipts[0]!.netAmountCents, 80_000);
    assert.equal(originalReceipts[0]!.reversedAmountCents, 30_000);

    const revRecord = afterSnap.financialReversals.find(
      (f) => f.id === rev.data!.financialReversalId
    );
    assert.ok(revRecord);
    assert.equal(revRecord.amountCents, 30_000);

    const outMov = afterSnap.financialMovements.find(
      (m) => m.id === revRecord.compensatingMovementId
    );
    assert.ok(outMov);
    assert.equal(outMov.direction, 'out');
    assert.equal(outMov.origin, 'estorno');
    assert.equal(outMov.amountCents, 30_000);

    const updatedTitle = afterSnap.receivableTitles.find((t) => t.id === titleRes.data!.id)!;
    assert.equal(updatedTitle.status, 'parcial');
    assert.equal(updatedTitle.installments[0]!.paidAmountCents, 50_000);

    // Guia não pode permanecer marcada como 'conciliada' após estorno reabrir saldo
    const updatedGuide = afterSnap.insuranceGuides!.find((g) => g.id === guide.data!.id)!;
    assert.notEqual(updatedGuide.status, 'conciliada');
  });

  it('40. [AD01 #13 / HT-BUG-012] título com múltiplas parcelas distribui liquidações progressivamente entre parcelas sem concentrar tudo na primeira', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patIns = snap.patientInsurances![0]!;
    const prof = snap.professionals[0]!;
    const proc = snap.procedures[0]!;
    const account = snap.financialAccounts[0]!;

    const guide = await insuranceBillingService.createGuide({
      flowType: 'procedimento_cirurgico',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-14',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-14',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 90_000,
          explicitOperatorShareCents: 90_000,
          explicitPatientCopaymentCents: 0,
        },
      ],
    });
    const titleRes = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: guide.data!.id,
      confirmed: true,
      installmentCount: 3, // 3 parcelas de R$ 300,00
    });
    assert.equal(titleRes.ok, true, titleRes.error);
    assert.equal(titleRes.data!.installments.length, 3);

    // Depósito de R$ 700,00 deve quitar parcela 1 (300), parcela 2 (300) e abater 100 da parcela 3
    const recon = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'MULTI-INST-700',
      expectedValueCents: 90_000,
      approvedValueCents: 90_000,
      depositedValueCents: 70_000,
      divergenceType: 'pagamento_parcial',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(recon.ok, true, recon.error);
    assert.equal(recon.data!.outstandingBalanceCents, 20_000);
    assert.equal(recon.data!.settledInstallmentAllocations?.length, 3);

    const afterSnap = (await clinicService.loadSnapshot()).data!;
    const updatedTitle = afterSnap.receivableTitles.find((t) => t.id === titleRes.data!.id)!;
    assert.equal(updatedTitle.status, 'parcial');
    assert.equal(updatedTitle.installments[0]!.paidAmountCents, 30_000);
    assert.equal(updatedTitle.installments[0]!.status, 'recebida');
    assert.equal(updatedTitle.installments[1]!.paidAmountCents, 30_000);
    assert.equal(updatedTitle.installments[1]!.status, 'recebida');
    assert.equal(updatedTitle.installments[2]!.paidAmountCents, 10_000);
    assert.equal(updatedTitle.installments[2]!.status, 'parcial');

    // Quitação dos R$ 200,00 restantes encerra parcela 3 e o título
    const recon2 = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'MULTI-INST-200',
      expectedValueCents: 90_000,
      approvedValueCents: 90_000,
      depositedValueCents: 20_000,
      divergenceType: 'pagamento_integral',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(recon2.ok, true, recon2.error);
    assert.equal(recon2.data!.outstandingBalanceCents, 0);

    const finalSnap = (await clinicService.loadSnapshot()).data!;
    const finalTitle = finalSnap.receivableTitles.find((t) => t.id === titleRes.data!.id)!;
    assert.equal(finalTitle.status, 'recebida');
    assert.equal(finalTitle.installments[2]!.paidAmountCents, 30_000);
    assert.equal(finalTitle.installments[2]!.status, 'recebida');
  });

  it('41. [AD01 #14 / HT-BUG-012] mantém consistência integral entre financeiro (caixa e títulos), convênios e indicadores do dashboard após recebimentos, retenção e estorno', async () => {
    const snapStart = (await clinicService.loadSnapshot()).data!;
    const patIns = snapStart.patientInsurances![0]!;
    const prof = snapStart.professionals[0]!;
    const proc = snapStart.procedures[0]!;
    const account = snapStart.financialAccounts[0]!;

    const cashBefore = computeRealizedCashFlow(
      snapStart.financialAccounts,
      snapStart.financialMovements,
      { accountId: account.id }
    );

    const guide = await insuranceBillingService.createGuide({
      flowType: 'procedimento_ambulatorial',
      patientId: patIns.patientId,
      patientInsuranceId: patIns.id,
      executingProfessionalId: prof.id,
      executionDate: '2026-09-15',
      createdByName: 'Faturamento Demo',
      items: [
        {
          procedureId: proc.id,
          executionDate: '2026-09-15',
          servicePerformed: true,
          quantity: 1,
          manualUnitValueCents: 100_000,
          explicitOperatorShareCents: 100_000,
          explicitPatientCopaymentCents: 0,
        },
      ],
    });
    const titleRes = await insuranceBillingService.generateReceivableForGuideOrBatch({
      targetKind: 'guia',
      targetId: guide.data!.id,
      confirmed: true,
    });

    // 1) Recebimento de R$ 700 + retenção documentada de R$ 100 (saldo pendente R$ 200)
    const r1 = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      idempotencyKey: 'CONSIST-1',
      expectedValueCents: 100_000,
      approvedValueCents: 100_000,
      depositedValueCents: 70_000,
      retentionCents: 10_000,
      divergenceType: 'retencao_tributaria',
      retentionJustification: 'Retenção tributária retida pela operadora.',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(r1.ok, true, r1.error);

    // 2) Estorno de R$ 150 em caixa
    const r2 = await insuranceBillingService.recordReconciliation({
      operatorId: patIns.operatorId,
      targetKind: 'guia',
      guideId: guide.data!.id,
      receivableTitleId: titleRes.data!.id,
      financialAccountId: account.id,
      reversedReconciliationId: r1.data!.id,
      idempotencyKey: 'CONSIST-2',
      expectedValueCents: 100_000,
      approvedValueCents: 100_000,
      depositedValueCents: 0,
      reversalCents: 15_000,
      divergenceType: 'estorno',
      notes: 'Estorno de divergência bancária.',
      responsibleName: 'Financeiro Demo',
    });
    assert.equal(r2.ok, true, r2.error);

    const snapEnd = (await clinicService.loadSnapshot()).data!;

    // Fluxo de caixa realizado deve ter crescido exatamente +55.000 centavos (+70.000 entrada - 15.000 saída; 10.000 de retenção NÃO entrou no caixa!)
    const cashAfter = computeRealizedCashFlow(
      snapEnd.financialAccounts,
      snapEnd.financialMovements,
      { accountId: account.id }
    );
    assert.equal(cashAfter.closingBalanceCents - cashBefore.closingBalanceCents, 55_000);

    // Título no Financeiro: liquidado = 70.000 + 10.000 - 15.000 = 65.000; saldo aberto = 35.000
    const updatedTitle = snapEnd.receivableTitles.find((t) => t.id === titleRes.data!.id)!;
    const paidOnTitle = updatedTitle.installments.reduce((s, i) => s + i.paidAmountCents, 0);
    assert.equal(paidOnTitle, 65_000);
    assert.equal(updatedTitle.netAmountCents - paidOnTitle, 35_000);
    assert.equal(r2.data!.outstandingBalanceCents, 35_000);

    // Indicadores do Dashboard de Convênios isolados para esta guia/conciliações
    const guideMetrics = computeInsuranceDashboardMetrics({
      todayIso: '2026-09-25',
      operators: snapEnd.insuranceOperators ?? [],
      patientInsurances: snapEnd.patientInsurances ?? [],
      authorizations: [],
      guides: [{ ...guide.data!, status: 'aprovada' }],
      batches: [],
      glosas: [],
      appeals: [],
      reconciliations: [r1.data!, r2.data!],
    });
    assert.equal(guideMetrics.totalReceivedCents, 55_000);
    assert.equal(guideMetrics.totalRetentionCents, 10_000);
    assert.equal(guideMetrics.totalPendingCents, 35_000);
  });
});
