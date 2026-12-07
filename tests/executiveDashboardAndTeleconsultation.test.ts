/**
 * Clinorbe — I014 + I015 Recovery Tests (v0.12.28–v0.12.29)
 *
 * Valida:
 * - I014 (Painel Executivo):
 *   1. Personalização com pré-visualização, Salvar/Cancelar explícitos e isolamento por usuário/organização.
 *   2. Enforcement de RBAC impedindo divulgação de indicadores financeiros/clínicos restritos.
 *   3. Aceite parcial de orçamentos (sem contagem duplicada de revisões substituídas).
 *   4. Separação entre receita de clínica parceira e remuneração profissional, rentabilidade estimada vs apurada,
 *      filtros (período, profissional, local, pagador), comparação de período anterior e links filtrados.
 *   5. Bloqueio explícito em backend_dev sem fallback silencioso para LocalStorage.
 * - I015 (Teleconsulta Básica):
 *   6. Validação estrita de URL HTTPS (rejeita http, javascript, data, credenciais, espaços, >500 chars).
 *   7. Registro de paciente, profissional, data, horário, consentimento e participação de responsável
 *      (sem presumir maioridade quando data de nascimento está ausente).
 *   8. Cópia manual de detalhes e garantia de que abrir o link nunca altera comparecimento/status.
 *   9. Integração com fluxo de atendimento clínico (startEncounter -> evolução -> completeEncounter) e preservação.
 *  10. Backup, restauração e rejeição de backup corrompido com URL insegura ou preferência cross-tenant.
 *  11. API REST backend /api/v1/appointments com validação HTTP 422 para URLs não HTTPS e persistência.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, beforeEach, describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { deterministicUuidV5 } from '@/shared/deterministicUuid';
import { resolveEffectivePermissions } from '@/shared/rbacCatalog';
import { createDemoSeedData } from '@/src/data/seedData';
import {
  buildFilteredDrilldownRoute,
  computeExecutiveDashboardModel,
  getAllowedDashboardCardIds,
  resolveDashboardSectionPermissions,
  resolveUserDashboardPreferences,
} from '@/src/domain/analytics/executiveDashboardRules';
import { classifyPatientAge } from '@/src/domain/patientValidation';
import { validateStoreReferentialIntegrity } from '@/src/domain/storeIntegrityRules';
import {
  buildTeleconsultationCopyText,
  isSafeExternalHttpsHref,
  validateTeleconsultationInput,
  validateTeleconsultationUrl,
} from '@/src/domain/teleconsultationRules';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { DashboardCustomizationPanel } from '@/src/modules/dashboard/DashboardCustomizationPanel';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import { analyticsService } from '@/src/services/analyticsService';
import { clinicService } from '@/src/services/clinicService';
import { createHealthTechApp } from '@/server/src/app';
import { loadServerConfig } from '@/server/src/config/env';
import { InMemoryRelationalBackend } from '@/server/src/repositories/memory/inMemoryBackend';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import type { Budget } from '@/src/types/models';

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

const BACKEND_IDS = {
  orgA: deterministicUuidV5('i015-test:org-a'),
  clinicA: deterministicUuidV5('i015-test:clinic-a'),
  profA: deterministicUuidV5('i015-test:prof-a'),
  patA: deterministicUuidV5('i015-test:pat-a'),
};

function createTeleconsultationTestBackend(): InMemoryRelationalBackend {
  const now = '2026-12-01T10:00:00.000Z';
  return new InMemoryRelationalBackend({
    organizations: [
      {
        id: BACKEND_IDS.orgA,
        name: 'Clínica Demo I015',
        slug: 'clinica-i015',
        status: 'active',
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    clinics: [
      {
        id: BACKEND_IDS.clinicA,
        organizationId: BACKEND_IDS.orgA,
        name: 'Unidade I015',
        tradeName: 'Unidade I015',
        phone: '(82) 99999-1015',
        email: 'i015@example.com',
        address: 'Rua Teste I015, 100',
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
        id: BACKEND_IDS.profA,
        organizationId: BACKEND_IDS.orgA,
        clinicId: BACKEND_IDS.clinicA,
        name: 'Dra. Helena Tele',
        category: 'Odontologia',
        specialty: 'Odontologia',
        council: 'CRO',
        registrationNumber: 'CRO-AL 9999',
        phone: '(82) 99999-2020',
        email: 'helena@example.com',
        active: true,
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    patients: [
      {
        id: BACKEND_IDS.patA,
        organizationId: BACKEND_IDS.orgA,
        clinicId: BACKEND_IDS.clinicA,
        internalCode: 'PAC-1015',
        fullName: 'Paciente Teleconsulta API',
        birthDate: '1992-03-15',
        sex: 'feminino',
        phone: '(82) 98888-1015',
        email: 'paciente-i015@example.com',
        status: 'active',
        rowVersion: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
  });
}

describe('Clinorbe — I014 (Painel Executivo) + I015 (Teleconsulta Básica) (v0.12.28–v0.12.29)', () => {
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

  it('1. I014: DashboardCustomizationPanel renderiza Salvar/Cancelar/pré-visualização e isola preferências por (organização, usuário)', async () => {
    const snapRes = await clinicService.loadSnapshot();
    assert.equal(snapRes.ok, true);
    const snap = snapRes.data!;
    const adminPerms = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: true,
    });
    const today = getTodayIsoDate(snap.clinic.timezone);

    const initialPrefs = resolveUserDashboardPreferences({
      snapshot: snap,
      userId: 'user-a',
      effectivePermissions: adminPerms,
    });

    const computedModel = computeExecutiveDashboardModel({
      snapshot: snap,
      filters: {
        periodStart: addDaysToIsoDate(today, -29),
        periodEnd: today,
        professionalId: 'all',
        serviceLocationId: 'all',
        payerType: 'all',
      },
      todayIso: today,
      effectivePermissions: adminPerms,
    });

    const html = renderToStaticMarkup(
      React.createElement(DashboardCustomizationPanel, {
        open: true,
        onClose: () => undefined,
        preferences: initialPrefs,
        effectivePermissions: adminPerms,
        cardsById: computedModel.cardsById,
        serviceLocations: snap.serviceLocations ?? [],
        isBackendMode: false,
        onSavePreferences: async () => true,
      })
    );
    assert.ok(html.includes('Personalizar indicadores do Dashboard Executivo'));
    assert.ok(html.includes('Pré-visualização'));
    assert.ok(html.includes('Salvar personalização'));
    assert.ok(html.includes('Cancelar'));
    assert.ok(html.includes('Restaurar padrão'));

    // Salva preferências para user-a
    const saveA = await analyticsService.saveDashboardPreferences(
      {
        profileView: 'profissional_autonomo',
        visibleCardIds: ['period_attendance_summary', 'clinical_production'],
        defaultPeriodDays: 90,
        defaultPayerType: 'particular',
      },
      {
        organizationId: snap.selectedOrganizationId,
        userId: 'user-a',
        effectivePermissions: adminPerms,
      }
    );
    assert.equal(saveA.ok, true, saveA.error);

    // Salva preferências distintas para user-b na mesma organização
    const saveB = await analyticsService.saveDashboardPreferences(
      {
        profileView: 'financeiro',
        visibleCardIds: ['monthly_billing', 'receivables_portfolio'],
        defaultPeriodDays: 7,
        defaultPayerType: 'convenio',
      },
      {
        organizationId: snap.selectedOrganizationId,
        userId: 'user-b',
        effectivePermissions: adminPerms,
      }
    );
    assert.equal(saveB.ok, true, saveB.error);

    const refreshed = (await clinicService.loadSnapshot()).data!;
    const resolvedA = resolveUserDashboardPreferences({
      snapshot: refreshed,
      userId: 'user-a',
      effectivePermissions: adminPerms,
    });
    const resolvedB = resolveUserDashboardPreferences({
      snapshot: refreshed,
      userId: 'user-b',
      effectivePermissions: adminPerms,
    });

    assert.deepEqual(resolvedA.visibleCardIds, ['period_attendance_summary', 'clinical_production']);
    assert.equal(resolvedA.defaultPeriodDays, 90);
    assert.equal(resolvedA.defaultPayerType, 'particular');

    assert.deepEqual(resolvedB.visibleCardIds, ['monthly_billing', 'receivables_portfolio']);
    assert.equal(resolvedB.defaultPeriodDays, 7);
    assert.equal(resolvedB.defaultPayerType, 'convenio');

    // Bloqueio explícito em backend_dev (sem fallback silencioso para LocalStorage)
    setPersistenceModeOverrideForTests('backend_dev');
    const backendWrite = await analyticsService.saveDashboardPreferences(
      { defaultPeriodDays: 30 },
      {
        organizationId: snap.selectedOrganizationId,
        userId: 'user-a',
        effectivePermissions: adminPerms,
      }
    );
    assert.equal(backendWrite.ok, false);
    assert.ok(backendWrite.error && backendWrite.error.length > 10);
  });

  it('2. I014: RBAC restringe indicadores financeiros/clínicos para perfil recepção e impede divulgação de dados', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const recepcaoPerms = resolveEffectivePermissions({
      roleCode: 'receptionist',
      hasClinicalCareLink: false,
    });

    const allowedIds = getAllowedDashboardCardIds(recepcaoPerms);
    assert.equal(allowedIds.includes('monthly_billing'), false);
    assert.equal(allowedIds.includes('monthly_receipts'), false);
    assert.equal(allowedIds.includes('cash_result'), false);
    assert.equal(allowedIds.includes('receivables_portfolio'), false);
    assert.equal(allowedIds.includes('professional_remuneration'), false);
    assert.equal(allowedIds.includes('partner_clinic_revenue'), false);
    assert.equal(allowedIds.includes('profitability_comparison'), false);
    assert.equal(allowedIds.includes('clinical_production'), false);
    assert.equal(allowedIds.includes('period_attendance_summary'), true);

    const sections = resolveDashboardSectionPermissions(recepcaoPerms);
    assert.equal(sections.canViewFinancial, false);
    assert.equal(sections.canViewPricing, false);
    assert.equal(sections.canViewClinical, false);
    assert.equal(sections.canViewAgenda, true);

    // Mesmo se uma preferência salva trouxer cards financeiros/clínicos, resolveUserDashboardPreferences filtra por RBAC
    const tamperedSnap: ClinicDataSnapshot = {
      ...snap,
      userWorkspacePreferences: [
        ...(snap.userWorkspacePreferences ?? []),
        {
          id: 'pref-tampered-recep',
          organizationId: snap.selectedOrganizationId,
          userId: 'user-recepcao',
          defaultAgendaView: 'week',
          pinnedShortcuts: [],
          dashboardPreferences: {
            profileView: 'gestor',
            visibleCardIds: [
              'period_attendance_summary',
              'monthly_billing',
              'profitability_comparison',
              'clinical_production',
            ],
            cardOrder: [
              'period_attendance_summary',
              'monthly_billing',
              'profitability_comparison',
              'clinical_production',
            ],
            defaultPeriodDays: 30,
            updatedAt: new Date().toISOString(),
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    };

    const resolvedRecep = resolveUserDashboardPreferences({
      snapshot: tamperedSnap,
      userId: 'user-recepcao',
      effectivePermissions: recepcaoPerms,
    });
    assert.equal(resolvedRecep.visibleCardIds.includes('monthly_billing'), false);
    assert.equal(resolvedRecep.visibleCardIds.includes('profitability_comparison'), false);
    assert.equal(resolvedRecep.visibleCardIds.includes('clinical_production'), false);
    assert.equal(resolvedRecep.visibleCardIds.includes('period_attendance_summary'), true);
  });

  it('3. I014: contabiliza aceite parcial de orçamentos, exclui revisões substituídas, separa receita de clínica parceira e distingue lucro estimado vs apurado', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const today = getTodayIsoDate(snap.clinic.timezone);
    const periodStart = addDaysToIsoDate(today, -29);
    const patient = snap.patients[0];
    const prof = snap.professionals[0];

    const baseBudget: Budget = {
      id: 'bgt-rev1',
      organizationId: snap.selectedOrganizationId,
      clinicId: snap.selectedClinicId,
      code: 'ORC-TEST-001',
      patientId: patient.id,
      professionalId: prof.id,
      title: 'Reabilitação revisada',
      issueDate: today,
      validUntil: addDaysToIsoDate(today, 30),
      status: 'aceito',
      items: [],
      subtotalCents: 100000,
      itemDiscountsTotalCents: 0,
      globalDiscountCents: 0,
      netTotalCents: 100000,
      supersededByBudgetId: 'bgt-rev2',
      createdAt: `${today}T09:00:00.000Z`,
      updatedAt: `${today}T09:00:00.000Z`,
    };

    const partialBudget: Budget = {
      ...baseBudget,
      id: 'bgt-rev2',
      code: 'ORC-TEST-001-R2',
      supersededByBudgetId: undefined,
      versionNumber: 2,
      parentBudgetId: 'bgt-rev1',
      partialAcceptance: true,
      acceptedItemIds: ['item-1'],
      acceptedTotalCents: 40000,
      acceptedAt: `${today}T10:00:00.000Z`,
    };

    const customSnapshot: ClinicDataSnapshot = {
      ...snap,
      budgets: [baseBudget, partialBudget],
    };

    const adminPerms = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: true,
    });
    const model = computeExecutiveDashboardModel({
      snapshot: customSnapshot,
      filters: {
        periodStart,
        periodEnd: today,
        professionalId: 'all',
        serviceLocationId: 'all',
        payerType: 'all',
      },
      todayIso: today,
      effectivePermissions: adminPerms,
    });

    // Apenas a revisão vigente (bgt-rev2) deve ser contabilizada, e pelo valor parcialmente aceito (40000 cents = R$ 400,00)
    assert.equal(model.quotations.totalEligibleCount, 1);
    assert.equal(model.quotations.supersededExcludedCount, 1);
    assert.equal(model.quotations.partialAcceptedCount, 1);
    assert.equal(model.quotations.acceptedValueCents, 40000);
    assert.equal(model.quotations.acceptanceRatePercent, 100);

    const quoteCard = model.cardsById.quotation_acceptance;
    assert.ok(quoteCard.value.includes('100,00%'));
    assert.ok(quoteCard.detail.includes('400,00'));
    assert.equal(quoteCard.detail.includes('1.000,00'), false);
    assert.ok(quoteCard.formulaExplanation.length > 20);
    assert.ok(quoteCard.targetRoute.includes('inicio='));

    // Separação explícita de receita de clínica parceira vs remuneração profissional
    const remunCard = model.cardsById.professional_remuneration;
    const partnerCard = model.cardsById.partner_clinic_revenue;
    assert.notEqual(remunCard.label, partnerCard.label);
    assert.ok(partnerCard.formulaExplanation.toLowerCase().includes('parceir'));
    assert.equal(typeof model.partnerVsRemuneration.partnerClinicGrossRevenueCents, 'number');
    assert.equal(typeof model.partnerVsRemuneration.professionalCommissionsAccruedCents, 'number');

    // Rentabilidade estimada vs apurada separadas explicitamente
    assert.ok(model.profitability.methodologyNote.toLowerCase().includes('estimada'));
    assert.ok(model.profitability.methodologyNote.toLowerCase().includes('apurada'));
    assert.equal(typeof model.profitability.actualReceiptsCents, 'number');

    // Drill-down route builder inclui filtros ativos
    const url = buildFilteredDrilldownRoute('/financeiro', {
      periodStart,
      periodEnd: today,
      professionalId: prof.id,
      serviceLocationId: 'loc-1',
      payerType: 'particular',
    });
    assert.ok(url.includes(`profissional=${prof.id}`));
    assert.ok(url.includes('local=loc-1'));
    assert.ok(url.includes('pagador=particular'));
  });

  it('4. I015: validação estrita de URL HTTPS rejeita esquemas inseguros e valida participação de responsável/idade sem presumir maioridade', () => {
    // URLs válidas
    const valid = validateTeleconsultationUrl('https://meet.exemplo.com/clinorbe-sala-1');
    assert.equal(valid.valid, true);
    assert.equal(valid.normalizedUrl, 'https://meet.exemplo.com/clinorbe-sala-1');
    assert.equal(
      isSafeExternalHttpsHref('https://meet.exemplo.com/clinorbe-sala-1'),
      'https://meet.exemplo.com/clinorbe-sala-1'
    );

    // URLs rejeitadas
    const invalidUrls = [
      '',
      '   ',
      'http://meet.exemplo.com/sala',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'https://user:pass@meet.exemplo.com/sala',
      'https://meet.exemplo.com/sala com espaco',
      'https://localhost/sala',
      `https://meet.exemplo.com/${'a'.repeat(500)}`,
    ];
    for (const bad of invalidUrls) {
      const check = validateTeleconsultationUrl(bad);
      assert.equal(check.valid, false, `URL insegura deveria ser rejeitada: ${bad}`);
      assert.equal(isSafeExternalHttpsHref(bad), null);
    }

    // Responsável participante exige nome
    const missingGuardian = validateTeleconsultationInput({
      modality: 'teleconsulta',
      appointmentType: 'teleconsulta',
      teleconsultation: {
        meetingUrl: 'https://meet.exemplo.com/sala',
        patientConsentRecorded: true,
        guardianParticipation: true,
        guardianName: '   ',
      },
    });
    assert.ok(missingGuardian.errors.teleconsultationGuardianName);

    // Menor de idade conhecido sem responsável gera sinalização de atenção
    const minorCheck = validateTeleconsultationInput({
      modality: 'teleconsulta',
      appointmentType: 'teleconsulta',
      teleconsultation: {
        meetingUrl: 'https://meet.exemplo.com/sala-ped',
        patientConsentRecorded: true,
        guardianParticipation: false,
      },
      patient: { birthDate: '2018-05-10' },
    });
    assert.equal(Object.keys(minorCheck.errors).length, 0);
    assert.equal(minorCheck.requiresGuardianAttention, true);

    // Data de nascimento ausente jamais presume maioridade
    const unknownAge = classifyPatientAge(undefined);
    assert.equal(unknownAge.status, 'unknown');
    assert.equal(unknownAge.isKnownAdult, false);
  });

  it('5. I015: agendamento de teleconsulta, cópia manual, fluxo clínico (iniciar -> evolução -> concluir) sem alterar status ao abrir link', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patient = snap.patients[0];
    const prof = snap.professionals[0];
    const date = nextWeekdayIso(getTodayIsoDate(snap.clinic.timezone), 12);

    // Rejeita criação com HTTP inseguro
    const badRes = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: prof.id,
      date,
      startTime: '10:00',
      endTime: '10:30',
      type: 'teleconsulta',
      modality: 'teleconsulta',
      status: 'agendado',
      notes: 'Tentativa insegura',
      teleconsultation: {
        meetingUrl: 'http://inseguro.exemplo.com/sala',
        patientConsentRecorded: true,
        guardianParticipation: false,
      },
    });
    assert.equal(badRes.ok, false);
    assert.ok(badRes.error?.toLowerCase().includes('https'));

    // Cria teleconsulta válida com consentimento e responsável
    const createdRes = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: prof.id,
      date,
      startTime: '10:00',
      endTime: '10:30',
      type: 'teleconsulta',
      modality: 'teleconsulta',
      status: 'agendado',
      notes: 'Retorno de orientação remota',
      teleconsultation: {
        meetingUrl: 'https://meet.exemplo.com/clinorbe-1015',
        platformLabel: 'Google Meet',
        patientConsentRecorded: true,
        patientConsentNotes: 'Consentimento registrado verbalmente',
        guardianParticipation: true,
        guardianName: 'Maria Responsável',
        guardianRelationship: 'Mãe',
        notes: 'Entrar 5 min antes.',
      },
    });
    assert.equal(createdRes.ok, true, createdRes.error);
    const appt = createdRes.data!;
    assert.equal(appt.modality, 'teleconsulta');
    assert.equal(appt.type, 'teleconsulta');
    assert.equal(appt.teleconsultation?.meetingUrl, 'https://meet.exemplo.com/clinorbe-1015');
    assert.equal(appt.teleconsultation?.patientConsentRecorded, true);
    assert.equal(appt.teleconsultation?.guardianName, 'Maria Responsável');

    // Cópia manual de detalhes e validação de link seguro não alteram status
    const copyText = buildTeleconsultationCopyText({
      appointment: appt,
      patientName: patient.fullName,
      professionalName: prof.name,
      clinicName: snap.clinic.tradeName,
    });
    assert.ok(copyText.includes('https://meet.exemplo.com/clinorbe-1015'));
    assert.ok(copyText.includes('Maria Responsável'));
    assert.ok(copyText.includes('compartilhe manualmente'));
    assert.equal(
      isSafeExternalHttpsHref(appt.teleconsultation?.meetingUrl),
      'https://meet.exemplo.com/clinorbe-1015'
    );

    const stillScheduled = (await clinicService.loadSnapshot()).data!.appointments.find(
      (a) => a.id === appt.id
    )!;
    assert.equal(stillScheduled.status, 'agendado');

    // Fluxo clínico integrado: iniciar -> evolução vinculada -> concluir
    const adminPerms = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: true,
    });
    const startRes = await clinicService.startEncounter(appt.id, {
      actorUserId: 'user-demo-admin',
      actorProfessionalId: prof.id,
      actorName: prof.name,
      effectivePermissions: adminPerms,
    });
    assert.equal(startRes.ok, true, startRes.error);
    assert.equal(startRes.data!.status, 'em_atendimento');
    assert.equal(startRes.data!.modality, 'teleconsulta');
    assert.equal(
      startRes.data!.teleconsultation?.meetingUrl,
      'https://meet.exemplo.com/clinorbe-1015'
    );

    const noteRes = await clinicService.saveClinicalNote({
      input: {
        patientId: patient.id,
        professionalId: prof.id,
        appointmentId: appt.id,
        dateTime: `${date}T10:05`,
        reason: 'Teleconsulta de acompanhamento',
        evolutionDescription: 'Paciente refere boa evolução clínica à distância.',
        conduct: 'Manter orientações e retorno presencial se necessário.',
        guidance: 'Sinais de alerta orientados.',
        complementaryNotes: '',
      },
      finalize: true,
    });
    assert.equal(noteRes.ok, true, noteRes.error);
    assert.equal(noteRes.data!.appointmentId, appt.id);

    const completeRes = await clinicService.completeEncounter(appt.id, {
      actorUserId: 'user-demo-admin',
      actorProfessionalId: prof.id,
      actorName: prof.name,
      effectivePermissions: adminPerms,
    });
    assert.equal(completeRes.ok, true, completeRes.error);
    assert.equal(completeRes.data!.status, 'concluido');
    assert.equal(completeRes.data!.modality, 'teleconsulta');
    assert.equal(
      completeRes.data!.teleconsultation?.meetingUrl,
      'https://meet.exemplo.com/clinorbe-1015'
    );
  });

  it('6. I014 + I015: backup inclui preferências de painel e teleconsulta, restaura com integridade e rejeita backup com URL insegura', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const adminPerms = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: true,
    });
    const patient = snap.patients[0];
    const prof = snap.professionals[0];
    const date = nextWeekdayIso(getTodayIsoDate(snap.clinic.timezone), 14);

    // Salva preferência de painel isolada + teleconsulta
    const prefSave = await analyticsService.saveDashboardPreferences(
      {
        profileView: 'gestor',
        visibleCardIds: ['period_attendance_summary', 'quotation_acceptance'],
        defaultPeriodDays: 30,
      },
      {
        organizationId: snap.selectedOrganizationId,
        userId: 'user-backup-test',
        effectivePermissions: adminPerms,
      }
    );
    assert.equal(prefSave.ok, true, prefSave.error);

    const teleRes = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: prof.id,
      date,
      startTime: '14:00',
      endTime: '14:40',
      type: 'teleconsulta',
      modality: 'teleconsulta',
      status: 'confirmado',
      notes: 'Backup teleconsulta',
      teleconsultation: {
        meetingUrl: 'https://video.clinorbe-exemplo.org/room/abc',
        patientConsentRecorded: true,
        guardianParticipation: false,
      },
    });
    assert.equal(teleRes.ok, true, teleRes.error);

    // Exporta backup
    const exported = await clinicService.exportDemoBackup({
      effectivePermissions: adminPerms,
    });
    assert.equal(exported.ok, true, exported.error);
    const jsonString = exported.data!.jsonString;

    // Restaura backup e valida preservação integral
    const restored = await clinicService.importDemoBackup(jsonString, {
      effectivePermissions: adminPerms,
    });
    assert.equal(restored.ok, true, restored.error);

    const afterStore = (await clinicStoreRepository.getStore()).data!;
    const restoredTele = afterStore.appointments.find((a) => a.id === teleRes.data!.id);
    assert.equal(restoredTele?.modality, 'teleconsulta');
    assert.equal(
      restoredTele?.teleconsultation?.meetingUrl,
      'https://video.clinorbe-exemplo.org/room/abc'
    );
    const restoredPref = (afterStore.userWorkspacePreferences ?? []).find(
      (p) => p.userId === 'user-backup-test'
    );
    assert.deepEqual(restoredPref?.dashboardPreferences?.visibleCardIds, [
      'period_attendance_summary',
      'quotation_acceptance',
    ]);

    // Corrompe URL para javascript: na validação de integridade -> deve rejeitar
    const tamperedStore = structuredClone(afterStore);
    const target = tamperedStore.appointments.find((a) => a.id === teleRes.data!.id)!;
    target.teleconsultation!.meetingUrl = 'javascript:alert(1)';
    const integrity = validateStoreReferentialIntegrity(tamperedStore);
    assert.equal(integrity.valid, false);
    assert.ok(integrity.errors.some((e) => e.toLowerCase().includes('teleconsulta')));
  });

  it('7. I015: API REST backend /api/v1/appointments persiste teleconsulta HTTPS e retorna 422 para URL não HTTPS ou responsável sem nome', async () => {
    const backend = createTeleconsultationTestBackend();
    const baseConfig = loadServerConfig({
      NODE_ENV: 'test',
      APP_PERSISTENCE_MODE: 'backend_dev',
      API_HOST: '127.0.0.1',
      LOG_LEVEL: 'error',
    });
    const config = {
      ...baseConfig,
      dataApiEnabled: true,
    };
    const { app } = createHealthTechApp({
      config,
      backend,
      testContextResolver: () => ({
        organizationId: BACKEND_IDS.orgA,
        clinicId: BACKEND_IDS.clinicA,
        source: 'server_test_harness',
      }),
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const headers = { 'Content-Type': 'application/json' };

      // 1. Rejeita HTTP inseguro (422)
      const badHttp = await fetch(`${baseUrl}/api/v1/appointments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          patientId: BACKEND_IDS.patA,
          professionalId: BACKEND_IDS.profA,
          date: '2026-12-21',
          startTime: '09:00',
          endTime: '09:30',
          type: 'teleconsulta',
          modality: 'teleconsulta',
          teleconsultation: {
            meetingUrl: 'http://inseguro.exemplo.com/sala',
            patientConsentRecorded: true,
            guardianParticipation: false,
          },
        }),
      });
      assert.equal(badHttp.status, 422);

      // 2. Rejeita javascript: (422)
      const badJs = await fetch(`${baseUrl}/api/v1/appointments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          patientId: BACKEND_IDS.patA,
          professionalId: BACKEND_IDS.profA,
          date: '2026-12-21',
          startTime: '09:00',
          endTime: '09:30',
          type: 'teleconsulta',
          modality: 'teleconsulta',
          teleconsultation: {
            meetingUrl: 'javascript:alert(1)',
            patientConsentRecorded: true,
            guardianParticipation: false,
          },
        }),
      });
      assert.equal(badJs.status, 422);

      // 3. Rejeita responsável participante sem nome (422)
      const badGuardian = await fetch(`${baseUrl}/api/v1/appointments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          patientId: BACKEND_IDS.patA,
          professionalId: BACKEND_IDS.profA,
          date: '2026-12-21',
          startTime: '09:00',
          endTime: '09:30',
          type: 'teleconsulta',
          modality: 'teleconsulta',
          teleconsultation: {
            meetingUrl: 'https://meet.exemplo.com/sala-valida',
            patientConsentRecorded: true,
            guardianParticipation: true,
            guardianName: '',
          },
        }),
      });
      assert.equal(badGuardian.status, 422);

      // 4. Cria teleconsulta válida (201) e atualiza via PATCH preservando teleconsulta
      const okCreate = await fetch(`${baseUrl}/api/v1/appointments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          patientId: BACKEND_IDS.patA,
          professionalId: BACKEND_IDS.profA,
          date: '2026-12-21',
          startTime: '09:00',
          endTime: '09:30',
          type: 'teleconsulta',
          modality: 'teleconsulta',
          notes: 'Teleconsulta via API v1',
          teleconsultation: {
            meetingUrl: 'https://meet.exemplo.com/api-v1-sala',
            platformLabel: 'Jitsi',
            patientConsentRecorded: true,
            guardianParticipation: true,
            guardianName: 'Carlos Responsável',
            guardianRelationship: 'Pai',
          },
        }),
      });
      assert.equal(okCreate.status, 201);
      const createdBody = (await okCreate.json()) as {
        ok: boolean;
        data: {
          id: string;
          rowVersion: number;
          modality?: string;
          teleconsultation?: { meetingUrl: string; guardianName?: string };
        };
      };
      assert.equal(createdBody.ok, true);
      assert.equal(createdBody.data.modality, 'teleconsulta');
      assert.equal(
        createdBody.data.teleconsultation?.meetingUrl,
        'https://meet.exemplo.com/api-v1-sala'
      );
      assert.equal(createdBody.data.teleconsultation?.guardianName, 'Carlos Responsável');

      const okPatch = await fetch(`${baseUrl}/api/v1/appointments/${createdBody.data.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          status: 'confirmado',
          expectedRowVersion: createdBody.data.rowVersion,
        }),
      });
      assert.equal(okPatch.status, 200);
      const patchedBody = (await okPatch.json()) as {
        ok: boolean;
        data: { status: string; modality?: string; teleconsultation?: { meetingUrl: string } };
      };
      assert.equal(patchedBody.data.status, 'confirmado');
      assert.equal(patchedBody.data.modality, 'teleconsulta');
      assert.equal(
        patchedBody.data.teleconsultation?.meetingUrl,
        'https://meet.exemplo.com/api-v1-sala'
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
