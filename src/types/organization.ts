import type { EntityId, Timestamps, WeekdayKey } from './models';
import type { BasisPoints, MoneyCents } from './financial';

// ============================================================================
// HEALTHTECH — PACOTE 017: MODELO ORGANIZACIONAL, UNIDADES, RECURSOS, ESCALAS,
// CONTRATOS, REPASSES, ONBOARDING E PREFERÊNCIAS INDIVIDUAIS (V0.10.0–V0.10.9)
// ============================================================================

export type OrganizationBusinessModel =
  | 'profissional_autonomo'
  | 'consultorio_individual'
  | 'consultorio_compartilhado'
  | 'clinica'
  | 'centro_multidisciplinar'
  | 'rede_clinicas'
  | 'personalizado';

export type OnboardingProfilePreset =
  | 'dentista_autonomo'
  | 'medico_autonomo'
  | 'clinica_odontologica'
  | 'clinica_medica'
  | 'clinica_multidisciplinar';

export interface OrganizationAdministrativePreferences {
  requireDepartmentOnEmployees: boolean;
  enableTeamsModule: boolean;
  enableMultiLocationSchedule: boolean;
  defaultAppointmentDurationMinutes: number;
  allowExternalServiceLocations: boolean;
}

/**
 * Perfil organizacional ampliado vinculado a uma Organization existente.
 * Diferencia explicitamente organização proprietária, pessoa jurídica,
 * profissional autônomo e estabelecimentos físicos.
 */
export interface OrganizationProfile extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  commercialName: string;
  legalName?: string;
  entityKind: 'profissional_autonomo' | 'pessoa_juridica';
  /** Documento demonstrativo fictício (CPF/CNPJ opcional — nunca validado externamente). */
  taxIdDemo?: string;
  taxIdKind?: 'cpf_demo' | 'cnpj_demo' | 'nao_informado';
  businessModel: OrganizationBusinessModel;
  customBusinessModelLabel?: string;
  /** Profissionais autônomos NÃO precisam possuir clínica física própria. */
  requiresOwnPhysicalClinic: boolean;
  address?: string;
  phone?: string;
  email?: string;
  logoMonogram?: string;
  specialties: string[];
  administrativeResponsibleName?: string;
  technicalResponsibleName?: string;
  technicalResponsibleCouncil?: string;
  timezone: string;
  currency: 'BRL';
  locale: 'pt-BR';
  adminPreferences: OrganizationAdministrativePreferences;
  onboardingCompleted: boolean;
  onboardingPreset?: OnboardingProfilePreset;
}

export interface Department extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId?: EntityId;
  name: string;
  code?: string;
  description?: string;
  coordinatorName?: string;
  active: boolean;
}

export type ServiceLocationOwnership = 'unidade_propria' | 'local_externo';

export type ServiceLocationKind =
  | 'unidade_propria'
  | 'consultorio_alugado'
  | 'clinica_parceira'
  | 'hospital'
  | 'centro_cirurgico'
  | 'clinica_imagem'
  | 'atendimento_domiciliar'
  | 'outro';

/**
 * Representa tanto uma unidade operacional própria quanto um local de atendimento externo
 * (clínica parceira, consultório alugado, hospital, centro cirúrgico, domiciliar).
 * Mantém separação estrita de posse: dados clínicos/financeiros da organização nunca são
 * compartilhados automaticamente com proprietários de estabelecimentos externos.
 */
export interface ServiceLocation extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  /** Preenchido quando vinculado a uma Clinic própria da organização; undefined em locais externos ou autônomos sem clínica própria. */
  clinicId?: EntityId;
  ownership: ServiceLocationOwnership;
  kind: ServiceLocationKind;
  name: string;
  internalCode: string;
  address?: string;
  phone?: string;
  email?: string;
  responsibleName?: string;
  businessHours?: string;
  specialties: string[];
  linkedProfessionalIds: EntityId[];
  costCenterId?: EntityId;
  careStructureProfileId?: EntityId;
  /** Garantia explícita de que prontuários não são compartilhados automaticamente com a org dona do local externo. */
  isolateRecordsFromExternalOwner: boolean;
  notes?: string;
  active: boolean;
}

export type CareRoomType =
  | 'consultorio'
  | 'sala_cirurgica'
  | 'sala_procedimentos'
  | 'sala_avaliacao'
  | 'sala_exames'
  | 'outro';

export interface CareRoom extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  serviceLocationId: EntityId;
  clinicId?: EntityId;
  name: string;
  roomType: CareRoomType;
  capacity: number;
  /** Quando true, apenas 1 atendimento pode ocupar a sala por intervalo (independente de encaixe profissional). */
  exclusive: boolean;
  availabilityNotes?: string;
  equipmentSummary?: string;
  notes?: string;
  active: boolean;
}

export type SharedResourceCategory =
  | 'cadeira_odontologica'
  | 'equipamento_imagem'
  | 'motor_cirurgico'
  | 'scanner_intraoral'
  | 'sala_procedimento'
  | 'equipamento_compartilhado'
  | 'outro';

/**
 * Recurso reservável (patrimônio/equipamento/sala compartilhável).
 * Explicitamente diferenciado de material consumível do Estoque.
 */
export interface SharedResource extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  serviceLocationId: EntityId;
  roomId?: EntityId;
  /** Referência opcional ao catálogo existente quando aplicável (sem duplicar cadastro consumível). */
  linkedInventoryProductId?: EntityId;
  name: string;
  category: SharedResourceCategory;
  assetCode?: string;
  exclusive: boolean;
  /** Para recursos exclusivos, sempre 1; para compartilháveis, capacidade simultânea >= 1. */
  maxConcurrentReservations: number;
  notes?: string;
  active: boolean;
}

export type ResourceReservationStatus = 'reservado' | 'liberado' | 'cancelado';

export interface ResourceReservation extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  appointmentId?: EntityId;
  serviceLocationId: EntityId;
  roomId?: EntityId;
  resourceId?: EntityId;
  professionalId: EntityId;
  teamId?: EntityId;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  status: ResourceReservationStatus;
  notes?: string;
}

/**
 * Regra manual de deslocamento entre dois locais de atendimento (sem serviços externos de mapas).
 */
export interface TravelBufferRule extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  fromLocationId: EntityId;
  toLocationId: EntityId;
  bufferMinutes: number;
  bidirectional: boolean;
  notes?: string;
  active: boolean;
}

export type ScheduleRecurrenceKind =
  | 'semanal'
  | 'quinzenal'
  | 'periodo_especifico'
  | 'temporaria';

export interface ScheduleVersionSlot {
  id: EntityId;
  weekday: WeekdayKey;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  serviceLocationId: EntityId;
  roomId?: EntityId;
  allowedAppointmentTypes?: string[];
  label?: string;
}

export interface ScheduleDateException {
  id: EntityId;
  date: string; // YYYY-MM-DD
  available: boolean;
  serviceLocationId?: EntityId;
  roomId?: EntityId;
  startTime?: string;
  endTime?: string;
  reason?: string;
}

/**
 * Escala profissional versionada por vigência, complementando ProfessionalAvailability
 * sem destruir nem reescrever histórico de atendimentos já realizados.
 */
export interface ProfessionalScheduleVersion extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  professionalId: EntityId;
  versionNumber: number;
  title: string;
  recurrence: ScheduleRecurrenceKind;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string; // YYYY-MM-DD
  /** Data-âncora para escalas quinzenais (semanas pares a partir da âncora). */
  biweeklyAnchorDate?: string;
  slots: ScheduleVersionSlot[];
  exceptions: ScheduleDateException[];
  status: 'ativa' | 'planejada' | 'historica';
  notes?: string;
}

export type AbsenceType =
  | 'ferias'
  | 'afastamento'
  | 'congresso'
  | 'treinamento'
  | 'licenca'
  | 'compromisso_pessoal'
  | 'outro';

export type AbsenceStatus = 'programada' | 'ativa' | 'concluida' | 'cancelada';

/**
 * Ausência administrativa de profissional ou colaborador (nunca solicita diagnóstico médico).
 * Identifica consultas existentes no período sem cancelá-las automaticamente.
 */
export interface AbsenceRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  personKind: 'professional' | 'employee';
  personId: EntityId;
  personNameSnapshot: string;
  type: AbsenceType;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  allDay: boolean;
  startTime?: string;
  endTime?: string;
  status: AbsenceStatus;
  administrativeNotes?: string;
  /** Consultas detectadas no período que exigem revisão manual (nunca canceladas automaticamente). */
  impactedAppointmentIds: EntityId[];
}

export type RemunerationModel =
  | 'valor_fixo'
  | 'valor_por_atendimento'
  | 'valor_por_procedimento'
  | 'percentual_contratado'
  | 'percentual_receita_reconhecida'
  | 'percentual_recebimento'
  | 'pagamento_hora'
  | 'pagamento_turno'
  | 'misto';

export type RemunerationCalculationBase =
  | 'valor_contratado'
  | 'receita_reconhecida'
  | 'valor_recebido'
  | 'valor_fixo_unitario'
  | 'horas_trabalhadas'
  | 'turnos_trabalhados';

export interface RemunerationCondition extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  professionalId: EntityId;
  serviceLocationId?: EntityId;
  clinicId?: EntityId;
  versionNumber: number;
  procedureIds: EntityId[];
  model: RemunerationModel;
  calculationBase: RemunerationCalculationBase;
  percentageBp?: BasisPoints;
  fixedAmountCents?: MoneyCents;
  hourlyRateCents?: MoneyCents;
  shiftRateCents?: MoneyCents;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string; // YYYY-MM-DD
  contractType?: string;
  /** Referência administrativa de documento (sem geração jurídica ou arquivo sensível no LocalStorage). */
  contractDocumentReference?: string;
  status: 'ativa' | 'historica' | 'encerrada';
  notes?: string;
}

export type RentalAgreementModel =
  | 'aluguel_hora'
  | 'aluguel_turno'
  | 'mensalidade_fixa'
  | 'percentual_receita'
  | 'taxa_procedimento'
  | 'taxa_equipamento'
  | 'misto';

/**
 * Condição econômica de uso/aluguel de consultório em local externo.
 * Explicitamente separada de comissão/repasse profissional e integrada à precificação.
 */
export interface LocationRentalAgreement extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  serviceLocationId: EntityId;
  professionalId?: EntityId;
  careStructureProfileId?: EntityId;
  model: RentalAgreementModel;
  hourlyRateCents?: MoneyCents;
  shiftRateCents?: MoneyCents;
  monthlyFeeCents?: MoneyCents;
  percentageBp?: BasisPoints;
  perProcedureFeeCents?: MoneyCents;
  equipmentFeeCents?: MoneyCents;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string; // YYYY-MM-DD
  contractReference?: string;
  active: boolean;
  notes?: string;
}

export type FeeRecordStatus = 'previsto' | 'apurado' | 'pendente' | 'pago' | 'estornado';

/**
 * Snapshot histórico imutável de honorário/repasse apurado.
 * Alterações futuras em RemunerationCondition não recalculam registros anteriores.
 */
export interface FeeCalculationRecord extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId?: EntityId;
  serviceLocationId?: EntityId;
  professionalId: EntityId;
  remunerationConditionId: EntityId;
  conditionVersionSnapshot: number;
  conditionSummarySnapshot: string;
  calculationBase: RemunerationCalculationBase;
  referenceDate: string; // YYYY-MM-DD
  procedureId?: EntityId;
  procedureNameSnapshot: string;
  appointmentId?: EntityId;
  /** Valor bruto cobrado pela organização (não atribuído automaticamente como receita própria do profissional). */
  organizationGrossCents: MoneyCents;
  /** Base elegível sobre a qual o percentual/valor foi aplicado. */
  eligibleBaseCents: MoneyCents;
  /** Honorário/repasse calculado e congelado no momento do registro. */
  calculatedFeeCents: MoneyCents;
  status: FeeRecordStatus;
  /** Referência única para o financeiro existente impedindo duplicação de repasses. */
  linkedCommissionEntryId?: EntityId;
  linkedPayoutId?: EntityId;
  notes?: string;
}

export type AgendaViewPreference = 'day' | 'week' | 'month';

export type AgendaColorMode = 'status' | 'location' | 'type' | 'professional';

export type AgendaPaletteKey =
  | 'slate'
  | 'teal'
  | 'emerald'
  | 'sky'
  | 'amber'
  | 'indigo'
  | 'rose'
  | 'violet';

export interface AgendaVisibleFields {
  time: boolean;
  patient: boolean;
  location: boolean;
  procedure: boolean;
  professional: boolean;
  status: boolean;
}

export interface AgendaDisplayPreferences {
  /** Filtro de local salvo ('all' = todos os locais autorizados ou ID de ServiceLocation autorizado). */
  selectedLocationId?: string;
  /** Critério configurável de coloração dos cartões na agenda. */
  colorBy: AgendaColorMode;
  /** Mapeamento opcional de cor por entidade (local, tipo, profissional ou situação). */
  colorOverrides?: Record<string, AgendaPaletteKey>;
  /** Campos visíveis nos cartões da agenda (identificação essencial sempre preservada). */
  visibleFields: AgendaVisibleFields;
}

export interface UserWorkspacePreference extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  userId: EntityId;
  defaultUnitId?: EntityId;
  defaultServiceLocationId?: EntityId;
  defaultAgendaView: AgendaViewPreference;
  preferredDashboardProfile?: 'gestor' | 'profissional_autonomo' | 'recepcao_comercial' | 'financeiro';
  pinnedShortcuts: string[];
  compactNavigation?: boolean;
  agendaPreferences?: AgendaDisplayPreferences;
  /** HT-DEV-CZ-I014: preferências do dashboard executivo isoladas por usuário e organização */
  dashboardPreferences?: import('./analytics').ExecutiveDashboardPreferences;
}
