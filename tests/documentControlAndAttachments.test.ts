import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { resolveEffectivePermissions } from '../shared/rbacCatalog';
import {
  buildDicomReferenceMetadata,
  buildNonDestructiveImageFilterCss,
  clampImageAdjustments,
  createSyntheticDemoPdfBytes,
  createSyntheticDemoPngBytes,
  defaultFutureObjectStorageProvider,
  detectMagicBytesSignature,
  isGalleryEligibleAttachment,
  validateAttachmentUpload,
} from '../src/domain/attachmentValidationRules';
import {
  applyShareExpirationIfNeeded,
  applySignatureExpirationIfNeeded,
  computeDocumentContentHashSha256,
  createDefaultDocumentControlSettings,
  createDocumentAuditEvent,
  defaultFutureSignatureProvider,
} from '../src/domain/documentSignatureAndControlRules';
import { validateStoreReferentialIntegrity } from '../src/domain/storeIntegrityRules';
import {
  APP_STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  MIGRATION_BACKUP_STORAGE_KEY,
} from '../src/lib/storage';
import {
  clearAllDemoBinaries,
  clearSimulatedBinaryStorageFault,
  computeSha256Hex,
  setSimulatedBinaryStorageFault,
} from '../src/repositories/attachmentBinaryStorage';
import { clinicStoreRepository } from '../src/repositories/persistenceAdapter';
import { attachmentService } from '../src/services/attachmentService';
import { backupService } from '../src/services/backupService';
import { clinicService } from '../src/services/clinicService';
import { documentCenterService } from '../src/services/documentCenterService';
import { documentSignatureService } from '../src/services/documentSignatureService';
import {
  DEMO_SIGNATURE_DISCLAIMER,
  type StorageSchemaV1,
} from '../src/types/models';

class MockStorage implements Storage {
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
    this.map.set(key, value);
  }
}

let storage: MockStorage;

beforeEach(async () => {
  clearSimulatedBinaryStorageFault();
  await clearAllDemoBinaries();
  storage = new MockStorage();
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
  const res = await clinicService.loadSnapshot();
  assert.equal(res.ok, true, res.error);
});

describe('Pacote 019 — Parte 2/2: Arquivos Clínicos, Galeria, Assinaturas, Compartilhamento e Auditoria (V0.12.5–V0.12.9)', () => {
  it('1. realiza upload válido de imagem PNG e PDF sintéticos no IndexedDB sem gravar binários em LocalStorage e verifica SHA-256', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const pngBytes = createSyntheticDemoPngBytes({
      bgRgb: [220, 236, 245],
      accentRgb: [20, 45, 64],
    });
    const pdfBytes = createSyntheticDemoPdfBytes('Laudo Laboratorial Demo');

    const upPng = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Fotografia Intraoral Frontal',
      fileCategory: 'fotografia_intraoral',
      fileName: 'intraoral-frontal.png',
      mimeType: 'image/png',
      bytes: pngBytes,
      examDate: '2026-03-10',
      anatomicalRegion: 'Arcada superior anterior',
      comparisonPhase: 'antes',
      uploadedByName: professional.name,
    });
    assert.equal(upPng.ok, true, upPng.error);
    const pngRec = upPng.data!;
    assert.equal(pngRec.storageKind, 'indexeddb_demo');
    assert.equal(pngRec.binaryAvailable, true);
    assert.equal(pngRec.malwareScanStatus, 'nao_executado_demo');
    assert.equal(pngRec.integritySha256, await computeSha256Hex(pngBytes));

    const upPdf = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Hemograma Demonstrativo',
      fileCategory: 'exame_laboratorial',
      fileName: 'hemograma-demo.pdf',
      mimeType: 'application/pdf',
      bytes: pdfBytes,
      uploadedByName: professional.name,
    });
    assert.equal(upPdf.ok, true, upPdf.error);
    assert.equal(upPdf.data!.storageKind, 'indexeddb_demo');

    // Garante que o JSON salvo em LocalStorage não contém o payload binário base64 ou PDF raw
    const rawLocalStorage = storage.getItem(APP_STORAGE_KEY) ?? '';
    assert.equal(rawLocalStorage.includes('%PDF-1.4'), false);
    assert.equal(rawLocalStorage.includes('iVBORw0KGgo'), false);

    // Recupera binário com verificação de integridade SHA-256
    const dlRes = await attachmentService.getAttachmentBinary(pngRec.id, {
      recordDownloadAudit: true,
      actorName: professional.name,
    });
    assert.equal(dlRes.ok, true, dlRes.error);
    assert.equal(dlRes.data!.integrityVerified, true);
    assert.deepEqual(dlRes.data!.bytes, pngBytes);
  });

  it('2. rejeita executáveis (.exe, .sh, .html, .svg), executáveis disfarçados por magic bytes (MZ/<script>) e MIME incompatível', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];

    const mzBytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    const scriptBytes = new TextEncoder().encode('<script>alert(1)</script>');
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const shBytes = new TextEncoder().encode('#!/bin/sh\nrm -rf /\n');
    const validPng = createSyntheticDemoPngBytes({ bgRgb: [240, 240, 240], accentRgb: [10, 20, 30] });

    assert.equal(detectMagicBytesSignature(mzBytes), 'executable_or_script');
    assert.equal(detectMagicBytesSignature(scriptBytes), 'executable_or_script');
    assert.equal(detectMagicBytesSignature(shBytes), 'executable_or_script');

    // .exe direto
    const rExe = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Executável proibido',
      fileCategory: 'anexo_administrativo',
      fileName: 'instalador.exe',
      mimeType: 'application/x-msdownload',
      bytes: mzBytes,
    });
    assert.equal(rExe.ok, false);

    // .svg proibido
    const rSvg = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'SVG bloqueado',
      fileCategory: 'fotografia_clinica',
      fileName: 'desenho.svg',
      mimeType: 'image/svg+xml',
      bytes: svgBytes,
    });
    assert.equal(rSvg.ok, false);

    // Executável PE disfarçado como .png
    const rDisguisedMz = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'MZ renomeado para PNG',
      fileCategory: 'fotografia_clinica',
      fileName: 'falso-exame.png',
      mimeType: 'image/png',
      bytes: mzBytes,
    });
    assert.equal(rDisguisedMz.ok, false);
    assert.match(rDisguisedMz.error ?? '', /executável|script/i);

    // HTML/script disfarçado como .txt
    const rDisguisedScript = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Script em TXT',
      fileCategory: 'anexo_administrativo',
      fileName: 'nota.txt',
      mimeType: 'text/plain',
      bytes: scriptBytes,
    });
    assert.equal(rDisguisedScript.ok, false);

    // MIME incompatível com extensão (PNG com MIME PDF)
    const rMismatch = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'MIME incompatível',
      fileCategory: 'documento_pdf',
      fileName: 'laudo.pdf',
      mimeType: 'image/png',
      bytes: validPng,
    });
    assert.equal(rMismatch.ok, false);
  });

  it('3. aplica limites configuráveis por arquivo e cota total de armazenamento sem persistir metadados parciais', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const pngBytes = createSyntheticDemoPngBytes({ bgRgb: [210, 220, 230], accentRgb: [20, 45, 64] });
    assert.ok(pngBytes.byteLength > 2000, 'PNG sintético deve ter tamanho previsível > 2 KB');

    // Ajusta limites apertados para testar tanto limite individual quanto cota total
    const cfgRes = await documentSignatureService.updateDocumentControlSettings({
      storageLimits: {
        maxFileSizeBytes: 1500,
        maxTotalStorageBytes: 3000,
        maxBackupBinariesTotalBytes: 4000,
      },
      updatedByName: 'Admin Demo',
    });
    assert.equal(cfgRes.ok, true, cfgRes.error);

    const beforeCount = ((await clinicStoreRepository.getStore()).data!.clinicalAttachments ?? []).length;

    const tooBigFile = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Imagem acima do limite individual',
      fileCategory: 'fotografia_clinica',
      fileName: 'acima-limite.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });
    assert.equal(tooBigFile.ok, false);
    assert.match(tooBigFile.error ?? '', /limite individual/i);

    // Sobe limite individual para 4 KB mas mantém cota total de 4 KB -> primeiro entra, segundo estoura cota
    await documentSignatureService.updateDocumentControlSettings({
      storageLimits: {
        maxFileSizeBytes: 4500,
        maxTotalStorageBytes: 4500,
        maxBackupBinariesTotalBytes: 8000,
      },
      updatedByName: 'Admin Demo',
    });

    const firstOk = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Imagem 1 dentro da cota',
      fileCategory: 'fotografia_clinica',
      fileName: 'img-1.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });
    assert.equal(firstOk.ok, true, firstOk.error);

    const secondQuotaFail = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Imagem 2 excede cota total',
      fileCategory: 'fotografia_clinica',
      fileName: 'img-2.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });
    assert.equal(secondQuotaFail.ok, false);
    assert.match(secondQuotaFail.error ?? '', /cota total/i);

    const afterCount = ((await clinicStoreRepository.getStore()).data!.clinicalAttachments ?? []).length;
    assert.equal(afterCount, beforeCount + 1, 'Uploads rejeitados não devem gravar metadados órfãos');
  });

  it('4. trata falha explícita de cota/armazenamento no IndexedDB sem falso sucesso nem metadados órfãos', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const pngBytes = createSyntheticDemoPngBytes({ bgRgb: [200, 220, 235], accentRgb: [20, 45, 64] });
    const countBefore = (store.clinicalAttachments ?? []).length;

    setSimulatedBinaryStorageFault({ quotaExceeded: true });
    const res = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Upload com falha simulada de cota',
      fileCategory: 'radiografia',
      fileName: 'rx-falha.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });
    clearSimulatedBinaryStorageFault();

    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /cota|armazenamento/i);

    const countAfter = ((await clinicStoreRepository.getStore()).data!.clinicalAttachments ?? []).length;
    assert.equal(countAfter, countBefore);
  });

  it('5. distingue claramente anexos binários de referências apenas em metadados (DICOM/CBCT sem visualizador diagnóstico)', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];

    const metaRes = await attachmentService.registerMetadataOnlyAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Tomografia Cone Beam Maxila — Referência Externa',
      fileCategory: 'referencia_tomografia',
      originalFileName: 'cbct-maxila-serie-01.dcm',
      mimeType: 'application/dicom',
      estimatedSizeBytes: 84_000_000,
      examDate: '2026-03-11',
      anatomicalRegion: 'Maxila posterior bilateral',
      dicomMetadata: {
        studyInstanceUidDemo: '1.2.826.0.1.3680043.9999.1001',
        modality: 'CBCT',
        seriesDescription: 'Maxila posterior alta resolução',
        slicesCount: 420,
        externalArchiveReference: 'pacs-externo-demo://estudo-1001',
      },
      uploadedByName: professional.name,
    });
    assert.equal(metaRes.ok, true, metaRes.error);
    const rec = metaRes.data!;
    assert.equal(rec.storageKind, 'metadata_only');
    assert.equal(rec.binaryAvailable, false);
    assert.equal(rec.dicomMetadata?.diagnosticViewerAvailable, false);
    assert.equal(rec.dicomMetadata?.modality, 'CBCT');
    assert.equal(isGalleryEligibleAttachment(rec), true);

    // Tentativa de baixar binário deve informar explicitamente que é metadata_only
    const dlAttempt = await attachmentService.getAttachmentBinary(rec.id);
    assert.equal(dlAttempt.ok, false);
    assert.match(dlAttempt.error ?? '', /apenas metadados/i);

    // buildDicomReferenceMetadata sempre fixa diagnosticViewerAvailable = false
    const dicomMeta = buildDicomReferenceMetadata({
      studyInstanceUidDemo: '1.2.3.4',
      modality: 'CT',
    });
    assert.equal(dicomMeta.diagnosticViewerAvailable, false);
  });

  it('6. bloqueia vínculos cruzados entre pacientes ou organizações diferentes no cadastro de anexos', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patientA = store.patients[0];
    const patientB = store.patients[1];
    const professional = store.professionals[0];
    assert.ok(patientA && patientB && patientA.id !== patientB.id);

    // Cria documento para paciente B e tenta anexar ao paciente A
    const docB = await documentCenterService.createDocument({
      patientId: patientB.id,
      professionalId: professional.id,
      title: 'Relatório do Paciente B',
      content: 'Conteúdo sintético exclusivo do paciente B.',
      finalize: false,
    });
    assert.equal(docB.ok, true, docB.error);

    const pngBytes = createSyntheticDemoPngBytes({ bgRgb: [230, 235, 240], accentRgb: [20, 45, 64] });
    const crossDocAttempt = await attachmentService.uploadBinaryAttachment({
      patientId: patientA.id,
      professionalId: professional.id,
      title: 'Tentativa de vínculo cruzado',
      fileCategory: 'fotografia_clinica',
      fileName: 'cruzado.png',
      mimeType: 'image/png',
      bytes: pngBytes,
      documentId: docB.data!.id,
    });
    assert.equal(crossDocAttempt.ok, false);
    assert.match(crossDocAttempt.error ?? '', /outro paciente|organização/i);

    // Tenta vincular caso cirúrgico de outro paciente se existir
    const surgicalCase = (store.surgicalCases ?? []).find((c) => c.patientId !== patientA.id);
    if (surgicalCase) {
      const crossCaseAttempt = await attachmentService.registerMetadataOnlyAttachment({
        patientId: patientA.id,
        professionalId: professional.id,
        title: 'Tentativa caso cirúrgico de outro paciente',
        fileCategory: 'referencia_tomografia',
        originalFileName: 'cross.dcm',
        surgicalCaseId: surgicalCase.id,
      });
      assert.equal(crossCaseAttempt.ok, false);
    }
  });

  it('7. filtra imagens na galeria por paciente, categoria, região anatômica, fase (antes/depois), data, caso cirúrgico e procedimento', async () => {
    await attachmentService.ensureSeedAttachmentBinariesHydrated();
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const procedure = store.procedures[0];
    const surgicalCase = (store.surgicalCases ?? []).find((c) => c.patientId === patient.id);

    const beforeBytes = createSyntheticDemoPngBytes({ bgRgb: [235, 230, 225], accentRgb: [36, 103, 125] });
    const afterBytes = createSyntheticDemoPngBytes({ bgRgb: [225, 242, 236], accentRgb: [20, 45, 64] });

    const upBefore = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Intraoral Antes — Região 11-21',
      fileCategory: 'fotografia_intraoral',
      fileName: 'antes-11-21.png',
      mimeType: 'image/png',
      bytes: beforeBytes,
      examDate: '2026-02-01',
      anatomicalRegion: 'Região 11-21 anterior',
      comparisonPhase: 'antes',
      procedureId: procedure?.id,
      surgicalCaseId: surgicalCase?.id,
    });
    assert.equal(upBefore.ok, true, upBefore.error);

    const upAfter = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Intraoral Depois — Região 11-21',
      fileCategory: 'fotografia_intraoral',
      fileName: 'depois-11-21.png',
      mimeType: 'image/png',
      bytes: afterBytes,
      examDate: '2026-03-15',
      anatomicalRegion: 'Região 11-21 anterior',
      comparisonPhase: 'depois',
      procedureId: procedure?.id,
      surgicalCaseId: surgicalCase?.id,
    });
    assert.equal(upAfter.ok, true, upAfter.error);

    const updatedStore = (await clinicStoreRepository.getStore()).data!;
    const galleryItems = (updatedStore.clinicalAttachments ?? []).filter(
      (a) => a.patientId === patient.id && isGalleryEligibleAttachment(a)
    );

    const filteredBefore = galleryItems.filter(
      (a) =>
        a.fileCategory === 'fotografia_intraoral' &&
        (a.anatomicalRegion ?? '').toLowerCase().includes('11-21') &&
        a.comparisonPhase === 'antes' &&
        (a.examDate ?? '') >= '2026-01-01' &&
        (a.examDate ?? '') <= '2026-02-28' &&
        (!procedure || a.procedureId === procedure.id) &&
        (!surgicalCase || a.surgicalCaseId === surgicalCase.id)
    );
    assert.equal(filteredBefore.length, 1);
    assert.equal(filteredBefore[0].id, upBefore.data!.id);

    const filteredAfter = galleryItems.filter(
      (a) => a.comparisonPhase === 'depois' && (a.anatomicalRegion ?? '').includes('11-21')
    );
    assert.equal(filteredAfter.length, 1);
    assert.equal(filteredAfter[0].id, upAfter.data!.id);
  });

  it('8. cria variante visual derivada não destrutiva preservando integralmente os bytes e o SHA-256 do original', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const origBytes = createSyntheticDemoPngBytes({ bgRgb: [215, 225, 235], accentRgb: [20, 45, 64] });
    const derivedBytes = createSyntheticDemoPngBytes({ bgRgb: [240, 245, 250], accentRgb: [36, 103, 125] });

    const upOrig = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Radiografia Periapical Original',
      fileCategory: 'radiografia',
      fileName: 'periapical-orig.png',
      mimeType: 'image/png',
      bytes: origBytes,
    });
    assert.equal(upOrig.ok, true, upOrig.error);
    const original = upOrig.data!;
    const originalHash = original.integritySha256!;

    const clamped = clampImageAdjustments({
      brightnessPercent: 999,
      contrastPercent: 10,
      zoomPercent: 500,
      rotationDegrees: 90,
    });
    assert.equal(clamped.brightnessPercent, 200);
    assert.equal(clamped.contrastPercent, 50);
    assert.equal(clamped.zoomPercent, 250);
    assert.equal(clamped.rotationDegrees, 90);
    assert.equal(buildNonDestructiveImageFilterCss(clamped), 'brightness(200%) contrast(50%)');

    const derivedRes = await attachmentService.createDerivedImageVariant(original.id, {
      title: 'Periapical — Contraste ajustado',
      adjustments: { brightnessPercent: 125, contrastPercent: 135, zoomPercent: 120, rotationDegrees: 90 },
      renderedBytes: derivedBytes,
      renderedMimeType: 'image/png',
      uploadedByName: professional.name,
    });
    assert.equal(derivedRes.ok, true, derivedRes.error);
    const derived = derivedRes.data!;
    assert.equal(derived.isDerivedVariant, true);
    assert.equal(derived.sourceAttachmentId, original.id);
    assert.notEqual(derived.id, original.id);
    assert.notEqual(derived.storageKey, original.storageKey);
    assert.equal(derived.derivedAdjustments?.brightnessPercent, 125);
    assert.equal(derived.derivedAdjustments?.rotationDegrees, 90);

    // Original permanece intacto, sem alteração de bytes ou hash
    const origDl = await attachmentService.getAttachmentBinary(original.id);
    assert.equal(origDl.ok, true, origDl.error);
    assert.equal(origDl.data!.integrityVerified, true);
    assert.equal(origDl.data!.attachment.integritySha256, originalHash);
    assert.deepEqual(origDl.data!.bytes, origBytes);
  });

  it('9. garante contrato explícito de Object Storage não configurado, ausência de antimalware real e ausência de diagnóstico/medição automatizada', async () => {
    assert.equal(defaultFutureObjectStorageProvider.configured, false);
    assert.equal(defaultFutureObjectStorageProvider.malwareInspectionAvailable, false);

    const putAttempt = await defaultFutureObjectStorageProvider.putObject();
    assert.equal(putAttempt.ok, false);
    const urlAttempt = await defaultFutureObjectStorageProvider.createAuthorizedTemporaryDownloadUrl();
    assert.equal(urlAttempt.ok, false);
    const scanAttempt = await defaultFutureObjectStorageProvider.requestMalwareScan();
    assert.equal(scanAttempt.ok, false);
    assert.equal(scanAttempt.status, 'nao_executado_demo');

    // Validação pura rejeita arquivos vazios e não injeta qualquer campo de diagnóstico automatizado
    const emptyVal = validateAttachmentUpload({
      fileName: 'vazio.png',
      mimeType: 'image/png',
      bytes: new Uint8Array(0),
      currentOrgUsedBytes: 0,
    });
    assert.equal(emptyVal.valid, false);
    assert.equal('autoDiagnosis' in emptyVal, false);
    assert.equal('clinicalMeasurementMm' in emptyVal, false);
  });

  it('10. cria solicitação de assinatura demonstrativa vinculada a documento finalizado + SHA-256, rejeitando rascunhos', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const futureDate = '2099-12-31';

    const draftDoc = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Relatório ainda em rascunho',
      content: 'Conteúdo em elaboração.',
      finalize: false,
    });
    assert.equal(draftDoc.ok, true, draftDoc.error);

    const draftSig = await documentSignatureService.createSignatureRequest({
      documentId: draftDoc.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'paralela',
      signatories: [{ role: 'paciente', name: patient.fullName }],
      expiresAt: futureDate,
    });
    assert.equal(draftSig.ok, false);
    assert.match(draftSig.error ?? '', /finalizados/i);

    const finalDoc = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Relatório Clínico Finalizado para Assinatura',
      content: 'Relatório sintético finalizado para vínculo de assinatura demonstrativa.',
      finalize: true,
      finalizedByName: professional.name,
    });
    assert.equal(finalDoc.ok, true, finalDoc.error);

    const sigRes = await documentSignatureService.createSignatureRequest({
      documentId: finalDoc.data!.id,
      mechanismCategory: 'eletronica_avancada_preparatoria',
      signingOrderMode: 'paralela',
      signatories: [
        { role: 'profissional', name: professional.name },
        { role: 'paciente', name: patient.fullName },
      ],
      expiresAt: futureDate,
      requestedByName: professional.name,
    });
    assert.equal(sigRes.ok, true, sigRes.error);
    const req = sigRes.data!;
    assert.equal(req.documentId, finalDoc.data!.id);
    assert.equal(req.documentVersionNumber, finalDoc.data!.versionNumber ?? 1);
    assert.equal(req.verificationLevel, 'demonstrativa_simulada');
    assert.equal(req.demoDisclaimer, DEMO_SIGNATURE_DISCLAIMER);
    assert.equal(req.contentHashSha256, await computeDocumentContentHashSha256(finalDoc.data!));
    assert.equal(req.signatories.length, 2);
  });

  it('11. rastreia múltiplos signatários independentemente e aplica ordem sequencial versus paralela', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const futureDate = '2099-12-31';

    const doc = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Documento Multi-signatários',
      content: 'Texto sintético finalizado.',
      finalize: true,
    });
    assert.equal(doc.ok, true, doc.error);

    // Sequencial: signatário 2 não pode assinar antes do signatário 1
    const seqReq = await documentSignatureService.createSignatureRequest({
      documentId: doc.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'sequencial',
      signatories: [
        { role: 'profissional', name: professional.name, signingOrder: 1 },
        { role: 'paciente', name: patient.fullName, signingOrder: 2 },
      ],
      expiresAt: futureDate,
    });
    assert.equal(seqReq.ok, true, seqReq.error);
    const [sig1, sig2] = seqReq.data!.signatories;

    const outOfOrder = await documentSignatureService.recordSignatoryDemoAction(seqReq.data!.id, {
      signatoryId: sig2.id,
      action: 'assinar_demo',
    });
    assert.equal(outOfOrder.ok, false);
    assert.match(outOfOrder.error ?? '', /ordem sequencial/i);

    const step1 = await documentSignatureService.recordSignatoryDemoAction(seqReq.data!.id, {
      signatoryId: sig1.id,
      action: 'assinar_demo',
    });
    assert.equal(step1.ok, true, step1.error);
    assert.equal(step1.data!.status, 'pendente');
    assert.equal(step1.data!.signatories[0].status, 'concluida_demo');
    assert.equal(step1.data!.signatories[1].status, 'pendente');

    const step2 = await documentSignatureService.recordSignatoryDemoAction(seqReq.data!.id, {
      signatoryId: sig2.id,
      action: 'assinar_demo',
    });
    assert.equal(step2.ok, true, step2.error);
    assert.equal(step2.data!.status, 'concluida');
    assert.equal(step2.data!.verificationLevel, 'demonstrativa_simulada');
    assert.ok(step2.data!.completedAt);

    // Paralela: signatário 2 pode assinar antes do signatário 1
    const parReq = await documentSignatureService.createSignatureRequest({
      documentId: doc.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'paralela',
      signatories: [
        { role: 'profissional', name: professional.name, signingOrder: 1 },
        { role: 'testemunha', name: 'Testemunha Demo', signingOrder: 2 },
      ],
      expiresAt: futureDate,
    });
    assert.equal(parReq.ok, true, parReq.error);
    const parSecond = await documentSignatureService.recordSignatoryDemoAction(parReq.data!.id, {
      signatoryId: parReq.data!.signatories[1].id,
      action: 'assinar_demo',
    });
    assert.equal(parSecond.ok, true, parSecond.error);
    assert.equal(parSecond.data!.signatories[1].status, 'concluida_demo');
    assert.equal(parSecond.data!.signatories[0].status, 'pendente');
  });

  it('12. bloqueia responsável financeiro em termo de consentimento informado clínico e permite em contrato de prestação de serviços', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const futureDate = '2099-12-31';

    const consentDoc = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      category: 'informed_consent',
      subtype: 'consentimento_bucomaxilofacial',
      title: 'TCLE Cirúrgico Demonstrativo',
      content: 'Termo de consentimento informado sintético finalizado.',
      consentSections: {
        authorizationScope: 'clinical_informed_consent',
        proposedProcedure: 'Procedimento cirúrgico odontológico demonstrativo',
        objectives: 'Reabilitação funcional',
        expectedBenefits: 'Recuperação estrutural',
        disclosedRisks: 'Riscos cirúrgicos informados pelo profissional',
        alternatives: 'Alternativas conservadoras discutidas',
        limitations: 'Resultados individuais podem variar',
        instructions: 'Seguir orientações pós-operatórias',
        signaturePlaceholders: 'Espaço ilustrativo de assinatura',
        professionalReviewed: true,
        documentAvailabilityDoesNotImplyFitness: true,
      },
      finalize: true,
    });
    assert.equal(consentDoc.ok, true, consentDoc.error);

    const blockedFinancial = await documentSignatureService.createSignatureRequest({
      documentId: consentDoc.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'paralela',
      signatories: [{ role: 'responsavel_financeiro', name: 'Pagador Terceiro Demo' }],
      expiresAt: futureDate,
    });
    assert.equal(blockedFinancial.ok, false);
    assert.match(blockedFinancial.error ?? '', /responsável financeiro/i);

    const allowedLegal = await documentSignatureService.createSignatureRequest({
      documentId: consentDoc.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'paralela',
      signatories: [{ role: 'responsavel_legal', name: 'Responsável Legal Demo' }],
      expiresAt: futureDate,
    });
    assert.equal(allowedLegal.ok, true, allowedLegal.error);

    const contractDoc = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      category: 'service_agreement',
      subtype: 'contrato_tratamento_odontologico',
      title: 'Contrato de Prestação de Serviços Demo',
      content: 'Contrato financeiro sintético finalizado.',
      finalize: true,
    });
    assert.equal(contractDoc.ok, true, contractDoc.error);

    const allowedFinancialOnContract = await documentSignatureService.createSignatureRequest({
      documentId: contractDoc.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'paralela',
      signatories: [
        { role: 'responsavel_financeiro', name: 'Responsável Financeiro Demo' },
        { role: 'representante_clinica', name: 'Clínica Demo' },
      ],
      expiresAt: futureDate,
    });
    assert.equal(allowedFinancialOnContract.ok, true, allowedFinancialOnContract.error);
  });

  it('13. registra recusa de signatário e revogação de solicitação preservando histórico e timestamps', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const futureDate = '2099-12-31';

    const doc = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Documento para Recusa e Revogação',
      content: 'Conteúdo sintético.',
      finalize: true,
    });
    assert.equal(doc.ok, true, doc.error);

    const reqDecline = await documentSignatureService.createSignatureRequest({
      documentId: doc.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'paralela',
      signatories: [{ role: 'paciente', name: patient.fullName }],
      expiresAt: futureDate,
    });
    assert.equal(reqDecline.ok, true, reqDecline.error);

    // Recusa sem motivo deve falhar
    const noReason = await documentSignatureService.recordSignatoryDemoAction(reqDecline.data!.id, {
      signatoryId: reqDecline.data!.signatories[0].id,
      action: 'recusar',
      declineReason: '   ',
    });
    assert.equal(noReason.ok, false);

    const declined = await documentSignatureService.recordSignatoryDemoAction(reqDecline.data!.id, {
      signatoryId: reqDecline.data!.signatories[0].id,
      action: 'recusar',
      declineReason: 'Paciente solicitou revisão de cláusula antes de confirmar.',
    });
    assert.equal(declined.ok, true, declined.error);
    assert.equal(declined.data!.status, 'recusada');
    assert.ok(declined.data!.signatories[0].actedAt);
    assert.match(declined.data!.signatories[0].declineReason ?? '', /revisão de cláusula/i);

    const reqRevoke = await documentSignatureService.createSignatureRequest({
      documentId: doc.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'paralela',
      signatories: [{ role: 'paciente', name: patient.fullName }],
      expiresAt: futureDate,
    });
    assert.equal(reqRevoke.ok, true, reqRevoke.error);

    const revoked = await documentSignatureService.revokeSignatureRequest(reqRevoke.data!.id, {
      reason: 'Substituída por solicitação revisada.',
      revokedByName: professional.name,
    });
    assert.equal(revoked.ok, true, revoked.error);
    assert.equal(revoked.data!.status, 'revogada');
    assert.ok(revoked.data!.revokedAt);
    assert.equal(revoked.data!.revocationReason, 'Substituída por solicitação revisada.');
  });

  it('14. transita solicitações vencidas para expirada e impede novas assinaturas após expiração', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];

    const doc = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Documento com Solicitação Expirável',
      content: 'Texto finalizado.',
      finalize: true,
    });
    assert.equal(doc.ok, true, doc.error);

    const req = await documentSignatureService.createSignatureRequest({
      documentId: doc.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'paralela',
      signatories: [{ role: 'paciente', name: patient.fullName }],
      expiresAt: '2099-01-01',
    });
    assert.equal(req.ok, true, req.error);

    // Avalia regra pura em data posterior à expiração
    const expiredEval = applySignatureExpirationIfNeeded(req.data!, '2100-01-01T10:00:00.000Z');
    assert.equal(expiredEval.status, 'expirada');
    assert.equal(expiredEval.signatories[0].status, 'expirada');

    // Persiste solicitação com expiresAt no passado para testar bloqueio via serviço
    const currentStore = (await clinicStoreRepository.getStore()).data!;
    await clinicStoreRepository.saveStore({
      ...currentStore,
      signatureRequests: (currentStore.signatureRequests ?? []).map((r) =>
        r.id === req.data!.id ? { ...r, expiresAt: '2020-01-01' } : r
      ),
    });

    const signAttempt = await documentSignatureService.recordSignatoryDemoAction(req.data!.id, {
      signatoryId: req.data!.signatories[0].id,
      action: 'assinar_demo',
    });
    assert.equal(signAttempt.ok, false);
    assert.match(signAttempt.error ?? '', /expirada/i);

    const afterStore = (await clinicStoreRepository.getStore()).data!;
    const persisted = (afterStore.signatureRequests ?? []).find((r) => r.id === req.data!.id)!;
    assert.equal(persisted.status, 'expirada');
  });

  it('15. ao criar aditivo/nova versão de documento finalizado, invalida automaticamente assinaturas da versão anterior preservando evidência histórica', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];

    const docV1 = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Contrato Cirúrgico v1',
      content: 'Versão original finalizada.',
      finalize: true,
    });
    assert.equal(docV1.ok, true, docV1.error);

    const sigV1 = await documentSignatureService.createSignatureRequest({
      documentId: docV1.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'paralela',
      signatories: [{ role: 'paciente', name: patient.fullName }],
      expiresAt: '2099-12-31',
    });
    assert.equal(sigV1.ok, true, sigV1.error);

    const signedV1 = await documentSignatureService.recordSignatoryDemoAction(sigV1.data!.id, {
      signatoryId: sigV1.data!.signatories[0].id,
      action: 'assinar_demo',
    });
    assert.equal(signedV1.ok, true, signedV1.error);
    const originalActedAt = signedV1.data!.signatories[0].actedAt;
    assert.ok(originalActedAt);

    // Cria aditivo v2 via documentCenterService
    const amendment = await documentCenterService.createAmendmentDocument(docV1.data!.id, {
      amendmentReason: 'Atualização de cronograma de retorno pós-operatório.',
      content: 'Conteúdo do aditivo v2.',
      finalize: true,
      finalizedByName: professional.name,
    });
    assert.equal(amendment.ok, true, amendment.error);

    const afterStore = (await clinicStoreRepository.getStore()).data!;
    const invalidatedReq = (afterStore.signatureRequests ?? []).find((r) => r.id === sigV1.data!.id)!;
    assert.equal(invalidatedReq.status, 'invalidada_por_alteracao');
    assert.equal(invalidatedReq.invalidatedByDocumentId, amendment.data!.id);
    assert.ok(invalidatedReq.invalidatedAt);
    // Evidência histórica do signatário da v1 permanece preservada
    assert.equal(invalidatedReq.signatories[0].actedAt, originalActedAt);
    assert.equal(invalidatedReq.signatories[0].status, 'concluida_demo');

    // Evento de auditoria técnica registrado para a invalidação
    const invAudit = (afterStore.documentAuditEvents ?? []).find(
      (e) => e.action === 'assinatura_invalidada_por_alteracao' && e.resourceId === sigV1.data!.id
    );
    assert.ok(invAudit, 'Deve registrar trilha de auditoria para assinatura invalidada por aditivo');
  });

  it('16. confirma que o provedor externo de assinatura não configurado jamais simula status verificado ou certificado válido', async () => {
    assert.equal(defaultFutureSignatureProvider.configured, false);

    const envRes = await defaultFutureSignatureProvider.createExternalEnvelope();
    assert.equal(envRes.ok, false);

    const cbRes = await defaultFutureSignatureProvider.verifyAuthenticatedCallback();
    assert.equal(cbRes.ok, false);
    assert.equal(cbRes.verified, false);

    const cryptoRes = await defaultFutureSignatureProvider.verifySignatureCryptographically();
    assert.equal(cryptoRes.ok, false);
    assert.equal(cryptoRes.verificationLevel, 'demonstrativa_simulada');

    const dlRes = await defaultFutureSignatureProvider.retrieveSignedDocumentAndEvidence();
    assert.equal(dlRes.ok, false);
  });

  it('17. compartilha apenas documento finalizado ou anexo específico, sem URL pública permanente, com expiração, revogação e preparo para portal futuro', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];

    // Rejeita compartilhamento genérico sem documento ou anexo específico
    const emptyShare = await documentSignatureService.createDocumentShare({
      patientId: patient.id,
      recipientKind: 'paciente',
      recipientName: patient.fullName,
      purpose: 'Entrega completa do prontuário',
      authorizedScope: 'visualizacao_documento_especifico',
      expiresAt: '2099-12-31',
    });
    assert.equal(emptyShare.ok, false);
    assert.match(emptyShare.error ?? '', /documento específico|prontuário completo/i);

    const finalDoc = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Atestado Odontológico Finalizado',
      content: 'Atestado sintético finalizado.',
      finalize: true,
    });
    assert.equal(finalDoc.ok, true, finalDoc.error);

    const shareRes = await documentSignatureService.createDocumentShare({
      patientId: patient.id,
      documentId: finalDoc.data!.id,
      recipientKind: 'paciente',
      recipientName: patient.fullName,
      recipientReferenceDemo: 'paciente.demo@example.com',
      purpose: 'Entrega de via controlada do atestado ao paciente.',
      authorizedScope: 'impressao_exportacao_documento_especifico',
      availableForFuturePatientPortal: true,
      expiresAt: '2099-12-31',
      createdByName: professional.name,
    });
    assert.equal(shareRes.ok, true, shareRes.error);
    const share = shareRes.data!;
    assert.equal(share.hasPublicPermanentUrl, false);
    assert.equal(share.availableForFuturePatientPortal, true);
    assert.equal(share.status, 'ativo');

    // Expiração pura
    const expiredShare = applyShareExpirationIfNeeded(share, '2100-01-01T00:00:00.000Z');
    assert.equal(expiredShare.status, 'expirado');

    // Revogação desativa flag de portal futuro e preserva histórico de revogação
    const revoked = await documentSignatureService.revokeDocumentShare(share.id, {
      reason: 'Entrega já concluída presencialmente.',
      revokedByName: professional.name,
    });
    assert.equal(revoked.ok, true, revoked.error);
    assert.equal(revoked.data!.status, 'revogado');
    assert.equal(revoked.data!.availableForFuturePatientPortal, false);
    assert.equal(revoked.data!.revocationHistory.length, 1);
    assert.match(revoked.data!.revocationHistory[0].reason, /presencialmente/i);
  });

  it('18. registra eventos append-only de auditoria técnica sem expor corpo clínico HTML sensível no resumo técnico', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const secretClinicalText = 'SEGREDO_CLINICO_DIAGNOSTICO_SENSIVEL_XYZ_9876';

    const docRes = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Laudo Clínico Confidencial',
      content: `<p>${secretClinicalText}</p>`,
      bodyHtml: `<p><strong>${secretClinicalText}</strong></p>`,
      finalize: true,
      finalizedByName: professional.name,
    });
    assert.equal(docRes.ok, true, docRes.error);

    const afterStore = (await clinicStoreRepository.getStore()).data!;
    const docAuditEvents = (afterStore.documentAuditEvents ?? []).filter(
      (e) => e.resourceId === docRes.data!.id
    );
    assert.ok(docAuditEvents.length >= 1, 'Criação/finalização de documento deve emitir evento de auditoria');
    for (const evt of docAuditEvents) {
      assert.equal(
        evt.technicalSummary.includes(secretClinicalText),
        false,
        'Auditoria técnica jamais deve copiar corpo clínico integral'
      );
    }

    // Higienização direta de resumo técnico remove HTML e limita tamanho
    const longHtml = `<div><script>x()</script>${'A'.repeat(400)}</div>`;
    const cleanEvt = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName: professional.name,
      action: 'documento_visualizado',
      resourceType: 'clinical_document',
      resourceId: docRes.data!.id,
      patientId: patient.id,
      technicalSummary: longHtml,
    });
    assert.equal(cleanEvt.technicalSummary.includes('<'), false);
    assert.ok(cleanEvt.technicalSummary.length <= 240);
  });

  it('19. permite configurar políticas de retenção (anos ou revisão jurídica pendente) e proíbe exclusão física genérica', async () => {
    const defaults = createDefaultDocumentControlSettings();
    assert.ok(defaults.retentionPolicies.length >= 5);
    // Padrão não inventa prazos legais universais obrigatórios (null = revisão jurídica pendente)
    assert.ok(defaults.retentionPolicies.every((r) => r.configuredYears === null));
    assert.ok(defaults.retentionPolicies.every((r) => r.preventGenericHardDelete === true));

    // Tenta habilitar exclusão física genérica -> bloqueado
    const illegalHardDelete = await documentSignatureService.updateDocumentControlSettings({
      retentionPolicies: defaults.retentionPolicies.map((r, idx) =>
        idx === 0 ? { ...r, preventGenericHardDelete: false as unknown as true } : r
      ),
    });
    assert.equal(illegalHardDelete.ok, false);
    assert.match(illegalHardDelete.error ?? '', /exclusão física/i);

    // Tenta informar prazo inválido (0 anos) -> bloqueado
    const invalidYears = await documentSignatureService.updateDocumentControlSettings({
      retentionPolicies: defaults.retentionPolicies.map((r, idx) =>
        idx === 0 ? { ...r, configuredYears: 0 } : r
      ),
    });
    assert.equal(invalidYears.ok, false);

    // Configuração organizacional explícita (ex.: 20 anos para documentos clínicos, null para demais) -> aceito
    const validUpdate = await documentSignatureService.updateDocumentControlSettings({
      retentionPolicies: defaults.retentionPolicies.map((r) =>
        r.categoryKey === 'clinical_document'
          ? { ...r, configuredYears: 20, governanceNote: 'Prazo definido pela assessoria jurídica da organização.' }
          : r
      ),
      updatedByName: 'Gestora Demo',
    });
    assert.equal(validUpdate.ok, true, validUpdate.error);
    const updatedClinicalRule = validUpdate.data!.retentionPolicies.find(
      (r) => r.categoryKey === 'clinical_document'
    )!;
    assert.equal(updatedClinicalRule.configuredYears, 20);
    assert.equal(updatedClinicalRule.preventGenericHardDelete, true);
  });

  it('20. calcula indicadores operacionais e alertas dinamicamente a partir dos registros reais do store (zero números estáticos)', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];

    const beforeRes = await documentSignatureService.getControlIndicatorsSummary();
    assert.equal(beforeRes.ok, true, beforeRes.error);
    const before = beforeRes.data!;

    // Cria 1 contrato em rascunho + 1 documento finalizado com assinatura pendente + 1 anexo binário
    const draftContract = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      category: 'service_agreement',
      subtype: 'contrato_tratamento_odontologico',
      title: 'Contrato Rascunho para Indicador',
      content: 'Rascunho de contrato.',
      finalize: false,
    });
    assert.equal(draftContract.ok, true, draftContract.error);

    const finalizedDoc = await documentCenterService.createDocument({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Relatório Finalizado para Assinatura Pendente',
      content: 'Finalizado.',
      finalize: true,
    });
    assert.equal(finalizedDoc.ok, true, finalizedDoc.error);

    const sigReq = await documentSignatureService.createSignatureRequest({
      documentId: finalizedDoc.data!.id,
      mechanismCategory: 'eletronica_simples_demo',
      signingOrderMode: 'paralela',
      signatories: [{ role: 'paciente', name: patient.fullName }],
      expiresAt: '2099-12-31',
    });
    assert.equal(sigReq.ok, true, sigReq.error);

    const pngBytes = createSyntheticDemoPngBytes({ bgRgb: [220, 230, 240], accentRgb: [20, 45, 64] });
    const up = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Foto Dinâmica Indicador',
      fileCategory: 'fotografia_clinica',
      fileName: 'indicador.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });
    assert.equal(up.ok, true, up.error);

    const afterRes = await documentSignatureService.getControlIndicatorsSummary();
    assert.equal(afterRes.ok, true, afterRes.error);
    const after = afterRes.data!;

    assert.equal(after.pendingDraftContractsCount, before.pendingDraftContractsCount + 1);
    assert.equal(after.pendingSignatureRequestsCount, before.pendingSignatureRequestsCount + 1);
    assert.equal(after.binaryAttachmentsCount, before.binaryAttachmentsCount + 1);
    assert.equal(after.storageUsedBytes, before.storageUsedBytes + pngBytes.byteLength);
    assert.ok(after.alerts.some((a) => a.code === 'SIGNATURES_PENDING'));
    assert.ok(after.alerts.some((a) => a.code === 'DRAFTS_PENDING_FINALIZATION'));
  });

  it('21. executa backup/restore ciente de binários (verifica SHA-256, aborta binário corrompido e marca exportação somente metadados como parcial)', async () => {
    const store = (await clinicStoreRepository.getStore()).data!;
    const patient = store.patients[0];
    const professional = store.professionals[0];
    const pngBytes = createSyntheticDemoPngBytes({ bgRgb: [230, 240, 248], accentRgb: [36, 103, 125] });

    const up = await attachmentService.uploadBinaryAttachment({
      patientId: patient.id,
      professionalId: professional.id,
      title: 'Imagem para Roundtrip de Backup',
      fileCategory: 'fotografia_clinica',
      fileName: 'backup-roundtrip.png',
      mimeType: 'image/png',
      bytes: pngBytes,
    });
    assert.equal(up.ok, true, up.error);
    const attId = up.data!.id;
    const storageKey = up.data!.storageKey!;

    // (a) Exportação COM binários
    const fullExport = await backupService.exportDemoBackup({ includeAttachmentBinaries: true });
    assert.equal(fullExport.ok, true, fullExport.error);
    assert.equal(fullExport.data!.summary.includesAttachmentBinaries, true);
    assert.ok((fullExport.data!.summary.includedBinariesCount ?? 0) >= 1);

    // Limpa binários em IndexedDB e restaura a partir do backup -> binário volta íntegro
    await clearAllDemoBinaries();
    const restoredFull = await clinicService.importDemoBackup(fullExport.data!.jsonString);
    assert.equal(restoredFull.ok, true, restoredFull.error);

    const dlRestored = await attachmentService.getAttachmentBinary(attId);
    assert.equal(dlRestored.ok, true, dlRestored.error);
    assert.equal(dlRestored.data!.integrityVerified, true);
    assert.deepEqual(dlRestored.data!.bytes, pngBytes);

    // (b) Binário corrompido (SHA-256 divergente) deve abortar importação
    const corruptedPayload = JSON.parse(fullExport.data!.jsonString);
    corruptedPayload.attachmentBinaries[storageKey].base64 = Buffer.from('CORRUPTED_BYTES').toString('base64');
    const corruptImport = await clinicService.importDemoBackup(JSON.stringify(corruptedPayload));
    assert.equal(corruptImport.ok, false);
    assert.match(corruptImport.error ?? '', /SHA-256|integridade/i);

    // (c) Exportação SOMENTE metadados declara explicitamente backup parcial e marca binário ausente após restauração
    const metaOnlyExport = await backupService.exportDemoBackup({ includeAttachmentBinaries: false });
    assert.equal(metaOnlyExport.ok, true, metaOnlyExport.error);
    assert.equal(metaOnlyExport.data!.summary.includesAttachmentBinaries, false);
    assert.match(metaOnlyExport.data!.summary.backupCompletenessLabel ?? '', /parcial|NÃO incluídos/i);

    await clearAllDemoBinaries();
    const restoredMetaOnly = await clinicService.importDemoBackup(metaOnlyExport.data!.jsonString);
    assert.equal(restoredMetaOnly.ok, true, restoredMetaOnly.error);
    const reconciledAtt = restoredMetaOnly.data!.snapshot.clinicalAttachments.find((a) => a.id === attId)!;
    assert.equal(reconciledAtt.binaryAvailable, false);
    assert.equal(reconciledAtt.status, 'binario_indisponivel');
  });

  it('22. executa migração segura 2.15.0 -> 2.16.0 com backup pré-migração, integridade referencial e RBAC de galeria/controle documental', async () => {
    const currentStore = (await clinicStoreRepository.getStore()).data!;
    assert.equal(CURRENT_SCHEMA_VERSION, '2.16.0');
    assert.equal(currentStore.schemaVersion, '2.16.0');

    // Simula store legado na versão 2.15.0 sem as coleções da Parte 2/2
    const legacy215: StorageSchemaV1 = {
      ...currentStore,
      schemaVersion: '2.15.0',
      appVersion: '0.12.4',
    };
    delete legacy215.signatureRequests;
    delete legacy215.documentShareRecords;
    delete legacy215.documentAuditEvents;
    delete legacy215.documentControlSettings;

    storage.clear();
    storage.setItem(APP_STORAGE_KEY, JSON.stringify(legacy215));

    const migratedRes = await clinicStoreRepository.getStore();
    assert.equal(migratedRes.ok, true, migratedRes.error);
    const migrated = migratedRes.data!;
    assert.equal(migrated.schemaVersion, '2.16.0');
    assert.equal(migrated.patients.length, currentStore.patients.length);
    assert.equal(migrated.clinicalDocuments.length, currentStore.clinicalDocuments.length);
    assert.ok(Array.isArray(migrated.signatureRequests));
    assert.ok(Array.isArray(migrated.documentShareRecords));
    assert.ok(Array.isArray(migrated.documentAuditEvents));
    assert.ok(migrated.documentControlSettings);

    const preBackupRaw = storage.getItem(MIGRATION_BACKUP_STORAGE_KEY);
    assert.ok(preBackupRaw, 'Backup pré-migração 2.15.0 -> 2.16.0 deve existir');

    const integrity = validateStoreReferentialIntegrity(migrated);
    assert.equal(integrity.valid, true, integrity.errors.join('; '));

    // RBAC: documents.gallery.view é estritamente clínica (bloqueada para recepção, financeiro, auditor, suporte técnico e org_admin sem vínculo assistencial)
    const receptionPerms = resolveEffectivePermissions({ roleCode: 'receptionist' });
    assert.equal(receptionPerms.includes('documents.gallery.view'), false);
    assert.equal(receptionPerms.includes('documents.audit.view'), false);

    const financialPerms = resolveEffectivePermissions({ roleCode: 'financial' });
    assert.equal(financialPerms.includes('documents.gallery.view'), false);

    const auditorPerms = resolveEffectivePermissions({ roleCode: 'auditor' });
    assert.equal(auditorPerms.includes('documents.gallery.view'), false);
    assert.equal(auditorPerms.includes('documents.audit.view'), true);

    const techAdminPerms = resolveEffectivePermissions({ roleCode: 'platform_tech_admin' });
    assert.deepEqual(techAdminPerms, ['audit.view']);

    const orgAdminNoCare = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: false,
    });
    assert.equal(orgAdminNoCare.includes('documents.gallery.view'), false);
    assert.equal(orgAdminNoCare.includes('documents.signatures.manage'), true);
    assert.equal(orgAdminNoCare.includes('documents.audit.view'), true);

    const orgAdminWithCare = resolveEffectivePermissions({
      roleCode: 'org_admin',
      hasClinicalCareLink: true,
    });
    assert.equal(orgAdminWithCare.includes('documents.gallery.view'), true);

    const clinicianPerms = resolveEffectivePermissions({ roleCode: 'health_professional' });
    assert.equal(clinicianPerms.includes('documents.gallery.view'), true);
    assert.equal(clinicianPerms.includes('documents.attachments.manage'), true);
    assert.equal(clinicianPerms.includes('documents.signatures.manage'), true);
  });
});
