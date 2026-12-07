import type { PermissionCode } from '@/shared/authContracts';
import {
  Appointment,
  ClinicalFormRecord,
  ClinicalNote,
  ClinicalNoteFormat,
  ClinicalNoteSoapSections,
  EntityId,
  MedicalHistory,
} from '@/src/types/models';

export interface EncounterActionPermissions {
  canViewClinicalRecords: boolean;
  canCreateClinicalRecords: boolean;
}

export interface AppointmentEncounterActions {
  canStartEncounter: boolean;
  canContinueEncounter: boolean;
  canCompleteEncounter: boolean;
  canOpenClinicalRecord: boolean;
  blockedReason?: string;
}

export function resolveEncounterPermissions(
  effectivePermissions?: readonly PermissionCode[]
): EncounterActionPermissions {
  if (!effectivePermissions) {
    return {
      canViewClinicalRecords: false,
      canCreateClinicalRecords: false,
    };
  }
  const set = new Set<PermissionCode>(effectivePermissions);
  return {
    canViewClinicalRecords: set.has('clinical_records.view'),
    canCreateClinicalRecords:
      set.has('clinical_records.view') && set.has('clinical_records.create'),
  };
}

/**
 * Avalia quais ações do fluxo Agenda -> Prontuário estão disponíveis para um agendamento.
 * - "Abrir prontuário" é consulta somente leitura do contexto e NUNCA altera o status do agendamento.
 * - "Iniciar atendimento" só é permitido para status agendado/confirmado com permissão assistencial.
 * - "Continuar atendimento" e "Concluir atendimento" aplicam-se somente a status em_atendimento.
 * - Agendamentos cancelados são bloqueados para início, continuidade, conclusão e vínculo.
 */
export function evaluateAppointmentEncounterActions(
  appointment: Appointment,
  permissions: EncounterActionPermissions
): AppointmentEncounterActions {
  if (!permissions.canViewClinicalRecords) {
    return {
      canStartEncounter: false,
      canContinueEncounter: false,
      canCompleteEncounter: false,
      canOpenClinicalRecord: false,
      blockedReason:
        'Perfil atual sem permissão assistencial (clinical_records.view) para acessar prontuários.',
    };
  }

  if (appointment.status === 'cancelado') {
    return {
      canStartEncounter: false,
      canContinueEncounter: false,
      canCompleteEncounter: false,
      canOpenClinicalRecord: false,
      blockedReason: 'Agendamento cancelado não pode iniciar atendimento nem ser vinculado ao prontuário.',
    };
  }

  if (appointment.status === 'nao_compareceu') {
    return {
      canStartEncounter: false,
      canContinueEncounter: false,
      canCompleteEncounter: false,
      canOpenClinicalRecord: true,
      blockedReason: 'Paciente marcado como não compareceu. Apenas consulta ao prontuário disponível.',
    };
  }

  if (appointment.status === 'concluido') {
    return {
      canStartEncounter: false,
      canContinueEncounter: false,
      canCompleteEncounter: false,
      canOpenClinicalRecord: true,
    };
  }

  if (appointment.status === 'em_atendimento') {
    return {
      canStartEncounter: false,
      canContinueEncounter: permissions.canCreateClinicalRecords,
      canCompleteEncounter: permissions.canCreateClinicalRecords,
      canOpenClinicalRecord: true,
    };
  }

  // agendado | confirmado
  return {
    canStartEncounter: permissions.canCreateClinicalRecords,
    canContinueEncounter: false,
    canCompleteEncounter: false,
    canOpenClinicalRecord: true,
  };
}

export function validateStartEncounterTransition(appointment: Appointment): {
  allowed: boolean;
  alreadyInProgress?: boolean;
  error?: string;
} {
  if (appointment.status === 'em_atendimento') {
    return { allowed: true, alreadyInProgress: true };
  }
  if (appointment.status === 'agendado' || appointment.status === 'confirmado') {
    return { allowed: true, alreadyInProgress: false };
  }
  if (appointment.status === 'cancelado') {
    return {
      allowed: false,
      error: 'Não é possível iniciar atendimento para um agendamento cancelado.',
    };
  }
  if (appointment.status === 'nao_compareceu') {
    return {
      allowed: false,
      error: 'Não é possível iniciar atendimento marcado como "Não compareceu".',
    };
  }
  if (appointment.status === 'concluido') {
    return {
      allowed: false,
      error: 'Este atendimento já foi concluído. Abra o prontuário apenas para consulta ou registre nova evolução/retificação.',
    };
  }
  return {
    allowed: false,
    error: 'Situação do agendamento incompatível com o início de atendimento.',
  };
}

export function validateCompleteEncounterTransition(appointment: Appointment): {
  allowed: boolean;
  error?: string;
} {
  if (appointment.status === 'em_atendimento') {
    return { allowed: true };
  }
  if (appointment.status === 'concluido') {
    return {
      allowed: false,
      error: 'Este atendimento já foi concluído anteriormente. Conclusões duplicadas são bloqueadas.',
    };
  }
  if (appointment.status === 'cancelado') {
    return {
      allowed: false,
      error: 'Não é possível concluir um agendamento cancelado.',
    };
  }
  if (appointment.status === 'nao_compareceu') {
    return {
      allowed: false,
      error: 'Não é possível concluir um atendimento marcado como "Não compareceu".',
    };
  }
  return {
    allowed: false,
    error:
      'O atendimento precisa estar com situação "Em atendimento" antes de ser concluído.',
  };
}

export interface EncounterDocumentationSummary {
  linkedNotesCount: number;
  finalizedLinkedNotesCount: number;
  draftLinkedNotesCount: number;
  hasAnamnesisRecord: boolean;
  warnings: string[];
}

export function evaluateEncounterDocumentationCompleteness(params: {
  appointment: Appointment;
  notes: readonly ClinicalNote[];
  formRecords: readonly ClinicalFormRecord[];
  medicalHistory?: MedicalHistory;
}): EncounterDocumentationSummary {
  const linkedNotes = params.notes.filter(
    (n) =>
      n.patientId === params.appointment.patientId &&
      n.appointmentId === params.appointment.id &&
      n.organizationId === params.appointment.organizationId &&
      n.clinicId === params.appointment.clinicId
  );

  const finalizedLinkedNotesCount = linkedNotes.filter((n) => n.status === 'finalized').length;
  const draftLinkedNotesCount = linkedNotes.filter((n) => n.status === 'draft').length;
  const hasAnamnesisRecord =
    Boolean(params.medicalHistory) ||
    params.formRecords.some(
      (rec) =>
        rec.patientId === params.appointment.patientId &&
        rec.organizationId === params.appointment.organizationId &&
        rec.clinicId === params.appointment.clinicId
    );

  const warnings: string[] = [];

  if (linkedNotes.length === 0) {
    warnings.push(
      'Nenhuma evolução clínica vinculada a este atendimento foi registrada até o momento.'
    );
  }
  if (draftLinkedNotesCount > 0) {
    warnings.push(
      `Existe(m) ${draftLinkedNotesCount} rascunho(s) de evolução clínica vinculado(s) ainda não finalizado(s). Concluir o atendimento mantém os rascunhos como rascunho.`
    );
  }
  if (!hasAnamnesisRecord) {
    warnings.push(
      'Este paciente ainda não possui anamnese registrada no prontuário demonstrativo.'
    );
  }

  return {
    linkedNotesCount: linkedNotes.length,
    finalizedLinkedNotesCount,
    draftLinkedNotesCount,
    hasAnamnesisRecord,
    warnings,
  };
}

/**
 * Localiza rascunho de evolução clínica ainda aberto para um mesmo atendimento e paciente,
 * evitando a criação de rascunhos duplicados em cliques repetidos.
 * Nunca seleciona registros finalizados nem retificações vinculadas.
 */
export function findExistingEncounterDraftNote(
  notes: readonly ClinicalNote[],
  criteria: {
    organizationId: EntityId;
    clinicId: EntityId;
    patientId: EntityId;
    appointmentId: EntityId;
  }
): ClinicalNote | undefined {
  return notes
    .filter(
      (n) =>
        n.organizationId === criteria.organizationId &&
        n.clinicId === criteria.clinicId &&
        n.patientId === criteria.patientId &&
        n.appointmentId === criteria.appointmentId &&
        n.status === 'draft' &&
        !n.isRectification &&
        !n.parentNoteId
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

export interface NeutralClinicalNoteTemplate {
  key: string;
  label: string;
  specialtyLabel: string;
  recommendedFormat: ClinicalNoteFormat;
  defaultReason: string;
  freeText: {
    evolutionDescription: string;
    conduct: string;
    guidance: string;
  };
  soap: ClinicalNoteSoapSections;
}

/**
 * Modelos neutros e editáveis de evolução clínica (HT-DEV-CZ-I004).
 * Contêm exclusivamente tópicos estruturais neutros — ZERO achados clínicos inventados,
 * diagnósticos automáticos ou presunções de normalidade.
 */
export const NEUTRAL_CLINICAL_NOTE_TEMPLATES: readonly NeutralClinicalNoteTemplate[] = [
  {
    key: 'consulta_rotina',
    label: 'Consulta de rotina',
    specialtyLabel: 'Clínica geral / Odontologia',
    recommendedFormat: 'livre',
    defaultReason: 'Consulta clínica de rotina',
    freeText: {
      evolutionDescription:
        'Queixa / relato do paciente:\n\nAchados do exame clínico:\n\nObservações relevantes:',
      conduct: 'Procedimentos ou condutas realizadas:',
      guidance: 'Orientações fornecidas e previsão de retorno:',
    },
    soap: {
      subjective: 'Relato / queixa principal informada:',
      objective: 'Achados objetivos observados em exame:',
      assessment: 'Síntese descritiva registrada pelo profissional:',
      plan: 'Conduta, orientações e próximos passos:',
    },
  },
  {
    key: 'retorno_clinico',
    label: 'Retorno clínico',
    specialtyLabel: 'Acompanhamento',
    recommendedFormat: 'soap',
    defaultReason: 'Retorno clínico para reavaliação',
    freeText: {
      evolutionDescription:
        'Evolução relatada desde o último atendimento:\n\nAchados na reavaliação clínica:\n\nAdesão às orientações anteriores:',
      conduct: 'Ajustes de conduta ou continuidade do acompanhamento:',
      guidance: 'Orientações e plano de seguimento:',
    },
    soap: {
      subjective: 'Evolução relatada desde a consulta anterior:',
      objective: 'Achados de reavaliação no exame físico/clínico:',
      assessment: 'Impressão evolutiva descritiva:',
      plan: 'Continuidade do acompanhamento e orientações:',
    },
  },
  {
    key: 'cirurgia',
    label: 'Atendimento cirúrgico / pós-operatório',
    specialtyLabel: 'Cirurgia Bucomaxilofacial',
    recommendedFormat: 'livre',
    defaultReason: 'Avaliação / acompanhamento cirúrgico',
    freeText: {
      evolutionDescription:
        'Região / procedimento abordado:\n\nCondições locais observadas (cicatrização, edema, sutura, quando aplicável):\n\nIntercorrências relatadas ou observadas:',
      conduct: 'Conduta clínica / curativo / remoção de sutura (conforme realizado):',
      guidance: 'Cuidados pós-operatórios e sinais de alerta orientados:',
    },
    soap: {
      subjective: 'Sintomas relatados (dor, edema, abertura bucal, medicação em uso):',
      objective: 'Aspecto da ferida operatória e achados locais:',
      assessment: 'Descrição da evolução pós-operatória:',
      plan: 'Conduta local, orientações e programação de retorno:',
    },
  },
  {
    key: 'implantodontia',
    label: 'Implantodontia',
    specialtyLabel: 'Implantodontia',
    recommendedFormat: 'livre',
    defaultReason: 'Atendimento de implantodontia',
    freeText: {
      evolutionDescription:
        'Região / elemento(s) em acompanhamento:\n\nAvaliação tecidual e protética observada:\n\nExames complementares revisados (quando aplicável):',
      conduct: 'Etapa executada no atendimento:',
      guidance: 'Orientações de higiene, cuidados e próxima etapa:',
    },
    soap: {
      subjective: 'Relato do paciente quanto à região reabilitada / em osseointegração:',
      objective: 'Achados peri-implantares, estabilidade e avaliação oclusal:',
      assessment: 'Síntese descritiva da etapa de implantodontia:',
      plan: 'Conduta da sessão e planejamento da próxima visita:',
    },
  },
  {
    key: 'dtm',
    label: 'DTM / Dor Orofacial',
    specialtyLabel: 'DTM e Dor Orofacial',
    recommendedFormat: 'soap',
    defaultReason: 'Avaliação / acompanhamento de DTM e Dor Orofacial',
    freeText: {
      evolutionDescription:
        'Características da dor/desconforto relatado (localização, frequência, fatores desencadeantes):\n\nExame articular (ATM) e muscular:\n\nAmplitude de movimentos mandibulares e uso de dispositivos (quando aplicável):',
      conduct: 'Conduta terapêutica ou ajuste realizado na sessão:',
      guidance: 'Orientações comportamentais, autocuidados e acompanhamento:',
    },
    soap: {
      subjective: 'Relato de dor orofacial, cefaleia, estalidos ou limitações funcionais:',
      objective: 'Palpação muscular/articular e amplitude mandibular observada:',
      assessment: 'Síntese descritiva do quadro de DTM / dor orofacial:',
      plan: 'Conduta conservadora, ajustes e orientações de seguimento:',
    },
  },
];

export function buildEncounterWorkspaceUrl(params: {
  patientId: EntityId;
  appointmentId: EntityId;
  area?: 'resumo' | 'anamnese' | 'evolucoes';
  from?: 'agenda' | 'perfil';
}): string {
  const search = new URLSearchParams();
  search.set('tab', 'prontuario');
  search.set('appointmentId', params.appointmentId);
  search.set('area', params.area ?? 'evolucoes');
  if (params.from) {
    search.set('from', params.from);
  }
  return `/pacientes/${params.patientId}?${search.toString()}`;
}

export function buildConsultationRecordUrl(params: {
  patientId: EntityId;
  from?: 'agenda' | 'perfil';
}): string {
  const search = new URLSearchParams();
  search.set('tab', 'prontuario');
  if (params.from) {
    search.set('from', params.from);
  }
  return `/pacientes/${params.patientId}?${search.toString()}`;
}
