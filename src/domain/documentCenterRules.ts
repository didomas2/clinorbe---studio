import { calculateAgeFromBirthDate } from '@/src/lib/date';
import { CLINICAL_DOCUMENT_TYPE_LABELS } from '@/src/lib/locale';
import type {
  ClinicalDocumentRecord,
  ClinicalDocumentStatus,
  DocumentCategory,
  DocumentSubtype,
  EntityId,
  Patient,
  Professional,
} from '@/src/types/models';

export type DocumentCenterStatusFilter = 'all' | ClinicalDocumentStatus;
export type DocumentCenterTypeFilter = 'all' | ClinicalDocumentRecord['documentType'];
export type DocumentCenterCategoryFilter = 'all' | DocumentCategory;
export type DocumentCenterSortBy =
  | 'updated_desc'
  | 'created_desc'
  | 'title_asc'
  | 'patient_asc';

export interface DocumentCenterFilters {
  query: string;
  status: DocumentCenterStatusFilter;
  documentType: DocumentCenterTypeFilter;
  category?: DocumentCenterCategoryFilter;
  subtype?: 'all' | DocumentSubtype;
  patientId: EntityId | 'all';
  professionalId: EntityId | 'all';
  sortBy: DocumentCenterSortBy;
}

export const DEFAULT_DOCUMENT_CENTER_FILTERS: DocumentCenterFilters = {
  query: '',
  status: 'all',
  documentType: 'all',
  category: 'all',
  subtype: 'all',
  patientId: 'all',
  professionalId: 'all',
  sortBy: 'updated_desc',
};

export interface DocumentCenterSummary {
  totalCount: number;
  draftCount: number;
  finalizedCount: number;
  canceledCount: number;
  amendmentCount: number;
  uniquePatientCount: number;
  contractsCount: number;
  consentsCount: number;
  revokedCount: number;
  byType: Record<ClinicalDocumentRecord['documentType'], number>;
}

export interface ClinicalDocumentDraftPayload {
  patientId: EntityId;
  professionalId: EntityId;
  appointmentId?: EntityId;
  title: string;
  documentType: ClinicalDocumentRecord['documentType'];
  content: string;
}

export interface DocumentStarterTemplate {
  documentType: ClinicalDocumentRecord['documentType'];
  defaultTitle: string;
  buildStarterContent: (params: {
    patientName: string;
    professionalName: string;
    clinicName: string;
    dateLabel: string;
  }) => string;
}

export const CLINICAL_DOCUMENT_TYPES: readonly ClinicalDocumentRecord['documentType'][] = [
  'declaracao_demo',
  'atestado_demo',
  'relatorio_demo',
  'termo_demo',
  'outro',
] as const;

export const CLINICAL_DOCUMENT_STARTER_TEMPLATES: Record<
  ClinicalDocumentRecord['documentType'],
  DocumentStarterTemplate
> = {
  declaracao_demo: {
    documentType: 'declaracao_demo',
    defaultTitle: 'Declaração de Comparecimento Demonstrativa',
    buildStarterContent: ({ patientName, professionalName, clinicName, dateLabel }) =>
      `Declaro, para fins exclusivamente demonstrativos, que ${patientName} compareceu à unidade ${clinicName} em ${dateLabel} para atendimento clínico.\n\nResponsável pelo registro demonstrativo: ${professionalName}.\nAviso: documento fictício armazenado localmente sem validade legal ou assinatura digital.`,
  },
  atestado_demo: {
    documentType: 'atestado_demo',
    defaultTitle: 'Atestado Clínico Demonstrativo',
    buildStarterContent: ({ patientName, professionalName, clinicName, dateLabel }) =>
      `Registro demonstrativo de atendimento clínico prestado a ${patientName} em ${dateLabel} na unidade ${clinicName}, com recomendação demonstrativa de repouso pelo período informado no prontuário.\n\nProfissional responsável (demo): ${professionalName}.\nAviso: registro exclusivamente demonstrativo — não possui validade legal ou regulatória.`,
  },
  relatorio_demo: {
    documentType: 'relatorio_demo',
    defaultTitle: 'Relatório Clínico Demonstrativo',
    buildStarterContent: ({ patientName, professionalName, clinicName, dateLabel }) =>
      `Relatório clínico demonstrativo referente ao acompanhamento de ${patientName} em ${dateLabel} (${clinicName}).\n\nResumo clínico e conduta demonstrativa:\n- Descrever aqui os achados, evolução e orientações fictícias.\n\nResponsável: ${professionalName}.\nAviso: documento demonstrativo local sem assinatura digital.`,
  },
  termo_demo: {
    documentType: 'termo_demo',
    defaultTitle: 'Termo Informativo Demonstrativo',
    buildStarterContent: ({ patientName, professionalName, clinicName, dateLabel }) =>
      `Registro demonstrativo de orientações e esclarecimentos prestados a ${patientName} em ${dateLabel} na unidade ${clinicName}, conduzido por ${professionalName}.\n\nConteúdo informativo fictício:\n- Registrar escopo do procedimento demonstrativo, cuidados pós-atendimento e ciência do paciente/responsável.\n\nAviso: registro demonstrativo sem assinatura digital ou validade jurídica.`,
  },
  outro: {
    documentType: 'outro',
    defaultTitle: 'Documento Demonstrativo',
    buildStarterContent: ({ patientName, professionalName, clinicName, dateLabel }) =>
      `Registro documental demonstrativo vinculado a ${patientName} em ${dateLabel} (${clinicName}).\n\nDescrição:\n- Inserir o texto demonstrativo deste documento.\n\nResponsável: ${professionalName}.`,
  },
};

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function canEditClinicalDocumentDraft(doc: ClinicalDocumentRecord): boolean {
  return doc.status === 'draft';
}

export function canFinalizeClinicalDocumentDraft(doc: ClinicalDocumentRecord): boolean {
  return doc.status === 'draft';
}

export function canDeleteClinicalDocumentDraft(doc: ClinicalDocumentRecord): boolean {
  return doc.status === 'draft';
}

export function canCancelClinicalDocument(doc: ClinicalDocumentRecord): boolean {
  return doc.status === 'draft' || doc.status === 'finalized';
}

export function canAmendClinicalDocument(doc: ClinicalDocumentRecord): boolean {
  return doc.status === 'finalized';
}

/**
 * Valida coerência de responsável legal e responsável financeiro quando aplicável:
 * - Menor de 18 anos exige identificação do responsável legal ao finalizar consentimentos ou contratos.
 * - Idade desconhecida (data de nascimento ausente) nunca é tratada como maioridade confirmada.
 * - Responsável financeiro, quando informado separadamente, requer nome e contato preenchidos.
 */
export function validateDocumentGuardianAndFinancialResponsibility(input: {
  patient: Pick<Patient, 'birthDate' | 'guardianName' | 'guardianContact' | 'contactsGuardians'>;
  category: DocumentCategory;
  finalize: boolean;
  legalGuardianName?: string;
  legalGuardianContact?: string;
  financialGuardianName?: string;
  financialGuardianContact?: string;
}): { valid: true } | { valid: false; error: string } {
  const effectiveLegalName =
    input.legalGuardianName?.trim() ||
    input.patient.guardianName?.trim() ||
    input.patient.contactsGuardians?.find((g) => g.isLegalGuardian)?.name?.trim() ||
    '';
  const effectiveLegalContact =
    input.legalGuardianContact?.trim() ||
    input.patient.guardianContact?.trim() ||
    input.patient.contactsGuardians?.find((g) => g.isLegalGuardian)?.phone?.trim() ||
    '';

  const effectiveFinName = input.financialGuardianName?.trim() || '';
  const effectiveFinContact = input.financialGuardianContact?.trim() || '';

  if (effectiveFinName && !effectiveFinContact) {
    return {
      valid: false,
      error: 'Informe o contato do responsável financeiro quando o nome for especificado no documento.',
    };
  }
  if (!effectiveFinName && effectiveFinContact) {
    return {
      valid: false,
      error: 'Informe o nome completo do responsável financeiro correspondente ao contato informado.',
    };
  }

  if (input.finalize && (input.category === 'informed_consent' || input.category === 'service_agreement')) {
    const age = input.patient.birthDate ? calculateAgeFromBirthDate(input.patient.birthDate) : null;
    if (age !== null && age.years < 18) {
      if (!effectiveLegalName || !effectiveLegalContact) {
        return {
          valid: false,
          error:
            'Paciente menor de idade exige nome e contato do responsável legal antes de finalizar consentimento informado ou contrato.',
        };
      }
    }
  }

  return { valid: true };
}

export function validateClinicalDocumentDraftInput(
  input: Partial<ClinicalDocumentDraftPayload>
): { valid: true } | { valid: false; error: string } {
  if (!input.patientId?.trim()) {
    return { valid: false, error: 'Selecione um paciente para vincular ao documento.' };
  }
  if (!input.professionalId?.trim()) {
    return { valid: false, error: 'Selecione o profissional responsável pelo documento.' };
  }
  if (
    !input.documentType ||
    !CLINICAL_DOCUMENT_TYPES.includes(input.documentType)
  ) {
    return { valid: false, error: 'Selecione um tipo de documento demonstrativo válido.' };
  }
  const title = input.title?.trim() ?? '';
  if (!title) {
    return { valid: false, error: 'Informe um título para o documento demonstrativo.' };
  }
  if (title.length > 180) {
    return {
      valid: false,
      error: 'O título do documento deve ter no máximo 180 caracteres.',
    };
  }
  const content = input.content?.trim() ?? '';
  if (!content) {
    return { valid: false, error: 'Informe o conteúdo textual demonstrativo do documento.' };
  }
  if (content.length > 12_000) {
    return {
      valid: false,
      error: 'O conteúdo do documento excede o limite demonstrativo de 12.000 caracteres.',
    };
  }
  return { valid: true };
}

export function computeDocumentCenterSummary(
  documents: readonly ClinicalDocumentRecord[]
): DocumentCenterSummary {
  const byType: Record<ClinicalDocumentRecord['documentType'], number> = {
    atestado_demo: 0,
    declaracao_demo: 0,
    relatorio_demo: 0,
    termo_demo: 0,
    outro: 0,
  };
  const patientIds = new Set<EntityId>();
  let draftCount = 0;
  let finalizedCount = 0;
  let canceledCount = 0;
  let amendmentCount = 0;
  let contractsCount = 0;
  let consentsCount = 0;
  let revokedCount = 0;

  for (const doc of documents) {
    patientIds.add(doc.patientId);
    if (doc.status === 'draft') {
      draftCount += 1;
    } else if (doc.status === 'canceled') {
      canceledCount += 1;
    } else {
      finalizedCount += 1;
    }
    if (doc.isAmendment) {
      amendmentCount += 1;
    }
    if (doc.category === 'service_agreement') {
      contractsCount += 1;
    }
    if (
      doc.category === 'informed_consent' ||
      doc.category === 'image_use_authorization' ||
      doc.category === 'administrative_authorization' ||
      doc.category === 'communication_preference' ||
      doc.category === 'data_processing_authorization'
    ) {
      consentsCount += 1;
    }
    if (doc.revokedAt) {
      revokedCount += 1;
    }
    if (doc.documentType in byType) {
      byType[doc.documentType] += 1;
    }
  }

  return {
    totalCount: documents.length,
    draftCount,
    finalizedCount,
    canceledCount,
    amendmentCount,
    uniquePatientCount: patientIds.size,
    contractsCount,
    consentsCount,
    revokedCount,
    byType,
  };
}

export function filterAndSortClinicalDocuments(
  documents: readonly ClinicalDocumentRecord[],
  filters: DocumentCenterFilters,
  patientMap: ReadonlyMap<EntityId, Pick<Patient, 'id' | 'fullName' | 'internalCode'>>,
  professionalMap: ReadonlyMap<EntityId, Pick<Professional, 'id' | 'name'>>
): ClinicalDocumentRecord[] {
  const normalizedQuery = normalizeSearchText(filters.query);

  const filtered = documents.filter((doc) => {
    if (filters.status !== 'all' && doc.status !== filters.status) {
      return false;
    }
    if (filters.documentType !== 'all' && doc.documentType !== filters.documentType) {
      return false;
    }
    if (filters.category && filters.category !== 'all') {
      const effectiveCategory: DocumentCategory = doc.category ?? 'clinical_document';
      if (effectiveCategory !== filters.category) {
        return false;
      }
    }
    if (filters.subtype && filters.subtype !== 'all' && doc.subtype !== filters.subtype) {
      return false;
    }
    if (filters.patientId !== 'all' && doc.patientId !== filters.patientId) {
      return false;
    }
    if (filters.professionalId !== 'all' && doc.professionalId !== filters.professionalId) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }

    const patient = patientMap.get(doc.patientId);
    const professional = professionalMap.get(doc.professionalId);
    const typeLabel = CLINICAL_DOCUMENT_TYPE_LABELS[doc.documentType] ?? doc.documentType;

    const haystack = normalizeSearchText(
      [
        doc.title,
        doc.content,
        typeLabel,
        patient?.fullName ?? '',
        patient?.internalCode ?? '',
        professional?.name ?? '',
      ].join(' ')
    );

    return haystack.includes(normalizedQuery);
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (filters.sortBy) {
      case 'created_desc':
        return b.createdAt.localeCompare(a.createdAt) || a.title.localeCompare(b.title, 'pt-BR');
      case 'title_asc':
        return a.title.localeCompare(b.title, 'pt-BR') || b.updatedAt.localeCompare(a.updatedAt);
      case 'patient_asc': {
        const nameA = patientMap.get(a.patientId)?.fullName ?? '';
        const nameB = patientMap.get(b.patientId)?.fullName ?? '';
        return nameA.localeCompare(nameB, 'pt-BR') || b.updatedAt.localeCompare(a.updatedAt);
      }
      case 'updated_desc':
      default:
        return b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt);
    }
  });

  return sorted;
}
