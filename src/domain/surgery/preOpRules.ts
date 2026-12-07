import { generateUuid } from '@/src/lib/uuid';
import type {
  PreOpChecklistCategory,
  PreOpChecklistItem,
  PreOpChecklistItemStatus,
  PreOpExamStatus,
  SurgicalCase,
} from '@/src/types/models';

export const PREOP_CHECKLIST_CATEGORY_LABELS: Record<PreOpChecklistCategory, string> = {
  identificacao_paciente: 'Identificação do paciente',
  avaliacao_clinica: 'Avaliação clínica',
  exames_complementares: 'Exames complementares',
  documentacao: 'Documentação',
  consentimento: 'Consentimento',
  planejamento: 'Planejamento cirúrgico',
  materiais: 'Materiais e biomateriais',
  equipe: 'Equipe cirúrgica',
  local_atendimento: 'Local de atendimento',
  orientacoes_registradas: 'Orientações registradas',
};

export const PREOP_CHECKLIST_STATUS_LABELS: Record<PreOpChecklistItemStatus, string> = {
  pendente: 'Pendente',
  conferido: 'Conferido',
  nao_aplicavel: 'Não aplicável',
};

export const PREOP_EXAM_STATUS_LABELS: Record<PreOpExamStatus, string> = {
  solicitado: 'Solicitado',
  aguardando: 'Aguardando resultado',
  disponivel: 'Disponível para análise',
  avaliado: 'Avaliado pelo profissional',
  nao_aplicavel: 'Não aplicável',
};

const ADMIN_CATEGORIES: ReadonlySet<PreOpChecklistCategory> = new Set([
  'identificacao_paciente',
  'planejamento',
  'materiais',
  'equipe',
  'local_atendimento',
]);

const DOC_CATEGORIES: ReadonlySet<PreOpChecklistCategory> = new Set([
  'documentacao',
  'consentimento',
  'orientacoes_registradas',
]);

const CLINICAL_CHECK_CATEGORIES: ReadonlySet<PreOpChecklistCategory> = new Set([
  'avaliacao_clinica',
  'exames_complementares',
]);

/**
 * Cria um conjunto inicial enxuto de itens estruturais de conferência pré-operatória.
 * Todos nascem estritamente como "pendente" — NUNCA são marcados automaticamente.
 */
export function createDefaultPreOpChecklist(
  templateItems?: Array<{ category: PreOpChecklistCategory; description: string }>
): PreOpChecklistItem[] {
  const source =
    templateItems && templateItems.length > 0
      ? templateItems
      : [
          {
            category: 'identificacao_paciente' as PreOpChecklistCategory,
            description: 'Conferir identificação completa do paciente e contato de emergência',
          },
          {
            category: 'avaliacao_clinica' as PreOpChecklistCategory,
            description: 'Revisar anamnese, alertas clínicos e avaliação pré-operatória',
          },
          {
            category: 'exames_complementares' as PreOpChecklistCategory,
            description: 'Verificar disponibilidade e avaliação dos exames solicitados',
          },
          {
            category: 'consentimento' as PreOpChecklistCategory,
            description: 'Conferir registro do termo de consentimento informativo (demonstrativo)',
          },
          {
            category: 'materiais' as PreOpChecklistCategory,
            description: 'Conferir disponibilidade dos materiais, implantes ou biomateriais previstos',
          },
          {
            category: 'local_atendimento' as PreOpChecklistCategory,
            description: 'Confirmar reserva de sala, equipe e logística do local do procedimento',
          },
          {
            category: 'orientacoes_registradas' as PreOpChecklistCategory,
            description: 'Confirmar registro de orientações pré-operatórias ao paciente/responsável',
          },
        ];

  return source.map((item) => ({
    id: generateUuid(),
    category: item.category,
    description: item.description,
    status: 'pendente',
  }));
}

export interface PreOpPendingSummary {
  totalChecklistItems: number;
  checkedChecklistItems: number;
  notApplicableChecklistItems: number;
  pendingChecklistItems: number;
  /** Itens pendentes puramente administrativos/logísticos. */
  adminPendingCount: number;
  /** Itens pendentes de documentação, consentimento ou orientações. */
  docsPendingCount: number;
  /** Exames solicitados/aguardando/disponíveis ainda sem avaliação registrada pelo profissional. */
  examsPendingCount: number;
  /** Verificações clínicas do checklist sem registro + ausência de avaliação pré-op individual. */
  unrecordedClinicalChecksCount: number;
  hasProfessionalAssessment: boolean;
  linkedDocumentsCount: number;
  totalPendingCount: number;
  /**
   * Mensagem neutra e transparente — NUNCA declara "paciente apto" ou "liberado para cirurgia".
   */
  neutralSummaryNote: string;
}

/**
 * Resume pendências pré-operatórias diferenciando explicitamente:
 * - pendências administrativas/logísticas;
 * - documentação/consentimento;
 * - exames pendentes de avaliação;
 * - verificações clínicas não registradas.
 *
 * Regra de segurança clínica: esta função NUNCA retorna flag booleana de "apto/liberado".
 */
export function computePreOpPendingSummary(surgicalCase: SurgicalCase): PreOpPendingSummary {
  let checkedChecklistItems = 0;
  let notApplicableChecklistItems = 0;
  let pendingChecklistItems = 0;
  let adminPendingCount = 0;
  let docsPendingCount = 0;
  let clinicalChecklistPending = 0;

  for (const item of surgicalCase.preOpChecklist) {
    if (item.status === 'conferido') {
      checkedChecklistItems += 1;
    } else if (item.status === 'nao_aplicavel') {
      notApplicableChecklistItems += 1;
    } else {
      pendingChecklistItems += 1;
      if (ADMIN_CATEGORIES.has(item.category)) {
        adminPendingCount += 1;
      } else if (DOC_CATEGORIES.has(item.category)) {
        docsPendingCount += 1;
      } else if (CLINICAL_CHECK_CATEGORIES.has(item.category)) {
        clinicalChecklistPending += 1;
      }
    }
  }

  const examsPendingCount = surgicalCase.preOpExams.filter(
    (exam) =>
      exam.status === 'solicitado' ||
      exam.status === 'aguardando' ||
      exam.status === 'disponivel'
  ).length;

  const hasProfessionalAssessment = Boolean(
    surgicalCase.professionalPreOpAssessment &&
      surgicalCase.professionalPreOpAssessment.trim().length > 0
  );

  const unrecordedClinicalChecksCount =
    clinicalChecklistPending + (hasProfessionalAssessment ? 0 : 1);

  const totalPendingCount =
    adminPendingCount + docsPendingCount + examsPendingCount + unrecordedClinicalChecksCount;

  const neutralSummaryNote =
    totalPendingCount === 0
      ? 'Todos os itens administrativos, documentais e de conferência listados possuem registro preenchido. A decisão clínica sobre realização do procedimento permanece sob responsabilidade exclusiva do profissional.'
      : `Existem ${totalPendingCount} pendência(s) registradas no preparo pré-operatório. O painel organiza conferências registradas e não substitui a avaliação clínica individual.`;

  return {
    totalChecklistItems: surgicalCase.preOpChecklist.length,
    checkedChecklistItems,
    notApplicableChecklistItems,
    pendingChecklistItems,
    adminPendingCount,
    docsPendingCount,
    examsPendingCount,
    unrecordedClinicalChecksCount,
    hasProfessionalAssessment,
    linkedDocumentsCount: surgicalCase.linkedDocumentIds.length,
    totalPendingCount,
    neutralSummaryNote,
  };
}

export function validateChecklistItemUpdate(params: {
  status: PreOpChecklistItemStatus;
  notApplicableJustification?: string;
}): { valid: boolean; error?: string } {
  if (
    params.status === 'nao_aplicavel' &&
    (!params.notApplicableJustification || params.notApplicableJustification.trim().length < 3)
  ) {
    return {
      valid: false,
      error:
        'Informe uma justificativa ao marcar um item do checklist pré-operatório como "Não aplicável".',
    };
  }
  return { valid: true };
}
