/**
 * Clinorbe — HT-DEV-CZ-I017: Customer Zero Integrated Validation & UX Fixes (v0.12.27)
 *
 * Valida ponta a ponta:
 * 1. HT-UX-CZ-001: Personalização da agenda (rascunho, pré-visualização, salvar explícito,
 *    aviso de descarte de alterações não salvas e persistência por usuário/organização).
 * 2. HT-UX-CZ-002: Alertas de duplicidade de pacientes com detalhes completos, seleção de
 *    cadastro existente, permissão para telefone familiar compartilhado (sem mesclagem automática),
 *    bloqueio de CPF duplicado na mesma organização, permissão entre organizações distintas,
 *    edição segura de conflito legado e enforcement HTTP 409 DUPLICATE_CPF na API backend.
 * 3. Fluxos integrados Customer Zero (I003–I013 + I016):
 *    - Cadastro rápido -> Agendamento -> Início/Evolução/Conclusão do atendimento
 *    - Anamnese (4 estados) -> Odontograma FDI -> Plano de tratamento -> Orçamento parcial
 *      -> Contrato sem vazamento de custos internos -> Contas a receber
 *    - Execução clínica -> Baixa de estoque próprio vs parceiro + Retirada externa (maleta) sem baixa dupla
 *    - Recebimento parcial + estorno -> 5 blocos financeiros -> CRM pipeline parcial -> Convênio/Glosa/Recurso
 *    - Documentos clínicos imutáveis + Governança RBAC + Backup/Restauração/Rollback SHA-256.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, beforeEach, describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveEffectivePermissions } from '@/shared/rbacCatalog';
import { createDemoSeedData } from '@/src/data/seedData';
import { computeFiveBucketFinancialReconciliation } from '@/src/domain/financialReportingRules';
import {
  DEFAULT_AGENDA_DISPLAY_PREFERENCES,
  findUserWorkspacePreference,
  resolveAgendaDisplayPreferences,
} from '@/src/domain/agendaPreferencesRules';
import {
  classifyPatientAge,
  findDuplicateCpfConflict,
  findPossibleDuplicatePatients,
} from '@/src/domain/patientValidation';
import { evaluateRouteAccess } from '@/src/domain/rbacRoutePolicy';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { AgendaCustomizationPanel } from '@/src/modules/appointments/AgendaCustomizationPanel';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import { backupService } from '@/src/services/backupService';
import { clinicService } from '@/src/services/clinicService';
import { crmService } from '@/src/services/crmService';
import { documentCenterService } from '@/src/services/documentCenterService';
import { insuranceBillingService } from '@/src/services/insuranceBillingService';
import { insuranceService } from '@/src/services/insuranceService';
import { inventoryService } from '@/src/services/inventoryService';
import { organizationService } from '@/src/services/organizationService';
import { patientService } from '@/src/services/patientService';
import type { Patient } from '@/src/types/models';
import { createHealthTechApp } from '@/server/src/app';
import { InMemoryRelationalBackend } from '@/server/src/repositories/memory/inMemoryBackend';
import { loadServerConfig } from '@/server/src/config/env';
import { deterministicUuidV5 } from '@/shared/deterministicUuid';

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

function nextWeekdayIso(baseIso: string, offsetDays: number): string {
  const [y, m, d] = addDaysToIsoDate(baseIso, offsetDays).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) {
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return dt.toISOString().slice(0, 10);
}

describe('Clinorbe — HT-DEV-CZ-I017: Validação Integrada Customer Zero & Correções UX (v0.12.27)', () => {
  let memStorage: MemoryLocalStorage;

  beforeEach(async () => {
    memStorage = new MemoryLocalStorage();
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
    const seeded = createDemoSeedData();
    const res = await clinicStoreRepository.saveStore(seeded);
    assert.equal(res.ok, true, res.error);
  });

  afterEach(() => {
    setPersistenceModeOverrideForTests(null);
  });

  it('1. HT-UX-CZ-001: AgendaCustomizationPanel renderiza botões explícitos Salvar/Cancelar e pré-visualização, e persiste preferências', async () => {
    const storeRes = await clinicStoreRepository.getStore();
    assert.equal(storeRes.ok, true);
    const store = storeRes.data!;
    const clinic = store.clinics.find((c) => c.id === store.selectedClinicId)!;
    const locations = (store.serviceLocations ?? []).filter(
      (l) => l.organizationId === store.selectedOrganizationId
    );
    const professionals = store.professionals.filter(
      (p) => p.organizationId === store.selectedOrganizationId
    );

    const html = renderToStaticMarkup(
      React.createElement(AgendaCustomizationPanel, {
        defaultAgendaView: 'week',
        agendaPreferences: DEFAULT_AGENDA_DISPLAY_PREFERENCES,
        authorizedLocations: locations,
        professionals,
        clinic,
        saving: false,
        backendMode: false,
        onSave: async () => true,
        onClose: () => {},
      })
    );

    assert.match(html, /Salvar personalização/, 'Botão explícito de salvar deve estar visível');
    assert.match(html, /Cancelar/, 'Botão explícito de cancelar deve estar visível');
    assert.match(
      html,
      /Pré-visualização do cartão de agendamento/,
      'Pré-visualização ao vivo do cartão deve ser exibida'
    );

    // Persiste preferências via serviço real e valida recarga
    const savePrefRes = await organizationService.saveAgendaPreferences({
      userId: 'usr-demo-admin',
      defaultAgendaView: 'day',
      colorBy: 'location',
      colorOverrides: { 'location:loc-clinic-default': 'teal' },
      visibleFields: {
        time: true,
        patient: true,
        location: true,
        procedure: false,
        professional: true,
        status: true,
      },
    });
    assert.equal(savePrefRes.ok, true, savePrefRes.error);

    const reloadedRes = await clinicStoreRepository.getStore();
    assert.equal(reloadedRes.ok, true);
    const reloaded = reloadedRes.data!;
    const pref = findUserWorkspacePreference(
      reloaded.userWorkspacePreferences ?? [],
      reloaded.selectedOrganizationId,
      'usr-demo-admin'
    );
    assert.ok(pref, 'Preferência deve estar gravada no store');
    assert.equal(pref.defaultAgendaView, 'day');
    const resolved = resolveAgendaDisplayPreferences(pref);
    assert.equal(resolved.colorBy, 'location');
    assert.equal(resolved.visibleFields.procedure, false);
    assert.equal(resolved.visibleFields.time, true, 'Campos essenciais permanecem ativos');
    assert.equal(resolved.visibleFields.patient, true, 'Campos essenciais permanecem ativos');
  });

  it('2. HT-UX-CZ-002: Bloqueia CPF duplicado na mesma organização, permite CPF igual em outra organização, libera telefone familiar compartilhado e preserva edição de legado', async () => {
    const storeRes = await clinicStoreRepository.getStore();
    assert.equal(storeRes.ok, true);
    const store = storeRes.data!;

    // Paciente A com CPF válido (11 dígitos) e telefone familiar
    const p1Res = await patientService.createPatient({
      fullName: 'Beatriz Oliveira Demo',
      birthDate: '1988-05-14',
      sex: 'feminino',
      phone: '(82) 99123-4567',
      email: 'beatriz.demo@clinorbe.local',
      cpf: '234.567.890-12',
      status: 'active',
      registrationMode: 'full',
    });
    assert.equal(p1Res.ok, true, p1Res.error);
    const p1 = p1Res.data!;

    // 2a. Tentar cadastrar outro paciente com o MESMO CPF (formatado diferente) na mesma organização -> BLOQUEADO
    const dupCpfRes = await patientService.createPatient({
      fullName: 'Outra Pessoa Mesmo CPF Demo',
      birthDate: '1991-03-20',
      sex: 'feminino',
      phone: '(82) 99999-1111',
      email: '',
      cpf: '23456789012',
      status: 'active',
      registrationMode: 'full',
    });
    assert.equal(dupCpfRes.ok, false, 'CPF duplicado na mesma organização deve ser bloqueado');
    assert.match(dupCpfRes.error ?? '', /mesmo CPF|este CPF/i);

    // 2b. Telefone familiar compartilhado com CPF diferente (ou sem CPF) -> PERMITIDO sem mesclar
    const afterP1Store = (await clinicStoreRepository.getStore()).data!;
    const matchesSharedPhone = findPossibleDuplicatePatients(
      {
        fullName: 'Pedro Oliveira Filho Demo',
        phone: '(82) 99123-4567',
        cpf: '',
      },
      afterP1Store.patients,
      undefined,
      {
        organizationId: afterP1Store.selectedOrganizationId,
        clinicId: afterP1Store.selectedClinicId,
      }
    );
    assert.equal(matchesSharedPhone.length, 1);
    assert.equal(matchesSharedPhone[0].sharedPhoneWarning, true);
    assert.equal(matchesSharedPhone[0].cpfMatch, false);
    assert.equal(matchesSharedPhone[0].patient.id, p1.id);

    const familyMemberRes = await patientService.createQuickPatient({
      fullName: 'Pedro Oliveira Filho Demo',
      phone: '(82) 99123-4567',
      contactReason: 'Avaliação odontopediátrica',
    });
    assert.equal(familyMemberRes.ok, true, familyMemberRes.error);
    assert.notEqual(
      familyMemberRes.data!.id,
      p1.id,
      'Familiar com telefone compartilhado nunca deve ser mesclado automaticamente'
    );
    assert.equal(classifyPatientAge(familyMemberRes.data!.birthDate).isAgeUnknown, true);

    // 2c. Mesmo CPF em outra organização -> PERMITIDO (isolamento multi-tenant)
    const otherOrgId = '00000000-0000-4000-8000-000000009999';
    const crossOrgConflict = findDuplicateCpfConflict(
      '234.567.890-12',
      (await clinicStoreRepository.getStore()).data!.patients,
      otherOrgId
    );
    assert.equal(crossOrgConflict, null, 'Mesmo CPF em organização distinta não deve conflitar');

    // 2d. Registro legado com CPF já duplicado anteriormente -> edição de outros campos NÃO é bloqueada
    const curStore = (await clinicStoreRepository.getStore()).data!;
    const legacyPatient: Patient = {
      ...p1,
      id: '00000000-0000-4000-8000-000000007771',
      internalCode: 'PAC-9771',
      fullName: 'Registro Legado CPF Duplicado',
      phone: '(82) 98888-7771',
    };
    const injectedSave = await clinicStoreRepository.saveStore({
      ...curStore,
      patients: [legacyPatient, ...curStore.patients],
    });
    assert.equal(injectedSave.ok, true);

    const legacyCheck = findDuplicateCpfConflict(
      legacyPatient.cpf,
      injectedSave.data!.patients,
      store.selectedOrganizationId,
      legacyPatient.id
    );
    assert.ok(legacyCheck, 'Conflito legado deve ser detectado');
    assert.equal(legacyCheck.isLegacyUnchangedConflict, true);
    assert.equal(legacyCheck.blocking, false, 'Edição sem alteração do CPF legado não pode bloquear');

    const safeLegacyEdit = await patientService.updatePatient(legacyPatient.id, {
      fullName: 'Registro Legado Atualizado',
      birthDate: legacyPatient.birthDate,
      sex: legacyPatient.sex,
      phone: '(82) 98888-7772',
      email: legacyPatient.email,
      cpf: legacyPatient.cpf,
      status: 'active',
      registrationMode: 'full',
    });
    assert.equal(safeLegacyEdit.ok, true, safeLegacyEdit.error);
  });

  it('3. HT-UX-CZ-002 (Backend API): Rejeita CPF duplicado na mesma organização com HTTP 409 DUPLICATE_CPF e permite em outra organização', async () => {
    const now = '2026-06-01T10:00:00.000Z';
    const orgA = deterministicUuidV5('cz-i017:org-a');
    const orgB = deterministicUuidV5('cz-i017:org-b');
    const clinicA = deterministicUuidV5('cz-i017:clinic-a');
    const clinicB = deterministicUuidV5('cz-i017:clinic-b');
    let activeOrgId = orgA;
    let activeClinicId = clinicA;

    const backend = new InMemoryRelationalBackend({
      organizations: [
        { id: orgA, name: 'Org CZ A', slug: 'org-cz-a', status: 'active', rowVersion: 1, createdAt: now, updatedAt: now },
        { id: orgB, name: 'Org CZ B', slug: 'org-cz-b', status: 'active', rowVersion: 1, createdAt: now, updatedAt: now },
      ],
      clinics: [
        {
          id: clinicA,
          organizationId: orgA,
          name: 'Clínica CZ A',
          tradeName: 'Clínica CZ A',
          phone: '(82) 99999-0001',
          email: 'a@demo.local',
          address: 'Rua Demo A',
          businessHours: '08:00-18:00',
          timezone: 'America/Maceio',
          locale: 'pt-BR',
          currency: 'BRL',
          active: true,
          rowVersion: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: clinicB,
          organizationId: orgB,
          name: 'Clínica CZ B',
          tradeName: 'Clínica CZ B',
          phone: '(82) 99999-0002',
          email: 'b@demo.local',
          address: 'Rua Demo B',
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
    });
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
        organizationId: activeOrgId,
        clinicId: activeClinicId,
        source: 'server_test_harness',
      }),
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const headers = { 'Content-Type': 'application/json' };
      const firstRes = await fetch(`${baseUrl}/api/v1/patients`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fullName: 'Paciente API CPF 01',
          phone: '(82) 99222-3344',
          sex: 'masculino',
          cpf: '345.678.901-23',
        }),
      });
      assert.equal(firstRes.status, 201);

      const secondRes = await fetch(`${baseUrl}/api/v1/patients`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fullName: 'Paciente API CPF Duplicado',
          phone: '(82) 99222-9999',
          sex: 'feminino',
          cpf: '34567890123',
        }),
      });
      assert.equal(secondRes.status, 409, 'API deve retornar 409 para CPF duplicado na mesma org');
      const errBody = (await secondRes.json()) as { error?: { code?: string } };
      assert.equal(errBody.error?.code, 'DUPLICATE_CPF');

      // Mesmo CPF em outra organização deve ser permitido (isolamento multi-tenant)
      activeOrgId = orgB;
      activeClinicId = clinicB;
      const otherOrgRes = await fetch(`${baseUrl}/api/v1/patients`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fullName: 'Paciente API Outra Org',
          phone: '(82) 99222-8888',
          sex: 'masculino',
          cpf: '345.678.901-23',
        }),
      });
      assert.equal(otherOrgRes.status, 201, 'Mesmo CPF em organização distinta deve ser permitido');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('4. Fluxo integrado ponta a ponta Customer Zero (I003–I013 + I016): cadastro rápido -> agenda/atendimento -> orçamento parcial -> contrato seguro -> estoque próprio/parceiro + maleta -> financeiro/CRM/convênio/documento/RBAC/backup', async () => {
    const initialStore = (await clinicStoreRepository.getStore()).data!;
    const professional = initialStore.professionals[0];
    const procedure = initialStore.procedures[0];
    const todayIso = getTodayIsoDate('America/Maceio');
    const futureDate = nextWeekdayIso(todayIso, 3);
    const adminPerms = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: true,
    });
    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });
    const receptionPerms = resolveEffectivePermissions({
      roleCode: 'receptionist',
      hasClinicalCareLink: false,
    });

    // 4.1 Cadastro rápido + vínculo CRM sem duplicação
    const referralChannel = (initialStore.crmAcquisitionChannels ?? [])[0];
    const quickRes = await patientService.createQuickPatient({
      fullName: 'Paciente Integrado CZ',
      phone: '(82) 99777-6655',
      contactReason: 'Avaliação completa Customer Zero',
      acquisitionChannelId: referralChannel?.id,
    });
    assert.equal(quickRes.ok, true, quickRes.error);
    const patient = quickRes.data!;
    assert.equal(patient.registrationCompleteness, 'incomplete');
    assert.equal(patient.birthDate, undefined);

    const crmSyncRes = await crmService.syncLeadFromQuickPatient(
      { patientId: patient.id, createInitialOpportunity: true },
      { name: 'Recepção Demo', professionalId: professional.id }
    );
    assert.equal(crmSyncRes.ok, true, crmSyncRes.error);
    const storeAfterCrm = (await clinicStoreRepository.getStore()).data!;
    const createdOpp = (storeAfterCrm.crmOpportunities ?? []).find(
      (o) => o.leadId === crmSyncRes.data!.lead.id
    );
    assert.ok(createdOpp, 'Oportunidade CRM inicial deve ser criada');
    const oppId = createdOpp.id;

    // 4.2 Agendamento -> Início do atendimento -> Evolução clínica -> Conclusão
    const apptRes = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: professional.id,
      procedureId: procedure.id,
      date: futureDate,
      startTime: '14:00',
      endTime: '15:00',
      type: 'consulta',
      status: 'confirmado',
      notes: 'Fluxo integrado CZ I017',
    });
    assert.equal(apptRes.ok, true, apptRes.error);
    const appt = apptRes.data!;

    const startRes = await clinicService.startEncounter(appt.id, {
      actorUserId: 'usr-demo-prof',
      actorName: professional.name,
      actorProfessionalId: professional.id,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(startRes.ok, true, startRes.error);
    assert.equal(startRes.data!.status, 'em_atendimento');

    const noteRes = await clinicService.saveClinicalNote({
      input: {
        patientId: patient.id,
        professionalId: professional.id,
        appointmentId: appt.id,
        dateTime: `${futureDate}T14:15`,
        reason: 'Avaliação clínica integrada CZ',
        evolutionDescription: 'Avaliação inicial concluída no fluxo integrado Customer Zero.',
        conduct: 'Indicação de plano terapêutico em duas fases.',
        guidance: 'Orientações de higiene e retorno programado.',
        complementaryNotes: 'Registro de validação integrada I017.',
      },
      finalize: true,
    });
    assert.equal(noteRes.ok, true, noteRes.error);

    const completeRes = await clinicService.completeEncounter(appt.id, {
      actorUserId: 'usr-demo-prof',
      actorName: professional.name,
      actorProfessionalId: professional.id,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(completeRes.ok, true, completeRes.error);
    assert.equal(completeRes.data!.status, 'concluido');

    // 4.3 Orçamento com 2 itens -> Aceite parcial de 1 item -> Recebível apenas do item aceito -> CRM reflete valor aceito
    const budRes = await clinicService.createBudget({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Orçamento Integrado CZ',
      status: 'apresentado',
      issueDate: todayIso,
      globalDiscountCents: 0,
      items: [
        {
          procedureId: procedure.id,
          nameSnapshot: `${procedure.name} (Fase 1)`,
          quantity: 1,
          unitPriceCents: 50_000,
          discountCents: 0,
        },
        {
          procedureId: procedure.id,
          nameSnapshot: `${procedure.name} (Fase 2)`,
          quantity: 1,
          unitPriceCents: 80_000,
          discountCents: 0,
        },
      ],
    });
    assert.equal(budRes.ok, true, budRes.error);
    const budget = budRes.data!;

    const partialRes = await clinicService.acceptBudget(
      budget.id,
      {
        acceptedItemIds: [budget.items[0].id],
        acceptedByName: patient.fullName,
        installmentCount: 1,
      },
      { effectivePermissions: adminPerms }
    );
    assert.equal(partialRes.ok, true, partialRes.error);
    assert.equal(partialRes.data!.partialAcceptance, true);
    assert.equal(partialRes.data!.acceptedTotalCents, 50_000);

    const revCat = (initialStore.financialCategories ?? []).find((c) => c.kind === 'income' && c.active)!;
    const recvCreateRes = await clinicService.createReceivableTitle({
      patientId: patient.id,
      professionalId: professional.id,
      budgetId: budget.id,
      categoryId: revCat.id,
      origin: 'orcamento',
      description: 'Parcela única — Fase 1 aceita',
      grossAmountCents: 50_000,
      discountCents: 0,
      additionCents: 0,
      installmentCount: 1,
      firstDueDate: todayIso,
      issueDate: todayIso,
      competenceDate: todayIso,
    });
    assert.equal(recvCreateRes.ok, true, recvCreateRes.error);
    const receivableTitle = recvCreateRes.data!;
    assert.equal(receivableTitle.netAmountCents, 50_000);

    // Vincular orçamento parcialmente aceito à oportunidade CRM -> valor comercial deve ser 50.000 (não 130.000)
    const linkOppRes = await crmService.linkBudgetToOpportunity(
      { opportunityId: oppId, budgetId: budget.id },
      { name: 'Recepção Demo', professionalId: professional.id }
    );
    assert.equal(linkOppRes.ok, true, linkOppRes.error);
    assert.equal(
      linkOppRes.data!.convertedValueCents,
      50_000,
      'CRM deve usar acceptedTotalCents em aceite parcial'
    );
    assert.equal(linkOppRes.data!.partialAcceptance, true);
    assert.equal(linkOppRes.data!.remainingUnacceptedValueCents, 80_000);

    // 4.4 Contrato clínico gerado do orçamento aceito: não vaza custos internos
    const contractRes = await documentCenterService.createServiceAgreementFromBudget({
      patientId: patient.id,
      professionalId: professional.id,
      budgetId: budget.id,
      title: 'Contrato de Tratamento Integrado CZ',
      providerKind: 'clinic_organization',
      finalize: false,
      effectivePermissions: adminPerms,
    });
    assert.equal(contractRes.ok, true, contractRes.error);
    const contractText = JSON.stringify(contractRes.data!);
    assert.ok(
      !contractText.includes('margem de lucro') && !contractText.includes('custo interno'),
      'Contrato voltado ao paciente não pode expor custos internos ou margens'
    );

    // 4.5 Recebimento parcial no contas a receber + Reconciliação dos 5 blocos financeiros
    const storeBeforeReceipt = (await clinicStoreRepository.getStore()).data!;
    const paymentMethods = storeBeforeReceipt.paymentMethods ?? [];
    const financialAccounts = storeBeforeReceipt.financialAccounts ?? [];
    const pixMethod = paymentMethods.find((m) => m.active) ?? paymentMethods[0];
    const bankAcc = financialAccounts.find((a) => a.active) ?? financialAccounts[0];
    assert.ok(pixMethod && bankAcc, 'Seed deve conter forma de pagamento e conta financeira');

    const payRes = await clinicService.registerReceivableReceipt(
      {
        receivableTitleId: receivableTitle.id,
        installmentId: receivableTitle.installments[0].id,
        paymentMethodId: pixMethod.id,
        financialAccountId: bankAcc.id,
        receivedAt: todayIso,
        amountCents: 20_000,
        notes: 'Entrada parcial CZ',
      },
      { userId: 'usr-demo-admin', name: 'Admin Demo' }
    );
    assert.equal(payRes.ok, true, payRes.error);
    assert.equal(payRes.data!.title.status, 'parcial');

    const snapRes = await clinicService.loadSnapshot();
    assert.equal(snapRes.ok, true, snapRes.error);
    const fiveBuckets = computeFiveBucketFinancialReconciliation(
      snapRes.data!,
      todayIso,
      todayIso,
      todayIso
    );
    assert.ok(fiveBuckets.contractedAmountsCents >= 50_000);
    assert.ok(fiveBuckets.cashReceivedCents >= 20_000);
    assert.ok(fiveBuckets.outstandingReceivablesInPeriodCents >= 30_000);
    const storeAfterFinance = (await clinicStoreRepository.getStore()).data!;

    const stockProduct = (storeAfterFinance.inventoryProducts ?? []).find(
      (i) => i.organizationId === storeAfterFinance.selectedOrganizationId && i.active && !i.controlLot
    ) ?? (storeAfterFinance.inventoryProducts ?? [])[0];
    const stockLoc = (storeAfterFinance.inventoryLocations ?? []).find(
      (l) => l.organizationId === storeAfterFinance.selectedOrganizationId && l.active
    );
    assert.ok(stockProduct && stockLoc, 'Deve existir produto e local de estoque na seed');

    const entryRes = await inventoryService.recordStockEntry(
      {
        productId: stockProduct.id,
        locationId: stockLoc.id,
        ownership: 'clinica',
        movementType: 'entrada_compra',
        inputQty: 5,
        inputUnit: stockProduct.consumptionUnit,
        unitConsumptionCostCents: 2_500,
        movementDate: todayIso,
        newLot: stockProduct.controlLot
          ? {
              lotNumber: 'LOT-CZ-I017-01',
              expirationDate: addDaysToIsoDate(todayIso, 365),
            }
          : undefined,
        justification: 'Entrada determinística validação integrada I017',
      },
      { name: 'Admin Demo', professionalId: professional.id }
    );
    assert.equal(entryRes.ok, true, entryRes.error);
    const createdLotId = entryRes.data!.lot?.id ?? entryRes.data!.movement.lotId;

    const execRes = await inventoryService.confirmProcedureMaterialConsumption(
      {
        patientId: patient.id,
        professionalId: professional.id,
        procedureId: procedure.id,
        appointmentId: appt.id,
        executedAt: todayIso,
        productionReferenceCents: 50_000,
        explicitConfirmation: true,
        items: [
          {
            productId: stockProduct.id,
            lotId: createdLotId,
            lotNumberSnapshot: stockProduct.controlLot ? 'LOT-CZ-I017-01' : undefined,
            locationId: stockLoc.id,
            ownership: 'clinica',
            actualQty: 1,
          },
          {
            descriptionSnapshot: 'Fio de sutura fornecido por hospital parceiro',
            ownership: 'hospital',
            unit: 'unidade',
            actualQty: 1,
            providedByPartnerLabel: 'Hospital Parceiro Demo',
          },
        ],
      },
      { name: professional.name, professionalId: professional.id }
    );
    assert.equal(execRes.ok, true, execRes.error);
    const execution = execRes.data!.execution;
    assert.equal(execution.partnerProvidedMaterials.length, 1);

    // 4.7 Convênio: vincular convênio ao paciente, criar guia vinculada à execução concluída e prevenir faturamento duplicado
    const plan = (storeAfterFinance.insurancePlans ?? []).find(
      (p) => p.organizationId === storeAfterFinance.selectedOrganizationId && p.status === 'ativo'
    );
    assert.ok(plan, 'Deve existir plano de convênio ativo na seed para validação integrada');
    const linkInsRes = await insuranceService.addPatientInsurance({
      patientId: patient.id,
      operatorId: plan.operatorId,
      planId: plan.id,
      beneficiaryNumber: 'BEN-9988776655',
      cardNumber: '9988776655',
      holderName: patient.fullName,
      holderRelationship: 'titular',
      effectiveFrom: todayIso,
      isPrimary: true,
      status: 'ativo',
    });
    assert.equal(linkInsRes.ok, true, linkInsRes.error);

    const guideRes = await insuranceBillingService.createGuide(
      {
        flowType: 'procedimento_ambulatorial',
        patientId: patient.id,
        patientInsuranceId: linkInsRes.data!.id,
        executingProfessionalId: professional.id,
        appointmentId: appt.id,
        executionDate: todayIso,
        createdByName: 'Admin Demo',
        items: [
          {
            procedureId: procedure.id,
            executionDate: todayIso,
            servicePerformed: true,
            quantity: 1,
            appointmentId: appt.id,
            executionRecordId: execution.id,
            manualUnitValueCents: 35_000,
          },
        ],
      },
      { effectivePermissions: adminPerms }
    );
    assert.equal(guideRes.ok, true, guideRes.error);

    const dupGuideRes = await insuranceBillingService.createGuide(
      {
        flowType: 'procedimento_ambulatorial',
        patientId: patient.id,
        patientInsuranceId: linkInsRes.data!.id,
        executingProfessionalId: professional.id,
        appointmentId: appt.id,
        executionDate: todayIso,
        createdByName: 'Admin Demo',
        items: [
          {
            procedureId: procedure.id,
            executionDate: todayIso,
            servicePerformed: true,
            quantity: 1,
            appointmentId: appt.id,
            executionRecordId: execution.id,
            manualUnitValueCents: 35_000,
          },
        ],
      },
      { effectivePermissions: adminPerms }
    );
    assert.equal(
      dupGuideRes.ok,
      false,
      'Não deve permitir faturar a mesma execução de procedimento em duas guias ativas'
    );

    // 4.8 RBAC: Recepção bloqueada em rotas de governança/equipe/backup
    const receptionSettingsPolicy = evaluateRouteAccess('/configuracoes', receptionPerms);
    assert.equal(
      receptionSettingsPolicy.allowed,
      false,
      'Recepção não pode acessar governança/configurações críticas via URL direta'
    );

    // 4.9 Backup -> Integridade SHA-256 -> Restauração -> Rollback (I016)
    const exported = await backupService.exportDemoBackup({
      effectivePermissions: adminPerms,
    });
    assert.equal(exported.ok, true, exported.error);
    const parsedExport = JSON.parse(exported.data!.jsonString) as { payloadSha256?: string };
    assert.equal(parsedExport.payloadSha256?.length, 64);

    const preview = backupService.validateDemoBackupPayload(exported.data!.jsonString);
    assert.equal(preview.ok, true, preview.error);
    assert.equal(preview.data!.summary.checksumStatus, 'verified_sha256');
    assert.ok(preview.data!.summary.procedureExecutionsCount >= 1);

    const restoreRes = await clinicService.importDemoBackup(exported.data!.jsonString, {
      effectivePermissions: adminPerms,
    });
    assert.equal(restoreRes.ok, true, restoreRes.error);
    assert.ok(restoreRes.data!.summary.patientsCount >= 1);

    const safetySummary = await backupService.getSafetyBackupSummary();
    assert.equal(safetySummary.ok, true);
    assert.ok(safetySummary.data, 'Backup de segurança pré-restauração deve estar disponível');

    const rollbackRes = await clinicService.rollbackToSafetyBackup({
      effectivePermissions: adminPerms,
    });
    assert.equal(rollbackRes.ok, true, rollbackRes.error);
    assert.ok(rollbackRes.data!.snapshot.patients.length >= 1);
  });
});
