import type { PermissionCode, RoleCode } from '@/shared/authContracts';
import {
  resolveEffectivePermissions,
  validateNotRemovingLastOrgAdmin,
  validatePrivilegeGrant,
  validateSelfPrivilegeAssignment,
} from '@/shared/rbacCatalog';
import type {
  Appointment,
  EmployeeProfile,
  EntityId,
  InternalTaskCategory,
  OnboardingProfilePreset,
  OrganizationBusinessModel,
  OrganizationProfile,
  Patient,
  Professional,
  ProfessionalExtendedProfile,
  ProfessionalOrgLink,
  ServiceLocation,
  UserWorkspacePreference,
} from '@/src/types/models';

export const ORGANIZATION_BUSINESS_MODEL_LABELS: Record<OrganizationBusinessModel, string> = {
  profissional_autonomo: 'Profissional autônomo (sem clínica própria obrigatória)',
  consultorio_individual: 'Consultório individual',
  consultorio_compartilhado: 'Consultório compartilhado',
  clinica: 'Clínica',
  centro_multidisciplinar: 'Centro multidisciplinar',
  rede_clinicas: 'Rede de clínicas / multiunidade',
  personalizado: 'Modelo personalizado',
};

export interface OnboardingPresetDefinition {
  id: OnboardingProfilePreset;
  title: string;
  subtitle: string;
  entityKind: 'profissional_autonomo' | 'pessoa_juridica';
  businessModel: OrganizationBusinessModel;
  requiresOwnPhysicalClinic: boolean;
  defaultSpecialties: string[];
  enableTeamsModule: boolean;
  enableMultiLocationSchedule: boolean;
  defaultDurationMinutes: number;
  recommendedStepsSummary: string;
}

export const ONBOARDING_PRESET_DEFINITIONS: Record<
  OnboardingProfilePreset,
  OnboardingPresetDefinition
> = {
  dentista_autonomo: {
    id: 'dentista_autonomo',
    title: 'Dentista autônomo',
    subtitle: 'Fluxo enxuto sem exigir clínica própria, departamentos ou funcionários.',
    entityKind: 'profissional_autonomo',
    businessModel: 'profissional_autonomo',
    requiresOwnPhysicalClinic: false,
    defaultSpecialties: ['Odontologia Clínica'],
    enableTeamsModule: false,
    enableMultiLocationSchedule: true,
    defaultDurationMinutes: 45,
    recommendedStepsSummary:
      'Configuração rápida: perfil profissional, locais onde atende (alugados/parceiros), horários e início imediato.',
  },
  medico_autonomo: {
    id: 'medico_autonomo',
    title: 'Médico autônomo',
    subtitle: 'Atendimento em consultórios alugados, clínicas parceiras ou hospitais.',
    entityKind: 'profissional_autonomo',
    businessModel: 'profissional_autonomo',
    requiresOwnPhysicalClinic: false,
    defaultSpecialties: ['Clínica Médica'],
    enableTeamsModule: false,
    enableMultiLocationSchedule: true,
    defaultDurationMinutes: 40,
    recommendedStepsSummary:
      'Configuração enxuta para atuação autônoma multi-local sem estrutura administrativa pesada.',
  },
  clinica_odontologica: {
    id: 'clinica_odontologica',
    title: 'Clínica odontológica',
    subtitle: 'Unidade própria com consultórios, equipe assistencial e equipamentos reserváveis.',
    entityKind: 'pessoa_juridica',
    businessModel: 'clinica',
    requiresOwnPhysicalClinic: true,
    defaultSpecialties: ['Odontologia Clínica', 'Cirurgia Oral', 'Implantodontia'],
    enableTeamsModule: true,
    enableMultiLocationSchedule: true,
    defaultDurationMinutes: 45,
    recommendedStepsSummary:
      'Estrutura completa: unidade, salas odontológicas, recursos, equipe, escalas e repasses.',
  },
  clinica_medica: {
    id: 'clinica_medica',
    title: 'Clínica médica',
    subtitle: 'Consultórios médicos, recepção, escalas por turno e acompanhamento de produtividade.',
    entityKind: 'pessoa_juridica',
    businessModel: 'clinica',
    requiresOwnPhysicalClinic: true,
    defaultSpecialties: ['Clínica Médica', 'Pediatria'],
    enableTeamsModule: true,
    enableMultiLocationSchedule: true,
    defaultDurationMinutes: 40,
    recommendedStepsSummary:
      'Unidades próprias, salas clínicas, equipe de recepção, profissionais e contratos de honorários.',
  },
  clinica_multidisciplinar: {
    id: 'clinica_multidisciplinar',
    title: 'Clínica multidisciplinar',
    subtitle: 'Múltiplas especialidades, unidades próprias e locais externos integrados.',
    entityKind: 'pessoa_juridica',
    businessModel: 'centro_multidisciplinar',
    requiresOwnPhysicalClinic: true,
    defaultSpecialties: ['Odontologia Clínica', 'Pediatria', 'Fisioterapia', 'Psicologia'],
    enableTeamsModule: true,
    enableMultiLocationSchedule: true,
    defaultDurationMinutes: 45,
    recommendedStepsSummary:
      'Configuração completa com departamentos opcionais, equipes multidisciplinares, multiunidade e repasses.',
  },
};

export interface ValidateOrganizationProfileInput {
  commercialName: string;
  entityKind: 'profissional_autonomo' | 'pessoa_juridica';
  businessModel: OrganizationBusinessModel;
  requiresOwnPhysicalClinic: boolean;
  email?: string;
}

export function validateOrganizationProfileInput(input: ValidateOrganizationProfileInput): {
  valid: boolean;
  error?: string;
} {
  if (!input.commercialName.trim()) {
    return { valid: false, error: 'Informe o nome comercial ou nome profissional da organização.' };
  }
  if (input.email && input.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    return { valid: false, error: 'Informe um e-mail organizacional válido (fictício).' };
  }
  // Profissional autônomo NUNCA é obrigado a cadastrar clínica física própria, departamento ou funcionário.
  return { valid: true };
}

export interface ProfessionalTerminationImpact {
  futureAppointments: Appointment[];
  futureAppointmentIds: EntityId[];
  preservesHistoryNotice: string;
}

/**
 * Avalia o impacto de encerrar ou suspender o vínculo de um profissional.
 * Nunca exclui nem transfere automaticamente pacientes, evoluções, financeiro ou agendamentos.
 */
export function analyzeProfessionalTerminationImpact(input: {
  professionalId: EntityId;
  appointments: readonly Appointment[];
  referenceDateIso: string;
}): ProfessionalTerminationImpact {
  const futureAppointments = input.appointments
    .filter(
      (a) =>
        a.professionalId === input.professionalId &&
        a.date >= input.referenceDateIso &&
        a.status !== 'cancelado' &&
        a.status !== 'concluido'
    )
    .sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`));

  return {
    futureAppointments,
    futureAppointmentIds: futureAppointments.map((a) => a.id),
    preservesHistoryNotice:
      'O desligamento encerra novos vínculos ativos sem excluir prontuários, evoluções, autoria clínica, histórico financeiro ou repasses. Agendamentos futuros ficam sinalizados para revisão manual.',
  };
}

export function validateProfessionalLinkChange(input: {
  existingLinks: readonly ProfessionalOrgLink[];
  nextStartDate: string;
  nextEndDate?: string;
}): { valid: boolean; error?: string } {
  if (!input.nextStartDate) {
    return { valid: false, error: 'Informe a data inicial do vínculo.' };
  }
  if (input.nextEndDate && input.nextEndDate < input.nextStartDate) {
    return {
      valid: false,
      error: 'A data final do vínculo não pode ser anterior à data inicial.',
    };
  }
  return { valid: true };
}

export function validateAccessInvitationGrant(input: {
  actorRoleCode: RoleCode;
  actorPermissions: readonly PermissionCode[];
  targetRoleCode: RoleCode;
  targetHasClinicalCareLink: boolean;
  inviteeEmail: string;
}): { allowed: boolean; error?: string; unauthorizedPermissions?: PermissionCode[] } {
  if (!input.inviteeEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.inviteeEmail.trim())) {
    return { allowed: false, error: 'Informe um e-mail válido para o convite demonstrativo.' };
  }

  if (input.targetRoleCode === 'platform_tech_admin' && input.targetHasClinicalCareLink) {
    return {
      allowed: false,
      error:
        'Bloqueado: administrador técnico da plataforma nunca pode receber vínculo assistencial ou acesso clínico.',
    };
  }

  const requestedPermissions = resolveEffectivePermissions({
    roleCode: input.targetRoleCode,
    hasClinicalCareLink: input.targetHasClinicalCareLink,
  });

  const grantCheck = validatePrivilegeGrant({
    actorPermissions: input.actorPermissions,
    requestedPermissions,
  });

  if (!grantCheck.allowed) {
    return {
      allowed: false,
      error:
        'Escalonamento de privilégios bloqueado: você não possui autorização para conceder permissões superiores às suas próprias.',
      unauthorizedPermissions: grantCheck.unauthorizedPermissions,
    };
  }

  return { allowed: true };
}

export function validateOrgAdminMembershipChange(input: {
  activeOrgAdminsCount: number;
  targetCurrentlyActiveOrgAdmin: boolean;
  nextRoleCode: RoleCode;
  nextActive: boolean;
}): { allowed: boolean; error?: string } {
  const res = validateNotRemovingLastOrgAdmin(input);
  return { allowed: res.allowed, error: res.reason };
}

/**
 * Controla visibilidade de tarefas na Central Unificada conforme permissões efetivas do usuário.
 */
export function canUserAccessInternalTaskCategory(
  category: InternalTaskCategory,
  userPermissions: readonly PermissionCode[]
): boolean {
  const set = new Set<PermissionCode>(userPermissions);
  switch (category) {
    case 'comercial':
      return set.has('crm.manage');
    case 'financeira':
      return set.has('finance.view');
    case 'estoque':
      return set.has('inventory.manage');
    case 'pendencia_assistencial':
      return set.has('clinical_records.view');
    case 'administrativa':
    case 'operacional':
      return set.has('tasks.manage') || set.has('agenda.view') || set.has('organization.manage');
    default:
      return false;
  }
}

/**
 * Atualiza preferências exclusivamente do `userId` informado, garantindo isolamento total
 * entre usuários da mesma organização.
 */
export function upsertIsolatedUserPreference(
  existing: readonly UserWorkspacePreference[],
  nextPref: UserWorkspacePreference
): UserWorkspacePreference[] {
  const found = existing.some(
    (p) => p.organizationId === nextPref.organizationId && p.userId === nextPref.userId
  );
  if (found) {
    return existing.map((p) =>
      p.organizationId === nextPref.organizationId && p.userId === nextPref.userId
        ? { ...p, ...nextPref }
        : p
    );
  }
  return [...existing, nextPref];
}

export function getAutonomousProfileSummary(profile?: OrganizationProfile): {
  isAutonomous: boolean;
  requiresOwnClinic: boolean;
} {
  if (!profile) return { isAutonomous: false, requiresOwnClinic: true };
  return {
    isAutonomous:
      profile.entityKind === 'profissional_autonomo' ||
      profile.businessModel === 'profissional_autonomo',
    requiresOwnClinic: profile.requiresOwnPhysicalClinic,
  };
}

// ============================================================================
// I013 (v0.12.23) — GOVERNANÇA MULTI-LOCAL, ATRIBUIÇÃO OPERACIONAL AUTORIZADA
// E VALIDAÇÃO DE ALTERAÇÃO DE MEMBROS/PAPÉIS (ESCALONAMENTO, AUTOATRIBUIÇÃO
// E PRESERVAÇÃO DO ÚLTIMO ADMINISTRADOR)
// ============================================================================

export interface ServiceLocationGovernanceClassification {
  locationId: EntityId;
  ownership: ServiceLocation['ownership'];
  isOwnedClinic: boolean;
  isExternalPartnerClinic: boolean;
  ownershipLabel: string;
  isolatesRecordsFromExternalOwner: boolean;
}

export function classifyServiceLocationGovernance(
  location: Pick<ServiceLocation, 'id' | 'ownership' | 'kind' | 'isolateRecordsFromExternalOwner'>
): ServiceLocationGovernanceClassification {
  const isOwnedClinic = location.ownership === 'unidade_propria';
  return {
    locationId: location.id,
    ownership: location.ownership,
    isOwnedClinic,
    isExternalPartnerClinic: !isOwnedClinic,
    ownershipLabel: isOwnedClinic
      ? 'Clínica / unidade própria da organização'
      : 'Local parceiro / externo (prontuários isolados da organização proprietária do espaço)',
    isolatesRecordsFromExternalOwner: isOwnedClinic
      ? false
      : location.isolateRecordsFromExternalOwner !== false,
  };
}

export interface ValidateAuthorizedOperationalAssignmentInput {
  activeOrganizationId: EntityId;
  activeClinicId?: EntityId;
  professional?: Pick<Professional, 'id' | 'organizationId' | 'clinicId' | 'active'>;
  professionalExtendedProfile?: Pick<ProfessionalExtendedProfile, 'serviceLocationIds'>;
  employee?: Pick<EmployeeProfile, 'id' | 'organizationId' | 'status'>;
  patient?: Pick<Patient, 'id' | 'organizationId' | 'clinicId' | 'status'>;
  serviceLocation?: Pick<
    ServiceLocation,
    'id' | 'organizationId' | 'clinicId' | 'active' | 'linkedProfessionalIds' | 'ownership'
  >;
  requireActivePatient?: boolean;
}

/**
 * Valida atribuições operacionais (agendamentos, tarefas, pacientes e responsabilidades)
 * garantindo isolamento organizacional, vínculo ativo e autorização para o local de atendimento.
 */
export function validateAuthorizedOperationalAssignment(
  input: ValidateAuthorizedOperationalAssignmentInput
): { valid: true } | { valid: false; error: string; reasonCode: string } {
  if (input.patient) {
    if (input.patient.organizationId !== input.activeOrganizationId) {
      return {
        valid: false,
        reasonCode: 'CROSS_ORG_PATIENT',
        error: 'Operação bloqueada: paciente não pertence à organização ativa.',
      };
    }
    if (input.activeClinicId && input.patient.clinicId !== input.activeClinicId) {
      return {
        valid: false,
        reasonCode: 'CROSS_CLINIC_PATIENT',
        error: 'Operação bloqueada: paciente fora do escopo da clínica autorizada.',
      };
    }
    if (input.requireActivePatient && input.patient.status !== 'active') {
      return {
        valid: false,
        reasonCode: 'INACTIVE_PATIENT',
        error: 'Não é possível atribuir atendimento a paciente inativo.',
      };
    }
  }

  if (input.professional) {
    if (input.professional.organizationId !== input.activeOrganizationId) {
      return {
        valid: false,
        reasonCode: 'CROSS_ORG_PROFESSIONAL',
        error: 'Operação bloqueada: profissional não pertence à organização ativa.',
      };
    }
    if (!input.professional.active) {
      return {
        valid: false,
        reasonCode: 'INACTIVE_PROFESSIONAL',
        error:
          'Operação bloqueada: profissional inativo ou desligado não pode receber novas atribuições.',
      };
    }
  }

  if (input.employee) {
    if (input.employee.organizationId !== input.activeOrganizationId) {
      return {
        valid: false,
        reasonCode: 'CROSS_ORG_EMPLOYEE',
        error: 'Operação bloqueada: colaborador não pertence à organização ativa.',
      };
    }
    if (input.employee.status !== 'ativo') {
      return {
        valid: false,
        reasonCode: 'INACTIVE_EMPLOYEE',
        error: 'Operação bloqueada: colaborador inativo/desligado não pode receber novas tarefas.',
      };
    }
  }

  if (input.serviceLocation) {
    if (input.serviceLocation.organizationId !== input.activeOrganizationId) {
      return {
        valid: false,
        reasonCode: 'CROSS_ORG_LOCATION',
        error: 'Operação bloqueada: local de atendimento não pertence à organização ativa.',
      };
    }
    if (!input.serviceLocation.active) {
      return {
        valid: false,
        reasonCode: 'INACTIVE_LOCATION',
        error: 'Operação bloqueada: local de atendimento inativo.',
      };
    }
    if (input.professional) {
      const profileLocations = input.professionalExtendedProfile?.serviceLocationIds ?? [];
      const locationProfessionals = input.serviceLocation.linkedProfessionalIds ?? [];
      const hasRestriction = profileLocations.length > 0 || locationProfessionals.length > 0;
      const authorizedByProfile = profileLocations.includes(input.serviceLocation.id);
      const authorizedByLocation = locationProfessionals.includes(input.professional.id);
      if (hasRestriction && !authorizedByProfile && !authorizedByLocation) {
        return {
          valid: false,
          reasonCode: 'PROFESSIONAL_NOT_AUTHORIZED_FOR_LOCATION',
          error:
            'Operação bloqueada: o profissional não está autorizado a atuar neste local de atendimento.',
        };
      }
    }
  }

  return { valid: true };
}

export function validateMemberGovernanceUpdate(input: {
  actorUserId: EntityId;
  actorPermissions: readonly PermissionCode[];
  targetUserId: EntityId;
  currentRoleCode: RoleCode;
  nextRoleCode: RoleCode;
  targetHasClinicalCareLink: boolean;
  targetCurrentlyActive: boolean;
  nextActive: boolean;
  activeOrgAdminsCount: number;
}): { allowed: boolean; error?: string; reasonCode?: string } {
  const selfCheck = validateSelfPrivilegeAssignment({
    actorUserId: input.actorUserId,
    targetUserId: input.targetUserId,
    currentRoleCode: input.currentRoleCode,
    nextRoleCode: input.nextRoleCode,
    currentPermissions: input.actorPermissions,
    nextPermissions: resolveEffectivePermissions({
      roleCode: input.nextRoleCode,
      hasClinicalCareLink: input.targetHasClinicalCareLink,
    }),
  });
  if (!selfCheck.allowed) {
    return {
      allowed: false,
      error: selfCheck.reason,
      reasonCode: selfCheck.reasonCode ?? 'SELF_PRIVILEGE_ASSIGNMENT_BLOCKED',
    };
  }

  const requestedPermissions = resolveEffectivePermissions({
    roleCode: input.nextRoleCode,
    hasClinicalCareLink: input.targetHasClinicalCareLink,
  });
  const grantCheck = validatePrivilegeGrant({
    actorPermissions: input.actorPermissions,
    requestedPermissions,
  });
  if (!grantCheck.allowed) {
    return {
      allowed: false,
      error:
        'Escalonamento de privilégios bloqueado: você não possui autorização para conceder permissões superiores às suas próprias.',
      reasonCode: 'PRIVILEGE_ESCALATION_BLOCKED',
    };
  }

  const lastAdminCheck = validateNotRemovingLastOrgAdmin({
    activeOrgAdminsCount: input.activeOrgAdminsCount,
    targetCurrentlyActiveOrgAdmin:
      input.currentRoleCode === 'org_admin' && input.targetCurrentlyActive,
    nextRoleCode: input.nextRoleCode,
    nextActive: input.nextActive,
  });
  if (!lastAdminCheck.allowed) {
    return {
      allowed: false,
      error: lastAdminCheck.reason,
      reasonCode: 'LAST_ORG_ADMIN_PROTECTED',
    };
  }

  return { allowed: true };
}

