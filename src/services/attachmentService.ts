// ============================================================================
// HEALTHTECH — SERVIÇO DE ARQUIVOS CLÍNICOS, ANEXOS E GALERIA (v0.12.5–v0.12.6)
// Reutiliza `ClinicalAttachmentRecord` sem catálogos duplicados.
// Armazena binários pequenos sintéticos em IndexedDB (`attachmentBinaryStorage`)
// e NUNCA grava binários grandes em LocalStorage.
// ============================================================================

import {
  buildDicomReferenceMetadata,
  clampImageAdjustments,
  createSyntheticDemoPdfBytes,
  createSyntheticDemoPngBytes,
  mapExtendedCategoryToLegacyCategory,
  validateAttachmentUpload,
} from '@/src/domain/attachmentValidationRules';
import { createDocumentAuditEvent } from '@/src/domain/documentSignatureAndControlRules';
import { isValidCivilDate } from '@/src/lib/date';
import { generateUuid } from '@/src/lib/uuid';
import {
  computeSha256Hex,
  deleteBinaryFromDemoStore,
  getBinaryFromDemoStore,
  getTotalUsedBinaryBytes,
  hasBinaryInDemoStore,
  putBinaryInDemoStore,
} from '@/src/repositories/attachmentBinaryStorage';
import type { PermissionCode } from '@/shared/authContracts';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type {
  AttachmentComparisonPhase,
  AttachmentImageAdjustments,
  ClinicalAttachmentCategoryExtended,
  ClinicalAttachmentRecord,
  DicomReferenceMetadata,
  EntityId,
  RepositoryResult,
  StorageSchemaV1,
} from '@/src/types/models';
import { DEFAULT_ATTACHMENT_STORAGE_LIMITS } from '@/src/types/models';

export interface UploadClinicalAttachmentInput {
  patientId: EntityId;
  professionalId: EntityId;
  title: string;
  fileCategory: ClinicalAttachmentCategoryExtended;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  uploadedByName?: string;
  examDate?: string;
  description?: string;
  notes?: string;
  appointmentId?: EntityId;
  clinicalNoteId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  surgicalCaseId?: EntityId;
  documentId?: EntityId;
  procedureId?: EntityId;
  anatomicalRegion?: string;
  comparisonPhase?: AttachmentComparisonPhase;
  dicomMetadata?: Omit<DicomReferenceMetadata, 'diagnosticViewerAvailable'>;
  effectivePermissions?: readonly PermissionCode[];
}

export interface RegisterMetadataOnlyAttachmentInput {
  patientId: EntityId;
  professionalId: EntityId;
  title: string;
  fileCategory: ClinicalAttachmentCategoryExtended;
  originalFileName: string;
  mimeType?: string;
  estimatedSizeBytes?: number;
  uploadedByName?: string;
  examDate?: string;
  description?: string;
  notes?: string;
  appointmentId?: EntityId;
  clinicalNoteId?: EntityId;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  surgicalCaseId?: EntityId;
  documentId?: EntityId;
  procedureId?: EntityId;
  anatomicalRegion?: string;
  comparisonPhase?: AttachmentComparisonPhase;
  dicomMetadata?: Omit<DicomReferenceMetadata, 'diagnosticViewerAvailable'>;
  effectivePermissions?: readonly PermissionCode[];
}

export interface CreateDerivedImageVariantInput {
  title?: string;
  description?: string;
  adjustments: Partial<AttachmentImageAdjustments>;
  uploadedByName?: string;
  /** Opcional: bytes PNG/JPEG renderizados pelo cliente; se ausentes, cria variante de metadados/ajustes preservando o original. */
  renderedBytes?: Uint8Array;
  renderedMimeType?: string;
}

function validateAttachmentRelations(
  store: StorageSchemaV1,
  links: {
    patientId: EntityId;
    professionalId: EntityId;
    appointmentId?: EntityId;
    clinicalNoteId?: EntityId;
    treatmentPlanId?: EntityId;
    surgicalCaseId?: EntityId;
    documentId?: EntityId;
    procedureId?: EntityId;
  }
): string | null {
  const orgId = store.selectedOrganizationId;
  const clinicId = store.selectedClinicId;

  const patient = store.patients.find((p) => p.id === links.patientId);
  if (!patient) return 'Paciente não encontrado.';
  if (patient.organizationId !== orgId || patient.clinicId !== clinicId) {
    return 'O paciente selecionado não pertence à organização/clínica ativa.';
  }

  const prof = store.professionals.find((p) => p.id === links.professionalId);
  if (!prof) return 'Profissional responsável não encontrado.';
  if (prof.organizationId !== orgId || prof.clinicId !== clinicId) {
    return 'O profissional selecionado não pertence à organização/clínica ativa.';
  }

  if (links.appointmentId) {
    const appt = store.appointments.find((a) => a.id === links.appointmentId);
    if (!appt || appt.organizationId !== orgId || appt.patientId !== links.patientId) {
      return 'Atendimento vinculado inválido ou pertencente a outro paciente/organização.';
    }
  }
  if (links.clinicalNoteId) {
    const note = store.clinicalNotes.find((n) => n.id === links.clinicalNoteId);
    if (!note || note.organizationId !== orgId || note.patientId !== links.patientId) {
      return 'Registro clínico vinculado inválido ou pertencente a outro paciente/organização.';
    }
  }
  if (links.treatmentPlanId) {
    const plan = (store.treatmentPlans ?? []).find((tp) => tp.id === links.treatmentPlanId);
    if (!plan || plan.organizationId !== orgId || plan.patientId !== links.patientId) {
      return 'Plano de tratamento vinculado inválido ou pertencente a outro paciente/organização.';
    }
  }
  if (links.surgicalCaseId) {
    const sc = (store.surgicalCases ?? []).find((c) => c.id === links.surgicalCaseId);
    if (!sc || sc.organizationId !== orgId || sc.patientId !== links.patientId) {
      return 'Caso cirúrgico vinculado inválido ou pertencente a outro paciente/organização.';
    }
  }
  if (links.documentId) {
    const doc = (store.clinicalDocuments ?? []).find((d) => d.id === links.documentId);
    if (!doc || doc.organizationId !== orgId || doc.patientId !== links.patientId) {
      return 'Documento vinculado inválido ou pertencente a outro paciente/organização.';
    }
  }
  if (links.procedureId) {
    const proc = (store.procedures ?? []).find((p) => p.id === links.procedureId);
    if (!proc || proc.organizationId !== orgId) {
      return 'Procedimento vinculado não encontrado nesta organização.';
    }
  }
  return null;
}

export const attachmentService = {
  async getStorageUsageSummary(): Promise<{
    usedBytes: number;
    limitBytes: number;
    maxFileSizeBytes: number;
    utilizationPercent: number;
  }> {
    const storeRes = await clinicStoreRepository.getStore();
    const store = storeRes.ok ? storeRes.data : undefined;
    const limits =
      store?.documentControlSettings?.storageLimits ?? DEFAULT_ATTACHMENT_STORAGE_LIMITS;
    const usedBytes = await getTotalUsedBinaryBytes(store?.selectedOrganizationId);
    const utilizationPercent =
      limits.maxTotalStorageBytes > 0
        ? Math.min(100, Math.round((usedBytes / limits.maxTotalStorageBytes) * 1000) / 10)
        : 0;
    return {
      usedBytes,
      limitBytes: limits.maxTotalStorageBytes,
      maxFileSizeBytes: limits.maxFileSizeBytes,
      utilizationPercent,
    };
  },

  async uploadBinaryAttachment(
    input: UploadClinicalAttachmentInput
  ): Promise<RepositoryResult<ClinicalAttachmentRecord>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    if (
      input.effectivePermissions &&
      !input.effectivePermissions.includes('documents.attachments.manage')
    ) {
      return {
        ok: false,
        error: 'Permissão insuficiente para enviar arquivos e anexos clínicos.',
      };
    }
    const title = input.title.trim();
    if (!title) {
      return { ok: false, error: 'Informe um título descritivo para o arquivo clínico.' };
    }
    if (input.examDate && !isValidCivilDate(input.examDate)) {
      return { ok: false, error: 'Data do exame inválida.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Erro ao acessar base demonstrativa.' };
    }
    const store = storeRes.data;

    const relationErr = validateAttachmentRelations(store, input);
    if (relationErr) {
      return { ok: false, error: relationErr };
    }

    const limits =
      store.documentControlSettings?.storageLimits ?? DEFAULT_ATTACHMENT_STORAGE_LIMITS;
    const currentOrgUsedBytes = await getTotalUsedBinaryBytes(store.selectedOrganizationId);

    const validation = validateAttachmentUpload({
      fileName: input.fileName,
      mimeType: input.mimeType,
      bytes: input.bytes,
      currentOrgUsedBytes,
      limits,
    });
    if (!validation.valid) {
      return { ok: false, error: validation.error ?? 'Arquivo rejeitado na validação de segurança.' };
    }

    const attachmentId = generateUuid();
    const storageKey = `org/${store.selectedOrganizationId}/att/${attachmentId}`;

    const putRes = await putBinaryInDemoStore({
      storageKey,
      organizationId: store.selectedOrganizationId,
      mimeType: input.mimeType.trim().toLowerCase(),
      bytes: input.bytes,
      maxTotalBytes: limits.maxTotalStorageBytes,
    });

    if (!putRes.ok || !putRes.sha256) {
      return {
        ok: false,
        error:
          putRes.error ??
          'Falha explícita de armazenamento local (IndexedDB). O arquivo não foi gravado.',
      };
    }

    const now = new Date().toISOString();
    const actorName = input.uploadedByName?.trim() || 'Profissional Demonstrativo';

    const record: ClinicalAttachmentRecord = {
      id: attachmentId,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId || undefined,
      title,
      category: mapExtendedCategoryToLegacyCategory(input.fileCategory),
      fileNameDemo: input.fileName.trim(),
      recordedAt: now.slice(0, 16),
      notes: input.notes?.trim() || undefined,
      fileCategory: input.fileCategory,
      originalFileName: input.fileName.trim(),
      storageKey,
      storageKind: 'indexeddb_demo',
      mimeType: input.mimeType.trim().toLowerCase(),
      sizeBytes: putRes.sizeBytes ?? input.bytes.byteLength,
      uploadedAt: now,
      uploadedByName: actorName,
      examDate: input.examDate || undefined,
      description: input.description?.trim() || undefined,
      clinicalNoteId: input.clinicalNoteId || undefined,
      treatmentPlanId: input.treatmentPlanId || undefined,
      treatmentStageId: input.treatmentStageId || undefined,
      surgicalCaseId: input.surgicalCaseId || undefined,
      documentId: input.documentId || undefined,
      procedureId: input.procedureId || undefined,
      anatomicalRegion: input.anatomicalRegion?.trim() || undefined,
      comparisonPhase: input.comparisonPhase,
      isDerivedVariant: false,
      dicomMetadata: input.dicomMetadata
        ? buildDicomReferenceMetadata(input.dicomMetadata)
        : undefined,
      versionNumber: 1,
      status: 'ativo',
      integritySha256: putRes.sha256,
      binaryAvailable: true,
      malwareScanStatus: 'nao_executado_demo',
      createdAt: now,
      updatedAt: now,
    };

    const auditEvent = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName,
      action: 'anexo_enviado',
      resourceType: 'clinical_attachment',
      resourceId: record.id,
      patientId: record.patientId,
      technicalSummary: `Anexo binário sintético armazenado em IndexedDB (${record.fileCategory}, ${record.mimeType}, ${record.sizeBytes} bytes, SHA-256 ${record.integritySha256?.slice(0, 12)}...).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalAttachments: [record, ...(store.clinicalAttachments ?? [])],
      documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
    });

    if (!saveRes.ok) {
      // Rollback do binário no IndexedDB para não deixar órfão
      await deleteBinaryFromDemoStore(storageKey);
      return { ok: false, error: saveRes.error ?? 'Erro ao salvar metadados do anexo.' };
    }

    return { ok: true, data: record };
  },

  async registerMetadataOnlyAttachment(
    input: RegisterMetadataOnlyAttachmentInput
  ): Promise<RepositoryResult<ClinicalAttachmentRecord>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    if (
      input.effectivePermissions &&
      !input.effectivePermissions.includes('documents.attachments.manage')
    ) {
      return {
        ok: false,
        error: 'Permissão insuficiente para registrar referências de arquivos clínicos.',
      };
    }
    const title = input.title.trim();
    if (!title) {
      return { ok: false, error: 'Informe um título descritivo para a referência do exame/arquivo.' };
    }
    const originalFileName = input.originalFileName.trim();
    if (!originalFileName) {
      return { ok: false, error: 'Informe o nome do arquivo ou referência do exame.' };
    }
    if (input.examDate && !isValidCivilDate(input.examDate)) {
      return { ok: false, error: 'Data do exame inválida.' };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;

    const relationErr = validateAttachmentRelations(store, input);
    if (relationErr) {
      return { ok: false, error: relationErr };
    }

    const attachmentId = generateUuid();
    const now = new Date().toISOString();
    const actorName = input.uploadedByName?.trim() || 'Profissional Demonstrativo';

    const record: ClinicalAttachmentRecord = {
      id: attachmentId,
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId,
      professionalId: input.professionalId,
      appointmentId: input.appointmentId || undefined,
      title,
      category: mapExtendedCategoryToLegacyCategory(input.fileCategory),
      fileNameDemo: originalFileName,
      recordedAt: now.slice(0, 16),
      notes: input.notes?.trim() || undefined,
      fileCategory: input.fileCategory,
      originalFileName,
      storageKey: `metadata-ref/${store.selectedOrganizationId}/${attachmentId}`,
      storageKind: 'metadata_only',
      mimeType: input.mimeType?.trim() || 'application/dicom',
      sizeBytes: input.estimatedSizeBytes ?? 0,
      uploadedAt: now,
      uploadedByName: actorName,
      examDate: input.examDate || undefined,
      description: input.description?.trim() || undefined,
      clinicalNoteId: input.clinicalNoteId || undefined,
      treatmentPlanId: input.treatmentPlanId || undefined,
      treatmentStageId: input.treatmentStageId || undefined,
      surgicalCaseId: input.surgicalCaseId || undefined,
      documentId: input.documentId || undefined,
      procedureId: input.procedureId || undefined,
      anatomicalRegion: input.anatomicalRegion?.trim() || undefined,
      comparisonPhase: input.comparisonPhase,
      isDerivedVariant: false,
      dicomMetadata: input.dicomMetadata
        ? buildDicomReferenceMetadata(input.dicomMetadata)
        : undefined,
      versionNumber: 1,
      status: 'ativo',
      binaryAvailable: false,
      malwareScanStatus: 'nao_executado_demo',
      createdAt: now,
      updatedAt: now,
    };

    const auditEvent = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName,
      action: 'anexo_metadados_registrados',
      resourceType: 'clinical_attachment',
      resourceId: record.id,
      patientId: record.patientId,
      technicalSummary: `Referência apenas em metadados registrada (${record.fileCategory}, sem binário armazenado localmente).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalAttachments: [record, ...(store.clinicalAttachments ?? [])],
      documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
    });

    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: record };
  },

  /**
   * Salva uma cópia derivada com ajustes visuais não destrutivos (brilho/contraste/zoom/rotação),
   * preservando integralmente e sem alteração o arquivo original (`sourceAttachmentId`).
   */
  async createDerivedImageVariant(
    sourceAttachmentId: EntityId,
    input: CreateDerivedImageVariantInput
  ): Promise<RepositoryResult<ClinicalAttachmentRecord>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const source = (store.clinicalAttachments ?? []).find((a) => a.id === sourceAttachmentId);
    if (!source) {
      return { ok: false, error: 'Imagem original não encontrada.' };
    }
    if (
      source.organizationId !== store.selectedOrganizationId ||
      source.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Imagem original não pertence à organização/clínica ativa.' };
    }

    const safeAdjustments = clampImageAdjustments(input.adjustments);
    const derivedId = generateUuid();
    const now = new Date().toISOString();
    const actorName = input.uploadedByName?.trim() || 'Profissional Demonstrativo';

    let storageKey = source.storageKey;
    let storageKind = source.storageKind ?? 'metadata_only';
    let integritySha256 = source.integritySha256;
    let sizeBytes = source.sizeBytes ?? 0;
    let mimeType = source.mimeType ?? 'image/png';
    let binaryAvailable = source.binaryAvailable ?? false;

    if (input.renderedBytes && input.renderedBytes.byteLength > 0) {
      const limits =
        store.documentControlSettings?.storageLimits ?? DEFAULT_ATTACHMENT_STORAGE_LIMITS;
      const usedBytes = await getTotalUsedBinaryBytes(store.selectedOrganizationId);
      const nextMime = input.renderedMimeType?.trim().toLowerCase() || 'image/png';
      const ext = nextMime === 'image/jpeg' ? '.jpg' : '.png';
      const val = validateAttachmentUpload({
        fileName: `derivada-${derivedId}${ext}`,
        mimeType: nextMime,
        bytes: input.renderedBytes,
        currentOrgUsedBytes: usedBytes,
        limits,
      });
      if (!val.valid) {
        return { ok: false, error: val.error };
      }
      const newKey = `org/${store.selectedOrganizationId}/att/${derivedId}`;
      const putRes = await putBinaryInDemoStore({
        storageKey: newKey,
        organizationId: store.selectedOrganizationId,
        mimeType: nextMime,
        bytes: input.renderedBytes,
        maxTotalBytes: limits.maxTotalStorageBytes,
      });
      if (!putRes.ok) {
        return { ok: false, error: putRes.error };
      }
      storageKey = newKey;
      storageKind = 'indexeddb_demo';
      integritySha256 = putRes.sha256;
      sizeBytes = putRes.sizeBytes ?? input.renderedBytes.byteLength;
      mimeType = nextMime;
      binaryAvailable = true;
    }

    const existingVariantsCount = (store.clinicalAttachments ?? []).filter(
      (a) => a.sourceAttachmentId === source.id
    ).length;

    const derived: ClinicalAttachmentRecord = {
      ...source,
      id: derivedId,
      title:
        input.title?.trim() ||
        `${source.title} (Ajuste visual #${existingVariantsCount + 1})`,
      description:
        input.description?.trim() ||
        `Cópia derivada não destrutiva (Brilho ${safeAdjustments.brightnessPercent}%, Contraste ${safeAdjustments.contrastPercent}%, Zoom ${safeAdjustments.zoomPercent}%). Original preservado.`,
      storageKey,
      storageKind,
      mimeType,
      sizeBytes,
      integritySha256,
      binaryAvailable,
      isDerivedVariant: true,
      sourceAttachmentId: source.id,
      derivedAdjustments: safeAdjustments,
      versionNumber: (source.versionNumber ?? 1) + existingVariantsCount + 1,
      uploadedAt: now,
      uploadedByName: actorName,
      recordedAt: now.slice(0, 16),
      status: 'ativo',
      createdAt: now,
      updatedAt: now,
    };

    const auditEvent = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName,
      action: 'anexo_derivado_criado',
      resourceType: 'clinical_attachment',
      resourceId: derived.id,
      patientId: derived.patientId,
      technicalSummary: `Variante visual derivada criada a partir do anexo ${source.id.slice(0, 8)} (original preservado sem alteração).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalAttachments: [derived, ...(store.clinicalAttachments ?? [])],
      documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
    });

    if (!saveRes.ok) {
      if (input.renderedBytes && storageKey && storageKey !== source.storageKey) {
        await deleteBinaryFromDemoStore(storageKey);
      }
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: derived };
  },

  async getAttachmentBinary(
    attachmentId: EntityId,
    options?: {
      recordDownloadAudit?: boolean;
      actorName?: string;
      effectivePermissions?: readonly PermissionCode[];
    }
  ): Promise<
    RepositoryResult<{
      attachment: ClinicalAttachmentRecord;
      bytes: Uint8Array;
      mimeType: string;
      integrityVerified: boolean;
    }>
  > {
    if (
      options?.effectivePermissions &&
      !options.effectivePermissions.includes('documents.view') &&
      !options.effectivePermissions.includes('documents.attachments.manage') &&
      !options.effectivePermissions.includes('documents.gallery.view')
    ) {
      return {
        ok: false,
        error: 'Acesso negado: permissão insuficiente para visualizar ou baixar anexos clínicos.',
      };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const attachment = (store.clinicalAttachments ?? []).find((a) => a.id === attachmentId);
    if (!attachment) {
      return { ok: false, error: 'Anexo clínico não encontrado.' };
    }
    if (
      attachment.organizationId !== store.selectedOrganizationId ||
      attachment.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Acesso negado: anexo não pertence à organização/clínica ativa.' };
    }
    if (attachment.storageKind === 'metadata_only' || !attachment.storageKey) {
      return {
        ok: false,
        error:
          'Este registro contém apenas metadados/referência externa e não possui arquivo binário armazenado localmente.',
      };
    }

    const binRes = await getBinaryFromDemoStore(attachment.storageKey, store.selectedOrganizationId);
    if (!binRes.ok || !binRes.entry) {
      return {
        ok: false,
        error:
          binRes.error ??
          'Arquivo binário indisponível no armazenamento local (IndexedDB).',
      };
    }

    let integrityVerified = true;
    if (attachment.integritySha256) {
      const actualHash = await computeSha256Hex(binRes.entry.bytes);
      integrityVerified = actualHash === attachment.integritySha256;
      if (!integrityVerified) {
        return {
          ok: false,
          error:
            'Falha de verificação de integridade SHA-256: o arquivo binário armazenado não corresponde ao hash original registrado.',
        };
      }
    }

    if (options?.recordDownloadAudit) {
      const auditEvent = createDocumentAuditEvent({
        organizationId: store.selectedOrganizationId,
        clinicId: store.selectedClinicId,
        actorName: options.actorName ?? 'Profissional Demonstrativo',
        action: 'anexo_baixado',
        resourceType: 'clinical_attachment',
        resourceId: attachment.id,
        patientId: attachment.patientId,
        technicalSummary: `Download autorizado do anexo ${attachment.originalFileName ?? attachment.fileNameDemo} (integridade SHA-256 verificada).`,
      });
      await clinicStoreRepository.saveStore({
        ...store,
        documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
      });
    }

    return {
      ok: true,
      data: {
        attachment,
        bytes: binRes.entry.bytes,
        mimeType: binRes.entry.mimeType,
        integrityVerified,
      },
    };
  },

  async archiveAttachment(
    attachmentId: EntityId,
    actorName?: string,
    effectivePermissions?: readonly PermissionCode[]
  ): Promise<RepositoryResult<ClinicalAttachmentRecord>> {
    const modeError = getIncompatibleCrossModuleWriteError('clinical_records');
    if (modeError) {
      return { ok: false, error: modeError };
    }
    if (effectivePermissions && !effectivePermissions.includes('documents.attachments.manage')) {
      return {
        ok: false,
        error: 'Permissão insuficiente para arquivar anexos clínicos.',
      };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.clinicalAttachments ?? []).find((a) => a.id === attachmentId);
    if (!existing) {
      return { ok: false, error: 'Anexo clínico não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Anexo não pertence à organização/clínica ativa.' };
    }

    const now = new Date().toISOString();
    const updated: ClinicalAttachmentRecord = {
      ...existing,
      status: 'arquivado',
      updatedAt: now,
    };

    const auditEvent = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName: actorName ?? 'Profissional Demonstrativo',
      action: 'anexo_arquivado',
      resourceType: 'clinical_attachment',
      resourceId: existing.id,
      patientId: existing.patientId,
      technicalSummary: `Anexo arquivado de forma não destrutiva (${existing.originalFileName ?? existing.fileNameDemo}).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      clinicalAttachments: (store.clinicalAttachments ?? []).map((a) =>
        a.id === attachmentId ? updated : a
      ),
      documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  /**
   * Hidrata binários sintéticos leves no IndexedDB para os anexos seed que
   * possuam `storageKind === 'indexeddb_demo'` e ainda não estejam gravados no
   * IndexedDB do navegador atual. Nunca grava binários em LocalStorage.
   */
  async ensureSeedAttachmentBinariesHydrated(): Promise<void> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) return;
    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    let changed = false;
    const updatedAttachments: ClinicalAttachmentRecord[] = [];

    for (const att of store.clinicalAttachments ?? []) {
      if (
        att.organizationId === orgId &&
        att.storageKind === 'indexeddb_demo' &&
        att.storageKey &&
        att.storageKey.startsWith(`org/${orgId}/seed-att/`)
      ) {
        const exists = await hasBinaryInDemoStore(att.storageKey, orgId);
        if (!exists) {
          let bytes: Uint8Array;
          if (att.mimeType === 'application/pdf') {
            bytes = createSyntheticDemoPdfBytes(att.title);
          } else if (att.comparisonPhase === 'depois') {
            bytes = createSyntheticDemoPngBytes({
              bgRgb: [226, 242, 238],
              accentRgb: [36, 103, 125],
              stripeStep: 5,
            });
          } else if (att.fileCategory === 'radiografia') {
            bytes = createSyntheticDemoPngBytes({
              bgRgb: [32, 42, 52],
              accentRgb: [190, 208, 222],
              stripeStep: 7,
            });
          } else if (att.fileCategory === 'etiqueta_implante') {
            bytes = createSyntheticDemoPngBytes({
              bgRgb: [244, 247, 250],
              accentRgb: [20, 45, 64],
              stripeStep: 4,
            });
          } else {
            bytes = createSyntheticDemoPngBytes({
              bgRgb: [236, 241, 247],
              accentRgb: [20, 45, 64],
              stripeStep: 6,
            });
          }

          const putRes = await putBinaryInDemoStore({
            storageKey: att.storageKey,
            organizationId: orgId,
            mimeType: att.mimeType ?? 'image/png',
            bytes,
          });
          if (putRes.ok) {
            changed = true;
            updatedAttachments.push({
              ...att,
              sizeBytes: putRes.sizeBytes ?? bytes.byteLength,
              integritySha256: putRes.sha256,
              binaryAvailable: true,
              status: 'ativo',
            });
            continue;
          }
        }
      }
      updatedAttachments.push(att);
    }

    if (changed) {
      await clinicStoreRepository.saveStore({
        ...store,
        clinicalAttachments: updatedAttachments,
      });
    }
  },
};
