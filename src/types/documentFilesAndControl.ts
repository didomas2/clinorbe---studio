// ============================================================================
// HEALTHTECH — ANEXOS CLÍNICOS, GALERIA, ASSINATURA ELETRÔNICA PREPARATÓRIA,
// COMPARTILHAMENTO CONTROLADO, AUDITORIA E RETENÇÃO (PACOTE 019 — PARTE 2/2)
// v0.12.5–v0.12.9 · schemaVersion: 2.16.0
//
// Salvaguardas estruturais:
// - Dados exclusivamente sintéticos em demo_local (binários pequenos em IndexedDB,
//   nunca binários grandes em LocalStorage).
// - Nenhum diagnóstico automático, nenhuma interpretação clínica automática e
//   nenhuma medição de imagem não validada.
// - Assinatura estritamente demonstrativa ("Assinatura demonstrativa — sem validade
//   jurídica."), sem certificados falsos e separada de assinaturas verificadas.
// - Sem URLs públicas permanentes, sem links/QR codes falsos de autenticidade,
//   sem exposição automática de prontuário completo e sem exclusão física de
//   documentos clínicos finalizados ou contratos históricos.
// ============================================================================

export type ClinicalAttachmentCategoryExtended =
  | 'fotografia_clinica'
  | 'fotografia_intraoral'
  | 'fotografia_extraoral'
  | 'radiografia'
  | 'referencia_tomografia'
  | 'exame_laboratorial'
  | 'laudo_exame'
  | 'documento_pdf'
  | 'documento_digitalizado'
  | 'etiqueta_implante'
  | 'anexo_administrativo';

export type AttachmentStorageKind =
  | 'indexeddb_demo'
  | 'metadata_only'
  | 'future_object_storage';

export type AttachmentLifecycleStatus =
  | 'ativo'
  | 'arquivado'
  | 'binario_indisponivel'
  | 'falha_armazenamento';

export type AttachmentComparisonPhase = 'antes' | 'durante' | 'depois' | 'controle';

export type AttachmentMalwareScanStatus =
  | 'nao_executado_demo'
  | 'pendente_futuro_storage'
  | 'verificado_futuro_provider';

export interface AttachmentImageAdjustments {
  brightnessPercent: number; // 50..200 (default 100)
  contrastPercent: number; // 50..200 (default 100)
  zoomPercent: number; // 50..250 (default 100)
  rotationDegrees?: 0 | 90 | 180 | 270;
}

export interface DicomReferenceMetadata {
  modality?: 'CT' | 'CBCT' | 'CR' | 'DX' | 'PX' | 'OT';
  studyInstanceUidDemo?: string;
  seriesDescription?: string;
  acquisitionDate?: string; // YYYY-MM-DD
  anatomicalRegion?: string;
  slicesCount?: number;
  externalArchiveReference?: string;
  /** Invariante: esta versão não possui visualizador diagnóstico DICOM nem integração PACS. */
  diagnosticViewerAvailable: false;
}

export interface AttachmentStorageLimitsConfig {
  maxFileSizeBytes: number;
  maxTotalStorageBytes: number;
  maxBackupBinariesTotalBytes: number;
}

export const DEFAULT_ATTACHMENT_STORAGE_LIMITS: AttachmentStorageLimitsConfig = {
  maxFileSizeBytes: 2 * 1024 * 1024, // 2 MB por arquivo em demo_local (IndexedDB)
  maxTotalStorageBytes: 15 * 1024 * 1024, // 15 MB total no IndexedDB demonstrativo
  maxBackupBinariesTotalBytes: 8 * 1024 * 1024, // 8 MB total de binários embutidos em JSON de backup
};

/**
 * Contrato independente de provedor para futura camada de Object Storage privado
 * (S3/GCS/MinIO compatível), downloads autorizados, URLs temporárias assinadas,
 * verificação de integridade, versionamento e inspeção antimalware real.
 * Não configurado nesta versão demonstrativa (custo adicional R$ 0,00).
 */
export interface ObjectStorageProviderContract {
  readonly providerId: string;
  readonly configured: boolean;
  readonly malwareInspectionAvailable: boolean;
  putObject(input: {
    organizationId: string;
    storageKey: string;
    mimeType: string;
    bytes: Uint8Array;
    expectedSha256?: string;
  }): Promise<{ ok: boolean; storageKey?: string; sha256?: string; versionId?: string; error?: string }>;
  getObjectBytes(input: {
    organizationId: string;
    storageKey: string;
  }): Promise<{ ok: boolean; bytes?: Uint8Array; mimeType?: string; error?: string }>;
  createAuthorizedTemporaryDownloadUrl(input: {
    organizationId: string;
    storageKey: string;
    expiresInSeconds: number;
    actorUserId: string;
  }): Promise<{ ok: boolean; url?: string; expiresAt?: string; error?: string }>;
  verifyObjectIntegrity(input: {
    organizationId: string;
    storageKey: string;
    expectedSha256: string;
  }): Promise<{ ok: boolean; matches: boolean; actualSha256?: string; error?: string }>;
  requestMalwareScan(input: {
    organizationId: string;
    storageKey: string;
  }): Promise<{ ok: boolean; status: AttachmentMalwareScanStatus; note: string }>;
}

// ============================================================================
// v0.12.7 — PREPARAÇÃO PARA ASSINATURA ELETRÔNICA (DEMONSTRATIVA)
// ============================================================================

export const DEMO_SIGNATURE_DISCLAIMER =
  'Assinatura demonstrativa — sem validade jurídica.';

export type SignatureMechanismCategory =
  | 'eletronica_simples_demo'
  | 'eletronica_avancada_preparatoria'
  | 'certificado_digital_icp_preparatoria';

export type SignatureVerificationLevel =
  | 'demonstrativa_simulada'
  | 'criptograficamente_verificada_futura';

export type SignatoryRoleKind =
  | 'paciente'
  | 'responsavel_legal'
  | 'responsavel_financeiro'
  | 'profissional'
  | 'representante_clinica'
  | 'testemunha';

export type SignatoryStatus =
  | 'pendente'
  | 'concluida_demo'
  | 'recusada'
  | 'expirada';

export type SignatureRequestStatus =
  | 'pendente'
  | 'concluida'
  | 'recusada'
  | 'expirada'
  | 'revogada'
  | 'invalidada_por_alteracao';

export interface SignatureSignatoryEntry {
  id: string;
  role: SignatoryRoleKind;
  name: string;
  contactDemo?: string;
  required: boolean;
  signingOrder: number;
  status: SignatoryStatus;
  /** Em v0.12.7, sempre simulada — nunca classificada como verificada criptograficamente. */
  verificationLevel: 'demonstrativa_simulada';
  actedAt?: string;
  declineReason?: string;
  demonstrativeNote?: string;
}

export interface SignatureRequestRecord {
  id: string;
  organizationId: string;
  clinicId: string;
  documentId: string;
  documentTitleSnapshot: string;
  documentCategorySnapshot: string;
  /** Versão exata do documento finalizado à qual esta solicitação está vinculada. */
  documentVersionNumber: number;
  patientId: string;
  contentHashSha256: string;
  mechanismCategory: SignatureMechanismCategory;
  /** Invariante v0.12.7: solicitações locais nunca são classificadas como verificadas. */
  verificationLevel: 'demonstrativa_simulada';
  signingOrderMode: 'paralela' | 'sequencial';
  signatories: SignatureSignatoryEntry[];
  expiresAt: string; // ISO timestamp ou YYYY-MM-DD
  status: SignatureRequestStatus;
  requestedByName: string;
  requestedAt: string;
  completedAt?: string;
  revokedAt?: string;
  revokedByName?: string;
  revocationReason?: string;
  invalidatedAt?: string;
  invalidatedByDocumentId?: string;
  invalidationReason?: string;
  /** Campos preparatórios para futura integração com provedor externo real. */
  externalProviderCode?: string;
  externalRequestReference?: string;
  evidenceReferenceId?: string;
  demoDisclaimer: typeof DEMO_SIGNATURE_DISCLAIMER;
  createdAt: string;
  updatedAt: string;
}

/**
 * Contrato independente de provedor para futura integração real de assinatura
 * eletrônica/digital (callback autenticado, verificação criptográfica, download
 * de documento assinado e preservação de evidências). Não conectado em v0.12.7.
 */
export interface ElectronicSignatureProviderContract {
  readonly providerCode: string;
  readonly configured: boolean;
  createExternalEnvelope(input: {
    organizationId: string;
    requestId: string;
    documentId: string;
    documentVersionNumber: number;
    contentHashSha256: string;
    signatories: Array<{ name: string; role: SignatoryRoleKind; order: number }>;
    expiresAt: string;
  }): Promise<{ ok: boolean; externalRequestReference?: string; error?: string }>;
  verifyAuthenticatedCallback(input: {
    headers: Record<string, string>;
    rawBody: string;
  }): Promise<{ ok: boolean; verified: boolean; eventType?: string; error?: string }>;
  verifySignatureCryptographically(input: {
    organizationId: string;
    externalRequestReference: string;
    expectedDocumentHashSha256: string;
  }): Promise<{
    ok: boolean;
    verificationLevel: SignatureVerificationLevel;
    certificateSummary?: string;
    error?: string;
  }>;
  retrieveSignedDocumentAndEvidence(input: {
    organizationId: string;
    externalRequestReference: string;
  }): Promise<{
    ok: boolean;
    signedPdfBytes?: Uint8Array;
    evidenceReferenceId?: string;
    error?: string;
  }>;
}

// ============================================================================
// v0.12.8 — COMPARTILHAMENTO CONTROLADO, AUDITORIA E POLÍTICAS DE RETENÇÃO
// ============================================================================

export type DocumentShareRecipientKind =
  | 'paciente'
  | 'responsavel_legal_autorizado'
  | 'profissional_saude_autorizado'
  | 'operadora_convenio'
  | 'portal_paciente_futuro';

export type DocumentShareScope =
  | 'visualizacao_documento_especifico'
  | 'impressao_exportacao_documento_especifico'
  | 'anexo_especifico_autorizado'
  | 'preparacao_portal_paciente_pacote_020';

export type DocumentShareStatus = 'ativo' | 'revogado' | 'expirado';

export interface DocumentShareRevocationEntry {
  revokedAt: string;
  revokedByName: string;
  reason: string;
}

export interface DocumentShareRecord {
  id: string;
  organizationId: string;
  clinicId: string;
  patientId: string;
  documentId?: string;
  documentVersionNumber?: number;
  attachmentId?: string;
  resourceTitleSnapshot: string;
  recipientKind: DocumentShareRecipientKind;
  recipientName: string;
  recipientReferenceDemo?: string;
  purpose: string;
  authorizedScope: DocumentShareScope;
  /** Nunca gera URL pública permanente nem link/QR falso de autenticidade. */
  hasPublicPermanentUrl: false;
  /** Controle preparatório de disponibilidade para o Pacote 020 (sem portal implementado ainda). */
  availableForFuturePatientPortal: boolean;
  expiresAt: string; // YYYY-MM-DD ou ISO timestamp
  status: DocumentShareStatus;
  createdByName: string;
  revocationHistory: DocumentShareRevocationEntry[];
  createdAt: string;
  updatedAt: string;
}

export type DocumentAuditAction =
  | 'documento_criado'
  | 'documento_modificado'
  | 'documento_finalizado'
  | 'documento_cancelado'
  | 'documento_aditivo_emitido'
  | 'documento_visualizado'
  | 'documento_impresso'
  | 'documento_exportado'
  | 'documento_arquivado'
  | 'anexo_enviado'
  | 'anexo_metadados_registrados'
  | 'anexo_baixado'
  | 'anexo_derivado_criado'
  | 'anexo_arquivado'
  | 'assinatura_solicitada'
  | 'assinatura_acao_registrada_demo'
  | 'assinatura_revogada'
  | 'assinatura_invalidada_por_alteracao'
  | 'compartilhamento_criado'
  | 'compartilhamento_revogado'
  | 'acesso_negado';

export type DocumentAuditResourceType =
  | 'clinical_document'
  | 'document_template'
  | 'clinical_attachment'
  | 'signature_request'
  | 'document_share_record'
  | 'retention_policy';

export interface DocumentAuditEvent {
  id: string;
  organizationId: string;
  clinicId: string;
  occurredAt: string;
  actorName: string;
  actorRole?: string;
  action: DocumentAuditAction;
  resourceType: DocumentAuditResourceType;
  resourceId: string;
  patientId?: string;
  outcome: 'allowed' | 'denied' | 'error';
  /** Nota técnica resumida — NUNCA contém corpo clínico completo nem dados sensíveis de prontuário. */
  technicalSummary: string;
}

export interface DocumentRetentionRule {
  categoryKey:
    | 'clinical_document'
    | 'service_agreement'
    | 'informed_consent'
    | 'clinical_attachment'
    | 'signature_evidence'
    | 'share_and_audit_log';
  label: string;
  configuredYears: number | null; // Configurável pela organização; null = revisão jurídica pendente
  preventGenericHardDelete: true;
  governanceNote: string;
}

export interface DocumentControlSettings {
  storageLimits: AttachmentStorageLimitsConfig;
  retentionPolicies: DocumentRetentionRule[];
  defaultFuturePortalExposureEnabled: false;
  updatedAt: string;
  updatedByName?: string;
}

export interface DocumentControlIndicatorsSummary {
  pendingDraftDocumentsCount: number;
  pendingDraftContractsCount: number;
  pendingDraftConsentsCount: number;
  pendingSignatureRequestsCount: number;
  expiredSignatureRequestsCount: number;
  unavailableAttachmentBinariesCount: number;
  storageFailureAttachmentsCount: number;
  totalAttachmentsCount: number;
  binaryAttachmentsCount: number;
  metadataOnlyAttachmentsCount: number;
  storageUsedBytes: number;
  storageLimitBytes: number;
  storageUtilizationPercent: number;
  surgicalCasesPendingConsentCount: number;
  activeSharesCount: number;
  alerts: Array<{
    code: string;
    severity: 'info' | 'warning' | 'danger';
    title: string;
    detail: string;
    count: number;
  }>;
}

// ============================================================================
// RÓTULOS PT-BR CANÔNICOS
// ============================================================================

export const ATTACHMENT_CATEGORY_EXTENDED_LABELS: Record<
  ClinicalAttachmentCategoryExtended,
  string
> = {
  fotografia_clinica: 'Fotografia clínica',
  fotografia_intraoral: 'Fotografia intraoral',
  fotografia_extraoral: 'Fotografia extraoral',
  radiografia: 'Radiografia',
  referencia_tomografia: 'Referência de tomografia (TC / CBCT)',
  exame_laboratorial: 'Exame laboratorial',
  laudo_exame: 'Laudo de exame',
  documento_pdf: 'Documento PDF',
  documento_digitalizado: 'Documento digitalizado',
  etiqueta_implante: 'Etiqueta de implante / biomaterial',
  anexo_administrativo: 'Anexo administrativo',
};

export const ATTACHMENT_COMPARISON_PHASE_LABELS: Record<AttachmentComparisonPhase, string> = {
  antes: 'Antes (pré-procedimento)',
  durante: 'Durante (transoperatório / etapa)',
  depois: 'Depois (pós-procedimento)',
  controle: 'Controle / acompanhamento',
};

export const SIGNATURE_MECHANISM_LABELS: Record<SignatureMechanismCategory, string> = {
  eletronica_simples_demo: 'Eletrônica simples (demonstrativa)',
  eletronica_avancada_preparatoria: 'Eletrônica avançada (preparação de contrato)',
  certificado_digital_icp_preparatoria: 'Certificado digital ICP-Brasil (preparação futura)',
};

export const SIGNATORY_ROLE_LABELS: Record<SignatoryRoleKind, string> = {
  paciente: 'Paciente',
  responsavel_legal: 'Responsável legal',
  responsavel_financeiro: 'Responsável financeiro',
  profissional: 'Profissional de saúde',
  representante_clinica: 'Representante da clínica',
  testemunha: 'Testemunha',
};

export const SIGNATURE_REQUEST_STATUS_LABELS: Record<SignatureRequestStatus, string> = {
  pendente: 'Pendente',
  concluida: 'Concluída (demo)',
  recusada: 'Recusada',
  expirada: 'Expirada',
  revogada: 'Revogada',
  invalidada_por_alteracao: 'Invalidada por alteração do documento',
};

export const SHARE_RECIPIENT_KIND_LABELS: Record<DocumentShareRecipientKind, string> = {
  paciente: 'Paciente',
  responsavel_legal_autorizado: 'Responsável legal autorizado',
  profissional_saude_autorizado: 'Profissional de saúde autorizado',
  operadora_convenio: 'Operadora de convênio',
  portal_paciente_futuro: 'Portal do paciente (controle preparatório Pacote 020)',
};

export const SHARE_SCOPE_LABELS: Record<DocumentShareScope, string> = {
  visualizacao_documento_especifico: 'Visualização de documento específico',
  impressao_exportacao_documento_especifico: 'Impressão/exportação de documento específico',
  anexo_especifico_autorizado: 'Download de anexo específico autorizado',
  preparacao_portal_paciente_pacote_020: 'Disponibilidade futura no portal do paciente (Pacote 020)',
};

export const DEFAULT_DOCUMENT_RETENTION_POLICIES: DocumentRetentionRule[] = [
  {
    categoryKey: 'clinical_document',
    label: 'Documentos clínicos e prontuário',
    configuredYears: null,
    preventGenericHardDelete: true,
    governanceNote:
      'Prazo configurável pela organização após validação jurídica/conselho de classe (sem prazo universal pré-presumido).',
  },
  {
    categoryKey: 'service_agreement',
    label: 'Contratos de prestação de serviços e aditivos',
    configuredYears: null,
    preventGenericHardDelete: true,
    governanceNote:
      'Contratos históricos finalizados não podem ser excluídos por ação genérica; definir prazo com assessoria jurídica.',
  },
  {
    categoryKey: 'informed_consent',
    label: 'Termos de consentimento e autorizações / revogações',
    configuredYears: null,
    preventGenericHardDelete: true,
    governanceNote:
      'Preservar originais e registros de revogação de forma apendada conforme política organizacional.',
  },
  {
    categoryKey: 'clinical_attachment',
    label: 'Arquivos clínicos, fotografias e exames',
    configuredYears: null,
    preventGenericHardDelete: true,
    governanceNote:
      'Preservar originais sem sobrescrita; em produção migrar binários para Object Storage privado com retenção configurada.',
  },
  {
    categoryKey: 'signature_evidence',
    label: 'Solicitações de assinatura e evidências',
    configuredYears: null,
    preventGenericHardDelete: true,
    governanceNote:
      'Manter histórico completo inclusive quando solicitações forem invalidadas por nova versão do documento.',
  },
  {
    categoryKey: 'share_and_audit_log',
    label: 'Registros de compartilhamento e auditoria técnica',
    configuredYears: null,
    preventGenericHardDelete: true,
    governanceNote:
      'Logs técnicos append-only sem corpo clínico completo; definir retenção conforme governança interna.',
  },
];
