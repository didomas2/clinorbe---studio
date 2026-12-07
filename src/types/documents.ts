// ============================================================================
// HEALTHTECH — MODELOS DA CENTRAL DE DOCUMENTOS (PACOTE 019 — PARTE 1/2)
// v0.12.1: Editor visual, sanitização, modelos versionados e campos dinâmicos
// v0.12.2: Documentos clínicos e prescrição manual
// v0.12.3: Contratos de prestação de serviços integrados a orçamentos/planos
// v0.12.4: Consentimento informado e autorizações independentes + revogação
// ============================================================================

export type ClinicalDocumentStatus = 'draft' | 'finalized' | 'canceled';

export const CLINICAL_DOCUMENT_STATUS_LABELS: Record<ClinicalDocumentStatus, string> = {
  draft: 'Rascunho',
  finalized: 'Finalizado',
  canceled: 'Cancelado',
};

export interface ProfessionalDocumentIdentificationSnapshot {
  professionalId: string;
  name: string;
  council: string;
  registrationNumber: string;
  specialty?: string;
  serviceLocationId?: string;
  serviceLocationName?: string;
}

export type DocumentCategory =
  | 'clinical_document'
  | 'service_agreement'
  | 'informed_consent'
  | 'administrative_authorization'
  | 'image_use_authorization'
  | 'communication_preference'
  | 'data_processing_authorization';

export type DocumentSubtype =
  // v0.12.2 — Documentos Clínicos
  | 'atestado_medico'
  | 'atestado_odontologico'
  | 'declaracao_comparecimento'
  | 'relatorio_clinico'
  | 'relatorio_cirurgico'
  | 'encaminhamento'
  | 'solicitacao_exames'
  | 'prescricao'
  | 'orientacoes_pre_operatorias'
  | 'orientacoes_pos_operatorias'
  | 'resumo_clinico'
  | 'documento_personalizado'
  // v0.12.3 — Contratos de Prestação de Serviços
  | 'contrato_servicos_medicos'
  | 'contrato_tratamento_odontologico'
  | 'contrato_implantodontia'
  | 'contrato_ortodontia'
  | 'contrato_cirurgia'
  | 'contrato_multidisciplinar'
  | 'aditivo_contratual'
  | 'termo_renegociacao'
  | 'termo_distrato'
  // v0.12.4 — Termos de Consentimento Informado e Autorizações Separadas
  | 'consentimento_odontologico'
  | 'consentimento_implante'
  | 'consentimento_enxerto_osseo'
  | 'consentimento_extracao'
  | 'consentimento_terceiro_molar'
  | 'consentimento_bucomaxilofacial'
  | 'consentimento_dtm'
  | 'consentimento_medico'
  | 'consentimento_pediatrico'
  | 'consentimento_personalizado'
  | 'autorizacao_uso_imagem'
  | 'autorizacao_administrativa'
  | 'preferencia_comunicacao'
  | 'autorizacao_tratamento_dados';

export type AuthorizationScopeKind =
  | 'clinical_informed_consent'
  | 'service_agreement'
  | 'administrative_authorization'
  | 'image_use_authorization'
  | 'communication_preference'
  | 'data_processing_authorization';

export type DocumentDynamicFieldKey =
  | 'paciente.nome'
  | 'paciente.codigo'
  | 'paciente.data_nascimento'
  | 'paciente.idade'
  | 'paciente.telefone'
  | 'paciente.email'
  | 'paciente.cpf_demo'
  | 'paciente.endereco'
  | 'responsavel_legal.nome'
  | 'responsavel_legal.contato'
  | 'responsavel_financeiro.nome'
  | 'responsavel_financeiro.contato'
  | 'responsavel_financeiro.documento_demo'
  | 'profissional.nome'
  | 'profissional.especialidade'
  | 'profissional.conselho'
  | 'profissional.registro'
  | 'organizacao.nome'
  | 'clinica.nome'
  | 'clinica.endereco'
  | 'clinica.telefone'
  | 'local_atendimento.nome'
  | 'local_atendimento.proprietario'
  | 'prestador.nome'
  | 'atendimento.data'
  | 'atendimento.horario'
  | 'data.hoje'
  | 'plano.titulo'
  | 'procedimentos.lista'
  | 'orcamento.codigo'
  | 'orcamento.titulo'
  | 'contrato.valor_total'
  | 'contrato.desconto'
  | 'contrato.entrada'
  | 'contrato.parcelas'
  | 'contrato.condicoes_pagamento'
  | 'contrato.vigencia';

export interface ConsentStructuredSections {
  proposedProcedure: string;
  objectives: string;
  expectedBenefits: string;
  disclosedRisks: string;
  alternatives: string;
  limitations: string;
  instructions: string;
  signaturePlaceholders: string;
}

export interface DocumentTemplate {
  id: string;
  templateFamilyId: string;
  versionNumber: number;
  organizationId: string;
  clinicId: string;
  professionalId?: string;
  specialty?: string;
  name: string;
  category: DocumentCategory;
  subtype: DocumentSubtype;
  description?: string;
  /** Todos os modelos padrão são ilustrativos e substituíveis pelo usuário. */
  isIllustrative: boolean;
  active: boolean;
  headerHtml: string;
  bodyHtml: string;
  footerHtml: string;
  showOrganizationLogo: boolean;
  logoLabel?: string;
  requiredFields: DocumentDynamicFieldKey[];
  consentSections?: ConsentStructuredSections;
  createdByName?: string;
  deactivatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PrescriptionItem {
  id: string;
  medication: string;
  formulation: string;
  concentration: string;
  dose: string;
  route: string;
  frequency: string;
  duration: string;
  quantity: string;
  instructions: string;
}

export interface ServiceAgreementProcedureSnapshot {
  itemId: string;
  procedureId?: string;
  name: string;
  stageTitle?: string;
  quantity: number;
  unitPriceCents: number;
  discountCents: number;
  totalCents: number;
}

export interface ServiceAgreementInstallmentPlanItem {
  number: number;
  dueDate: string;
  amountCents: number;
}

export interface ServiceAgreementSnapshot {
  providerKind: 'independent_professional' | 'clinic_organization';
  serviceProviderName: string;
  serviceProviderRegistration?: string;
  attendanceLocationId?: string;
  attendanceLocationName: string;
  attendanceLocationOwnerName: string;
  locationDiffersFromProvider: boolean;
  patientName: string;
  legalGuardianName?: string;
  legalGuardianDocumentDemo?: string;
  legalGuardianContact?: string;
  financialGuardianName?: string;
  financialGuardianDocumentDemo?: string;
  financialGuardianContact?: string;
  financialGuardianRelation?: string;
  sourceBudgetId?: string;
  sourceBudgetCodeSnapshot?: string;
  sourceTreatmentPlanId?: string;
  sourceTreatmentPlanTitleSnapshot?: string;
  isPartialAcceptance: boolean;
  acceptedProcedureSnapshots: ServiceAgreementProcedureSnapshot[];
  subtotalCents: number;
  discountCents: number;
  contractedTotalCents: number;
  initialPaymentCents: number;
  installmentCount: number;
  installmentPlan: ServiceAgreementInstallmentPlanItem[];
  paymentConditionsSummary: string;
  customClauses: string;
  effectiveStartDate: string;
  effectiveEndDate?: string;
  /** Invariante: criar contrato jamais gera contas a receber automaticamente. */
  doesNotGenerateReceivableAutomatically: true;
}

export interface ImageUseAuthorizationDetails {
  internalClinicalRecord: boolean;
  scientificEducation: boolean;
  institutionalCommunication: boolean;
  anonymizedOnly: boolean;
  notes?: string;
}

export interface ConsentDocumentSnapshot {
  authorizationScope: AuthorizationScopeKind;
  proposedProcedure: string;
  objectives: string;
  expectedBenefits: string;
  disclosedRisks: string;
  alternatives: string;
  limitations: string;
  instructions: string;
  signaturePlaceholders: string;
  professionalReviewed: boolean;
  reviewedByName?: string;
  reviewedAt?: string;
  imageUseDetails?: ImageUseAuthorizationDetails;
  /** Invariante: disponibilidade do documento nunca implica aptidão cirúrgica ou ciência validada. */
  documentAvailabilityDoesNotImplyFitness: true;
}

export interface DocumentAuthorizationRevocation {
  id: string;
  organizationId: string;
  clinicId: string;
  documentId: string;
  patientId: string;
  authorizationScope: AuthorizationScopeKind;
  revokedAt: string;
  revokedByName: string;
  reason: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export const DEMO_DOCUMENT_DISCLAIMER =
  'Documento demonstrativo — sem validade jurídica, clínica ou regulatória homologada e sem assinatura eletrônica real.';

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  clinical_document: 'Documento clínico',
  service_agreement: 'Contrato de prestação de serviços',
  informed_consent: 'Termo de consentimento informado',
  administrative_authorization: 'Autorização administrativa',
  image_use_authorization: 'Autorização de uso de imagem',
  communication_preference: 'Preferência de comunicação',
  data_processing_authorization: 'Autorização de tratamento de dados',
};

export const AUTHORIZATION_SCOPE_LABELS: Record<AuthorizationScopeKind, string> = {
  clinical_informed_consent: 'Consentimento informado clínico',
  service_agreement: 'Contrato de prestação de serviços',
  administrative_authorization: 'Autorização administrativa',
  image_use_authorization: 'Autorização independente de uso de imagem',
  communication_preference: 'Preferências de comunicação',
  data_processing_authorization: 'Autorização de tratamento de dados',
};

export const DOCUMENT_SUBTYPE_LABELS: Record<DocumentSubtype, string> = {
  // v0.12.2
  atestado_medico: 'Atestado médico (demo)',
  atestado_odontologico: 'Atestado odontológico (demo)',
  declaracao_comparecimento: 'Declaração administrativa de comparecimento (demo)',
  relatorio_clinico: 'Relatório clínico (demo)',
  relatorio_cirurgico: 'Relatório cirúrgico (demo)',
  encaminhamento: 'Encaminhamento profissional (demo)',
  solicitacao_exames: 'Solicitação de exames (demo)',
  prescricao: 'Prescrição manual (demo)',
  orientacoes_pre_operatorias: 'Orientações pré-operatórias (demo)',
  orientacoes_pos_operatorias: 'Orientações pós-operatórias (demo)',
  resumo_clinico: 'Resumo clínico (demo)',
  documento_personalizado: 'Documento personalizado (demo)',
  // v0.12.3
  contrato_servicos_medicos: 'Contrato de serviços médicos (ilustrativo)',
  contrato_tratamento_odontologico: 'Contrato de tratamento odontológico (ilustrativo)',
  contrato_implantodontia: 'Contrato de implantodontia (ilustrativo)',
  contrato_ortodontia: 'Contrato de ortodontia (ilustrativo)',
  contrato_cirurgia: 'Contrato de cirurgia (ilustrativo)',
  contrato_multidisciplinar: 'Contrato multidisciplinar (ilustrativo)',
  aditivo_contratual: 'Aditivo contratual (ilustrativo)',
  termo_renegociacao: 'Termo de renegociação (ilustrativo)',
  termo_distrato: 'Termo de distrato / encerramento (ilustrativo)',
  // v0.12.4
  consentimento_odontologico: 'Consentimento — Procedimento odontológico',
  consentimento_implante: 'Consentimento — Instalação de implante',
  consentimento_enxerto_osseo: 'Consentimento — Enxerto ósseo',
  consentimento_extracao: 'Consentimento — Extração dentária',
  consentimento_terceiro_molar: 'Consentimento — Cirurgia de terceiro molar',
  consentimento_bucomaxilofacial: 'Consentimento — Cirurgia bucomaxilofacial',
  consentimento_dtm: 'Consentimento — Tratamento de DTM',
  consentimento_medico: 'Consentimento — Procedimento médico',
  consentimento_pediatrico: 'Consentimento — Procedimento pediátrico',
  consentimento_personalizado: 'Consentimento — Procedimento personalizado',
  autorizacao_uso_imagem: 'Autorização independente de uso de imagem',
  autorizacao_administrativa: 'Autorização administrativa',
  preferencia_comunicacao: 'Preferência de comunicação do paciente',
  autorizacao_tratamento_dados: 'Autorização de tratamento de dados (demo)',
};
