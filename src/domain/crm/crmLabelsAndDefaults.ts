import type {
  CrmAcquisitionChannel,
  CrmAcquisitionChannelCategory,
  CrmCampaignPlatform,
  CrmCampaignStatus,
  CrmContactChannelType,
  CrmContactOutcome,
  CrmConversionEventType,
  CrmInvestmentCategory,
  CrmInvestmentKind,
  CrmInvestmentSource,
  CrmLeadStatus,
  CrmMessageTemplate,
  CrmMessageTemplateCategory,
  CrmModuleSettings,
  CrmNonConversionReason,
  CrmOpportunityStatus,
  CrmPipelineStage,
  CrmPromotionalPermission,
  CrmStageSemanticCategory,
  CrmTaskPriority,
  CrmTaskStatus,
  CrmTaskType,
} from '@/src/types/crm';
import type { EntityId } from '@/src/types/models';

export const CRM_CONTACT_CHANNEL_LABELS: Record<CrmContactChannelType, string> = {
  whatsapp: 'WhatsApp',
  ligacao: 'Ligação telefônica',
  instagram: 'Instagram (Direct/Comentário)',
  email: 'E-mail',
  presencial: 'Atendimento presencial',
  site: 'Formulário do site',
  outro: 'Outro canal',
};

export const CRM_CHANNEL_CATEGORY_LABELS: Record<CrmAcquisitionChannelCategory, string> = {
  midia_paga: 'Mídia paga',
  organico_digital: 'Orgânico digital',
  indicacao: 'Indicação',
  parceria_convenio: 'Parceria / Convênio',
  contato_direto: 'Contato direto',
  outro: 'Outro',
};

export const CRM_LEAD_STATUS_LABELS: Record<CrmLeadStatus, string> = {
  novo: 'Novo',
  em_contato: 'Em contato',
  qualificado: 'Qualificado',
  avaliacao_agendada: 'Avaliação agendada',
  convertido: 'Convertido',
  nao_convertido: 'Não convertido',
  arquivado: 'Arquivado',
};

export const CRM_STAGE_SEMANTIC_LABELS: Record<CrmStageSemanticCategory, string> = {
  novo_contato: 'Novo contato',
  contato_iniciado: 'Contato iniciado',
  em_atendimento: 'Em atendimento comercial',
  avaliacao_agendada: 'Avaliação agendada',
  avaliacao_realizada: 'Avaliação realizada',
  orcamento_apresentado: 'Orçamento apresentado',
  em_negociacao: 'Em negociação',
  convertido: 'Convertido',
  nao_convertido: 'Não convertido',
  arquivado: 'Arquivado',
};

export const CRM_OPPORTUNITY_STATUS_LABELS: Record<CrmOpportunityStatus, string> = {
  aberta: 'Aberta',
  convertida: 'Convertida',
  nao_convertida: 'Não convertida',
  arquivada: 'Arquivada',
};

export const CRM_NON_CONVERSION_REASON_LABELS: Record<CrmNonConversionReason, string> = {
  sem_retorno: 'Sem retorno',
  condicoes_financeiras: 'Condições financeiras',
  horario_incompativel: 'Horário incompatível',
  optou_outro_profissional: 'Optou por outro profissional',
  adiou_decisao: 'Adiou a decisão',
  sem_interesse_momento: 'Não possui interesse no momento',
  outro: 'Outro motivo',
  nao_informado: 'Não informado',
};

export const CRM_CONTACT_OUTCOME_LABELS: Record<CrmContactOutcome, string> = {
  contato_realizado: 'Contato realizado',
  sem_resposta: 'Sem resposta',
  retornar_depois: 'Solicitou retorno posterior',
  avaliacao_agendada: 'Avaliação agendada',
  orcamento_enviado: 'Orçamento apresentado/enviado',
  desinteressado: 'Sem interesse no momento',
  solicitou_interrupcao: 'Solicitou interrupção de contatos promocionais',
  outro: 'Outro resultado',
};

export const CRM_TASK_TYPE_LABELS: Record<CrmTaskType, string> = {
  primeiro_contato: 'Realizar primeiro contato',
  retornar_mensagem: 'Retornar mensagem',
  confirmar_avaliacao: 'Confirmar avaliação',
  acompanhar_orcamento: 'Acompanhar orçamento',
  esclarecer_condicoes: 'Esclarecer condições comerciais',
  verificar_interesse: 'Verificar interesse',
  atualizar_cadastro: 'Atualizar cadastro',
  falta_agendamento: 'Acompanhar falta em agendamento',
  aceite_parcial_orcamento: 'Acompanhar itens pendentes (aceite parcial)',
  acompanhamento_pos_operatorio: 'Acompanhamento pós-operatório (revisão profissional)',
  manutencao_periodica: 'Lembrete de manutenção periódica',
  outro: 'Outro',
};

export const CRM_TASK_PRIORITY_LABELS: Record<CrmTaskPriority, string> = {
  baixa: 'Baixa (administrativa)',
  media: 'Média (administrativa)',
  alta: 'Alta (administrativa)',
};

export const CRM_TASK_STATUS_LABELS: Record<CrmTaskStatus, string> = {
  pendente: 'Pendente',
  em_andamento: 'Em andamento',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
};

export const CRM_TEMPLATE_CATEGORY_LABELS: Record<CrmMessageTemplateCategory, string> = {
  primeiro_contato: 'Primeiro contato',
  confirmacao_avaliacao: 'Confirmação de avaliação',
  retorno_comercial: 'Retorno comercial',
  acompanhamento_orcamento: 'Acompanhamento de orçamento',
  lembrete_administrativo: 'Lembrete administrativo',
  agradecimento: 'Agradecimento',
  reativacao_contato: 'Reativação de contato',
  falta_agendamento: 'Falta em agendamento',
  acompanhamento_pos_operatorio: 'Acompanhamento pós-operatório (manual)',
  manutencao_periodica: 'Manutenção periódica',
};

export const CRM_CAMPAIGN_PLATFORM_LABELS: Record<CrmCampaignPlatform, string> = {
  google_ads: 'Google Ads',
  meta_ads: 'Meta Ads',
  instagram: 'Instagram',
  facebook: 'Facebook',
  site_proprio: 'Site próprio',
  outras: 'Outras',
};

export const CRM_CAMPAIGN_STATUS_LABELS: Record<CrmCampaignStatus, string> = {
  planejada: 'Planejada',
  ativa: 'Ativa',
  pausada: 'Pausada',
  encerrada: 'Encerrada',
  arquivada: 'Arquivada',
};

export const CRM_INVESTMENT_CATEGORY_LABELS: Record<CrmInvestmentCategory, string> = {
  midia: 'Investimento em mídia',
  producao_conteudo: 'Produção de conteúdo',
  agencia: 'Serviços de agência',
  outros: 'Outros custos de aquisição',
};

export const CRM_INVESTMENT_KIND_LABELS: Record<CrmInvestmentKind, string> = {
  previsto: 'Previsto',
  realizado: 'Realizado',
};

export const CRM_INVESTMENT_SOURCE_LABELS: Record<CrmInvestmentSource, string> = {
  manual_gerencial: 'Registro gerencial manual',
  financeiro_vinculado: 'Despesa vinculada do Financeiro',
};

export const CRM_PROMOTIONAL_PERMISSION_LABELS: Record<CrmPromotionalPermission, string> = {
  autorizado: 'Autorizado (declarado)',
  nao_autorizado: 'Não autorizado',
  nao_informado: 'Não informado',
};

export const CRM_CONVERSION_EVENT_DEFINITIONS: Record<
  CrmConversionEventType,
  { label: string; definition: string }
> = {
  lead_cadastrado: {
    label: 'Lead cadastrado',
    definition: 'Registro administrativo inicial de potencial paciente interessado.',
  },
  lead_contatado: {
    label: 'Lead contatado',
    definition: 'Ao menos um registro manual de contato administrativo associado ao lead.',
  },
  avaliacao_agendada: {
    label: 'Avaliação agendada',
    definition: 'Agendamento ativo (não cancelado) na Agenda vinculado ao lead/paciente.',
  },
  avaliacao_realizada: {
    label: 'Avaliação realizada',
    definition: 'Atendimento efetivamente concluído na Agenda clínica (não apenas movimentação de cartão).',
  },
  cadastro_paciente: {
    label: 'Cadastro de paciente',
    definition: 'Lead vinculado a um cadastro formal de paciente. Não equivale a contratação de tratamento.',
  },
  orcamento_apresentado: {
    label: 'Orçamento apresentado',
    definition: 'Proposta comercial emitida no módulo de Orçamentos (situação diferente de rascunho/cancelado).',
  },
  orcamento_aceito: {
    label: 'Orçamento aceito',
    definition: 'Aceitação comercial registrada no módulo de Orçamentos (não constitui consentimento clínico).',
  },
  tratamento_iniciado: {
    label: 'Tratamento iniciado',
    definition: 'Plano de tratamento em andamento ou concluído no módulo clínico.',
  },
  recebimento_registrado: {
    label: 'Recebimento registrado',
    definition: 'Entrada financeira efetivamente registrada em Contas a Receber / Recebimentos.',
  },
};

export function createDefaultAcquisitionChannels(
  organizationId: EntityId,
  nowIso: string
): CrmAcquisitionChannel[] {
  const defs: Array<{
    idSuffix: string;
    code: string;
    name: string;
    category: CrmAcquisitionChannelCategory;
    isPaidMedia: boolean;
    description: string;
  }> = [
    {
      idSuffix: 'ig-organico',
      code: 'IG-ORG',
      name: 'Instagram orgânico',
      category: 'organico_digital',
      isPaidMedia: false,
      description: 'Descoberta via publicações, perfil ou conteúdo orgânico no Instagram.',
    },
    {
      idSuffix: 'ig-ads',
      code: 'IG-ADS',
      name: 'Instagram Ads',
      category: 'midia_paga',
      isPaidMedia: true,
      description: 'Anúncios pagos veiculados no Instagram (Meta Ads).',
    },
    {
      idSuffix: 'fb-ads',
      code: 'FB-ADS',
      name: 'Facebook Ads',
      category: 'midia_paga',
      isPaidMedia: true,
      description: 'Anúncios pagos veiculados no Facebook (Meta Ads).',
    },
    {
      idSuffix: 'google-ads',
      code: 'G-ADS',
      name: 'Google Ads',
      category: 'midia_paga',
      isPaidMedia: true,
      description: 'Campanhas de pesquisa ou display pagas no Google Ads.',
    },
    {
      idSuffix: 'google-organico',
      code: 'G-ORG',
      name: 'Pesquisa orgânica do Google',
      category: 'organico_digital',
      isPaidMedia: false,
      description: 'Busca natural no Google sem anúncio patrocinado.',
    },
    {
      idSuffix: 'google-maps',
      code: 'G-MAPS',
      name: 'Google Maps',
      category: 'organico_digital',
      isPaidMedia: false,
      description: 'Perfil local / busca no Google Maps.',
    },
    {
      idSuffix: 'whatsapp-direto',
      code: 'WPP-DIR',
      name: 'WhatsApp (origem direta)',
      category: 'contato_direto',
      isPaidMedia: false,
      description: 'Usar somente quando o WhatsApp for a origem real, e não apenas o meio de contato de outra campanha.',
    },
    {
      idSuffix: 'site-proprio',
      code: 'SITE',
      name: 'Site próprio',
      category: 'organico_digital',
      isPaidMedia: false,
      description: 'Acesso direto ao site institucional ou página do profissional.',
    },
    {
      idSuffix: 'indicacao-paciente',
      code: 'IND-PAC',
      name: 'Indicação de paciente',
      category: 'indicacao',
      isPaidMedia: false,
      description: 'Recomendação feita por paciente já atendido.',
    },
    {
      idSuffix: 'indicacao-profissional',
      code: 'IND-PROF',
      name: 'Indicação profissional',
      category: 'indicacao',
      isPaidMedia: false,
      description: 'Encaminhamento feito por outro cirurgião-dentista, médico ou colega.',
    },
    {
      idSuffix: 'clinica-parceira',
      code: 'CLIN-PARC',
      name: 'Clínica parceira',
      category: 'parceria_convenio',
      isPaidMedia: false,
      description: 'Paciente encaminhado por clínica ou consultório parceiro.',
    },
    {
      idSuffix: 'convenio',
      code: 'CONV',
      name: 'Convênio',
      category: 'parceria_convenio',
      isPaidMedia: false,
      description: 'Descoberta via rede credenciada ou operadora.',
    },
    {
      idSuffix: 'outros',
      code: 'OUTROS',
      name: 'Outros',
      category: 'outro',
      isPaidMedia: false,
      description: 'Outros canais de aquisição administrativos.',
    },
  ];

  return defs.map((d) => ({
    id: `crm-ch-${d.idSuffix}`,
    organizationId,
    code: d.code,
    name: d.name,
    category: d.category,
    isPaidMedia: d.isPaidMedia,
    isSystemDefault: true,
    active: true,
    description: d.description,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
}

export function createDefaultPipelineStages(
  organizationId: EntityId,
  nowIso: string
): CrmPipelineStage[] {
  const defs: Array<{
    idSuffix: string;
    name: string;
    semanticCategory: CrmStageSemanticCategory;
    order: number;
    colorHex: string;
    description: string;
  }> = [
    {
      idSuffix: 'novo-contato',
      name: 'Novo contato',
      semanticCategory: 'novo_contato',
      order: 1,
      colorHex: '#64748B',
      description: 'Interesse recém-registrado aguardando primeira abordagem administrativa.',
    },
    {
      idSuffix: 'contato-iniciado',
      name: 'Contato iniciado',
      semanticCategory: 'contato_iniciado',
      order: 2,
      colorHex: '#0284C7',
      description: 'Primeira tentativa ou contato inicial registrado.',
    },
    {
      idSuffix: 'em-atendimento',
      name: 'Em atendimento comercial',
      semanticCategory: 'em_atendimento',
      order: 3,
      colorHex: '#24677D',
      description: 'Esclarecimento administrativo de horários, local e disponibilidade.',
    },
    {
      idSuffix: 'avaliacao-agendada',
      name: 'Avaliação agendada',
      semanticCategory: 'avaliacao_agendada',
      order: 4,
      colorHex: '#0D9488',
      description: 'Avaliação vinculada à Agenda.',
    },
    {
      idSuffix: 'avaliacao-realizada',
      name: 'Avaliação realizada',
      semanticCategory: 'avaliacao_realizada',
      order: 5,
      colorHex: '#2563EB',
      description: 'Reflete avaliação concluída na Agenda (não altera a Agenda automaticamente).',
    },
    {
      idSuffix: 'orcamento-apresentado',
      name: 'Orçamento apresentado',
      semanticCategory: 'orcamento_apresentado',
      order: 6,
      colorHex: '#D97706',
      description: 'Proposta emitida no módulo de Orçamentos.',
    },
    {
      idSuffix: 'em-negociacao',
      name: 'Em negociação',
      semanticCategory: 'em_negociacao',
      order: 7,
      colorHex: '#EA580C',
      description: 'Dúvidas administrativas ou alinhamento de condições comerciais.',
    },
    {
      idSuffix: 'convertido',
      name: 'Convertido',
      semanticCategory: 'convertido',
      order: 8,
      colorHex: '#059669',
      description: 'Proposta aceita ou contratação comercial registrada.',
    },
    {
      idSuffix: 'nao-convertido',
      name: 'Não convertido',
      semanticCategory: 'nao_convertido',
      order: 9,
      colorHex: '#DC2626',
      description: 'Oportunidade encerrada sem contratação, com motivo administrativo registrado.',
    },
    {
      idSuffix: 'arquivado',
      name: 'Arquivado',
      semanticCategory: 'arquivado',
      order: 10,
      colorHex: '#94A3B8',
      description: 'Registro arquivado para preservação histórica.',
    },
  ];

  return defs.map((d) => ({
    id: `crm-stage-${d.idSuffix}`,
    organizationId,
    name: d.name,
    semanticCategory: d.semanticCategory,
    order: d.order,
    colorHex: d.colorHex,
    description: d.description,
    active: true,
    isSystemDefault: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
}

export function createDefaultMessageTemplates(
  organizationId: EntityId,
  nowIso: string
): CrmMessageTemplate[] {
  const defs: Array<{
    idSuffix: string;
    name: string;
    category: CrmMessageTemplateCategory;
    body: string;
    notes: string;
  }> = [
    {
      idSuffix: 'primeiro-contato',
      name: 'Recepção de primeiro contato',
      category: 'primeiro_contato',
      body: 'Olá, {{nome}}. Agradecemos o contato com {{clinica}}. Podemos informar os horários disponíveis para agendamento de avaliação com {{profissional}}. Qual período costuma ser mais conveniente para você?',
      notes: 'Modelo administrativo demonstrativo. Copie e revise antes de enviar manualmente.',
    },
    {
      idSuffix: 'confirmacao-avaliacao',
      name: 'Confirmação de avaliação',
      category: 'confirmacao_avaliacao',
      body: 'Olá, {{nome}}. Confirmamos sua avaliação agendada com {{profissional}} em {{clinica}} no dia {{data_avaliacao}} às {{hora_avaliacao}}. Caso precise ajustar o horário, avise nossa equipe administrativa.',
      notes: 'Comunicação administrativa de agenda — sem dados clínicos sensíveis.',
    },
    {
      idSuffix: 'acompanhamento-orcamento',
      name: 'Acompanhamento de proposta comercial',
      category: 'acompanhamento_orcamento',
      body: 'Olá, {{nome}}. Passamos para saber se restou alguma dúvida administrativa sobre as condições ou horários da proposta apresentada por {{profissional}} em {{clinica}}. Permanecemos à disposição.',
      notes: 'Uso exclusivo para retorno administrativo; sem promessa de resultado terapêutico.',
    },
    {
      idSuffix: 'retorno-comercial',
      name: 'Retorno de mensagem pendente',
      category: 'retorno_comercial',
      body: 'Olá, {{nome}}. Retornamos seu contato com {{clinica}} para auxiliar no agendamento junto a {{profissional}}. Se preferir outro horário de atendimento, ficamos à disposição.',
      notes: 'Revisão manual obrigatória antes do envio.',
    },
    {
      idSuffix: 'lembrete-adm',
      name: 'Lembrete administrativo de agendamento',
      category: 'lembrete_administrativo',
      body: 'Olá, {{nome}}. Lembrete administrativo do seu atendimento em {{clinica}} com {{profissional}} no dia {{data_avaliacao}} às {{hora_avaliacao}}.',
      notes: 'Comunicação assistencial/administrativa simples.',
    },
    {
      idSuffix: 'agradecimento',
      name: 'Agradecimento pós-contato',
      category: 'agradecimento',
      body: 'Olá, {{nome}}. Agradecemos sua visita a {{clinica}}. Nossa equipe administrativa segue à disposição para eventuais dúvidas de agenda ou cadastro.',
      notes: 'Texto neutro e administrativo.',
    },
    {
      idSuffix: 'reativacao',
      name: 'Contato administrativo de relacionamento',
      category: 'reativacao_contato',
      body: 'Olá, {{nome}}. A equipe administrativa de {{clinica}} informa que estamos com horários atualizados para atendimentos com {{profissional}}. Caso deseje agendar ou atualizar seu cadastro, basta nos responder. Se preferir não receber contatos deste tipo, avise-nos para registrarmos sua preferência.',
      notes: 'Respeite sempre a restrição de contatos promocionais antes de copiar/utilizar.',
    },
    {
      idSuffix: 'falta-agendamento',
      name: 'Retorno administrativo após falta em agendamento',
      category: 'falta_agendamento',
      body: 'Olá, {{nome}}. Notamos que não foi possível comparecer ao horário previsto em {{clinica}} com {{profissional}}. Caso deseje reagendar seu atendimento, nossa equipe administrativa está à disposição.',
      notes: 'Comunicação manual e administrativa de reagendamento — sem envio automático.',
    },
    {
      idSuffix: 'pos-operatorio-manual',
      name: 'Contato manual de acompanhamento pós-operatório',
      category: 'acompanhamento_pos_operatorio',
      body: 'Olá, {{nome}}. Entramos em contato pela equipe de {{clinica}} referente ao acompanhamento previsto no protocolo de {{profissional}}. Caso queira relatar como está se sentindo ou confirmar seu retorno, responda para registro e avaliação pelo profissional responsável.',
      notes: 'Uso estritamente manual sob protocolo aprovado pelo profissional. Não realiza triagem nem orientação clínica automatizada.',
    },
    {
      idSuffix: 'manutencao-periodica',
      name: 'Lembrete manual de manutenção periódica',
      category: 'manutencao_periodica',
      body: 'Olá, {{nome}}. A equipe administrativa de {{clinica}} lembra que você pode agendar seu retorno periódico de acompanhamento com {{profissional}} no período mais conveniente. Caso não deseje receber este tipo de lembrete, avise-nos.',
      notes: 'Respeite sempre as preferências de comunicação e opt-out do paciente antes do uso manual.',
    },
  ];

  return defs.map((d) => ({
    id: `crm-tpl-${d.idSuffix}`,
    organizationId,
    name: d.name,
    category: d.category,
    body: d.body,
    active: true,
    isSystemDefault: true,
    notes: d.notes,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
}

export function createDefaultCrmSettings(
  organizationId: EntityId,
  nowIso: string
): CrmModuleSettings {
  return {
    organizationId,
    defaultAttributionModel: 'primeira_origem',
    conversionMethodology: 'orcamento_aceito_ou_contratacao',
    budgetExpiringSoonDays: 7,
    budgetNoRecentContactDays: 7,
    patientInactivityDefaultDays: 180,
    missedAppointmentFollowUpDays: 1,
    pendingBudgetFollowUpDays: 3,
    partialAcceptanceFollowUpDays: 7,
    periodicMaintenanceDefaultDays: 180,
    updatedAt: nowIso,
  };
}

export interface MessageTemplateVariables {
  nome?: string;
  profissional?: string;
  clinica?: string;
  data_avaliacao?: string;
  hora_avaliacao?: string;
}

export function renderCrmMessageTemplate(
  body: string,
  vars: MessageTemplateVariables
): string {
  return body
    .replace(/\{\{\s*nome\s*\}\}/gi, vars.nome?.trim() || '[Nome]')
    .replace(/\{\{\s*profissional\s*\}\}/gi, vars.profissional?.trim() || '[Profissional]')
    .replace(/\{\{\s*clinica\s*\}\}/gi, vars.clinica?.trim() || '[Clínica]')
    .replace(/\{\{\s*data_avaliacao\s*\}\}/gi, vars.data_avaliacao?.trim() || '[Data]')
    .replace(/\{\{\s*hora_avaliacao\s*\}\}/gi, vars.hora_avaliacao?.trim() || '[Horário]');
}
