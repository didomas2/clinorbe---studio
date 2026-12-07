import assert from 'node:assert/strict';
import test from 'node:test';

import { clinicStoreRepository } from '../src/repositories/localStorageRepository';
import { documentCenterService } from '../src/services/documentCenterService';
import { documentSignatureService } from '../src/services/documentSignatureService';
import { attachmentService } from '../src/services/attachmentService';
import {
  computeDocumentCenterSummary,
  validateDocumentGuardianAndFinancialResponsibility,
} from '../src/domain/documentCenterRules';
import { validateStoreReferentialIntegrity } from '../src/domain/storeIntegrityRules';
import { setPersistenceModeOverrideForTests } from '../src/lib/persistenceMode';
import { DEMO_SIGNATURE_DISCLAIMER } from '../src/types/documentFilesAndControl';
import type { PermissionCode } from '../shared/authContracts';
import { DATA_SCHEMA_VERSION } from '../shared/version';
import type {
  ClinicalDocumentRecord,
  DocumentSubtype,
  StorageSchemaV1,
} from '../src/types/models';

class MemoryStorage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number) {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
}

async function resetTestStore() {
  const storage = new MemoryStorage();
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
  setPersistenceModeOverrideForTests('demo_local');
  await clinicStoreRepository.resetDemoStore();
}

const FULL_DOC_PERMISSIONS: PermissionCode[] = [
  'documents.view',
  'documents.generate',
  'documents.finalize',
  'documents.templates.manage',
  'documents.contracts.manage',
  'documents.consents.manage',
  'documents.authorizations.revoke',
  'documents.signatures.manage',
  'documents.attachments.manage',
  'documents.gallery.view',
  'documents.share.manage',
  'documents.audit.view',
];

const VIEW_ONLY_PERMISSIONS: PermissionCode[] = ['documents.view'];

test('I012-01: Consolidates editable templates across all 8 clinical/contract families with specialty and professional scoping', async () => {
  await resetTestStore();

  const storeRes = await clinicStoreRepository.getStore();
  assert.equal(storeRes.ok, true);
  const store = storeRes.data!;
  const prof = store.professionals[0];
  const otherProf = store.professionals[1];

  const templatesRes = await documentCenterService.listTemplates({ includeInactive: true });
  assert.equal(templatesRes.ok, true);
  const existingSubtypes = new Set((templatesRes.data ?? []).map((t) => t.subtype));

  // Verify required families exist in seed or can be created cleanly
  const requiredFamilies: Array<{
    subtype: DocumentSubtype;
    category: 'clinical_document' | 'informed_consent' | 'service_agreement';
    name: string;
  }> = [
    { subtype: 'prescricao', category: 'clinical_document', name: 'Receituário Padrão I012' },
    { subtype: 'atestado_odontologico', category: 'clinical_document', name: 'Atestado Clínico I012' },
    { subtype: 'declaracao_comparecimento', category: 'clinical_document', name: 'Declaração de Comparecimento I012' },
    { subtype: 'relatorio_clinico', category: 'clinical_document', name: 'Relatório Clínico I012' },
    { subtype: 'encaminhamento', category: 'clinical_document', name: 'Encaminhamento Especializado I012' },
    { subtype: 'consentimento_odontologico', category: 'informed_consent', name: 'TCLE Procedimento I012' },
    { subtype: 'orientacoes_pos_operatorias', category: 'clinical_document', name: 'Orientações Pós-Op I012' },
    { subtype: 'contrato_tratamento_odontologico', category: 'service_agreement', name: 'Contrato de Tratamento I012' },
  ];

  for (const family of requiredFamilies) {
    if (!existingSubtypes.has(family.subtype)) {
      const created = await documentCenterService.createTemplate({
        name: family.name,
        category: family.category,
        subtype: family.subtype,
        specialty: prof.specialty,
        headerHtml: '<p>{{organizacao.nome}}</p>',
        bodyHtml: '<p>Paciente {{paciente.nome}} — {{local_atendimento.nome}}</p>',
        footerHtml: '<p>{{profissional.nome}} · {{profissional.registro}}</p>',
        effectivePermissions: FULL_DOC_PERMISSIONS,
      });
      assert.equal(created.ok, true, `Should create template for ${family.subtype}`);
      existingSubtypes.add(family.subtype);
    }
  }

  for (const family of requiredFamilies) {
    assert.equal(
      existingSubtypes.has(family.subtype),
      true,
      `Template family ${family.subtype} must be supported`
    );
  }

  // Create professional-specific + specialty-specific template and filter by professional
  const personalRes = await documentCenterService.createTemplate({
    name: 'Modelo Exclusivo Cirurgia Bucomaxilo',
    category: 'clinical_document',
    subtype: 'orientacoes_pos_operatorias',
    specialty: prof.specialty,
    professionalId: prof.id,
    headerHtml: '<p>{{clinica.nome}}</p>',
    bodyHtml: '<p>Orientações para {{paciente.nome}} no local {{local_atendimento.nome}}.</p>',
    footerHtml: '<p>{{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}})</p>',
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(personalRes.ok, true);
  assert.equal(personalRes.data?.professionalId, prof.id);
  assert.equal(personalRes.data?.specialty, prof.specialty);

  const profScoped = await documentCenterService.listTemplates({ professionalId: prof.id });
  assert.equal(profScoped.ok, true);
  assert.equal(
    profScoped.data?.some((t) => t.id === personalRes.data!.id),
    true,
    'Owner professional must see their own template'
  );

  if (otherProf) {
    const otherScoped = await documentCenterService.listTemplates({ professionalId: otherProf.id });
    assert.equal(otherScoped.ok, true);
    assert.equal(
      otherScoped.data?.some((t) => t.id === personalRes.data!.id),
      false,
      'Another professional must NOT receive a template restricted to a different professional'
    );
  }
});

test('I012-02: Auto-populates authorized patient, professional (CRO/CRM), appointment, serviceLocation, and links clinical notes securely', async () => {
  await resetTestStore();

  const store = (await clinicStoreRepository.getStore()).data!;
  const patient = store.patients.find((p) => p.status === 'active')!;
  const otherPatient = store.patients.find((p) => p.status === 'active' && p.id !== patient.id)!;
  const prof = store.professionals[0];
  const serviceLocation = (store.serviceLocations ?? []).find((l) => l.active);
  const noteForPatient = store.clinicalNotes.find((n) => n.patientId === patient.id);
  const noteForOtherPatient = store.clinicalNotes.find((n) => n.patientId === otherPatient.id);

  const docRes = await documentCenterService.createDocument({
    patientId: patient.id,
    professionalId: prof.id,
    clinicalNoteId: noteForPatient?.id,
    serviceLocationId: serviceLocation?.id,
    title: 'Relatório Clínico Completo I012',
    category: 'clinical_document',
    subtype: 'relatorio_clinico',
    headerHtml: '<p>{{organizacao.nome}} — {{clinica.nome}}</p>',
    bodyHtml:
      '<p>Paciente: {{paciente.nome}}. Local: {{local_atendimento.nome}}. Profissional: {{profissional.nome}} ({{profissional.conselho}} {{profissional.registro}}).</p>',
    footerHtml: '<p>Emitido em {{documento.data_emissao}}</p>',
    content: 'Relatório clínico demonstrativo.',
    finalize: true,
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });

  assert.equal(docRes.ok, true, docRes.error);
  const doc = docRes.data!;
  assert.equal(doc.status, 'finalized');
  assert.ok(doc.issuedAt, 'Finalized document must record issuedAt');
  assert.equal(doc.authorProfessionalId, prof.id);
  assert.equal(doc.professionalIdentificationSnapshot?.name, prof.name);
  assert.equal(doc.professionalIdentificationSnapshot?.council, prof.council);
  assert.equal(doc.professionalIdentificationSnapshot?.registrationNumber, prof.registrationNumber);
  assert.equal(doc.professionalIdentificationSnapshot?.specialty, prof.specialty);
  if (serviceLocation) {
    assert.equal(doc.serviceLocationId, serviceLocation.id);
    assert.equal(doc.professionalIdentificationSnapshot?.serviceLocationName, serviceLocation.name);
    assert.ok(
      doc.renderedHtmlSnapshot?.includes(serviceLocation.name),
      'Rendered document must auto-populate service location name'
    );
  }
  assert.ok(doc.renderedHtmlSnapshot?.includes(patient.fullName));
  assert.ok(doc.renderedHtmlSnapshot?.includes(prof.registrationNumber));
  if (noteForPatient) {
    assert.equal(doc.clinicalNoteId, noteForPatient.id);
  }

  // Reject cross-patient clinical note link
  if (noteForOtherPatient) {
    const crossLinkRes = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: prof.id,
      clinicalNoteId: noteForOtherPatient.id,
      title: 'Vínculo Cruzado Inválido',
      category: 'clinical_document',
      subtype: 'relatorio_clinico',
      content: 'Tentativa inválida.',
      finalize: false,
      effectivePermissions: FULL_DOC_PERMISSIONS,
    });
    assert.equal(crossLinkRes.ok, false);
    assert.match(crossLinkRes.error ?? '', /pertence a outro paciente/i);
  }

  // Reject nonexistent / manipulated service location ID
  const badLocationRes = await documentCenterService.createDocument({
    patientId: patient.id,
    professionalId: prof.id,
    serviceLocationId: 'loc-outro-tenant-invalido',
    title: 'Local Inválido',
    category: 'clinical_document',
    subtype: 'atestado_odontologico',
    content: 'Teste.',
    finalize: false,
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(badLocationRes.ok, false);
  assert.match(badLocationRes.error ?? '', /Local de atendimento/i);
});

test('I012-03: Enforces draft vs finalized vs canceled vs amendment lifecycle and prevents modification of finalized/canceled docs', async () => {
  await resetTestStore();

  const store = (await clinicStoreRepository.getStore()).data!;
  const patient = store.patients.find((p) => p.status === 'active')!;
  const prof = store.professionals[0];

  // 1. Create draft
  const draftRes = await documentCenterService.createDocument({
    patientId: patient.id,
    professionalId: prof.id,
    title: 'Declaração Inicial',
    category: 'clinical_document',
    subtype: 'declaracao_comparecimento',
    content: 'Compareceu para consulta demonstrativa.',
    finalize: false,
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(draftRes.ok, true);
  assert.equal(draftRes.data!.status, 'draft');
  assert.equal(draftRes.data!.issuedAt, undefined);

  // 2. Finalize draft
  const finRes = await documentCenterService.finalizeDraftDocument(
    draftRes.data!.id,
    prof.name,
    FULL_DOC_PERMISSIONS
  );
  assert.equal(finRes.ok, true, finRes.error);
  const finalizedDoc = finRes.data!;
  assert.equal(finalizedDoc.status, 'finalized');
  assert.ok(finalizedDoc.issuedAt);
  const originalRenderedSnapshot = finalizedDoc.renderedHtmlSnapshot;

  // 3. Cannot edit or delete finalized document
  const editFinRes = await documentCenterService.updateDraftDocument(finalizedDoc.id, {
    professionalId: prof.id,
    title: 'Tentativa Sobrescrita',
    content: 'Alteração indevida',
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(editFinRes.ok, false);
  assert.match(editFinRes.error ?? '', /finalizado e é imutável/i);

  const deleteFinRes = await documentCenterService.deleteDraftDocument(
    finalizedDoc.id,
    FULL_DOC_PERMISSIONS
  );
  assert.equal(deleteFinRes.ok, false);

  // 4. Create amendment preserving original immutable version
  const amendRes = await documentCenterService.createAmendmentDocument(finalizedDoc.id, {
    amendmentReason: 'Correção de horário de comparecimento informado pelo paciente.',
    content: 'Compareceu das 09:00 às 10:30.',
    finalize: true,
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(amendRes.ok, true, amendRes.error);
  assert.equal(amendRes.data!.amendedDocumentId, finalizedDoc.id);
  assert.equal(amendRes.data!.versionNumber, (finalizedDoc.versionNumber ?? 1) + 1);
  assert.equal(amendRes.data!.status, 'finalized');

  // 5. Request simulated signature on finalized doc, then cancel document -> revokes pending signature & preserves content
  const sigRes = await documentSignatureService.createSignatureRequest({
    documentId: finalizedDoc.id,
    mechanismCategory: 'eletronica_simples_demo',
    signingOrderMode: 'paralela',
    signatories: [{ role: 'paciente', name: patient.fullName }],
    expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    requestedByName: prof.name,
  });
  assert.equal(sigRes.ok, true, sigRes.error);
  assert.equal(sigRes.data!.verificationLevel, 'demonstrativa_simulada');
  assert.equal(sigRes.data!.demoDisclaimer, DEMO_SIGNATURE_DISCLAIMER);

  const cancelEmptyReason = await documentCenterService.cancelDocument(finalizedDoc.id, {
    reason: 'abc',
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(cancelEmptyReason.ok, false, 'Cancellation must require descriptive reason');

  const cancelRes = await documentCenterService.cancelDocument(finalizedDoc.id, {
    reason: 'Emitido em duplicidade após retificação registrada.',
    canceledByName: prof.name,
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(cancelRes.ok, true, cancelRes.error);
  const canceledDoc = cancelRes.data!;
  assert.equal(canceledDoc.status, 'canceled');
  assert.equal(canceledDoc.previousStatusBeforeCancel, 'finalized');
  assert.equal(canceledDoc.renderedHtmlSnapshot, originalRenderedSnapshot);
  assert.ok(canceledDoc.canceledAt);
  assert.match(canceledDoc.cancellationReason ?? '', /duplicidade/i);

  // Verify pending signature was revoked and audit log recorded documento_cancelado
  const updatedStore = (await clinicStoreRepository.getStore()).data!;
  const updatedSig = (updatedStore.signatureRequests ?? []).find((s) => s.id === sigRes.data!.id);
  assert.equal(updatedSig?.status, 'revogada');
  const cancelAudit = (updatedStore.documentAuditEvents ?? []).find(
    (e) => e.action === 'documento_cancelado' && e.resourceId === finalizedDoc.id
  );
  assert.ok(cancelAudit, 'Cancellation must log documento_cancelado audit event');

  // Cannot cancel twice, edit, re-finalize, amend, or create new signature on canceled document
  const cancelAgain = await documentCenterService.cancelDocument(finalizedDoc.id, {
    reason: 'Segunda tentativa de cancelamento',
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(cancelAgain.ok, false);

  const amendCanceled = await documentCenterService.createAmendmentDocument(finalizedDoc.id, {
    amendmentReason: 'Tentativa de retificar documento cancelado',
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(amendCanceled.ok, false);

  const sigCanceled = await documentSignatureService.createSignatureRequest({
    documentId: finalizedDoc.id,
    mechanismCategory: 'eletronica_simples_demo',
    signingOrderMode: 'paralela',
    signatories: [{ role: 'paciente', name: patient.fullName }],
    expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  });
  assert.equal(sigCanceled.ok, false);

  // Summary counts draft, finalized, canceled, and amendments distinctly
  const summary = computeDocumentCenterSummary(updatedStore.clinicalDocuments);
  assert.ok(summary.canceledCount >= 1);
  assert.ok(summary.amendmentCount >= 1);
  assert.equal(
    summary.totalCount,
    summary.draftCount + summary.finalizedCount + summary.canceledCount
  );
});

test('I012-04: Enforces clinical consent vs commercial acceptance separation, minor guardian/financial responsibility validation, and manual prescriptions', async () => {
  await resetTestStore();

  const store = (await clinicStoreRepository.getStore()).data!;
  const prof = store.professionals[0];
  const adultPatient = store.patients.find((p) => p.status === 'active' && p.birthDate && p.birthDate < '2000-01-01')!;

  // Validate minor without guardian cannot finalize consent or contract
  const minorCheck = validateDocumentGuardianAndFinancialResponsibility({
    patient: { birthDate: '2016-05-10' },
    category: 'informed_consent',
    finalize: true,
  });
  assert.equal(minorCheck.valid, false);

  // Financial responsible requires paired name + contact
  const partialFinancialCheck = validateDocumentGuardianAndFinancialResponsibility({
    patient: { birthDate: '1990-01-01' },
    category: 'service_agreement',
    finalize: true,
    financialGuardianName: 'Responsável Financeiro Demo',
    financialGuardianContact: '',
  });
  assert.equal(partialFinancialCheck.valid, false);

  // Unknown age (missing birthDate) does not fabricate adulthood and still validates financial guardian pair
  const unknownAgeFinancial = validateDocumentGuardianAndFinancialResponsibility({
    patient: { birthDate: undefined },
    category: 'service_agreement',
    finalize: true,
    financialGuardianName: '',
    financialGuardianContact: '(82) 99999-0000',
  });
  assert.equal(unknownAgeFinancial.valid, false);

  // Clinical consent stays strictly separated from commercial acceptance and image-use authorization
  const consentRes = await documentCenterService.createDocument({
    patientId: adultPatient.id,
    professionalId: prof.id,
    title: 'TCLE Cirurgia Oral I012',
    category: 'informed_consent',
    subtype: 'consentimento_odontologico',
    content: 'Termo de consentimento informado livre e esclarecido.',
    consentSections: {
      authorizationScope: 'clinical_informed_consent',
      proposedProcedure: 'Exodontia de terceiro molar',
      objectives: 'Remoção cirúrgica por indicação clínica.',
      expectedBenefits: 'Prevenção de pericoronarite recorrente.',
      disclosedRisks: 'Edema, dor temporária e risco de alveolite.',
      alternatives: 'Acompanhamento conservador.',
      limitations: 'Variação biológica individual de cicatrização.',
      instructions: 'Repouso relativo e dieta fria.',
      signaturePlaceholders: 'Paciente / Responsável Legal e Profissional',
      professionalReviewed: true,
      reviewedByName: prof.name,
      documentAvailabilityDoesNotImplyFitness: true,
    },
    finalize: true,
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(consentRes.ok, true, consentRes.error);
  assert.equal(consentRes.data!.category, 'informed_consent');
  assert.equal(consentRes.data!.serviceAgreement, undefined);
  assert.equal(consentRes.data!.consentSections?.authorizationScope, 'clinical_informed_consent');
  assert.equal(consentRes.data!.consentSections?.imageUseDetails, undefined);

  // Manual prescription requires clinician-entered items (zero automatic medications/dosages)
  const emptyRxRes = await documentCenterService.createDocument({
    patientId: adultPatient.id,
    professionalId: prof.id,
    title: 'Receituário Sem Itens',
    category: 'clinical_document',
    subtype: 'prescricao',
    content: 'Prescrição manual.',
    prescriptionItems: [],
    finalize: true,
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(emptyRxRes.ok, false, 'Finalized prescription without clinician-entered items must be rejected');

  const manualRxRes = await documentCenterService.createDocument({
    patientId: adultPatient.id,
    professionalId: prof.id,
    title: 'Receituário Manual Válido',
    category: 'clinical_document',
    subtype: 'prescricao',
    content: 'Uso conforme orientação clínica.',
    prescriptionItems: [
      {
        id: 'rx-manual-1',
        medication: 'Medicação Sintética Demo',
        formulation: 'Comprimido',
        concentration: '500mg',
        dose: '1 comprimido',
        route: 'Uso oral',
        frequency: 'A cada 8 horas',
        duration: '3 dias',
        quantity: '1 caixa',
        instructions: 'Tomar após refeições, conforme orientação.',
      },
    ],
    finalize: true,
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(manualRxRes.ok, true, manualRxRes.error);
  assert.equal(manualRxRes.data!.prescriptionItems?.length, 1);
});

test('I012-05: Enforces RBAC permission checks, backend_dev write separation, and backup/restore integrity', async () => {
  await resetTestStore();

  const store = (await clinicStoreRepository.getStore()).data!;
  const patient = store.patients.find((p) => p.status === 'active')!;
  const prof = store.professionals[0];

  // Unauthorized user (view only) cannot create, finalize, cancel documents or register attachments
  const deniedCreate = await documentCenterService.createDocument({
    patientId: patient.id,
    professionalId: prof.id,
    title: 'Documento Não Autorizado',
    category: 'clinical_document',
    subtype: 'atestado_odontologico',
    content: 'Conteúdo bloqueado.',
    finalize: false,
    effectivePermissions: VIEW_ONLY_PERMISSIONS,
  });
  assert.equal(deniedCreate.ok, false);
  assert.match(deniedCreate.error ?? '', /Permissão insuficiente/i);

  const deniedAttach = await attachmentService.registerMetadataOnlyAttachment({
    patientId: patient.id,
    professionalId: prof.id,
    title: 'Anexo Não Autorizado',
    fileCategory: 'referencia_tomografia',
    originalFileName: 'panoramica_demo.dcm',
    effectivePermissions: VIEW_ONLY_PERMISSIONS,
  });
  assert.equal(deniedAttach.ok, false);
  assert.match(deniedAttach.error ?? '', /Permissão insuficiente/i);

  // Create valid finalized + canceled document, then validate store integrity (backup/restore compatibility)
  const created = await documentCenterService.createDocument({
    patientId: patient.id,
    professionalId: prof.id,
    title: 'Documento para Integridade',
    category: 'clinical_document',
    subtype: 'relatorio_clinico',
    content: 'Texto clínico para verificação de backup.',
    finalize: true,
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(created.ok, true);
  const canceled = await documentCenterService.cancelDocument(created.data!.id, {
    reason: 'Cancelamento controlado para teste de restauração.',
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(canceled.ok, true);

  const afterStore = (await clinicStoreRepository.getStore()).data!;
  assert.equal(afterStore.schemaVersion, DATA_SCHEMA_VERSION);
  const serialized = JSON.stringify(afterStore);
  const restored = JSON.parse(serialized) as StorageSchemaV1;
  const integrity = validateStoreReferentialIntegrity(restored);
  assert.equal(integrity.valid, true, `Store integrity failed: ${integrity.errors.join('; ')}`);

  // Backend mode write separation
  setPersistenceModeOverrideForTests('backend_dev');
  const blockedInBackend = await documentCenterService.createDocument({
    patientId: patient.id,
    professionalId: prof.id,
    title: 'Bloqueado em backend_dev',
    category: 'clinical_document',
    subtype: 'atestado_odontologico',
    content: 'Não deve gravar localmente em backend_dev.',
    finalize: false,
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(blockedInBackend.ok, false);

  const blockedAttachBackend = await attachmentService.registerMetadataOnlyAttachment({
    patientId: patient.id,
    professionalId: prof.id,
    title: 'Anexo Bloqueado',
    fileCategory: 'documento_pdf',
    originalFileName: 'teste.pdf',
    effectivePermissions: FULL_DOC_PERMISSIONS,
  });
  assert.equal(blockedAttachBackend.ok, false);

  setPersistenceModeOverrideForTests('demo_local');
  const restoredDoc = (await documentCenterService.listDocuments()).data?.find(
    (d: ClinicalDocumentRecord) => d.id === created.data!.id
  );
  assert.equal(restoredDoc?.status, 'canceled');
});
