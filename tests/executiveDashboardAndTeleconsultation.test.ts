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
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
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
  validateDashboardPeriodRange,
} from '@/src/domain/analytics/executiveDashboardRules';
import { computePreviousComparisonPeriod } from '@/src/domain/analytics/kpiCatalogAndComparisonRules';
import { validateAppointmentInput } from '@/src/domain/appointmentRules';
import { classifyPatientAge } from '@/src/domain/patientValidation';
import { validateStoreReferentialIntegrity } from '@/src/domain/storeIntegrityRules';
import {
  TELECONSULTATION_HTTPS_TRUST_NOTICE,
  TELECONSULTATION_LINK_OPEN_NOTICE,
  buildTeleconsultationCopyText,
  inspectSafeTeleconsultationUrl,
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

  it('8. HT-BUG-CZ-003: rejeita períodos customizados ausentes, inválidos e invertidos em pt-BR sem fallback silencioso para 30 dias', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const today = getTodayIsoDate(snap.clinic.timezone);
    const adminPerms = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: true,
    });
    const recepPerms = resolveEffectivePermissions({
      roleCode: 'receptionist',
      hasClinicalCareLink: false,
    });

    // Casos de validação explícita em pt-BR
    const missingBoth = validateDashboardPeriodRange({
      preset: 'custom',
      customStart: '',
      customEnd: '',
      todayIso: today,
    });
    assert.equal(missingBoth.valid, false);
    assert.equal(missingBoth.errorCode, 'missing_both');
    assert.ok(
      missingBoth.errorMessage &&
        missingBoth.errorMessage.includes('Informe a data inicial e a data final')
    );
    assert.ok(missingBoth.fieldErrors?.start && missingBoth.fieldErrors?.end);

    const missingStart = validateDashboardPeriodRange({
      preset: 'custom',
      customStart: '',
      customEnd: '2026-12-10',
      todayIso: today,
    });
    assert.equal(missingStart.valid, false);
    assert.equal(missingStart.errorCode, 'missing_start');
    assert.ok(missingStart.fieldErrors?.start);
    assert.equal(missingStart.fieldErrors?.end, undefined);

    const missingEnd = validateDashboardPeriodRange({
      preset: 'custom',
      customStart: '2026-12-01',
      customEnd: '',
      todayIso: today,
    });
    assert.equal(missingEnd.valid, false);
    assert.equal(missingEnd.errorCode, 'missing_end');
    assert.ok(missingEnd.fieldErrors?.end);

    const invalidCalendarDate = validateDashboardPeriodRange({
      preset: 'custom',
      customStart: '2026-02-30',
      customEnd: '2026-03-05',
      todayIso: today,
    });
    assert.equal(invalidCalendarDate.valid, false);
    assert.equal(invalidCalendarDate.errorCode, 'invalid_start');
    assert.ok(invalidCalendarDate.errorMessage?.includes('inválida'));

    const reversedRange = validateDashboardPeriodRange({
      preset: 'custom',
      customStart: '2026-12-20',
      customEnd: '2026-12-10',
      todayIso: today,
    });
    assert.equal(reversedRange.valid, false);
    assert.equal(reversedRange.errorCode, 'reversed_range');
    assert.ok(reversedRange.errorMessage?.includes('posterior à data final'));
    assert.equal(reversedRange.periodStart, undefined);
    assert.equal(reversedRange.periodEnd, undefined);

    // Período comparativo anterior jamais quebra nem substitui datas inválidas/invertidas
    const prevInvalid = computePreviousComparisonPeriod('2026-12-20', '2026-12-10');
    assert.equal(prevInvalid.isValid, false);
    assert.equal(prevInvalid.previousStart, '');
    assert.equal(prevInvalid.previousEnd, '');
    assert.equal(prevInvalid.durationDays, 0);

    const prevValid = computePreviousComparisonPeriod('2026-12-10', '2026-12-19');
    assert.equal(prevValid.isValid, true);
    assert.equal(prevValid.durationDays, 10);
    assert.equal(prevValid.previousStart, '2026-11-30');
    assert.equal(prevValid.previousEnd, '2026-12-09');

    // Modelo computado jamais exibe indicadores enganosos nem recorre aos últimos 30 dias
    const invalidModel = computeExecutiveDashboardModel({
      snapshot: snap,
      filters: {
        periodStart: '2026-12-20',
        periodEnd: '2026-12-10',
        professionalId: 'all',
        serviceLocationId: 'all',
        payerType: 'all',
      },
      todayIso: today,
      effectivePermissions: adminPerms,
    });
    assert.equal(invalidModel.periodValidation.valid, false);
    assert.equal(invalidModel.previousPeriodStart, '');
    assert.equal(invalidModel.previousPeriodEnd, '');
    assert.equal(invalidModel.cardsById.period_attendance_summary.value, 'Período inválido');
    assert.equal(invalidModel.cardsById.period_attendance_summary.dataBasis, 'indisponivel');
    assert.equal(invalidModel.cardsById.period_attendance_summary.variation, null);
    assert.equal(invalidModel.cardsById.monthly_billing.value, 'Período inválido');

    // Navegação filtrada não propaga parâmetros de data inválidos ou invertidos
    const invalidDrilldown = buildFilteredDrilldownRoute('/financeiro', {
      periodStart: '2026-12-20',
      periodEnd: '2026-12-10',
      professionalId: 'all',
      serviceLocationId: 'all',
      payerType: 'particular',
    });
    assert.equal(invalidDrilldown.includes('inicio='), false);
    assert.equal(invalidDrilldown.includes('fim='), false);
    assert.ok(invalidDrilldown.includes('pagador=particular'));

    // Preferências de usuário e restrições RBAC continuam íntegras
    const prefRes = await analyticsService.saveDashboardPreferences(
      {
        profileView: 'gestor',
        visibleCardIds: ['period_attendance_summary', 'monthly_billing'],
        defaultPeriodDays: 30,
      },
      {
        organizationId: snap.selectedOrganizationId,
        userId: 'user-date-test',
        effectivePermissions: adminPerms,
      }
    );
    assert.equal(prefRes.ok, true);
    const refreshed = (await clinicService.loadSnapshot()).data!;
    const recepResolved = resolveUserDashboardPreferences({
      snapshot: refreshed,
      userId: 'user-date-test',
      effectivePermissions: recepPerms,
    });
    assert.equal(recepResolved.visibleCardIds.includes('monthly_billing'), false);
    assert.equal(recepResolved.visibleCardIds.includes('period_attendance_summary'), true);
  });

  it('9. HT-TEC-CZ-001: rejeita combinações contraditórias de tipo/modalidade/metadados no domínio, serviço local, backup e API REST (POST e PATCH)', async () => {
    const snap = (await clinicService.loadSnapshot()).data!;
    const patient = snap.patients[0];
    const prof = snap.professionals[0];
    const date = nextWeekdayIso(getTodayIsoDate(snap.clinic.timezone), 16);

    // 1. Domínio: tipo teleconsulta + modalidade presencial -> rejeitado
    const contraTypePresencial = validateAppointmentInput(
      {
        patientId: patient.id,
        professionalId: prof.id,
        date,
        startTime: '11:00',
        endTime: '11:30',
        type: 'teleconsulta',
        modality: 'presencial',
        status: 'agendado',
        notes: 'Contradição',
      },
      snap.appointments
    );
    assert.ok(Object.keys(contraTypePresencial.errors).length > 0);
    assert.ok(contraTypePresencial.errors.modality);

    // 2. Domínio: cirurgia + modalidade teleconsulta -> rejeitado
    const contraCirurgiaTele = validateAppointmentInput(
      {
        patientId: patient.id,
        professionalId: prof.id,
        date,
        startTime: '11:00',
        endTime: '11:30',
        type: 'cirurgia',
        modality: 'teleconsulta',
        status: 'agendado',
        notes: 'Cirurgia remota inválida',
        teleconsultation: {
          meetingUrl: 'https://meet.google.com/abc-defg-hij',
          patientConsentRecorded: true,
          guardianParticipation: false,
        },
      },
      snap.appointments
    );
    assert.ok(Object.keys(contraCirurgiaTele.errors).length > 0);
    assert.ok(contraCirurgiaTele.errors.modality);

    // 3. Domínio e serviço local: presencial + metadados de teleconsulta -> rejeitado
    const contraPresencialMeta = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: prof.id,
      date,
      startTime: '11:00',
      endTime: '11:30',
      type: 'consulta',
      modality: 'presencial',
      status: 'agendado',
      notes: 'Presencial com link indevido',
      teleconsultation: {
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        patientConsentRecorded: false,
        guardianParticipation: false,
      },
    });
    assert.equal(contraPresencialMeta.ok, false);
    assert.ok(contraPresencialMeta.error?.toLowerCase().includes('presenciais'));

    // 4. Serviço local: teleconsulta ativa sem metadados -> rejeitado
    const missingMetaActive = await clinicService.createAppointment({
      patientId: patient.id,
      professionalId: prof.id,
      date,
      startTime: '11:00',
      endTime: '11:30',
      type: 'teleconsulta',
      modality: 'teleconsulta',
      status: 'agendado',
      notes: 'Sem link',
    });
    assert.equal(missingMetaActive.ok, false);

    // 5. Backend REST API (POST e PATCH com validação de estado mesclado)
    const backend = createTeleconsultationTestBackend();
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
    const headers = { 'Content-Type': 'application/json' };

    try {
      // POST: tipo teleconsulta + modality presencial -> 422
      const postContra1 = await fetch(`${baseUrl}/api/v1/appointments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          patientId: BACKEND_IDS.patA,
          professionalId: BACKEND_IDS.profA,
          date: '2026-12-22',
          startTime: '09:00',
          endTime: '09:30',
          type: 'teleconsulta',
          modality: 'presencial',
        }),
      });
      assert.equal(postContra1.status, 422);

      // POST: cirurgia + modality teleconsulta -> 422
      const postContra2 = await fetch(`${baseUrl}/api/v1/appointments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          patientId: BACKEND_IDS.patA,
          professionalId: BACKEND_IDS.profA,
          date: '2026-12-22',
          startTime: '09:00',
          endTime: '09:30',
          type: 'cirurgia',
          modality: 'teleconsulta',
          teleconsultation: {
            meetingUrl: 'https://meet.google.com/abc-defg-hij',
            patientConsentRecorded: true,
            guardianParticipation: false,
          },
        }),
      });
      assert.equal(postContra2.status, 422);

      // POST: presencial + metadados de teleconsulta -> 422
      const postContra3 = await fetch(`${baseUrl}/api/v1/appointments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          patientId: BACKEND_IDS.patA,
          professionalId: BACKEND_IDS.profA,
          date: '2026-12-22',
          startTime: '09:00',
          endTime: '09:30',
          type: 'consulta',
          modality: 'presencial',
          teleconsultation: {
            meetingUrl: 'https://meet.google.com/abc-defg-hij',
            patientConsentRecorded: true,
            guardianParticipation: false,
          },
        }),
      });
      assert.equal(postContra3.status, 422);

      // Cria teleconsulta válida (201) para testar PATCH mesclado
      const okTeleRes = await fetch(`${baseUrl}/api/v1/appointments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          patientId: BACKEND_IDS.patA,
          professionalId: BACKEND_IDS.profA,
          date: '2026-12-22',
          startTime: '10:00',
          endTime: '10:30',
          type: 'teleconsulta',
          modality: 'teleconsulta',
          teleconsultation: {
            meetingUrl: 'https://meet.google.com/abc-defg-hij',
            patientConsentRecorded: true,
            guardianParticipation: false,
          },
        }),
      });
      assert.equal(okTeleRes.status, 201);
      const okTele = ((await okTeleRes.json()) as { data: { id: string; rowVersion: number } }).data;

      // PATCH contraditório: trocar apenas modality para presencial mantendo type='teleconsulta' -> 422
      const patchContraMod = await fetch(`${baseUrl}/api/v1/appointments/${okTele.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          modality: 'presencial',
          expectedRowVersion: okTele.rowVersion,
        }),
      });
      assert.equal(patchContraMod.status, 422);

      // PATCH contraditório: trocar type para cirurgia mantendo modality='teleconsulta' -> 422
      const patchContraCirurgia = await fetch(`${baseUrl}/api/v1/appointments/${okTele.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          type: 'cirurgia',
          expectedRowVersion: okTele.rowVersion,
        }),
      });
      assert.equal(patchContraCirurgia.status, 422);

      // PATCH contraditório: apagar teleconsultation em teleconsulta ativa -> 422
      const patchClearActive = await fetch(`${baseUrl}/api/v1/appointments/${okTele.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          teleconsultation: null,
          expectedRowVersion: okTele.rowVersion,
        }),
      });
      assert.equal(patchClearActive.status, 422);

      // PATCH legítimo: converter teleconsulta para consulta presencial limpa teleconsultation -> 200
      const patchSwitchPresencial = await fetch(`${baseUrl}/api/v1/appointments/${okTele.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          type: 'consulta',
          modality: 'presencial',
          expectedRowVersion: okTele.rowVersion,
        }),
      });
      assert.equal(patchSwitchPresencial.status, 200);
      const switched = (
        (await patchSwitchPresencial.json()) as {
          data: { id: string; rowVersion: number; modality: string; teleconsultation?: unknown };
        }
      ).data;
      assert.equal(switched.modality, 'presencial');
      assert.equal(switched.teleconsultation, undefined);

      // PATCH contraditório em consulta presencial: enviar metadados sem mudar modalidade -> 422
      const patchAddMetaToPresencial = await fetch(`${baseUrl}/api/v1/appointments/${switched.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          teleconsultation: {
            meetingUrl: 'https://meet.google.com/abc-defg-hij',
            patientConsentRecorded: true,
            guardianParticipation: false,
          },
          expectedRowVersion: switched.rowVersion,
        }),
      });
      assert.equal(patchAddMetaToPresencial.status, 422);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('10. HT-TEC-CZ-001: preserva registros históricos/cancelados legados, bloqueia reativação sem metadados, valida backup e confirma migração 023 sem alterar 022', async () => {
    const storeRes = await clinicStoreRepository.getStore();
    assert.equal(storeRes.ok, true);
    const store = structuredClone(storeRes.data!);
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const patientId = store.patients[0].id;
    const professionalId = store.professionals[0].id;

    // Registro histórico concluído e cancelado sem teleconsultation legado -> integridade preserva
    const legacyDoneId = 'appt-legacy-tele-concluido';
    const legacyCanceledId = 'appt-legacy-tele-cancelado';
    store.appointments.push(
      {
        id: legacyDoneId,
        organizationId: orgId,
        clinicId,
        patientId,
        professionalId,
        date: '2026-10-05',
        startTime: '09:00',
        endTime: '09:30',
        type: 'teleconsulta',
        modality: 'teleconsulta',
        status: 'concluido',
        notes: 'Histórico legado sem metadados de link',
        createdAt: '2026-10-05T09:00:00.000Z',
        updatedAt: '2026-10-05T09:30:00.000Z',
      },
      {
        id: legacyCanceledId,
        organizationId: orgId,
        clinicId,
        patientId,
        professionalId,
        date: '2026-10-06',
        startTime: '10:00',
        endTime: '10:30',
        type: 'teleconsulta',
        modality: 'teleconsulta',
        status: 'cancelado',
        notes: 'Cancelado legado sem link',
        createdAt: '2026-10-06T10:00:00.000Z',
        updatedAt: '2026-10-06T10:05:00.000Z',
      }
    );

    const legacyIntegrity = validateStoreReferentialIntegrity(store);
    assert.equal(legacyIntegrity.valid, true, legacyIntegrity.errors.join('; '));

    // Salva store com registros legados e valida edição de observação sem reativação
    await clinicStoreRepository.saveStore(store);
    const editCanceledNotes = await clinicService.updateAppointment(legacyCanceledId, {
      patientId,
      professionalId,
      date: '2026-10-06',
      startTime: '10:00',
      endTime: '10:30',
      type: 'teleconsulta',
      modality: 'teleconsulta',
      status: 'cancelado',
      notes: 'Observação administrativa atualizada em registro cancelado',
    });
    assert.equal(editCanceledNotes.ok, true, editCanceledNotes.error);

    // Bloqueia reativação do cancelado legado sem informar link HTTPS válido
    const reactivateWithoutUrl = await clinicService.updateAppointment(legacyCanceledId, {
      patientId,
      professionalId,
      date: nextWeekdayIso(getTodayIsoDate('America/Maceio'), 18),
      startTime: '10:00',
      endTime: '10:30',
      type: 'teleconsulta',
      modality: 'teleconsulta',
      status: 'agendado',
      notes: 'Tentativa de reativar sem link',
    });
    assert.equal(reactivateWithoutUrl.ok, false);

    // Mesmo em agendamento cancelado, URL insegura (ex.: IP literal ou javascript:) é rejeitada
    const unsafeOnCanceled = validateTeleconsultationInput({
      modality: 'teleconsulta',
      appointmentType: 'teleconsulta',
      appointmentStatus: 'cancelado',
      teleconsultation: {
        meetingUrl: 'https://127.0.0.1/sala',
        patientConsentRecorded: false,
        guardianParticipation: false,
      },
    });
    assert.ok(unsafeOnCanceled.errors.teleconsultationUrl);

    // Integridade de backup rejeita contradições
    const contradictoryStore1 = structuredClone(store);
    contradictoryStore1.appointments.push({
      id: 'appt-contra-backup-1',
      organizationId: orgId,
      clinicId,
      patientId,
      professionalId,
      date: '2026-12-10',
      startTime: '15:00',
      endTime: '15:30',
      type: 'teleconsulta',
      modality: 'presencial',
      status: 'agendado',
      notes: 'Backup contraditório',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    });
    const resContra1 = validateStoreReferentialIntegrity(contradictoryStore1);
    assert.equal(resContra1.valid, false);

    const contradictoryStore2 = structuredClone(store);
    contradictoryStore2.appointments.push({
      id: 'appt-contra-backup-2',
      organizationId: orgId,
      clinicId,
      patientId,
      professionalId,
      date: '2026-12-10',
      startTime: '16:00',
      endTime: '16:30',
      type: 'consulta',
      modality: 'presencial',
      status: 'agendado',
      notes: 'Presencial com link no backup',
      teleconsultation: {
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        patientConsentRecorded: false,
        guardianParticipation: false,
      },
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    });
    const resContra2 = validateStoreReferentialIntegrity(contradictoryStore2);
    assert.equal(resContra2.valid, false);

    // Verifica arquivo da migração 023 (sem alterar 022)
    const mig023Path = path.resolve(
      process.cwd(),
      'database/migrations/023_teleconsultation_integrity_and_url_constraints.sql'
    );
    const mig023Sql = fs.readFileSync(mig023Path, 'utf8');
    assert.ok(mig023Sql.includes('chk_appointments_type_modality_consistency'));
    assert.ok(mig023Sql.includes('chk_appointments_teleconsultation_integrity_v2'));
    assert.ok(mig023Sql.includes('NOT VALID'));
    assert.ok(mig023Sql.includes('PROCEDIMENTO DE ROLLBACK'));
    assert.ok(mig023Sql.includes("type = 'cirurgia' AND modality = 'teleconsulta'"));
  });

  it('11. HT-TEC-CZ-002: validação endurecida de URLs externas rejeita IPs, hosts locais, credenciais e ambiguidades, preserva links legítimos e exibe domínio real sem efetuar fetch', () => {
    // Garante que nenhuma requisição de rede (fetch) é disparada durante validação/inspeção
    const originalFetch = globalThis.fetch;
    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      throw new Error('fetch não deve ser chamado ao validar URL de teleconsulta');
    }) as typeof fetch;

    try {
      // Links legítimos preservados com extração exata do hostname real
      const validCases: Array<{ url: string; expectedHost: string }> = [
        { url: 'https://meet.google.com/abc-defg-hij', expectedHost: 'meet.google.com' },
        { url: 'https://us02web.zoom.us/j/123456789?pwd=xyz', expectedHost: 'us02web.zoom.us' },
        { url: 'https://meet.jit.si/ClinorbeSala01', expectedHost: 'meet.jit.si' },
        {
          url: 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc',
          expectedHost: 'teams.microsoft.com',
        },
        { url: 'https://video.clinica-exemplo.com.br:8443/sala/42', expectedHost: 'video.clinica-exemplo.com.br' },
      ];
      for (const tc of validCases) {
        const res = validateTeleconsultationUrl(tc.url);
        assert.equal(res.valid, true, `URL legítima deveria ser aceita: ${tc.url} (${res.error})`);
        assert.equal(res.hostname, tc.expectedHost);
        const inspected = inspectSafeTeleconsultationUrl(tc.url);
        assert.ok(inspected);
        assert.equal(inspected.hostname, tc.expectedHost);
      }

      // Links inseguros, locais, IPs literais, credenciais ou ambíguos -> todos rejeitados
      const rejectedUrls = [
        'https:meet.google.com/abc',
        'https:///meet.google.com/abc',
        '//meet.google.com/abc',
        'ftp://meet.google.com/abc',
        'vbscript:msgbox(1)',
        'blob:https://meet.google.com/abc',
        'https://user:pass@meet.google.com/abc',
        'https://@meet.google.com/abc',
        'https://meet.google.com@evil.example/abc',
        'https://evil.com\\@meet.google.com/abc',
        'https://%6c%6f%63%61%6c%68%6f%73%74/sala',
        'https://meet.google.com/\u202esala',
        'https://127.0.0.1/sala',
        'https://192.168.1.10/sala',
        'https://10.0.0.5/sala',
        'https://169.254.169.254/latest',
        'https://2130706433/sala',
        'https://0x7f000001/sala',
        'https://0177.0.0.1/sala',
        'https://[::1]/sala',
        'https://[2001:db8::1]/sala',
        'https://localhost/sala',
        'https://app.localhost/sala',
        'https://sala.local/a',
        'https://sala.internal/a',
        'https://metadata.google.internal/a',
        'https://sala.lan/a',
        'https://sala.home.arpa/a',
        'https://intranet/sala',
        'https://meet.google.com./sala',
        'https://meet.google.com:99999/sala',
        'https://xn--meet-abc.com/sala',
        'https://m\u0435\u0435t.google.com/sala',
      ];
      for (const bad of rejectedUrls) {
        const res = validateTeleconsultationUrl(bad);
        assert.equal(res.valid, false, `URL insegura/ambígua deveria ser rejeitada: ${bad}`);
        assert.equal(inspectSafeTeleconsultationUrl(bad), null);
      }

      // Texto copiado exibe claramente o domínio real de destino e aviso de confiabilidade HTTPS
      const copyText = buildTeleconsultationCopyText({
        appointment: {
          date: '2026-12-22',
          startTime: '14:00',
          endTime: '14:30',
          type: 'teleconsulta',
          modality: 'teleconsulta',
          teleconsultation: {
            meetingUrl: 'https://meet.google.com/abc-defg-hij',
            platformLabel: 'Google Meet',
            patientConsentRecorded: true,
            guardianParticipation: false,
          },
        },
        patientName: 'Paciente Exemplo',
        professionalName: 'Dra. Helena',
        clinicName: 'Clinorbe Demo',
      });
      assert.ok(copyText.includes('Domínio real de destino: meet.google.com'));
      assert.ok(copyText.includes('HTTPS protege o tráfego, mas não garante a confiabilidade do destino'));
      assert.ok(TELECONSULTATION_HTTPS_TRUST_NOTICE.includes('não garante por si só'));
      assert.ok(TELECONSULTATION_LINK_OPEN_NOTICE.includes('não altera o status'));
      assert.equal(fetchCalled, false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
