import type { EntityId, MoneyCents, Timestamps } from './models';

// ============================================================================
// HEALTHTECH — PACOTE 011: GESTÃO CIRÚRGICA E ACOMPANHAMENTO PÓS-OPERATÓRIO
// Modelos de domínio isolados (Incrementos 011-A a 011-H, V0.5.0 → V0.5.7)
// ============================================================================

export type SurgicalCaseStatus =
  | 'em_planejamento'
  | 'preparacao_pre_op'
  | 'programada'
  | 'em_andamento'
  | 'realizada'
  | 'em_acompanhamento'
  | 'encerrada'
  | 'adiada'
  | 'cancelada';

export type SurgicalLocationType =
  | 'consultorio_odontologico'
  | 'clinica'
  | 'centro_cirurgico_ambulatorial'
  | 'hospital'
  | 'outro';

export type SurgicalTeamRole =
  | 'cirurgiao_responsavel'
  | 'cirurgiao_auxiliar'
  | 'anestesiologista'
  | 'instrumentador'
  | 'enfermagem'
  | 'auxiliar'
  | 'outro';

export interface SurgicalTeamMember {
  id: EntityId;
  role: SurgicalTeamRole;
  /** Quando interno, vincula ao Professional cadastrado na organização. */
  professionalId?: EntityId;
  /** Nome de exibição (para internos ou contatos externos demonstrativos). */
  name: string;
  councilRegistration?: string;
  contactInfo?: string;
  /**
   * Participantes externos são exclusivamente registros informativos/administrativos
   * e NÃO possuem acesso a prontuários ou permissões de usuário.
   */
  isExternalContact: boolean;
  /** Preparação futura para remuneração de equipe (não gera movimentação automática). */
  estimatedFeeCents?: MoneyCents;
  recordedFeeCents?: MoneyCents;
  notes?: string;
}

export interface SurgicalPlanningData {
  surgicalIndication: string;
  professionalDiagnosis: string;
  procedureObjectives: string;
  anatomicalRegion: string;
  involvedTeeth: string[];
  plannedProceduresSummary: string;
  plannedTechnique: string;
  plannedAnesthesiaType: string;
  equipmentNeeds: string;
  observations: string;
}

export type PreOpChecklistCategory =
  | 'identificacao_paciente'
  | 'avaliacao_clinica'
  | 'exames_complementares'
  | 'documentacao'
  | 'consentimento'
  | 'planejamento'
  | 'materiais'
  | 'equipe'
  | 'local_atendimento'
  | 'orientacoes_registradas';

export type PreOpChecklistItemStatus = 'pendente' | 'conferido' | 'nao_aplicavel';

export interface PreOpChecklistItem {
  id: EntityId;
  category: PreOpChecklistCategory;
  description: string;
  status: PreOpChecklistItemStatus;
  /** Preenchido apenas quando conferido ou marcado como não aplicável explicitamente. */
  checkedByProfessionalId?: EntityId;
  checkedByName?: string;
  checkedAt?: string; // ISO datetime
  notApplicableJustification?: string;
  notes?: string;
  isCustom?: boolean;
}

export type PreOpExamStatus =
  | 'solicitado'
  | 'aguardando'
  | 'disponivel'
  | 'avaliado'
  | 'nao_aplicavel';

export interface PreOpExamItem {
  id: EntityId;
  examName: string;
  requestedDate?: string; // YYYY-MM-DD
  performedDate?: string; // YYYY-MM-DD
  status: PreOpExamStatus;
  observations?: string;
  /** Referência opcional a anexo clínico existente do mesmo paciente. */
  linkedAttachmentId?: EntityId;
  referenceLabel?: string;
  reviewedByProfessionalId?: EntityId;
  reviewedByName?: string;
  reviewedAt?: string;
}

export interface SurgicalStatusHistoryEntry {
  id: EntityId;
  fromStatus?: SurgicalCaseStatus;
  toStatus: SurgicalCaseStatus;
  changedAt: string; // ISO datetime
  changedByProfessionalId?: EntityId;
  changedByName?: string;
  note?: string;
}

export interface SurgicalCaseExtraCost {
  id: EntityId;
  category: 'taxa_sala' | 'custo_hospitalar' | 'laboratorio' | 'honorario_equipe' | 'outro';
  description: string;
  estimatedCents: MoneyCents;
  recordedCents?: MoneyCents;
  /** Valores pagos diretamente pelo paciente a terceiros não entram como despesa própria. */
  paidDirectlyByPatientToThirdParty: boolean;
  /** Quando vinculado a um PayableTitle existente, evita dupla contagem no financeiro. */
  linkedPayableId?: EntityId;
  notes?: string;
}

export interface SurgicalCase extends Timestamps {
  id: EntityId;
  code: string; // Ex.: CIR-0001
  organizationId: EntityId;
  clinicId?: EntityId;
  patientId: EntityId;
  responsibleProfessionalId: EntityId;
  specialty: string;
  primaryProcedureId?: EntityId;
  primaryProcedureNameSnapshot: string;
  associatedProcedureIds: EntityId[];
  /** Perfil econômico / local de atendimento reutilizado do módulo de Precificação (010-A). */
  careStructureProfileId?: EntityId;
  locationType: SurgicalLocationType;
  locationName: string;
  operatingRoom?: string;
  locationAdminContact?: string;
  locationLogisticsNotes?: string;
  plannedDate?: string; // YYYY-MM-DD
  plannedStartTime?: string; // HH:mm
  plannedDurationMinutes: number;
  treatmentPlanId?: EntityId;
  treatmentStageId?: EntityId;
  linkedAppointmentId?: EntityId;
  linkedBudgetId?: EntityId;
  /** Referência imutável ao modelo estrutural usado na criação (quando aplicável). */
  protocolTemplateId?: EntityId;
  protocolTemplateNameSnapshot?: string;
  protocolTemplateVersionSnapshot?: number;
  status: SurgicalCaseStatus;
  archived?: boolean;
  archivedAt?: string;
  archivedReason?: string;
  description: string;
  notes?: string;
  planning: SurgicalPlanningData;
  team: SurgicalTeamMember[];
  preOpChecklist: PreOpChecklistItem[];
  preOpExams: PreOpExamItem[];
  /** Referências a ClinicalDocumentRecord existentes do mesmo paciente. */
  linkedDocumentIds: EntityId[];
  /** Avaliação pré-operatória individual registrada explicitamente pelo profissional. */
  professionalPreOpAssessment?: string;
  professionalPreOpAssessmentById?: EntityId;
  professionalPreOpAssessmentAt?: string;
  /** Custos cirúrgicos adicionais (sala, hospital, laboratório, honorários). */
  extraCosts: SurgicalCaseExtraCost[];
  /** Encerramento explícito confirmado pelo profissional. */
  closedAt?: string;
  closedByProfessionalId?: EntityId;
  closureSummary?: string;
  statusHistory: SurgicalStatusHistoryEntry[];
}

// ============================================================================
// INCREMENTO 011-D — REGISTRO TRANSOPERATÓRIO (INTEGRADO AO PRONTUÁRIO)
// ============================================================================

export interface SurgicalRecordAmendment {
  id: EntityId;
  createdAt: string;
  authorProfessionalId: EntityId;
  authorNameSnapshot: string;
  reason: string;
  content: string;
}

export interface SurgicalOperativeRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId?: EntityId;
  surgicalCaseId: EntityId;
  patientId: EntityId;
  responsibleProfessionalId: EntityId;
  responsibleProfessionalNameSnapshot: string;
  participatingTeamSnapshot: string;
  locationNameSnapshot: string;
  /** Instante completo YYYY-MM-DDTHH:mm suportando cirurgias que atravessam a meia-noite. */
  startDateTimeIso: string;
  endDateTimeIso: string;
  actualDurationMinutes: number;
  proceduresPerformed: string;
  anatomicalRegion: string;
  anesthesiaTypeRecorded: string;
  surgicalDescription: string;
  intraoperativeFindings: string;
  materialsUsedSummary: string;
  complications: string;
  conductAdopted: string;
  endCondition: string;
  postOpOrientations: string;
  notes?: string;
  status: 'rascunho' | 'finalizado';
  finalizedAt?: string;
  finalizedByProfessionalId?: EntityId;
  amendments: SurgicalRecordAmendment[];
}

// ============================================================================
// INCREMENTO 011-E — RASTREABILIDADE DE IMPLANTES E BIOMATERIAIS
// ============================================================================

export type SurgicalMaterialCategory =
  | 'implante_dentario'
  | 'componente_protetico'
  | 'biomaterial'
  | 'membrana'
  | 'placa'
  | 'parafuso'
  | 'osteossintese'
  | 'outro_implantavel'
  | 'descartavel';

export type SurgicalMaterialUsageStage = 'planejado' | 'utilizado' | 'nao_utilizado';

export interface SurgicalMaterialItem extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  surgicalCaseId: EntityId;
  patientId: EntityId;
  category: SurgicalMaterialCategory;
  usageStage: SurgicalMaterialUsageStage;
  productName: string;
  manufacturer?: string;
  brandOrSystem?: string;
  model?: string;
  commercialReference?: string;
  lotNumber?: string;
  serialNumber?: string;
  udiCode?: string;
  /** Registro sanitário informado manualmente pelo usuário (sem validação junto à Anvisa). */
  sanitaryRegistryUserReported?: string;
  diameter?: string;
  length?: string;
  anatomicalRegion?: string;
  toothFdi?: string;
  expirationDate?: string; // YYYY-MM-DD
  usageDate?: string; // YYYY-MM-DD
  unit: string;
  /** Suporta quantidades fracionárias (ex.: 0,5 g de biomaterial). */
  quantity: number;
  unitCostCents?: MoneyCents;
  totalCostCents?: MoneyCents;
  paidDirectlyByPatientToThirdParty?: boolean;
  responsibleProfessionalId?: EntityId;
  /** Referência a ClinicalAttachmentRecord (etiqueta / imagem demonstrativa). */
  linkedAttachmentId?: EntityId;
  /** Referência a OdontogramRecord criado mediante confirmação explícita. */
  linkedOdontogramRecordId?: EntityId;
  /** Preparação para futura integração com estoque / catálogo de materiais. */
  pricingMaterialId?: EntityId;
  /** Vínculos ao módulo de Estoque (Pacote 012-D / 012-G). */
  inventoryProductId?: EntityId;
  inventoryVariantId?: EntityId;
  inventoryLotId?: EntityId;
  inventorySerialId?: EntityId;
  inventoryLocationId?: EntityId;
  inventoryMovementId?: EntityId;
  inventoryReservationId?: EntityId;
  /** Quando true, representa material externo / de terceiros sem baixa no estoque próprio. */
  isExternalThirdPartyMaterial?: boolean;
  /** Indica registro clínico preservado com pendência administrativa de estoque (sem baixa negativa). */
  inventoryPendingReconciliation?: boolean;
  inventoryPendingReason?: string;
  notes?: string;
}

// ============================================================================
// INCREMENTO 011-F — ACOMPANHAMENTO PÓS-OPERATÓRIO
// ============================================================================

export type PostOpFollowUpPlanStatus = 'ativo' | 'encerrado';

export type PostOpReturnStatus =
  | 'programado'
  | 'realizado'
  | 'faltou'
  | 'reagendado'
  | 'cancelado';

export interface PostOpScheduledReturn {
  id: EntityId;
  plannedDate: string; // YYYY-MM-DD
  actualDate?: string; // YYYY-MM-DD
  followUpType: string; // Ex.: Retorno 7 dias, Remoção de sutura, Controle 30 dias
  professionalId: EntityId;
  status: PostOpReturnStatus;
  linkedAppointmentId?: EntityId;
  linkedEvolutionId?: EntityId;
  notes?: string;
}

export interface PostOpFollowUpPlan extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  surgicalCaseId: EntityId;
  patientId: EntityId;
  responsibleProfessionalId: EntityId;
  procedureDate?: string; // YYYY-MM-DD
  orientationsRecorded: string;
  notes?: string;
  status: PostOpFollowUpPlanStatus;
  closedAt?: string;
  closedByProfessionalId?: EntityId;
  closureNotes?: string;
  scheduledReturns: PostOpScheduledReturn[];
}

export type PostOpFindingState = 'presente' | 'negado' | 'desconhecido' | 'nao_avaliado';

export type PostOpInfoSource =
  | 'relato_paciente'
  | 'relato_responsavel'
  | 'observacao_profissional';

export interface PostOpEvolutionEntry extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  surgicalCaseId: EntityId;
  followUpPlanId: EntityId;
  patientId: EntityId;
  recordedAt: string; // YYYY-MM-DDTHH:mm
  professionalId: EntityId;
  professionalNameSnapshot: string;
  sourceOfInfo: PostOpInfoSource;
  complaints: string;
  /** Escala numérica de dor 0 a 10; null/undefined quando não informada (NUNCA preencher como 0). */
  painScale0To10?: number | null;
  edema: PostOpFindingState;
  bleeding: PostOpFindingState;
  sensoryAlteration: PostOpFindingState;
  woundCondition: string;
  hygiene: string;
  diet: string;
  adherenceToOrientations: string;
  reportedMedications: string;
  clinicalFindings: string;
  professionalConduct: string;
  orientations: string;
  nextEvaluationDate?: string; // YYYY-MM-DD
  customFields: Array<{ label: string; value: string }>;
}

export type PostOpComplicationStatus =
  | 'registrada'
  | 'em_avaliacao'
  | 'em_acompanhamento'
  | 'resolvida_registro_profissional';

export type PostOpComplicationPriority = 'baixa' | 'media' | 'alta';

export interface PostOpComplication extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  surgicalCaseId: EntityId;
  patientId: EntityId;
  recordedDate: string; // YYYY-MM-DD
  description: string;
  findingOrigin: 'relato_paciente' | 'achado_profissional';
  userCategory: string;
  manualPriority: PostOpComplicationPriority;
  conductRecorded: string;
  responsibleProfessionalId: EntityId;
  status: PostOpComplicationStatus;
  reassessmentDate?: string; // YYYY-MM-DD
  notes?: string;
}

export type PostOpContactChannel = 'telefone' | 'mensagem' | 'presencial' | 'outro';

export interface PostOpContactLog extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  surgicalCaseId: EntityId;
  patientId: EntityId;
  contactDate: string; // YYYY-MM-DD
  channel: PostOpContactChannel;
  responsibleProfessionalId: EntityId;
  summary: string;
}

// ============================================================================
// INCREMENTO 011-G — MODELOS E PROTOCOLOS ESTRUTURAIS PERSONALIZÁVEIS
// ============================================================================

export interface SurgicalProtocolTemplate extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  name: string;
  specialty: string;
  relatedProcedureId?: EntityId;
  versionNumber: number;
  previousVersionId?: EntityId;
  isCurrentVersion: boolean;
  active: boolean;
  defaultLocationType?: SurgicalLocationType;
  defaultEstimatedDurationMinutes?: number;
  /** Apenas tópicos administrativos/estruturais; NUNCA diagnósticos, doses ou condutas. */
  planningPrompts: string[];
  checklistTemplateItems: Array<{
    category: PreOpChecklistCategory;
    description: string;
  }>;
  suggestedDocumentTitles: string[];
  plannedMaterialsBlueprint: Array<{
    category: SurgicalMaterialCategory;
    productName: string;
    unit: string;
    quantity: number;
  }>;
  operativeRecordSectionPrompts: string[];
  followUpDayOffsets: Array<{
    dayOffset: number;
    label: string;
  }>;
  notes?: string;
}
