// ============================================================================
// HEALTHTECH — REGRAS DE DOMÍNIO: ASSINATURA ELETRÔNICA DEMONSTRATIVA,
// COMPARTILHAMENTO CONTROLADO, AUDITORIA TÉCNICA, RETENÇÃO E INDICADORES
// (PACOTE 019 — PARTE 2/2 · v0.12.7–v0.12.8)
// ============================================================================

import type {
  ClinicalAttachmentRecord,
  ClinicalDocumentRecord,
  DocumentAuditAction,
  DocumentAuditEvent,
  DocumentAuditResourceType,
  DocumentControlIndicatorsSummary,
  DocumentControlSettings,
  DocumentRetentionRule,
  DocumentShareRecipientKind,
  DocumentShareRecord,
  DocumentShareScope,
  ElectronicSignatureProviderContract,
  SignatoryRoleKind,
  SignatureMechanismCategory,
  SignatureRequestRecord,
  SignatureSignatoryEntry,
  SignatureVerificationLevel,
  SurgicalCase,
} from '@/src/types/models';
import {
  DEFAULT_ATTACHMENT_STORAGE_LIMITS,
  DEFAULT_DOCUMENT_RETENTION_POLICIES,
  DEMO_SIGNATURE_DISCLAIMER,
} from '@/src/types/models';
import { computeSha256Hex } from '@/src/repositories/attachmentBinaryStorage';
import { generateUuid } from '@/src/lib/uuid';

/**
 * Calcula hash SHA-256 canônico do conteúdo finalizado do documento vinculado
 * à versão exata da solicitação de assinatura demonstrativa.
 */
export async function computeDocumentContentHashSha256(
  doc: Pick<
    ClinicalDocumentRecord,
    'id' | 'versionNumber' | 'title' | 'category' | 'content' | 'renderedHtmlSnapshot' | 'bodyHtml' | 'finalizedAt'
  >
): Promise<string> {
  const canonicalPayload = JSON.stringify({
    id: doc.id,
    versionNumber: doc.versionNumber ?? 1,
    title: doc.title,
    category: doc.category ?? 'clinical_document',
    content: doc.content ?? '',
    renderedHtml: doc.renderedHtmlSnapshot ?? doc.bodyHtml ?? '',
    finalizedAt: doc.finalizedAt ?? '',
  });
  return computeSha256Hex(new TextEncoder().encode(canonicalPayload));
}

export interface CreateSignatureRequestValidationInput {
  document: ClinicalDocumentRecord;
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
  nowIso?: string;
}

export function validateCreateSignatureRequest(
  input: CreateSignatureRequestValidationInput
): { valid: boolean; error?: string } {
  const nowMs = new Date(input.nowIso ?? new Date().toISOString()).getTime();

  if (input.document.status !== 'finalized') {
    return {
      valid: false,
      error:
        'Apenas documentos finalizados podem receber solicitação de assinatura demonstrativa. Finalize o rascunho antes de solicitar assinatura.',
    };
  }

  if (input.document.revokedAt) {
    return {
      valid: false,
      error: 'Documentos/consentimentos já revogados não podem receber novas solicitações de assinatura.',
    };
  }

  if (!input.signatories || input.signatories.length === 0) {
    return {
      valid: false,
      error: 'Informe ao menos um signatário para a solicitação de assinatura demonstrativa.',
    };
  }

  const expiresMs = parseExpirationMs(input.expiresAt);
  if (Number.isNaN(expiresMs) || expiresMs <= nowMs) {
    return {
      valid: false,
      error: 'A data/hora de expiração da solicitação de assinatura deve ser futura.',
    };
  }

  const isConsentDocument = input.document.category === 'informed_consent';

  for (const sig of input.signatories) {
    if (!sig.name.trim()) {
      return {
        valid: false,
        error: 'Todos os signatários devem possuir nome preenchido.',
      };
    }

    // Regra inegociável: responsável financeiro NÃO possui autoridade para consentimento clínico
    if (isConsentDocument && sig.role === 'responsavel_financeiro') {
      return {
        valid: false,
        error:
          'Bloqueado por governança clínica: o responsável financeiro não possui autoridade para assinar termo de consentimento informado clínico. Utilize paciente ou responsável legal.',
      };
    }
  }

  return { valid: true };
}

export function parseExpirationMs(expiresAt: string): number {
  const trimmed = expiresAt.trim();
  if (!trimmed) return Number.NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T23:59:59.999Z`).getTime();
  }
  return new Date(trimmed).getTime();
}

export function isSignatureRequestExpired(
  req: Pick<SignatureRequestRecord, 'status' | 'expiresAt'>,
  nowIso?: string
): boolean {
  if (req.status !== 'pendente') return req.status === 'expirada';
  const nowMs = new Date(nowIso ?? new Date().toISOString()).getTime();
  const expMs = parseExpirationMs(req.expiresAt);
  return !Number.isNaN(expMs) && nowMs > expMs;
}

export function applySignatureExpirationIfNeeded(
  req: SignatureRequestRecord,
  nowIso?: string
): SignatureRequestRecord {
  if (!isSignatureRequestExpired(req, nowIso) || req.status === 'expirada') {
    return req;
  }
  const ts = nowIso ?? new Date().toISOString();
  return {
    ...req,
    status: 'expirada',
    signatories: req.signatories.map((sig) =>
      sig.status === 'pendente' ? { ...sig, status: 'expirada' } : sig
    ),
    updatedAt: ts,
  };
}

export function evaluateSignatoryDemoAction(input: {
  request: SignatureRequestRecord;
  signatoryId: string;
  action: 'assinar_demo' | 'recusar';
  declineReason?: string;
  demonstrativeNote?: string;
  nowIso?: string;
}): { ok: boolean; updatedRequest?: SignatureRequestRecord; error?: string } {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const hydrated = applySignatureExpirationIfNeeded(input.request, nowIso);

  if (hydrated.status === 'expirada') {
    return {
      ok: false,
      updatedRequest: hydrated,
      error: 'Esta solicitação de assinatura demonstrativa está expirada e não aceita novas ações.',
    };
  }

  if (hydrated.status !== 'pendente') {
    return {
      ok: false,
      error: `Solicitação na situação "${hydrated.status}" não aceita registro de assinatura.`,
    };
  }

  const target = hydrated.signatories.find((s) => s.id === input.signatoryId);
  if (!target) {
    return { ok: false, error: 'Signatário não encontrado nesta solicitação.' };
  }

  if (target.status !== 'pendente') {
    return {
      ok: false,
      error: `Signatário "${target.name}" já possui ação registrada (${target.status}).`,
    };
  }

  if (input.action === 'assinar_demo' && hydrated.signingOrderMode === 'sequencial') {
    const blockingPrev = hydrated.signatories.find(
      (s) => s.required && s.signingOrder < target.signingOrder && s.status !== 'concluida_demo'
    );
    if (blockingPrev) {
      return {
        ok: false,
        error: `Ordem sequencial ativa: aguarde a conclusão demonstrativa do signatário anterior (${blockingPrev.name}, ordem ${blockingPrev.signingOrder}).`,
      };
    }
  }

  if (input.action === 'recusar' && !input.declineReason?.trim()) {
    return {
      ok: false,
      error: 'Informe o motivo da recusa de assinatura.',
    };
  }

  const updatedSignatories: SignatureSignatoryEntry[] = hydrated.signatories.map((sig) => {
    if (sig.id !== input.signatoryId) return sig;
    if (input.action === 'recusar') {
      return {
        ...sig,
        status: 'recusada',
        verificationLevel: 'demonstrativa_simulada',
        actedAt: nowIso,
        declineReason: input.declineReason?.trim(),
      };
    }
    return {
      ...sig,
      status: 'concluida_demo',
      verificationLevel: 'demonstrativa_simulada',
      actedAt: nowIso,
      demonstrativeNote:
        input.demonstrativeNote?.trim() ||
        'Registro demonstrativo local (sem certificado digital e sem validade jurídica).',
    };
  });

  const requiredSignatories = updatedSignatories.filter((s) => s.required);
  const anyRequiredDeclined = requiredSignatories.some((s) => s.status === 'recusada');
  const allRequiredSigned =
    requiredSignatories.length > 0 &&
    requiredSignatories.every((s) => s.status === 'concluida_demo');

  const nextStatus = anyRequiredDeclined
    ? 'recusada'
    : allRequiredSigned
      ? 'concluida'
      : 'pendente';

  const updatedRequest: SignatureRequestRecord = {
    ...hydrated,
    signatories: updatedSignatories,
    status: nextStatus,
    verificationLevel: 'demonstrativa_simulada',
    completedAt: nextStatus === 'concluida' ? nowIso : hydrated.completedAt,
    demoDisclaimer: DEMO_SIGNATURE_DISCLAIMER,
    updatedAt: nowIso,
  };

  return { ok: true, updatedRequest };
}

export function invalidateSignatureRequestForDocumentAmendment(input: {
  request: SignatureRequestRecord;
  amendmentDocumentId: string;
  amendmentVersionNumber: number;
  nowIso?: string;
}): SignatureRequestRecord {
  if (
    input.request.status === 'revogada' ||
    input.request.status === 'recusada' ||
    input.request.status === 'invalidada_por_alteracao'
  ) {
    return input.request;
  }
  const ts = input.nowIso ?? new Date().toISOString();
  return {
    ...input.request,
    status: 'invalidada_por_alteracao',
    invalidatedAt: ts,
    invalidatedByDocumentId: input.amendmentDocumentId,
    invalidationReason: `Documento alterado por aditivo/nova versão (v${input.amendmentVersionNumber}); evidência histórica anterior preservada integralmente.`,
    updatedAt: ts,
  };
}

/**
 * Contrato padrão não conectado para futura integração real de assinatura
 * eletrônica/digital. Jamais emite certificados falsos nem declara verificação
 * criptográfica em demo_local.
 */
export class UnconfiguredSignatureProvider implements ElectronicSignatureProviderContract {
  readonly providerCode = 'unconfigured_demo_local';
  readonly configured = false;

  async createExternalEnvelope(): Promise<{ ok: boolean; error: string }> {
    return {
      ok: false,
      error:
        'Nenhum provedor externo de assinatura eletrônica está configurado em demo_local. Utilize o fluxo demonstrativo local.',
    };
  }

  async verifyAuthenticatedCallback(): Promise<{
    ok: boolean;
    verified: boolean;
    error: string;
  }> {
    return {
      ok: false,
      verified: false,
      error: 'Callback autenticado exige provedor externo de assinatura configurado no backend.',
    };
  }

  async verifySignatureCryptographically(): Promise<{
    ok: boolean;
    verificationLevel: SignatureVerificationLevel;
    error: string;
  }> {
    return {
      ok: false,
      verificationLevel: 'demonstrativa_simulada',
      error:
        'Verificação criptográfica ICP-Brasil/assinatura avançada indisponível no modo demonstrativo.',
    };
  }

  async retrieveSignedDocumentAndEvidence(): Promise<{ ok: boolean; error: string }> {
    return {
      ok: false,
      error: 'Download de envelope assinado criptograficamente indisponível sem provedor configurado.',
    };
  }
}

export const defaultFutureSignatureProvider = new UnconfiguredSignatureProvider();

// ============================================================================
// COMPARTILHAMENTO CONTROLADO (v0.12.8)
// ============================================================================

export function validateCreateDocumentShare(input: {
  documentId?: string;
  attachmentId?: string;
  recipientKind: DocumentShareRecipientKind;
  recipientName: string;
  purpose: string;
  authorizedScope: DocumentShareScope;
  expiresAt: string;
  nowIso?: string;
}): { valid: boolean; error?: string } {
  const hasDoc = Boolean(input.documentId?.trim());
  const hasAtt = Boolean(input.attachmentId?.trim());

  if (!hasDoc && !hasAtt) {
    return {
      valid: false,
      error:
        'Selecione um documento específico ou um anexo específico. É proibido compartilhar prontuário completo automaticamente.',
    };
  }

  if (hasDoc && hasAtt) {
    return {
      valid: false,
      error: 'Crie registros separados para documento e para anexo específico.',
    };
  }

  if (!input.recipientName.trim()) {
    return { valid: false, error: 'Informe o nome do destinatário autorizado.' };
  }

  if (!input.purpose.trim() || input.purpose.trim().length < 5) {
    return {
      valid: false,
      error: 'Informe a finalidade do compartilhamento (mínimo 5 caracteres).',
    };
  }

  const nowMs = new Date(input.nowIso ?? new Date().toISOString()).getTime();
  const expMs = parseExpirationMs(input.expiresAt);
  if (Number.isNaN(expMs) || expMs <= nowMs) {
    return {
      valid: false,
      error: 'A data de expiração do compartilhamento controlado deve ser futura.',
    };
  }

  return { valid: true };
}

export function applyShareExpirationIfNeeded(
  record: DocumentShareRecord,
  nowIso?: string
): DocumentShareRecord {
  if (record.status !== 'ativo') return record;
  const nowMs = new Date(nowIso ?? new Date().toISOString()).getTime();
  const expMs = parseExpirationMs(record.expiresAt);
  if (!Number.isNaN(expMs) && nowMs > expMs) {
    return {
      ...record,
      status: 'expirado',
      updatedAt: nowIso ?? new Date().toISOString(),
    };
  }
  return record;
}

// ============================================================================
// AUDITORIA TÉCNICA APPEND-ONLY (v0.12.8)
// ============================================================================

export function createDocumentAuditEvent(input: {
  organizationId: string;
  clinicId: string;
  actorName: string;
  actorRole?: string;
  action: DocumentAuditAction;
  resourceType: DocumentAuditResourceType;
  resourceId: string;
  patientId?: string;
  outcome?: 'allowed' | 'denied' | 'error';
  technicalSummary: string;
  occurredAt?: string;
}): DocumentAuditEvent {
  // Higieniza resumo técnico removendo qualquer tag HTML e limitando tamanho
  // para garantir que conteúdo clínico integral nunca vá para a trilha de auditoria.
  const sanitizedSummary = input.technicalSummary
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);

  return {
    id: generateUuid(),
    organizationId: input.organizationId,
    clinicId: input.clinicId,
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    actorName: input.actorName.trim() || 'Profissional Demonstrativo',
    actorRole: input.actorRole,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    patientId: input.patientId,
    outcome: input.outcome ?? 'allowed',
    technicalSummary: sanitizedSummary,
  };
}

// ============================================================================
// POLÍTICAS DE RETENÇÃO E CONFIGURAÇÕES DE CONTROLE (v0.12.8)
// ============================================================================

export function createDefaultDocumentControlSettings(
  nowIso?: string
): DocumentControlSettings {
  return {
    storageLimits: { ...DEFAULT_ATTACHMENT_STORAGE_LIMITS },
    retentionPolicies: DEFAULT_DOCUMENT_RETENTION_POLICIES.map((rule) => ({ ...rule })),
    defaultFuturePortalExposureEnabled: false,
    updatedAt: nowIso ?? new Date().toISOString(),
    updatedByName: 'Configuração inicial demonstrativa',
  };
}

export function validateRetentionRulesUpdate(
  rules: DocumentRetentionRule[]
): { valid: boolean; error?: string } {
  if (!Array.isArray(rules) || rules.length === 0) {
    return { valid: false, error: 'Lista de políticas de retenção não pode ser vazia.' };
  }
  for (const rule of rules) {
    if (rule.configuredYears !== null) {
      if (!Number.isInteger(rule.configuredYears) || rule.configuredYears < 1 || rule.configuredYears > 100) {
        return {
          valid: false,
          error: `Prazo de retenção inválido para "${rule.label}": informe número inteiro entre 1 e 100 anos ou deixe como "Revisão jurídica pendente".`,
        };
      }
    }
    if (rule.preventGenericHardDelete !== true) {
      return {
        valid: false,
        error: `Governança documental: exclusão física genérica não pode ser habilitada para "${rule.label}".`,
      };
    }
  }
  return { valid: true };
}

// ============================================================================
// INDICADORES OPERACIONAIS E ALERTAS CALCULADOS DINAMICAMENTE (v0.12.8)
// ============================================================================

export function computeDocumentControlIndicators(input: {
  organizationId: string;
  documents: ClinicalDocumentRecord[];
  attachments: ClinicalAttachmentRecord[];
  signatureRequests: SignatureRequestRecord[];
  shareRecords: DocumentShareRecord[];
  surgicalCases: SurgicalCase[];
  settings?: DocumentControlSettings;
  storageUsedBytes: number;
  nowIso?: string;
}): DocumentControlIndicatorsSummary {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const orgDocs = input.documents.filter((d) => d.organizationId === input.organizationId);
  const orgAttachments = input.attachments.filter(
    (a) => a.organizationId === input.organizationId && a.status !== 'arquivado'
  );
  const orgSigs = input.signatureRequests
    .filter((s) => s.organizationId === input.organizationId)
    .map((s) => applySignatureExpirationIfNeeded(s, nowIso));
  const orgShares = input.shareRecords
    .filter((s) => s.organizationId === input.organizationId)
    .map((s) => applyShareExpirationIfNeeded(s, nowIso));
  const orgActiveSurgeries = input.surgicalCases.filter(
    (c) =>
      c.organizationId === input.organizationId &&
      c.status !== 'cancelada' &&
      c.status !== 'encerrada'
  );

  const pendingDraftDocumentsCount = orgDocs.filter(
    (d) =>
      d.status === 'draft' &&
      (d.category === 'clinical_document' || !d.category)
  ).length;
  const pendingDraftContractsCount = orgDocs.filter(
    (d) => d.status === 'draft' && d.category === 'service_agreement'
  ).length;
  const pendingDraftConsentsCount = orgDocs.filter(
    (d) => d.status === 'draft' && d.category === 'informed_consent'
  ).length;

  const pendingSignatureRequestsCount = orgSigs.filter((s) => s.status === 'pendente').length;
  const expiredSignatureRequestsCount = orgSigs.filter((s) => s.status === 'expirada').length;

  const unavailableAttachmentBinariesCount = orgAttachments.filter(
    (a) =>
      a.status === 'binario_indisponivel' ||
      (a.storageKind === 'indexeddb_demo' && a.binaryAvailable === false)
  ).length;
  const storageFailureAttachmentsCount = orgAttachments.filter(
    (a) => a.status === 'falha_armazenamento'
  ).length;

  const binaryAttachmentsCount = orgAttachments.filter(
    (a) => a.storageKind === 'indexeddb_demo' && a.binaryAvailable !== false
  ).length;
  const metadataOnlyAttachmentsCount = orgAttachments.filter(
    (a) => !a.storageKind || a.storageKind === 'metadata_only'
  ).length;

  const storageLimitBytes =
    input.settings?.storageLimits.maxTotalStorageBytes ??
    DEFAULT_ATTACHMENT_STORAGE_LIMITS.maxTotalStorageBytes;
  const storageUtilizationPercent =
    storageLimitBytes > 0
      ? Math.min(100, Math.round((input.storageUsedBytes / storageLimitBytes) * 1000) / 10)
      : 0;

  const surgicalCasesPendingConsentCount = orgActiveSurgeries.filter((sc) => {
    const hasFinalizedValidConsent = orgDocs.some(
      (d) =>
        d.category === 'informed_consent' &&
        d.status === 'finalized' &&
        !d.revokedAt &&
        d.surgicalCaseId === sc.id
    );
    return !hasFinalizedValidConsent;
  }).length;

  const activeSharesCount = orgShares.filter((s) => s.status === 'ativo').length;

  const alerts: DocumentControlIndicatorsSummary['alerts'] = [];

  if (surgicalCasesPendingConsentCount > 0) {
    alerts.push({
      code: 'SURGICAL_CONSENT_PENDING',
      severity: 'warning',
      title: 'Casos cirúrgicos ativos sem termo de consentimento finalizado',
      detail: `${surgicalCasesPendingConsentCount} caso(s) cirúrgico(s) ativo(s) ainda aguardam termo de consentimento informado finalizado e vigente.`,
      count: surgicalCasesPendingConsentCount,
    });
  }
  if (pendingSignatureRequestsCount > 0) {
    alerts.push({
      code: 'SIGNATURES_PENDING',
      severity: 'info',
      title: 'Solicitações de assinatura demonstrativa pendentes',
      detail: `${pendingSignatureRequestsCount} solicitação(ões) aguardam conclusão dos signatários indicados.`,
      count: pendingSignatureRequestsCount,
    });
  }
  if (expiredSignatureRequestsCount > 0) {
    alerts.push({
      code: 'SIGNATURES_EXPIRED',
      severity: 'warning',
      title: 'Solicitações de assinatura expiradas',
      detail: `${expiredSignatureRequestsCount} solicitação(ões) expiraram sem conclusão.`,
      count: expiredSignatureRequestsCount,
    });
  }
  if (pendingDraftContractsCount > 0 || pendingDraftConsentsCount > 0) {
    alerts.push({
      code: 'DRAFTS_PENDING_FINALIZATION',
      severity: 'info',
      title: 'Contratos ou termos em rascunho pendentes de finalização',
      detail: `${pendingDraftContractsCount} contrato(s) e ${pendingDraftConsentsCount} termo(s) de consentimento ainda estão em rascunho.`,
      count: pendingDraftContractsCount + pendingDraftConsentsCount,
    });
  }
  if (unavailableAttachmentBinariesCount > 0 || storageFailureAttachmentsCount > 0) {
    alerts.push({
      code: 'ATTACHMENT_BINARIES_UNAVAILABLE',
      severity: 'danger',
      title: 'Anexos com binário indisponível ou falha de armazenamento',
      detail: `${unavailableAttachmentBinariesCount} anexo(s) sem binário local disponível e ${storageFailureAttachmentsCount} com falha registrada.`,
      count: unavailableAttachmentBinariesCount + storageFailureAttachmentsCount,
    });
  }
  if (storageUtilizationPercent >= 80) {
    alerts.push({
      code: 'STORAGE_QUOTA_HIGH',
      severity: storageUtilizationPercent >= 95 ? 'danger' : 'warning',
      title: 'Uso elevado do armazenamento demonstrativo (IndexedDB)',
      detail: `Utilização atual em ${storageUtilizationPercent}% do limite configurado para demo_local.`,
      count: Math.round(storageUtilizationPercent),
    });
  }

  return {
    pendingDraftDocumentsCount,
    pendingDraftContractsCount,
    pendingDraftConsentsCount,
    pendingSignatureRequestsCount,
    expiredSignatureRequestsCount,
    unavailableAttachmentBinariesCount,
    storageFailureAttachmentsCount,
    totalAttachmentsCount: orgAttachments.length,
    binaryAttachmentsCount,
    metadataOnlyAttachmentsCount,
    storageUsedBytes: input.storageUsedBytes,
    storageLimitBytes,
    storageUtilizationPercent,
    surgicalCasesPendingConsentCount,
    activeSharesCount,
    alerts,
  };
}
