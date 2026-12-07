// ============================================================================
// HEALTHTECH — SERVIÇO DE ASSINATURAS DEMONSTRATIVAS, COMPARTILHAMENTO
// CONTROLADO, AUDITORIA TÉCNICA, RETENÇÃO E INDICADORES (v0.12.7–v0.12.8)
// ============================================================================

import {
  applyShareExpirationIfNeeded,
  applySignatureExpirationIfNeeded,
  computeDocumentContentHashSha256,
  computeDocumentControlIndicators,
  createDefaultDocumentControlSettings,
  createDocumentAuditEvent,
  evaluateSignatoryDemoAction,
  validateCreateDocumentShare,
  validateCreateSignatureRequest,
  validateRetentionRulesUpdate,
} from '@/src/domain/documentSignatureAndControlRules';
import { generateUuid } from '@/src/lib/uuid';
import { getTotalUsedBinaryBytes } from '@/src/repositories/attachmentBinaryStorage';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type {
  AttachmentStorageLimitsConfig,
  DocumentAuditAction,
  DocumentAuditEvent,
  DocumentAuditResourceType,
  DocumentControlIndicatorsSummary,
  DocumentControlSettings,
  DocumentRetentionRule,
  DocumentShareRecipientKind,
  DocumentShareRecord,
  DocumentShareScope,
  EntityId,
  RepositoryResult,
  SignatoryRoleKind,
  SignatureMechanismCategory,
  SignatureRequestRecord,
  SignatureSignatoryEntry,
} from '@/src/types/models';
import { DEMO_SIGNATURE_DISCLAIMER } from '@/src/types/models';

export interface CreateSignatureRequestInput {
  documentId: EntityId;
  mechanismCategory: SignatureMechanismCategory;
  signingOrderMode: 'paralela' | 'sequencial';
  signatories: Array<{
    role: SignatoryRoleKind;
    name: string;
    contactDemo?: string;
    required?: boolean;
    signingOrder?: number;
  }>;
  expiresAt: string;
  requestedByName?: string;
}

export interface RecordSignatoryActionInput {
  signatoryId: EntityId;
  action: 'assinar_demo' | 'recusar';
  declineReason?: string;
  demonstrativeNote?: string;
  actorName?: string;
}

export interface CreateDocumentShareInput {
  patientId: EntityId;
  documentId?: EntityId;
  attachmentId?: EntityId;
  recipientKind: DocumentShareRecipientKind;
  recipientName: string;
  recipientReferenceDemo?: string;
  purpose: string;
  authorizedScope: DocumentShareScope;
  availableForFuturePatientPortal?: boolean;
  expiresAt: string;
  createdByName?: string;
}

export const documentSignatureService = {
  async createSignatureRequest(
    input: CreateSignatureRequestInput
  ): Promise<RepositoryResult<SignatureRequestRecord>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const doc = (store.clinicalDocuments ?? []).find((d) => d.id === input.documentId);
    if (!doc) {
      return { ok: false, error: 'Documento não encontrado.' };
    }
    if (
      doc.organizationId !== store.selectedOrganizationId ||
      doc.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Documento não pertence à organização/clínica ativa.' };
    }

    const now = new Date().toISOString();
    const validation = validateCreateSignatureRequest({
      document: doc,
      mechanismCategory: input.mechanismCategory,
      signingOrderMode: input.signingOrderMode,
      signatories: input.signatories,
      expiresAt: input.expiresAt,
      nowIso: now,
    });
    if (!validation.valid) {
      return { ok: false, error: validation.error };
    }

    const contentHashSha256 = await computeDocumentContentHashSha256(doc);
    const signatories: SignatureSignatoryEntry[] = input.signatories.map((sig, idx) => ({
      id: generateUuid(),
      role: sig.role,
      name: sig.name.trim(),
      contactDemo: sig.contactDemo?.trim() || undefined,
      required: sig.required ?? true,
      signingOrder: sig.signingOrder ?? idx + 1,
      status: 'pendente',
      verificationLevel: 'demonstrativa_simulada',
    }));

    const actorName = input.requestedByName?.trim() || 'Profissional Demonstrativo';

    const request: SignatureRequestRecord = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      documentId: doc.id,
      documentTitleSnapshot: doc.title,
      documentCategorySnapshot: doc.category ?? 'clinical_document',
      documentVersionNumber: doc.versionNumber ?? 1,
      patientId: doc.patientId,
      contentHashSha256,
      mechanismCategory: input.mechanismCategory,
      verificationLevel: 'demonstrativa_simulada',
      signingOrderMode: input.signingOrderMode,
      signatories,
      expiresAt: input.expiresAt,
      status: 'pendente',
      requestedByName: actorName,
      requestedAt: now,
      demoDisclaimer: DEMO_SIGNATURE_DISCLAIMER,
      createdAt: now,
      updatedAt: now,
    };

    const auditEvent = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName,
      action: 'assinatura_solicitada',
      resourceType: 'signature_request',
      resourceId: request.id,
      patientId: doc.patientId,
      technicalSummary: `Solicitação de assinatura demonstrativa criada para documento v${request.documentVersionNumber} (${signatories.length} signatário(s), hash ${contentHashSha256.slice(0, 12)}...).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      signatureRequests: [request, ...(store.signatureRequests ?? [])],
      documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: request };
  },

  async recordSignatoryDemoAction(
    requestId: EntityId,
    input: RecordSignatoryActionInput
  ): Promise<RepositoryResult<SignatureRequestRecord>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.signatureRequests ?? []).find((r) => r.id === requestId);
    if (!existing) {
      return { ok: false, error: 'Solicitação de assinatura demonstrativa não encontrada.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Solicitação não pertence à organização/clínica ativa.' };
    }

    const now = new Date().toISOString();
    const evalRes = evaluateSignatoryDemoAction({
      request: existing,
      signatoryId: input.signatoryId,
      action: input.action,
      declineReason: input.declineReason,
      demonstrativeNote: input.demonstrativeNote,
      nowIso: now,
    });

    if (!evalRes.ok || !evalRes.updatedRequest) {
      // Se detectou expiração, persiste o status expirado
      if (evalRes.updatedRequest && evalRes.updatedRequest.status === 'expirada') {
        await clinicStoreRepository.saveStore({
          ...store,
          signatureRequests: (store.signatureRequests ?? []).map((r) =>
            r.id === requestId ? evalRes.updatedRequest! : r
          ),
        });
      }
      return { ok: false, error: evalRes.error ?? 'Ação de assinatura não permitida.' };
    }

    const targetSig = evalRes.updatedRequest.signatories.find((s) => s.id === input.signatoryId);
    const actorName = input.actorName?.trim() || targetSig?.name || 'Signatário Demonstrativo';

    const auditEvent = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName,
      action: 'assinatura_acao_registrada_demo',
      resourceType: 'signature_request',
      resourceId: requestId,
      patientId: existing.patientId,
      technicalSummary: `Ação demonstrativa "${input.action}" registrada para papel ${targetSig?.role ?? 'desconhecido'}; status da solicitação: ${evalRes.updatedRequest.status} (sem validade jurídica).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      signatureRequests: (store.signatureRequests ?? []).map((r) =>
        r.id === requestId ? evalRes.updatedRequest! : r
      ),
      documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: evalRes.updatedRequest };
  },

  async revokeSignatureRequest(
    requestId: EntityId,
    input: { reason: string; revokedByName: string }
  ): Promise<RepositoryResult<SignatureRequestRecord>> {
    const reason = input.reason.trim();
    if (!reason) {
      return { ok: false, error: 'Informe o motivo da revogação da solicitação de assinatura.' };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.signatureRequests ?? []).find((r) => r.id === requestId);
    if (!existing) {
      return { ok: false, error: 'Solicitação de assinatura não encontrada.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Solicitação não pertence à organização/clínica ativa.' };
    }

    const now = new Date().toISOString();
    const hydrated = applySignatureExpirationIfNeeded(existing, now);
    if (hydrated.status === 'revogada') {
      return { ok: false, error: 'Esta solicitação de assinatura já foi revogada.' };
    }

    const updated: SignatureRequestRecord = {
      ...hydrated,
      status: 'revogada',
      revokedAt: now,
      revokedByName: input.revokedByName.trim() || 'Profissional Demonstrativo',
      revocationReason: reason,
      updatedAt: now,
    };

    const auditEvent = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName: updated.revokedByName ?? 'Profissional Demonstrativo',
      action: 'assinatura_revogada',
      resourceType: 'signature_request',
      resourceId: requestId,
      patientId: existing.patientId,
      technicalSummary: `Solicitação de assinatura demonstrativa revogada (histórico preservado).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      signatureRequests: (store.signatureRequests ?? []).map((r) =>
        r.id === requestId ? updated : r
      ),
      documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  // =========================================================================
  // COMPARTILHAMENTO CONTROLADO (v0.12.8)
  // =========================================================================

  async createDocumentShare(
    input: CreateDocumentShareInput
  ): Promise<RepositoryResult<DocumentShareRecord>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const now = new Date().toISOString();

    const validation = validateCreateDocumentShare({
      documentId: input.documentId,
      attachmentId: input.attachmentId,
      recipientKind: input.recipientKind,
      recipientName: input.recipientName,
      purpose: input.purpose,
      authorizedScope: input.authorizedScope,
      expiresAt: input.expiresAt,
      nowIso: now,
    });
    if (!validation.valid) {
      return { ok: false, error: validation.error };
    }

    const patient = store.patients.find(
      (p) =>
        p.id === input.patientId &&
        p.organizationId === store.selectedOrganizationId &&
        p.clinicId === store.selectedClinicId
    );
    if (!patient) {
      return { ok: false, error: 'Paciente não encontrado na organização/clínica ativa.' };
    }

    let resourceTitleSnapshot = '';
    let documentVersionNumber: number | undefined;

    if (input.documentId) {
      const doc = (store.clinicalDocuments ?? []).find((d) => d.id === input.documentId);
      if (
        !doc ||
        doc.organizationId !== store.selectedOrganizationId ||
        doc.patientId !== input.patientId
      ) {
        return {
          ok: false,
          error: 'Documento específico não encontrado ou pertencente a outro paciente/organização.',
        };
      }
      if (doc.status !== 'finalized') {
        return {
          ok: false,
          error: 'Apenas documentos finalizados podem ser registrados para compartilhamento controlado.',
        };
      }
      resourceTitleSnapshot = doc.title;
      documentVersionNumber = doc.versionNumber ?? 1;
    }

    if (input.attachmentId) {
      const att = (store.clinicalAttachments ?? []).find((a) => a.id === input.attachmentId);
      if (
        !att ||
        att.organizationId !== store.selectedOrganizationId ||
        att.patientId !== input.patientId
      ) {
        return {
          ok: false,
          error: 'Anexo específico não encontrado ou pertencente a outro paciente/organização.',
        };
      }
      resourceTitleSnapshot = att.title;
    }

    const actorName = input.createdByName?.trim() || 'Profissional Demonstrativo';

    const shareRecord: DocumentShareRecord = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      patientId: input.patientId,
      documentId: input.documentId || undefined,
      documentVersionNumber,
      attachmentId: input.attachmentId || undefined,
      resourceTitleSnapshot,
      recipientKind: input.recipientKind,
      recipientName: input.recipientName.trim(),
      recipientReferenceDemo: input.recipientReferenceDemo?.trim() || undefined,
      purpose: input.purpose.trim(),
      authorizedScope: input.authorizedScope,
      hasPublicPermanentUrl: false,
      availableForFuturePatientPortal: Boolean(input.availableForFuturePatientPortal),
      expiresAt: input.expiresAt,
      status: 'ativo',
      createdByName: actorName,
      revocationHistory: [],
      createdAt: now,
      updatedAt: now,
    };

    const auditEvent = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName,
      action: 'compartilhamento_criado',
      resourceType: 'document_share_record',
      resourceId: shareRecord.id,
      patientId: shareRecord.patientId,
      technicalSummary: `Compartilhamento controlado criado (${shareRecord.recipientKind}, escopo ${shareRecord.authorizedScope}, expira em ${shareRecord.expiresAt}, sem URL pública permanente).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      documentShareRecords: [shareRecord, ...(store.documentShareRecords ?? [])],
      documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: shareRecord };
  },

  async revokeDocumentShare(
    shareId: EntityId,
    input: { reason: string; revokedByName: string }
  ): Promise<RepositoryResult<DocumentShareRecord>> {
    const reason = input.reason.trim();
    if (!reason) {
      return { ok: false, error: 'Informe o motivo da revogação do compartilhamento.' };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const existing = (store.documentShareRecords ?? []).find((s) => s.id === shareId);
    if (!existing) {
      return { ok: false, error: 'Registro de compartilhamento não encontrado.' };
    }
    if (
      existing.organizationId !== store.selectedOrganizationId ||
      existing.clinicId !== store.selectedClinicId
    ) {
      return { ok: false, error: 'Compartilhamento não pertence à organização/clínica ativa.' };
    }

    const now = new Date().toISOString();
    const hydrated = applyShareExpirationIfNeeded(existing, now);
    if (hydrated.status === 'revogado') {
      return { ok: false, error: 'Este compartilhamento já foi revogado anteriormente.' };
    }

    const actorName = input.revokedByName.trim() || 'Profissional Demonstrativo';
    const updated: DocumentShareRecord = {
      ...hydrated,
      status: 'revogado',
      availableForFuturePatientPortal: false,
      revocationHistory: [
        ...hydrated.revocationHistory,
        {
          revokedAt: now,
          revokedByName: actorName,
          reason,
        },
      ],
      updatedAt: now,
    };

    const auditEvent = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName,
      action: 'compartilhamento_revogado',
      resourceType: 'document_share_record',
      resourceId: shareId,
      patientId: existing.patientId,
      technicalSummary: `Compartilhamento controlado revogado (histórico de revogação preservado).`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      documentShareRecords: (store.documentShareRecords ?? []).map((s) =>
        s.id === shareId ? updated : s
      ),
      documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  // =========================================================================
  // AUDITORIA TÉCNICA, POLÍTICAS DE RETENÇÃO E INDICADORES (v0.12.8)
  // =========================================================================

  async recordDocumentAccessAudit(input: {
    action: DocumentAuditAction;
    resourceType: DocumentAuditResourceType;
    resourceId: EntityId;
    patientId?: EntityId;
    actorName?: string;
    actorRole?: string;
    outcome?: 'allowed' | 'denied' | 'error';
    technicalSummary: string;
  }): Promise<RepositoryResult<DocumentAuditEvent>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const event = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName: input.actorName ?? 'Profissional Demonstrativo',
      actorRole: input.actorRole,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      patientId: input.patientId,
      outcome: input.outcome ?? 'allowed',
      technicalSummary: input.technicalSummary,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      documentAuditEvents: [event, ...(store.documentAuditEvents ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: event };
  },

  async updateDocumentControlSettings(input: {
    storageLimits?: AttachmentStorageLimitsConfig;
    retentionPolicies?: DocumentRetentionRule[];
    updatedByName?: string;
  }): Promise<RepositoryResult<DocumentControlSettings>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const current = store.documentControlSettings ?? createDefaultDocumentControlSettings();

    const nextStorageLimits = input.storageLimits ?? current.storageLimits;
    if (
      !Number.isFinite(nextStorageLimits.maxFileSizeBytes) ||
      nextStorageLimits.maxFileSizeBytes < 1024 ||
      !Number.isFinite(nextStorageLimits.maxTotalStorageBytes) ||
      nextStorageLimits.maxTotalStorageBytes < nextStorageLimits.maxFileSizeBytes ||
      !Number.isFinite(nextStorageLimits.maxBackupBinariesTotalBytes) ||
      nextStorageLimits.maxBackupBinariesTotalBytes < 1024
    ) {
      return {
        ok: false,
        error:
          'Limites de armazenamento inválidos: o limite total deve ser maior ou igual ao limite por arquivo (mínimo 1 KB).',
      };
    }

    const nextPolicies = input.retentionPolicies ?? current.retentionPolicies;
    const policyVal = validateRetentionRulesUpdate(nextPolicies);
    if (!policyVal.valid) {
      return { ok: false, error: policyVal.error };
    }

    const now = new Date().toISOString();
    const updated: DocumentControlSettings = {
      storageLimits: { ...nextStorageLimits },
      retentionPolicies: nextPolicies.map((r) => ({ ...r, preventGenericHardDelete: true })),
      defaultFuturePortalExposureEnabled: false,
      updatedAt: now,
      updatedByName: input.updatedByName?.trim() || 'Administrador Demonstrativo',
    };

    const auditEvent = createDocumentAuditEvent({
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      actorName: updated.updatedByName ?? 'Administrador Demonstrativo',
      action: 'documento_modificado',
      resourceType: 'retention_policy',
      resourceId: store.selectedOrganizationId,
      technicalSummary: `Políticas de retenção documental e limites de armazenamento local atualizados.`,
      occurredAt: now,
    });

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      documentControlSettings: updated,
      documentAuditEvents: [auditEvent, ...(store.documentAuditEvents ?? [])],
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async getControlIndicatorsSummary(): Promise<RepositoryResult<DocumentControlIndicatorsSummary>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error };
    }
    const store = storeRes.data;
    const storageUsedBytes = await getTotalUsedBinaryBytes(store.selectedOrganizationId);

    const summary = computeDocumentControlIndicators({
      organizationId: store.selectedOrganizationId,
      documents: store.clinicalDocuments ?? [],
      attachments: store.clinicalAttachments ?? [],
      signatureRequests: store.signatureRequests ?? [],
      shareRecords: store.documentShareRecords ?? [],
      surgicalCases: store.surgicalCases ?? [],
      settings: store.documentControlSettings,
      storageUsedBytes,
    });

    return { ok: true, data: summary };
  },
};
