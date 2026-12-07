import type { RoleCode } from '@/shared/authContracts';
import type { EntityId, Timestamps } from './models';

// ============================================================================
// HEALTHTECH — PACOTE 017: PROFISSIONAIS AVANÇADOS, VÍNCULOS, COLABORADORES,
// EQUIPES, CONVITES, TAREFAS INTERNAS E AVISOS ADMINISTRATIVOS (V0.10.1–0.10.6)
// ============================================================================

export type StandardProfessionCategory =
  | 'Médico'
  | 'Cirurgião-dentista'
  | 'Enfermeiro'
  | 'Fisioterapeuta'
  | 'Psicólogo'
  | 'Nutricionista'
  | 'Fonoaudiólogo'
  | 'Terapeuta ocupacional'
  | 'Farmacêutico'
  | 'Outro';

export const STANDARD_PROFESSIONS: readonly StandardProfessionCategory[] = [
  'Médico',
  'Cirurgião-dentista',
  'Enfermeiro',
  'Fisioterapeuta',
  'Psicólogo',
  'Nutricionista',
  'Fonoaudiólogo',
  'Terapeuta ocupacional',
  'Farmacêutico',
  'Outro',
];

/**
 * Complemento estrutural vinculado 1:1 ao cadastro existente de `Professional`
 * (evita cadastro paralelo incompatível).
 */
export interface ProfessionalExtendedProfile extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  professionalId: EntityId;
  professionalDisplayName: string;
  photoReference?: string;
  profession: string;
  isCustomProfession?: boolean;
  specialties: string[];
  practiceAreas: string[];
  councilStateUf?: string;
  /** Sempre true nesta versão: registro informado NÃO é consultado em conselho externo. */
  registrationUnverified: true;
  serviceLocationIds: EntityId[];
  availableProcedureIds: EntityId[];
  agendaProfileNotes?: string;
  economicProfileId?: EntityId;
  administrativeNotes?: string;
}

export type ProfessionalLinkType =
  | 'proprietario'
  | 'socio'
  | 'contratado'
  | 'prestador_servicos'
  | 'parceiro'
  | 'associado'
  | 'temporario'
  | 'outro';

export type ProfessionalLinkStatus = 'ativo' | 'suspenso' | 'encerrado';

/**
 * Vínculo organizacional do profissional com preservação integral de histórico.
 * Não determina automaticamente classificação trabalhista, tributária ou contratual.
 */
export interface ProfessionalOrgLink extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  professionalId: EntityId;
  clinicId?: EntityId;
  serviceLocationId?: EntityId;
  linkType: ProfessionalLinkType;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  status: ProfessionalLinkStatus;
  linkedUserId?: EntityId;
  terminationReason?: string;
  terminatedAt?: string;
  /** Agendamentos futuros sinalizados para revisão manual no desligamento (nunca transferidos/excluídos automaticamente). */
  pendingReviewAppointmentIds?: EntityId[];
  notes?: string;
}

export type EmployeeStatus = 'ativo' | 'afastado' | 'inativo';

/**
 * Cadastro de colaborador administrativo/operacional.
 * Explicitamente separado de conta de acesso (pode existir sem usuário no aplicativo).
 */
export interface EmployeeProfile extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId?: EntityId;
  serviceLocationId?: EntityId;
  departmentId?: EntityId;
  fullName: string;
  jobTitle: string;
  phone: string;
  email: string;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  declaredLinkType: string;
  managerName?: string;
  status: EmployeeStatus;
  /** Indica explicitamente se o colaborador possui conta vinculada no sistema. */
  hasAppAccess: boolean;
  linkedUserId?: EntityId;
  notes?: string;
}

export interface TeamMemberRef {
  kind: 'professional' | 'employee';
  personId: EntityId;
  personNameSnapshot: string;
  roleInTeam?: string;
  joinedAt: string;
}

/**
 * Equipe operacional/clínica personalizada.
 * Participar de uma equipe NÃO concede automaticamente acesso clínico ou financeiro
 * aos registros de outros membros.
 */
export interface OrganizationTeam extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId?: EntityId;
  serviceLocationId?: EntityId;
  departmentId?: EntityId;
  name: string;
  category: string;
  coordinatorName?: string;
  coordinatorPersonId?: EntityId;
  members: TeamMemberRef[];
  active: boolean;
  notes?: string;
}

export type AccessInvitationStatus = 'pendente' | 'aceito' | 'cancelado' | 'revogado';

/**
 * Convite demonstrativo de acesso ao sistema (nunca envia e-mail real).
 * Respeita rigorosamente anti-escalonamento de privilégios e proteção do último org_admin.
 */
export interface AccessInvitation extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  inviteeName: string;
  inviteeEmail: string;
  targetKind: 'professional' | 'employee' | 'external';
  targetEntityId?: EntityId;
  roleCode: RoleCode;
  clinicScopeIds: EntityId[];
  hasClinicalCareLink: boolean;
  status: AccessInvitationStatus;
  invitedByUserId: EntityId;
  invitedByName: string;
  expiresAt: string;
  demoOnlyNotice: string;
  notes?: string;
}

export type InternalTaskCategory =
  | 'comercial'
  | 'administrativa'
  | 'operacional'
  | 'financeira'
  | 'estoque'
  | 'pendencia_assistencial';

export type InternalTaskStatus =
  | 'pendente'
  | 'em_andamento'
  | 'aguardando_informacao'
  | 'concluida'
  | 'cancelada';

export type InternalTaskPriority = 'baixa' | 'media' | 'alta';

/**
 * Tarefa unificada da Central de Tarefas (compatível com CrmTask).
 * Restringe visualização conforme permissões do módulo associado.
 */
export interface InternalTask extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId?: EntityId;
  serviceLocationId?: EntityId;
  teamId?: EntityId;
  category: InternalTaskCategory;
  title: string;
  description: string;
  responsibleKind: 'professional' | 'employee' | 'user';
  responsibleId?: EntityId;
  responsibleName: string;
  dueDate: string; // YYYY-MM-DD
  priority: InternalTaskPriority;
  relatedEntityType?: 'patient' | 'appointment' | 'budget' | 'lead' | 'stock' | 'surgery' | 'unit' | 'other';
  relatedEntityId?: EntityId;
  relatedEntityLabel?: string;
  status: InternalTaskStatus;
  completedAt?: string;
  recurrenceTemplateId?: EntityId;
  /** Chave determinística de ocorrência (ex.: templateId:2026-W49) evitando duplicidade no mesmo período. */
  occurrenceKey?: string;
  notes?: string;
}

export type RecurringTaskFrequency = 'diaria' | 'semanal' | 'quinzenal' | 'mensal';

export interface RecurringTaskTemplate extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId?: EntityId;
  teamId?: EntityId;
  category: InternalTaskCategory;
  title: string;
  description: string;
  responsibleName: string;
  responsibleId?: EntityId;
  frequency: RecurringTaskFrequency;
  priority: InternalTaskPriority;
  active: boolean;
  lastGeneratedOccurrenceKey?: string;
  lastGeneratedAt?: string;
}

export type AnnouncementTargetScope = 'organizacao' | 'unidade' | 'equipe';

/**
 * Aviso administrativo interno (não é chat completo e nunca deve conter dados clínicos sensíveis).
 */
export interface InternalAnnouncement extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  title: string;
  body: string;
  targetScope: AnnouncementTargetScope;
  targetUnitId?: EntityId;
  targetTeamId?: EntityId;
  authorizedRoles?: RoleCode[];
  validUntil: string; // YYYY-MM-DD
  authorUserId: EntityId;
  authorName: string;
  readByUserIds: EntityId[];
  active: boolean;
}
