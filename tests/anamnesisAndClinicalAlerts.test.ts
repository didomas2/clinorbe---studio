import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { resolveEffectivePermissions } from '@/shared/rbacCatalog';
import { SessionProvider } from '@/src/app/SessionContext';
import { ToastProvider } from '@/src/app/ToastContext';
import { createDemoSeedData } from '@/src/data/seedData';
import {
  buildUnifiedClinicalAlertsView,
  canEditClinicalAlerts,
  canViewClinicalAlerts,
} from '@/src/domain/anamnesisAndAlertsRules';
import { buildInitialResponsesForTemplate } from '@/src/domain/clinicalTemplateRules';
import { ClinicDataProvider } from '@/src/hooks/useClinicData';
import { setPersistenceModeOverrideForTests } from '@/src/lib/persistenceMode';
import { APP_STORAGE_KEY } from '@/src/lib/storage';
import { AnamnesisPanel } from '@/src/modules/clinical-records/AnamnesisPanel';
import { ClinicalAlertsPanel } from '@/src/modules/clinical-records/ClinicalAlertsPanel';
import { PatientProfilePage } from '@/src/modules/patients/PatientProfilePage';
import { LocalStorageClinicRepository } from '@/src/repositories/localStorageRepository';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import { backupService } from '@/src/services/backupService';
import { clinicService } from '@/src/services/clinicService';
import { StorageSchemaV1 } from '@/src/types/models';

const TEST_ORG_B_ID = '00000000-0000-4000-8000-00000000c901';
const TEST_CLINIC_B_ID = '00000000-0000-4000-8000-00000000c902';

function createMemoryStorageHarness() {
  let store: StorageSchemaV1 = createDemoSeedData();
  let failNextSaveMessage: string | null = null;

  const originalGetStore = clinicStoreRepository.getStore.bind(clinicStoreRepository);
  const originalInitializeIfEmpty =
    clinicStoreRepository.initializeIfEmpty.bind(clinicStoreRepository);
  const originalSaveStore = clinicStoreRepository.saveStore.bind(clinicStoreRepository);

  clinicStoreRepository.getStore = async () => ({
    ok: true,
    data: structuredClone(store),
  });

  clinicStoreRepository.initializeIfEmpty = async () => ({
    ok: true,
    data: structuredClone(store),
  });

  clinicStoreRepository.saveStore = async (next: StorageSchemaV1) => {
    if (failNextSaveMessage) {
      const msg = failNextSaveMessage;
      failNextSaveMessage = null;
      return { ok: false, error: msg };
    }
    store = structuredClone(next);
    return { ok: true, data: structuredClone(store) };
  };

  return {
    getRawStore: () => store,
    setRawStore: (next: StorageSchemaV1) => {
      store = structuredClone(next);
    },
    failNextSaveWith: (message: string) => {
      failNextSaveMessage = message;
    },
    restore: () => {
      clinicStoreRepository.getStore = originalGetStore;
      clinicStoreRepository.initializeIfEmpty = originalInitializeIfEmpty;
      clinicStoreRepository.saveStore = originalSaveStore;
    },
  };
}

describe('Clinorbe — HT-DEV-CZ-I005: Anamnese Unificada e Alertas Clínicos (v0.12.15)', () => {
  let harness: ReturnType<typeof createMemoryStorageHarness>;

  beforeEach(() => {
    setPersistenceModeOverrideForTests('demo_local');
    harness = createMemoryStorageHarness();
  });

  afterEach(() => {
    setPersistenceModeOverrideForTests(null);
    harness.restore();
  });

  it('1. disponibiliza modelos estruturados para todas as 5 especialidades (Odonto, BMF, Implanto, DTM, Pediatria), sem diagnóstico/risco automático, e migra stores legados sem perder registros', async () => {
    const raw = harness.getRawStore();
    const templates = raw.clinicalTemplates ?? [];
    const codes = new Set(templates.map((t) => t.code));

    for (const requiredCode of [
      'ANAM-ODONTO',
      'ANAM-BMF',
      'ANAM-IMPLANT',
      'ANAM-DTM',
      'ANAM-PEDIATRIA',
    ]) {
      assert.ok(codes.has(requiredCode), `Modelo obrigatório ${requiredCode} deve existir`);
    }

    const dtmTemplate = templates.find((t) => t.code === 'ANAM-DTM')!;
    assert.equal(dtmTemplate.category, 'dtm');
    assert.equal(dtmTemplate.targetKind, 'anamnese');
    assert.ok(dtmTemplate.sections.length >= 2);
    assert.match(dtmTemplate.professionalResponsibilityNotice ?? '', /não calcula escores|não sugere diagnósticos/i);

    // Simula LocalStorage legado (v0.12.14 sem ANAM-DTM) e verifica migração não destrutiva
    const legacyStore = createDemoSeedData();
    legacyStore.clinicalTemplates = (legacyStore.clinicalTemplates ?? []).filter(
      (t) => t.code !== 'ANAM-DTM'
    );
    const originalPatientCount = legacyStore.patients.length;
    const originalMedicalHistoryCount = legacyStore.medicalHistories.length;

    const mem = new Map<string, string>();
    mem.set(APP_STORAGE_KEY, JSON.stringify(legacyStore));
    const fakeStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => mem.set(k, v),
      removeItem: (k: string) => mem.delete(k),
      clear: () => mem.clear(),
    };
    const prevWindow = (globalThis as Record<string, unknown>).window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { localStorage: fakeStorage },
    });
    try {
      const repo = new LocalStorageClinicRepository();
      const migratedRes = await repo.getStore();
      assert.equal(migratedRes.ok, true, migratedRes.error);
      assert.ok(migratedRes.data);
      assert.equal(migratedRes.data.patients.length, originalPatientCount);
      assert.equal(migratedRes.data.medicalHistories.length, originalMedicalHistoryCount);
      assert.ok(
        (migratedRes.data.clinicalTemplates ?? []).some((t) => t.code === 'ANAM-DTM'),
        'Migração não destrutiva deve disponibilizar ANAM-DTM preservando registros existentes'
      );
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: prevWindow,
      });
    }
  });

  it('2. distingue 4 estados explícitos (confirmado, negado, desconhecido, não respondido) sem tratar campo ausente como ausência de risco', async () => {
    const raw = harness.getRawStore();
    const patient = raw.patients[0];
    const prof = raw.professionals[0];
    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });

    // Remove alertas dedicados e fichas desse paciente para isolar leitura da anamnese
    harness.setRawStore({
      ...raw,
      medicalHistories: raw.medicalHistories.filter((m) => m.patientId !== patient.id),
      patientClinicalAlerts: (raw.patientClinicalAlerts ?? []).filter(
        (a) => a.patientId !== patient.id
      ),
      clinicalFormRecords: (raw.clinicalFormRecords ?? []).filter(
        (f) => f.patientId !== patient.id
      ),
    });

    const saveRes = await clinicService.saveMedicalHistory(
      patient.id,
      prof.id,
      {
        chiefComplaint: { status: 'informed', details: 'Avaliação de rotina demonstrativa' },
        medicalHistory: { status: 'unanswered', details: '' },
        preexistingConditions: { status: 'unknown', details: '' },
        allergies: { status: 'denied', details: '' },
        currentMedications: { status: 'unanswered', details: '' },
        surgicalHistory: { status: 'unanswered', details: '' },
        clinicalObservations: '',
      },
      { effectivePermissions: clinicianPerms }
    );
    assert.equal(saveRes.ok, true, saveRes.error);
    assert.equal(saveRes.data?.currentMedications.status, 'unanswered');
    assert.equal(saveRes.data?.preexistingConditions.status, 'unknown');
    assert.equal(saveRes.data?.allergies.status, 'denied');
    assert.equal(saveRes.data?.chiefComplaint.status, 'informed');

    const unified = buildUnifiedClinicalAlertsView({
      patientId: patient.id,
      legacyMedicalHistory: saveRes.data,
      professionals: raw.professionals,
    });
    const medAlert = unified.find((u) => u.category === 'medications')!;
    const sysAlert = unified.find((u) => u.category === 'systemic_conditions')!;
    const allergyAlert = unified.find((u) => u.category === 'allergies')!;

    assert.equal(medAlert.status, 'unfilled', 'Não respondido nunca deve virar negado/ausência de risco');
    assert.equal(sysAlert.status, 'unknown', 'Desconhecido nunca deve virar negado/ausência de risco');
    assert.equal(allergyAlert.status, 'denied');
  });

  it('3. preserva histórico de versões da anamnese básica (autor, data, antes/depois) e protege fichas finalizadas com retificação vinculada', async () => {
    const raw = harness.getRawStore();
    const patient = raw.patients[1];
    const prof1 = raw.professionals[0];
    const prof2 = raw.professionals[1] ?? raw.professionals[0];
    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });

    // Cria v1 da anamnese básica
    harness.setRawStore({
      ...raw,
      medicalHistories: raw.medicalHistories.filter((m) => m.patientId !== patient.id),
    });

    const v1Res = await clinicService.saveMedicalHistory(
      patient.id,
      prof1.id,
      {
        chiefComplaint: { status: 'informed', details: 'Check-up semestral demo' },
        medicalHistory: { status: 'unanswered', details: '' },
        preexistingConditions: { status: 'denied', details: '' },
        allergies: { status: 'denied', details: '' },
        currentMedications: { status: 'denied', details: '' },
        surgicalHistory: { status: 'unanswered', details: '' },
        clinicalObservations: 'Entrevista inicial',
      },
      { effectivePermissions: clinicianPerms }
    );
    assert.equal(v1Res.ok, true);
    assert.equal(v1Res.data?.versionNumber, 1);

    // Atualiza para v2 preservando valores anteriores no histórico
    const v2Res = await clinicService.saveMedicalHistory(
      patient.id,
      prof2.id,
      {
        chiefComplaint: { status: 'informed', details: 'Check-up semestral demo' },
        medicalHistory: { status: 'unanswered', details: '' },
        preexistingConditions: { status: 'denied', details: '' },
        allergies: { status: 'informed', details: 'Dipirona (relato posterior)' },
        currentMedications: { status: 'denied', details: '' },
        surgicalHistory: { status: 'unanswered', details: '' },
        clinicalObservations: 'Entrevista revisada no retorno',
      },
      {
        correctionNote: 'Paciente recordou reação prévia à dipirona.',
        rectifiesVersionNumber: 1,
        effectivePermissions: clinicianPerms,
      }
    );
    assert.equal(v2Res.ok, true);
    assert.equal(v2Res.data?.versionNumber, 2);
    assert.equal(v2Res.data?.history?.length, 1);
    const rev = v2Res.data!.history![0];
    assert.equal(rev.versionNumber, 2);
    assert.equal(rev.authorProfessionalId, prof2.id);
    assert.equal(rev.authorName, prof2.name);
    assert.equal(rev.previousSnapshot.allergies.status, 'denied');
    assert.equal(rev.currentSnapshot.allergies.status, 'informed');
    assert.equal(rev.currentSnapshot.allergies.details, 'Dipirona (relato posterior)');
    assert.equal(rev.correctionNote, 'Paciente recordou reação prévia à dipirona.');
    assert.ok(rev.changedFields.some((c) => c.fieldKey === 'allergies'));

    // Ficha clínica estruturada (DTM): finalizada não pode ser sobrescrita; aceita retificação vinculada
    const dtmTemplate = harness
      .getRawStore()
      .clinicalTemplates!.find((t) => t.code === 'ANAM-DTM')!;
    const responses = buildInitialResponsesForTemplate(dtmTemplate).map((r) => {
      if (r.fieldKey === 'dtm_queixa_principal') return { ...r, value: 'Dor em ATM à esquerda (demo)' };
      if (r.fieldKey === 'dtm_alergias') return { ...r, value: 'no' as const };
      if (r.fieldKey === 'dtm_medicamentos') return { ...r, value: 'no' as const };
      if (r.fieldKey === 'dtm_condicoes_sistemicas') return { ...r, value: 'no' as const };
      return r;
    });

    const finalizedFormRes = await clinicService.saveClinicalFormRecord({
      input: {
        patientId: patient.id,
        professionalId: prof1.id,
        attendedAt: '2026-06-15T10:30',
        templateId: dtmTemplate.id,
        responses,
        generalNotes: 'Ficha DTM finalizada original',
      },
      finalize: true,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(finalizedFormRes.ok, true, finalizedFormRes.error);
    const originalId = finalizedFormRes.data!.id;

    // Tentativa de sobrescrita da ficha finalizada deve falhar
    const overwriteRes = await clinicService.saveClinicalFormRecord({
      recordId: originalId,
      input: {
        patientId: patient.id,
        professionalId: prof1.id,
        attendedAt: '2026-06-15T10:30',
        templateId: dtmTemplate.id,
        responses,
        generalNotes: 'Tentativa de sobrescrita',
      },
      finalize: true,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(overwriteRes.ok, false);
    assert.match(overwriteRes.error ?? '', /finalizados não podem ser sobrescritos/i);

    // Retificação vinculada à ficha finalizada preserva o registro original intacto
    const rectRes = await clinicService.saveClinicalFormRecord({
      parentRecordId: originalId,
      input: {
        patientId: patient.id,
        professionalId: prof2.id,
        attendedAt: '2026-06-15T11:15',
        templateId: dtmTemplate.id,
        responses,
        generalNotes: 'Retificação vinculada esclarecendo lateralidade bilateral.',
      },
      finalize: true,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(rectRes.ok, true, rectRes.error);
    assert.equal(rectRes.data?.isRectification, true);
    assert.equal(rectRes.data?.parentRecordId, originalId);
    const originalAfter = harness
      .getRawStore()
      .clinicalFormRecords?.find((r) => r.id === originalId);
    assert.equal(originalAfter?.generalNotes, 'Ficha DTM finalizada original');
  });

  it('4. consolida alertas clínicos sem duplicatas, detecta contradições entre fontes e resolve apenas via revisão explícita do profissional sem sobrescrever fontes', async () => {
    const raw = harness.getRawStore();
    const patient = raw.patients[2];
    const prof = raw.professionals[0];
    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });

    harness.setRawStore({
      ...raw,
      medicalHistories: raw.medicalHistories.filter((m) => m.patientId !== patient.id),
      patientClinicalAlerts: (raw.patientClinicalAlerts ?? []).filter(
        (a) => a.patientId !== patient.id
      ),
      clinicalFormRecords: (raw.clinicalFormRecords ?? []).filter(
        (f) => f.patientId !== patient.id
      ),
    });

    // Anamnese básica registra alergia a Penicilina (present) e medicamentos: Losartana 50mg
    const anamRes = await clinicService.saveMedicalHistory(
      patient.id,
      prof.id,
      {
        chiefComplaint: { status: 'informed', details: 'Avaliação cirúrgica demo' },
        medicalHistory: { status: 'unanswered', details: '' },
        preexistingConditions: { status: 'denied', details: '' },
        allergies: { status: 'informed', details: 'Penicilina' },
        currentMedications: { status: 'informed', details: 'Losartana 50mg' },
        surgicalHistory: { status: 'unanswered', details: '' },
        clinicalObservations: '',
      },
      { effectivePermissions: clinicianPerms }
    );
    assert.equal(anamRes.ok, true);

    // Alerta dedicado repete o mesmo medicamento (deve deduplicar, sem clutter duplicado!)
    const alertsRes = await clinicService.savePatientClinicalAlerts(
      patient.id,
      prof.id,
      [
        { category: 'allergies', status: 'unfilled', details: '' },
        { category: 'medications', status: 'present', details: 'Losartana 50mg' },
        { category: 'systemic_conditions', status: 'unfilled', details: '' },
        { category: 'anticoagulants', status: 'unfilled', details: '' },
        { category: 'special_needs', status: 'unfilled', details: '' },
        { category: 'other', status: 'unfilled', details: '' },
      ],
      { effectivePermissions: clinicianPerms }
    );
    assert.equal(alertsRes.ok, true);

    // Ficha estruturada de Odontologia marca alergias como "Não" -> CONTRADIÇÃO com Anamnese básica ("Penicilina")!
    const odontoTpl = harness
      .getRawStore()
      .clinicalTemplates!.find((t) => t.code === 'ANAM-ODONTO')!;
    const formResponses = buildInitialResponsesForTemplate(odontoTpl).map((r) => {
      if (r.fieldKey === 'od_queixa_principal') return { ...r, value: 'Avaliação demo' };
      if (r.fieldKey === 'od_doencas_preexistentes') return { ...r, value: 'no' as const };
      if (r.fieldKey === 'od_alergias') return { ...r, value: 'no' as const };
      if (r.fieldKey === 'od_medicamentos') {
        return { ...r, value: 'yes' as const, details: 'Losartana 50mg' };
      }
      if (r.fieldKey === 'od_motivo_consulta') return { ...r, value: 'Avaliação inicial / Check-up' };
      return r;
    });
    const formRes = await clinicService.saveClinicalFormRecord({
      input: {
        patientId: patient.id,
        professionalId: prof.id,
        attendedAt: '2026-06-15T14:00',
        templateId: odontoTpl.id,
        responses: formResponses,
      },
      finalize: true,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(formRes.ok, true, formRes.error);

    const storeBeforeReview = harness.getRawStore();
    const unifiedBefore = buildUnifiedClinicalAlertsView({
      patientId: patient.id,
      alertsRecord: storeBeforeReview.patientClinicalAlerts?.find((a) => a.patientId === patient.id),
      legacyMedicalHistory: storeBeforeReview.medicalHistories.find((m) => m.patientId === patient.id),
      formRecords: (storeBeforeReview.clinicalFormRecords ?? []).filter((f) => f.patientId === patient.id),
      professionals: storeBeforeReview.professionals,
    });

    // Deduplicação: Losartana 50mg aparece apenas uma vez no texto consolidado e nas fontes deduplicadas
    const medItem = unifiedBefore.find((u) => u.category === 'medications')!;
    assert.equal(medItem.status, 'present');
    assert.equal(medItem.details, 'Losartana 50mg');
    assert.equal(medItem.contributingSources.length, 1);

    // Contradição em alergias: detectada e exige revisão explícita, mantendo alerta visível sem sobrescrita silenciosa
    const allergyItem = unifiedBefore.find((u) => u.category === 'allergies')!;
    assert.equal(allergyItem.hasUnresolvedContradiction, true);
    assert.equal(allergyItem.status, 'present');
    assert.match(allergyItem.details, /Penicilina/);
    assert.equal(allergyItem.contradictionSources.length, 2);

    // Revisão explícita exige justificativa
    const missingNoteRes = await clinicService.resolveClinicalAlertContradiction({
      patientId: patient.id,
      professionalId: prof.id,
      category: 'allergies',
      chosenStatus: 'present',
      chosenDetails: 'Penicilina (confirmada com paciente)',
      resolutionNote: '   ',
      sourceSignature: allergyItem.contradictionSignature,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(missingNoteRes.ok, false);

    // Revisão explícita válida registra decisão e preserva intactas anamnese básica e ficha finalizada
    const resolveRes = await clinicService.resolveClinicalAlertContradiction({
      patientId: patient.id,
      professionalId: prof.id,
      category: 'allergies',
      chosenStatus: 'present',
      chosenDetails: 'Penicilina (confirmada com paciente)',
      resolutionNote: 'Paciente confirmou urticária prévia com penicilina; ficha anterior mantida no histórico.',
      sourceSignature: allergyItem.contradictionSignature,
      effectivePermissions: clinicianPerms,
    });
    assert.equal(resolveRes.ok, true, resolveRes.error);

    const storeAfterReview = harness.getRawStore();
    const unifiedAfter = buildUnifiedClinicalAlertsView({
      patientId: patient.id,
      alertsRecord: storeAfterReview.patientClinicalAlerts?.find((a) => a.patientId === patient.id),
      legacyMedicalHistory: storeAfterReview.medicalHistories.find((m) => m.patientId === patient.id),
      formRecords: (storeAfterReview.clinicalFormRecords ?? []).filter((f) => f.patientId === patient.id),
      professionals: storeAfterReview.professionals,
    });
    const allergyAfter = unifiedAfter.find((u) => u.category === 'allergies')!;
    assert.equal(allergyAfter.hasUnresolvedContradiction, false);
    assert.equal(allergyAfter.status, 'present');
    assert.equal(allergyAfter.details, 'Penicilina (confirmada com paciente)');
    assert.ok(allergyAfter.activeResolution);

    // Ficha finalizada e anamnese básica legada não foram sobrescritas
    const formAfter = storeAfterReview.clinicalFormRecords?.find((f) => f.id === formRes.data!.id);
    assert.equal(formAfter?.responses.find((r) => r.fieldKey === 'od_alergias')?.value, 'no');
    const legacyAfter = storeAfterReview.medicalHistories.find((m) => m.patientId === patient.id);
    assert.equal(legacyAfter?.allergies.details, 'Penicilina');
  });

  it('5. impõe RBAC (bloqueia administrativos/recepção/financeiro), isolamento entre tenants, backup/restore com histórico, falha de storage, erro backend e migração SQL 016', async () => {
    const receptionistPerms = resolveEffectivePermissions({
      roleCode: 'receptionist',
      hasClinicalCareLink: false,
    });
    const financialPerms = resolveEffectivePermissions({
      roleCode: 'financial',
      hasClinicalCareLink: false,
    });
    const adminNoClinicalPerms = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: false,
    });
    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });

    assert.equal(canViewClinicalAlerts(receptionistPerms), false);
    assert.equal(canEditClinicalAlerts(receptionistPerms), false);
    assert.equal(canViewClinicalAlerts(financialPerms), false);
    assert.equal(canViewClinicalAlerts(adminNoClinicalPerms), false);
    assert.equal(canViewClinicalAlerts(clinicianPerms), true);
    assert.equal(canEditClinicalAlerts(clinicianPerms), true);

    const raw = harness.getRawStore();
    const patient = raw.patients[0];
    const prof = raw.professionals[0];

    // Recepção não pode salvar alertas clínicos nem revisar contradições
    const unauthAlertSave = await clinicService.savePatientClinicalAlerts(
      patient.id,
      prof.id,
      [{ category: 'allergies', status: 'denied', details: '' }],
      { effectivePermissions: receptionistPerms }
    );
    assert.equal(unauthAlertSave.ok, false);
    assert.match(unauthAlertSave.error ?? '', /permissão clínica/i);

    // Bloqueio cross-organization / cross-clinic em alertas clínicos
    const foreignPatient = {
      ...patient,
      id: '00000000-0000-4000-8000-00000000c999',
      organizationId: TEST_ORG_B_ID,
      clinicId: TEST_CLINIC_B_ID,
    };
    harness.setRawStore({
      ...raw,
      patients: [...raw.patients, foreignPatient],
    });
    const crossTenantAlert = await clinicService.savePatientClinicalAlerts(
      foreignPatient.id,
      prof.id,
      [{ category: 'allergies', status: 'denied', details: '' }],
      { effectivePermissions: clinicianPerms }
    );
    assert.equal(crossTenantAlert.ok, false);
    assert.match(crossTenantAlert.error ?? '', /organização|clínica ativa/i);

    // Falha de armazenamento nunca retorna sucesso falso
    harness.failNextSaveWith('Erro simulado de quota no armazenamento');
    const storageFail = await clinicService.savePatientClinicalAlerts(
      patient.id,
      prof.id,
      [{ category: 'allergies', status: 'denied', details: '' }],
      { effectivePermissions: clinicianPerms }
    );
    assert.equal(storageFail.ok, false);
    assert.match(storageFail.error ?? '', /quota/i);

    // Modo backend retorna erro explícito sem fallback silencioso para LocalStorage
    setPersistenceModeOverrideForTests('backend_dev');
    const backendFail = await clinicService.savePatientClinicalAlerts(
      patient.id,
      prof.id,
      [{ category: 'allergies', status: 'denied', details: '' }],
      { effectivePermissions: clinicianPerms }
    );
    assert.equal(backendFail.ok, false);
    assert.match(backendFail.error ?? '', /backend|LocalStorage|incompatível/i);
    setPersistenceModeOverrideForTests('demo_local');

    // Restaura store íntegro (sem o paciente órfão de teste) e valida compatibilidade backup/restore
    harness.setRawStore(raw);
    const exportedJson = JSON.stringify({
      format: 'clinorbe-demo-backup',
      exportedAt: new Date().toISOString(),
      schemaVersion: harness.getRawStore().schemaVersion,
      appVersion: '0.12.15',
      store: harness.getRawStore(),
    });
    const validatedBackup = backupService.validateDemoBackupPayload(exportedJson);
    assert.equal(validatedBackup.ok, true, validatedBackup.error);

    // Verifica existência e integridade básica da migração SQL 016 (preparada sem provisionamento remoto)
    const migrationPath = path.resolve(
      process.cwd(),
      'database/migrations/016_encounter_workflow_anamnesis_history_alerts.sql'
    );
    const sql = fs.readFileSync(migrationPath, 'utf-8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS medical_history_versions/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS clinical_alert_contradiction_resolutions/i);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/i);
    assert.match(sql, /encounter_started_at/i);
  });

  it('6. UI SSR: exibe alertas compactos expansíveis, 4 estados na anamnese e oculta alertas/resumo clínico para perfis administrativos sem vínculo clínico', async () => {
    const raw = harness.getRawStore();
    const patient = raw.patients[0];
    const prof = raw.professionals[0];
    const clinicianPerms = resolveEffectivePermissions({
      roleCode: 'health_professional',
      hasClinicalCareLink: true,
    });

    // Registra alergia sensível na anamnese básica
    await clinicService.saveMedicalHistory(
      patient.id,
      prof.id,
      {
        chiefComplaint: { status: 'informed', details: 'Avaliação periodontal demo' },
        medicalHistory: { status: 'unanswered', details: '' },
        preexistingConditions: { status: 'informed', details: 'Hipertensão controlada demo' },
        allergies: { status: 'informed', details: 'Alergia sensível a Látex Demo' },
        currentMedications: { status: 'unanswered', details: '' },
        surgicalHistory: { status: 'denied', details: '' },
        clinicalObservations: '',
      },
      { effectivePermissions: clinicianPerms }
    );

    const snapshot = (await clinicService.loadSnapshot()).data!;

    // 1. ClinicalAlertsPanel: visível e expansível para profissional clínico
    const alertsClinicianHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, {
        children: React.createElement(ClinicDataProvider, {
          initialSnapshot: snapshot,
          children: React.createElement(SessionProvider, {
            initialDemoRoleCode: 'health_professional',
            initialDemoClinicalLink: true,
            children: React.createElement(ToastProvider, {
              children: React.createElement(ClinicalAlertsPanel, {
                patient,
                compact: true,
              }),
            }),
          }),
        }),
      })
    );
    assert.match(alertsClinicianHtml, /Alertas e Precauções Clínicas/);
    assert.match(alertsClinicianHtml, /Alergia sensível a Látex Demo/);
    assert.match(alertsClinicianHtml, /Expandir detalhes/);

    // 2. ClinicalAlertsPanel: completamente oculto para recepção e admin sem vínculo clínico
    const alertsReceptionHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, {
        children: React.createElement(ClinicDataProvider, {
          initialSnapshot: snapshot,
          children: React.createElement(SessionProvider, {
            initialDemoRoleCode: 'receptionist',
            initialDemoClinicalLink: false,
            children: React.createElement(ToastProvider, {
              children: React.createElement(ClinicalAlertsPanel, {
                patient,
                compact: true,
              }),
            }),
          }),
        }),
      })
    );
    assert.doesNotMatch(alertsReceptionHtml, /clinical-alerts-panel|Alertas e Precauções|Alergia sensível a Látex Demo/);

    // 3. AnamnesisPanel: exibe todos os 4 estados explícitos e seção de histórico de versões
    const anamnesisHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, {
        children: React.createElement(ClinicDataProvider, {
          initialSnapshot: snapshot,
          children: React.createElement(SessionProvider, {
            initialDemoRoleCode: 'health_professional',
            initialDemoClinicalLink: true,
            children: React.createElement(ToastProvider, {
              children: React.createElement(AnamnesisPanel, { patient }),
            }),
          }),
        }),
      })
    );
    assert.match(anamnesisHtml, /Não respondido/);
    assert.match(anamnesisHtml, /Desconhecido/);
    assert.match(anamnesisHtml, /Nega/);
    assert.match(anamnesisHtml, /Confirmado/);
    assert.match(anamnesisHtml, /Histórico de versões da anamnese/);

    // 4. PatientProfilePage para recepção NÃO expõe alergia nem caixa duplicada de alertas
    const profileReceptionHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, {
        initialEntries: [`/pacientes/${patient.id}`],
        children: React.createElement(ClinicDataProvider, {
          initialSnapshot: snapshot,
          children: React.createElement(SessionProvider, {
            initialDemoRoleCode: 'receptionist',
            initialDemoClinicalLink: false,
            children: React.createElement(ToastProvider, {
              children: React.createElement(Routes, {
                children: React.createElement(Route, {
                  path: '/pacientes/:patientId',
                  element: React.createElement(PatientProfilePage),
                }),
              }),
            }),
          }),
        }),
      })
    );
    assert.doesNotMatch(profileReceptionHtml, /Alergia sensível a Látex Demo/);
    assert.match(profileReceptionHtml, /Informações clínicas restritas/);
  });
});
