import type { BasisPoints, MoneyCents } from './financial';
import type { ContactPreference, EntityId, Timestamps } from './models';

/**
 * Canais utilizados para efetuar o contato (diferenciados da origem de aquisição).
 * Ex.: Lead adquirido via Google Ads (origem) que iniciou conversa pelo WhatsApp (canal de contato).
 */
export type CrmContactChannelType =
  | 'whatsapp'
  | 'ligacao'
  | 'instagram'
  | 'email'
  | 'presencial'
  | 'site'
  | 'outro';

export type CrmAcquisitionChannelCategory =
  | 'midia_paga'
  | 'organico_digital'
  | 'indicacao'
  | 'parceria_convenio'
  | 'contato_direto'
  | 'outro';

export interface CrmAcquisitionChannel extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  code: string;
  name: string;
  category: CrmAcquisitionChannelCategory;
  isPaidMedia: boolean;
  isSystemDefault: boolean;
  active: boolean;
  description?: string;
}

export type CrmLeadStatus =
  | 'novo'
  | 'em_contato'
  | 'qualificado'
  | 'avaliacao_agendada'
  | 'convertido'
  | 'nao_convertido'
  | 'arquivado';

export interface CrmAttributionSnapshot {
  /** Origem inicial de aquisição (metodologia padrão: primeira origem). undefined => Não atribuída. */
  firstOriginChannelId?: EntityId;
  firstOriginChannelNameSnapshot?: string;
  /** Origem mais recente conhecida (consulta separada, não sobrescreve a primeira). */
  latestOriginChannelId?: EntityId;
  latestOriginChannelNameSnapshot?: string;
  campaignId?: EntityId;
  campaignNameSnapshot?: string;
  medium?: string;
  adIdentifier?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  declaredOriginByPatient?: string;
  /** Indicação profissional registrada sem sobrescrever a primeira origem. */
  referringProfessionalId?: EntityId;
  referringProfessionalName?: string;
  referralNotes?: string;
  notes?: string;
}

export interface CrmAttributionHistoryEntry {
  id: EntityId;
  changedAt: string;
  changedByName: string;
  changedByProfessionalId?: EntityId;
  reason: string;
  previous: CrmAttributionSnapshot;
  next: CrmAttributionSnapshot;
}

export interface CrmLead extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  internalCode: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  email?: string;
  /** Canal de origem de aquisição (primeira origem conhecida; undefined => Não atribuída). */
  acquisitionChannelId?: EntityId;
  /** Canal utilizado para realizar o primeiro contato (ex.: WhatsApp, Ligação, Instagram). */
  initialContactChannel: CrmContactChannelType;
  campaignId?: EntityId;
  firstContactDate: string; // YYYY-MM-DD
  interestProfessionalId?: EntityId;
  interestSpecialty?: string;
  interestService?: string;
  careStructureProfileId?: EntityId;
  commercialOwnerName: string;
  commercialOwnerProfessionalId?: EntityId;
  contactPreference: ContactPreference;
  status: CrmLeadStatus;
  linkedPatientId?: EntityId;
  linkedPatientAt?: string;
  /** Indica se o paciente vinculado já era paciente prévio (recorrente) antes deste lead. */
  isExistingPatientLead?: boolean;
  attribution: CrmAttributionSnapshot;
  attributionHistory: CrmAttributionHistoryEntry[];
  /** Preferência administrativa demonstrativa para contatos promocionais. */
  promotionalContactPermission: 'autorizado' | 'nao_autorizado' | 'nao_informado';
  optedOutPromotional: boolean;
  optOutRecordedAt?: string;
  administrativeNotes?: string;
}

/**
 * Categorias semânticas estáveis do funil comercial.
 * Independentemente do nome personalizado da etapa, os indicadores utilizam esta categoria.
 */
export type CrmStageSemanticCategory =
  | 'novo_contato'
  | 'contato_iniciado'
  | 'em_atendimento'
  | 'avaliacao_agendada'
  | 'avaliacao_realizada'
  | 'orcamento_apresentado'
  | 'em_negociacao'
  | 'convertido'
  | 'nao_convertido'
  | 'arquivado';

export interface CrmPipelineStage extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  name: string;
  semanticCategory: CrmStageSemanticCategory;
  order: number;
  colorHex: string;
  description?: string;
  active: boolean;
  isSystemDefault: boolean;
}

export type CrmOpportunityStatus = 'aberta' | 'convertida' | 'nao_convertida' | 'arquivada';

export type CrmNonConversionReason =
  | 'sem_retorno'
  | 'condicoes_financeiras'
  | 'horario_incompativel'
  | 'optou_outro_profissional'
  | 'adiou_decisao'
  | 'sem_interesse_momento'
  | 'outro'
  | 'nao_informado';

export interface CrmStageMovementEntry {
  id: EntityId;
  movedAt: string;
  fromStageId?: EntityId;
  fromStageNameSnapshot?: string;
  toStageId: EntityId;
  toStageNameSnapshot: string;
  toSemanticCategory: CrmStageSemanticCategory;
  movedByName: string;
  movedByProfessionalId?: EntityId;
  method: 'drag_and_drop' | 'selector' | 'workflow';
  note?: string;
}

export interface CrmOpportunityReopenEntry {
  id: EntityId;
  reopenedAt: string;
  reopenedByName: string;
  previousStatus: CrmOpportunityStatus;
  previousReason?: CrmNonConversionReason;
  justification: string;
}

export interface CrmOpportunity extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  code: string;
  leadId?: EntityId;
  patientId?: EntityId;
  /** Título / procedimento ou serviço de interesse comercial (sem diagnóstico clínico). */
  serviceInterest: string;
  procedureId?: EntityId;
  specialty?: string;
  professionalId?: EntityId;
  careStructureProfileId?: EntityId;
  commercialOwnerName: string;
  commercialOwnerProfessionalId?: EntityId;
  stageId: EntityId;
  /** Valor estimado comercial opcional — NÃO é receita reconhecida nem conta a receber. */
  estimatedValueCents?: MoneyCents;
  linkedBudgetId?: EntityId;
  linkedAppointmentId?: EntityId;
  linkedTreatmentPlanId?: EntityId;
  acquisitionChannelId?: EntityId;
  campaignId?: EntityId;
  lastMovedAt: string;
  lastContactAt?: string;
  nextAction?: string;
  nextActionDate?: string; // YYYY-MM-DD
  status: CrmOpportunityStatus;
  /** Conversão comercial registrada (orçamento aceito ou contratação explicitamente registrada). */
  convertedAt?: string; // YYYY-MM-DD
  convertedValueCents?: MoneyCents;
  /** Indica se a conversão decorre de aceite parcial do orçamento vinculado. */
  partialAcceptance?: boolean;
  /** Saldo não aceito do orçamento vinculado, quando houver aceite parcial (para follow-up comercial). */
  remainingUnacceptedValueCents?: MoneyCents;
  conversionSource?: 'orcamento_aceito' | 'contratacao_registrada';
  /** Indica se a conversão refere-se a paciente recorrente (não entra no denominador de novos pacientes do CAC). */
  isRecurringPatientConversion?: boolean;
  nonConversionReason?: CrmNonConversionReason;
  nonConversionNotes?: string;
  stageHistory: CrmStageMovementEntry[];
  reopenHistory: CrmOpportunityReopenEntry[];
  administrativeNotes?: string;
}

export type CrmContactOutcome =
  | 'contato_realizado'
  | 'sem_resposta'
  | 'retornar_depois'
  | 'avaliacao_agendada'
  | 'orcamento_enviado'
  | 'desinteressado'
  | 'solicitou_interrupcao'
  | 'outro';

export interface CrmContactLog extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  leadId?: EntityId;
  patientId?: EntityId;
  opportunityId?: EntityId;
  contactType: CrmContactChannelType;
  contactedAt: string; // YYYY-MM-DDTHH:mm
  responsibleName: string;
  responsibleProfessionalId?: EntityId;
  outcome: CrmContactOutcome;
  administrativeSummary: string;
  nextAction?: string;
}

export type CrmTaskType =
  | 'primeiro_contato'
  | 'retornar_mensagem'
  | 'confirmar_avaliacao'
  | 'acompanhar_orcamento'
  | 'esclarecer_condicoes'
  | 'verificar_interesse'
  | 'atualizar_cadastro'
  | 'falta_agendamento'
  | 'aceite_parcial_orcamento'
  | 'acompanhamento_pos_operatorio'
  | 'manutencao_periodica'
  | 'outro';

export type CrmTaskPriority = 'baixa' | 'media' | 'alta';

export type CrmTaskStatus = 'pendente' | 'em_andamento' | 'concluida' | 'cancelada';

export type CrmFollowUpSourceEventType =
  | 'manual'
  | 'missed_appointment'
  | 'pending_quotation'
  | 'partial_acceptance'
  | 'postoperative'
  | 'periodic_maintenance';

export type CrmProfessionalReviewStatus = 'not_required' | 'pending_review' | 'reviewed';

export interface CrmTask extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  leadId?: EntityId;
  patientId?: EntityId;
  opportunityId?: EntityId;
  budgetId?: EntityId;
  appointmentId?: EntityId;
  surgicalCaseId?: EntityId;
  postOpFollowUpPlanId?: EntityId;
  /** Chave canônica do evento de origem para impedir geração duplicada de tarefas de follow-up. */
  sourceEventKey?: string;
  sourceEventType?: CrmFollowUpSourceEventType;
  /** Indica acompanhamento com contexto assistencial/pós-operatório (separado de tarefas puramente administrativas). */
  isClinicalFollowUp?: boolean;
  type: CrmTaskType;
  responsibleName: string;
  responsibleProfessionalId?: EntityId;
  dueDate: string; // YYYY-MM-DD
  /** Prioridade estritamente administrativa — nunca classificação clínica de urgência. */
  priority: CrmTaskPriority;
  description: string;
  status: CrmTaskStatus;
  completedAt?: string;
  canceledAt?: string;
  contactAttemptsCount?: number;
  lastAttemptAt?: string;
  /** Relato informado pelo paciente durante contato (nunca constitui diagnóstico ou triagem automatizada). */
  patientReportedSummary?: string;
  professionalReviewStatus?: CrmProfessionalReviewStatus;
  reviewedByProfessionalId?: EntityId;
  reviewedByName?: string;
  reviewedAt?: string;
  professionalReviewNotes?: string;
  notes?: string;
}

export type CrmMessageTemplateCategory =
  | 'primeiro_contato'
  | 'confirmacao_avaliacao'
  | 'retorno_comercial'
  | 'acompanhamento_orcamento'
  | 'lembrete_administrativo'
  | 'agradecimento'
  | 'reativacao_contato'
  | 'falta_agendamento'
  | 'acompanhamento_pos_operatorio'
  | 'manutencao_periodica';

export interface CrmMessageTemplate extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  name: string;
  category: CrmMessageTemplateCategory;
  body: string;
  active: boolean;
  isSystemDefault: boolean;
  notes?: string;
}

export type CrmCampaignPlatform =
  | 'google_ads'
  | 'meta_ads'
  | 'instagram'
  | 'facebook'
  | 'site_proprio'
  | 'outras';

export type CrmCampaignStatus = 'planejada' | 'ativa' | 'pausada' | 'encerrada' | 'arquivada';

export interface CrmCampaignManualMetrics {
  impressions?: number;
  reach?: number;
  clicks?: number;
  manualReportedSpendCents?: MoneyCents;
  manualReportedContacts?: number;
  otherNotes?: string;
  updatedAt?: string;
}

export interface CrmCampaign extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  code: string;
  name: string;
  channelId: EntityId;
  platform: CrmCampaignPlatform;
  externalId?: string;
  administrativeObjective: string;
  specialty?: string;
  promotedService?: string;
  professionalId?: EntityId;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  plannedBudgetCents: MoneyCents;
  status: CrmCampaignStatus;
  /** Métricas informadas manualmente — claramente diferenciadas das métricas calculadas internamente. */
  manualMetrics?: CrmCampaignManualMetrics;
  notes?: string;
}

export type CrmInvestmentCategory = 'midia' | 'producao_conteudo' | 'agencia' | 'outros';
export type CrmInvestmentKind = 'previsto' | 'realizado';
export type CrmInvestmentSource = 'manual_gerencial' | 'financeiro_vinculado';

export interface CrmCampaignInvestment extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  campaignId: EntityId;
  category: CrmInvestmentCategory;
  kind: CrmInvestmentKind;
  source: CrmInvestmentSource;
  /** Vínculo com despesa já lançada no Financeiro (nunca duplica despesa ao associar). */
  linkedPayableTitleId?: EntityId;
  amountCents: MoneyCents;
  occurredDate: string; // YYYY-MM-DD
  description: string;
  notes?: string;
}

export type CrmPromotionalPermission = 'autorizado' | 'nao_autorizado' | 'nao_informado';

export interface CrmPatientContactPreference extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  patientId: EntityId;
  preferredChannel: ContactPreference;
  promotionalPermission: CrmPromotionalPermission;
  /** Quando true, impede inclusão em fluxos demonstrativos promocionais (sem afetar comunicações assistenciais). */
  optOutPromotional: boolean;
  recordedAt: string; // YYYY-MM-DD
  source: string;
  recordedByName: string;
  notes?: string;
}

export type CrmConversionEventType =
  | 'lead_cadastrado'
  | 'lead_contatado'
  | 'avaliacao_agendada'
  | 'avaliacao_realizada'
  | 'cadastro_paciente'
  | 'orcamento_apresentado'
  | 'orcamento_aceito'
  | 'tratamento_iniciado'
  | 'recebimento_registrado';

export interface CrmConversionEventRecord {
  id: EntityId;
  organizationId: EntityId;
  eventType: CrmConversionEventType;
  occurredDate: string; // YYYY-MM-DD
  leadId?: EntityId;
  patientId?: EntityId;
  opportunityId?: EntityId;
  appointmentId?: EntityId;
  budgetId?: EntityId;
  treatmentPlanId?: EntityId;
  receivableTitleId?: EntityId;
  valueCents?: MoneyCents;
  note?: string;
}

export type CrmAttributionModel = 'primeira_origem' | 'origem_recente';

export type CrmConversionMethodology = 'orcamento_aceito_ou_contratacao' | 'recebimento_confirmado';

export interface CrmModuleSettings {
  organizationId: EntityId;
  defaultAttributionModel: CrmAttributionModel;
  conversionMethodology: CrmConversionMethodology;
  budgetExpiringSoonDays: number;
  budgetNoRecentContactDays: number;
  patientInactivityDefaultDays: number;
  /** Intervalos configuráveis para geração de tarefas de follow-up (em dias). */
  missedAppointmentFollowUpDays?: number;
  pendingBudgetFollowUpDays?: number;
  partialAcceptanceFollowUpDays?: number;
  periodicMaintenanceDefaultDays?: number;
  /** Margem de contribuição padrão opcional em basis points somente quando o usuário desejar estimativa; undefined exige dados reais/fichas para ROI. */
  fallbackContributionMarginBp?: BasisPoints;
  updatedAt: string;
}
