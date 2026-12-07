import type { PermissionCode, RoleCode } from '@/shared/authContracts';
import {
  analyzeProfessionalTerminationImpact,
  validateAccessInvitationGrant,
  validateAuthorizedOperationalAssignment,
  validateMemberGovernanceUpdate,
  validateProfessionalLinkChange,
} from '@/src/domain/organization/organizationAndTeamRules';
import { buildRecurringTaskOccurrenceKey } from '@/src/domain/organization/remunerationAndTasksRules';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type {
  AccessInvitation,
  AccessInvitationStatus,
  AnnouncementTargetScope,
  EmployeeProfile,
  EmployeeStatus,
  EntityId,
  InternalAnnouncement,
  InternalTask,
  InternalTaskCategory,
  InternalTaskPriority,
  InternalTaskStatus,
  OrganizationTeam,
  Professional,
  ProfessionalExtendedProfile,
  ProfessionalLinkStatus,
  ProfessionalLinkType,
  ProfessionalOrgLink,
  RecurringTaskFrequency,
  RecurringTaskTemplate,
  RepositoryResult,
  StorageSchemaV1,
  TeamMemberRef,
} from '@/src/types/models';

export interface CreateExtendedProfessionalInput {
  name: string;
  profession: string;
  isCustomProfession?: boolean;
  specialties: string[];
  practiceAreas?: string[];
  council: string;
  councilStateUf?: string;
  registrationNumber: string;
  phone: string;
  email: string;
  linkType: ProfessionalLinkType;
  startDate: string;
  serviceLocationIds?: EntityId[];
  availableProcedureIds?: EntityId[];
  agendaProfileNotes?: string;
  administrativeNotes?: string;
  effectivePermissions?: readonly PermissionCode[];
}

export interface CreateEmployeeInput {
  fullName: string;
  jobTitle: string;
  phone: string;
  email: string;
  startDate: string;
  declaredLinkType: string;
  serviceLocationId?: EntityId;
  departmentId?: EntityId;
  managerName?: string;
  hasAppAccess: boolean;
  notes?: string;
}

export interface CreateTeamInput {
  name: string;
  category: string;
  serviceLocationId?: EntityId;
  departmentId?: EntityId;
  coordinatorName?: string;
  coordinatorPersonId?: EntityId;
  members: TeamMemberRef[];
  notes?: string;
}

export interface CreateAccessInvitationInput {
  inviteeName: string;
  inviteeEmail: string;
  targetKind: 'professional' | 'employee' | 'external';
  targetEntityId?: EntityId;
  roleCode: RoleCode;
  clinicScopeIds?: EntityId[];
  hasClinicalCareLink: boolean;
  actorRoleCode: RoleCode;
  actorPermissions: readonly PermissionCode[];
  actorUserId: EntityId;
  actorName: string;
  notes?: string;
}

export interface CreateInternalTaskInput {
  category: InternalTaskCategory;
  title: string;
  description: string;
  responsibleKind: 'professional' | 'employee' | 'user';
  responsibleId?: EntityId;
  responsibleName: string;
  dueDate: string;
  priority: InternalTaskPriority;
  serviceLocationId?: EntityId;
  teamId?: EntityId;
  relatedEntityType?: InternalTask['relatedEntityType'];
  relatedEntityId?: EntityId;
  relatedEntityLabel?: string;
  notes?: string;
  effectivePermissions?: readonly PermissionCode[];
}

export interface CreateRecurringTaskTemplateInput {
  category: InternalTaskCategory;
  title: string;
  description: string;
  responsibleName: string;
  responsibleId?: EntityId;
  teamId?: EntityId;
  frequency: RecurringTaskFrequency;
  priority: InternalTaskPriority;
}

export interface CreateInternalAnnouncementInput {
  title: string;
  body: string;
  targetScope: AnnouncementTargetScope;
  targetUnitId?: EntityId;
  targetTeamId?: EntityId;
  authorizedRoles?: RoleCode[];
  validUntil: string;
  authorUserId: EntityId;
  authorName: string;
}

async function readStoreGuarded(): Promise<RepositoryResult<StorageSchemaV1>> {
  const modeErr = getIncompatibleCrossModuleWriteError('Equipe, Profissionais e Tarefas');
  if (modeErr) return { ok: false, error: modeErr };
  const res = await clinicStoreRepository.getStore();
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error ?? 'Erro ao carregar dados de equipe.' };
  }
  return { ok: true, data: res.data };
}

export const teamService = {
  async createExtendedProfessional(input: CreateExtendedProfessionalInput): Promise<
    RepositoryResult<{
      professional: Professional;
      extendedProfile: ProfessionalExtendedProfile;
      orgLink: ProfessionalOrgLink;
    }>
  > {
    if (
      input.effectivePermissions &&
      !input.effectivePermissions.includes('professionals.manage') &&
      !input.effectivePermissions.includes('users.manage')
    ) {
      return { ok: false, error: 'Permissão insuficiente para cadastrar profissionais.' };
    }
    if (!input.name.trim()) return { ok: false, error: 'Informe o nome completo do profissional.' };
    if (!input.profession.trim()) return { ok: false, error: 'Informe a profissão.' };
    if (!input.council.trim() || !input.registrationNumber.trim()) {
      return { ok: false, error: 'Informe o conselho profissional e o registro demonstrativo.' };
    }

    const linkCheck = validateProfessionalLinkChange({
      existingLinks: [],
      nextStartDate: input.startDate,
    });
    if (!linkCheck.valid) return { ok: false, error: linkCheck.error };

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const nowIso = new Date().toISOString();
    const profId = generateUuid();
    const normalizedSpecs = input.specialties.map((s) => s.trim()).filter(Boolean);

    const professional: Professional = {
      id: profId,
      organizationId: orgId,
      clinicId,
      name: input.name.trim(),
      category: input.profession.trim(),
      specialty: normalizedSpecs[0] ?? 'Geral',
      council: input.council.trim(),
      registrationNumber: input.registrationNumber.trim(),
      phone: input.phone.trim(),
      email: input.email.trim(),
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const extendedProfile: ProfessionalExtendedProfile = {
      id: generateUuid(),
      organizationId: orgId,
      professionalId: profId,
      professionalDisplayName: professional.name,
      profession: input.profession.trim(),
      isCustomProfession: input.isCustomProfession ?? false,
      specialties: normalizedSpecs.length > 0 ? normalizedSpecs : ['Geral'],
      practiceAreas: (input.practiceAreas ?? []).map((a) => a.trim()).filter(Boolean),
      councilStateUf: input.councilStateUf?.trim().toUpperCase() || undefined,
      registrationUnverified: true,
      serviceLocationIds: input.serviceLocationIds ?? [],
      availableProcedureIds: input.availableProcedureIds ?? [],
      agendaProfileNotes: input.agendaProfileNotes?.trim() || undefined,
      administrativeNotes: input.administrativeNotes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const orgLink: ProfessionalOrgLink = {
      id: generateUuid(),
      organizationId: orgId,
      professionalId: profId,
      clinicId,
      serviceLocationId: input.serviceLocationIds?.[0],
      linkType: input.linkType,
      startDate: input.startDate,
      status: 'ativo',
      notes: 'Vínculo registrado em modo demonstrativo.',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      professionals: [...store.professionals, professional],
      professionalExtendedProfiles: [
        ...(store.professionalExtendedProfiles ?? []),
        extendedProfile,
      ],
      professionalOrgLinks: [...(store.professionalOrgLinks ?? []), orgLink],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { professional, extendedProfile, orgLink } };
  },

  /**
   * Encerra ou suspende com segurança o vínculo do profissional:
   * - Preserva 100% de prontuários, evoluções, autoria e financeiro
   * - Lista agendamentos futuros para revisão manual (nunca transfere ou apaga)
   */
  async terminateOrSuspendProfessionalLink(input: {
    professionalId: EntityId;
    nextStatus: Extract<ProfessionalLinkStatus, 'suspenso' | 'encerrado'>;
    endDate: string;
    reason?: string;
    effectivePermissions?: readonly PermissionCode[];
  }): Promise<
    RepositoryResult<{
      link: ProfessionalOrgLink;
      pendingReviewAppointmentIds: EntityId[];
      preservesHistoryNotice: string;
    }>
  > {
    if (
      input.effectivePermissions &&
      !input.effectivePermissions.includes('professionals.manage') &&
      !input.effectivePermissions.includes('users.manage')
    ) {
      return {
        ok: false,
        error: 'Permissão insuficiente para suspender ou desativar vínculo profissional.',
      };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const prof = store.professionals.find(
      (p) => p.id === input.professionalId && p.organizationId === orgId
    );
    if (!prof) return { ok: false, error: 'Profissional não encontrado.' };

    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const impact = analyzeProfessionalTerminationImpact({
      professionalId: input.professionalId,
      appointments: store.appointments,
      referenceDateIso: todayIso,
    });

    const nowIso = new Date().toISOString();
    const existingLink = (store.professionalOrgLinks ?? []).find(
      (l) => l.professionalId === input.professionalId && l.organizationId === orgId
    );

    const updatedLink: ProfessionalOrgLink = existingLink
      ? {
          ...existingLink,
          status: input.nextStatus,
          endDate: input.endDate || todayIso,
          terminationReason: input.reason?.trim() || undefined,
          terminatedAt: nowIso,
          pendingReviewAppointmentIds: impact.futureAppointmentIds,
          updatedAt: nowIso,
        }
      : {
          id: generateUuid(),
          organizationId: orgId,
          professionalId: input.professionalId,
          clinicId: prof.clinicId,
          linkType: 'outro',
          startDate: prof.createdAt.slice(0, 10),
          endDate: input.endDate || todayIso,
          status: input.nextStatus,
          terminationReason: input.reason?.trim() || undefined,
          terminatedAt: nowIso,
          pendingReviewAppointmentIds: impact.futureAppointmentIds,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

    const nextLinks = existingLink
      ? (store.professionalOrgLinks ?? []).map((l) => (l.id === updatedLink.id ? updatedLink : l))
      : [...(store.professionalOrgLinks ?? []), updatedLink];

    const nextProfessionals = store.professionals.map((p) =>
      p.id === input.professionalId
        ? { ...p, active: false, updatedAt: nowIso }
        : p
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      professionals: nextProfessionals,
      professionalOrgLinks: nextLinks,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return {
      ok: true,
      data: {
        link: updatedLink,
        pendingReviewAppointmentIds: impact.futureAppointmentIds,
        preservesHistoryNotice: impact.preservesHistoryNotice,
      },
    };
  },

  /**
   * I013: Reativa profissional previamente suspenso/encerrado preservando todo histórico
   * de atendimentos, evoluções clínicas, documentos e vínculos anteriores.
   */
  async reactivateProfessionalLink(input: {
    professionalId: EntityId;
    reason?: string;
    effectivePermissions?: readonly PermissionCode[];
  }): Promise<RepositoryResult<{ professional: Professional; link: ProfessionalOrgLink }>> {
    if (
      input.effectivePermissions &&
      !input.effectivePermissions.includes('professionals.manage') &&
      !input.effectivePermissions.includes('users.manage')
    ) {
      return {
        ok: false,
        error: 'Permissão insuficiente para reativar vínculo profissional.',
      };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const prof = store.professionals.find(
      (p) => p.id === input.professionalId && p.organizationId === orgId
    );
    if (!prof) return { ok: false, error: 'Profissional não encontrado na organização ativa.' };

    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const updatedProf: Professional = {
      ...prof,
      active: true,
      updatedAt: nowIso,
    };

    const existingLink = (store.professionalOrgLinks ?? []).find(
      (l) => l.professionalId === input.professionalId && l.organizationId === orgId
    );
    const reactivatedLink: ProfessionalOrgLink = existingLink
      ? {
          ...existingLink,
          status: 'ativo',
          endDate: undefined,
          notes: input.reason?.trim()
            ? `${existingLink.notes ? `${existingLink.notes} | ` : ''}Reativado: ${input.reason.trim()}`
            : existingLink.notes,
          updatedAt: nowIso,
        }
      : {
          id: generateUuid(),
          organizationId: orgId,
          professionalId: prof.id,
          clinicId: prof.clinicId,
          linkType: 'outro',
          startDate: todayIso,
          status: 'ativo',
          notes: input.reason?.trim() || 'Vínculo reativado em ambiente demonstrativo.',
          createdAt: nowIso,
          updatedAt: nowIso,
        };

    const nextLinks = existingLink
      ? (store.professionalOrgLinks ?? []).map((l) =>
          l.id === reactivatedLink.id ? reactivatedLink : l
        )
      : [...(store.professionalOrgLinks ?? []), reactivatedLink];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      professionals: store.professionals.map((p) => (p.id === updatedProf.id ? updatedProf : p)),
      professionalOrgLinks: nextLinks,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { professional: updatedProf, link: reactivatedLink } };
  },

  /**
   * I013: Valida alteração de papel/status de membro (impede autoatribuição administrativa,
   * escalonamento de privilégios e desativação/rebaixamento do último administrador ativo).
   */
  validateOrganizationMemberRoleChange(input: {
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
    return validateMemberGovernanceUpdate(input);
  },

  async createEmployee(input: CreateEmployeeInput): Promise<RepositoryResult<EmployeeProfile>> {
    if (!input.fullName.trim()) return { ok: false, error: 'Informe o nome completo do colaborador.' };
    if (!input.jobTitle.trim()) return { ok: false, error: 'Informe o cargo ou função.' };

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();

    const employee: EmployeeProfile = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      serviceLocationId: input.serviceLocationId || undefined,
      departmentId: input.departmentId || undefined,
      fullName: input.fullName.trim(),
      jobTitle: input.jobTitle.trim(),
      phone: input.phone.trim(),
      email: input.email.trim(),
      startDate: input.startDate || getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone),
      declaredLinkType: input.declaredLinkType.trim() || 'Declarado (demo)',
      managerName: input.managerName?.trim() || undefined,
      status: 'ativo',
      hasAppAccess: input.hasAppAccess,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      employeeProfiles: [...(store.employeeProfiles ?? []), employee],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: employee };
  },

  async updateEmployeeStatus(
    employeeId: EntityId,
    status: EmployeeStatus
  ): Promise<RepositoryResult<EmployeeProfile>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.employeeProfiles ?? []).find(
      (e) => e.id === employeeId && e.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Colaborador não encontrado.' };

    const updated: EmployeeProfile = {
      ...existing,
      status,
      endDate:
        status === 'inativo'
          ? getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone)
          : existing.endDate,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      employeeProfiles: (store.employeeProfiles ?? []).map((e) =>
        e.id === updated.id ? updated : e
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createTeam(input: CreateTeamInput): Promise<RepositoryResult<OrganizationTeam>> {
    if (!input.name.trim()) return { ok: false, error: 'Informe o nome da equipe.' };
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const team: OrganizationTeam = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      serviceLocationId: input.serviceLocationId || undefined,
      departmentId: input.departmentId || undefined,
      name: input.name.trim(),
      category: input.category.trim() || 'Operacional',
      coordinatorName: input.coordinatorName?.trim() || undefined,
      coordinatorPersonId: input.coordinatorPersonId || undefined,
      members: input.members,
      active: true,
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      organizationTeams: [...(store.organizationTeams ?? []), team],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: team };
  },

  async addMemberToTeam(
    teamId: EntityId,
    member: Omit<TeamMemberRef, 'joinedAt'>
  ): Promise<RepositoryResult<OrganizationTeam>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.organizationTeams ?? []).find(
      (t) => t.id === teamId && t.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Equipe não encontrada.' };

    if (existing.members.some((m) => m.personId === member.personId && m.kind === member.kind)) {
      return { ok: false, error: 'Esta pessoa já integra a equipe selecionada.' };
    }

    const nowIso = new Date().toISOString();
    const updated: OrganizationTeam = {
      ...existing,
      members: [...existing.members, { ...member, joinedAt: nowIso }],
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      organizationTeams: (store.organizationTeams ?? []).map((t) =>
        t.id === updated.id ? updated : t
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createAccessInvitation(
    input: CreateAccessInvitationInput
  ): Promise<RepositoryResult<AccessInvitation>> {
    if (!input.inviteeName.trim()) {
      return { ok: false, error: 'Informe o nome do convidado.' };
    }

    const rbacCheck = validateAccessInvitationGrant({
      actorRoleCode: input.actorRoleCode,
      actorPermissions: input.actorPermissions,
      targetRoleCode: input.roleCode,
      targetHasClinicalCareLink: input.hasClinicalCareLink,
      inviteeEmail: input.inviteeEmail,
    });
    if (!rbacCheck.allowed) {
      return { ok: false, error: rbacCheck.error };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);

    const invitation: AccessInvitation = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      inviteeName: input.inviteeName.trim(),
      inviteeEmail: input.inviteeEmail.trim().toLowerCase(),
      targetKind: input.targetKind,
      targetEntityId: input.targetEntityId,
      roleCode: input.roleCode,
      clinicScopeIds:
        input.clinicScopeIds && input.clinicScopeIds.length > 0
          ? input.clinicScopeIds
          : [store.selectedClinicId],
      hasClinicalCareLink: input.hasClinicalCareLink,
      status: 'pendente',
      invitedByUserId: input.actorUserId,
      invitedByName: input.actorName,
      expiresAt: addDaysToIsoDate(todayIso, 7),
      demoOnlyNotice:
        'Convite exclusivamente demonstrativo — nenhum e-mail real foi enviado.',
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      accessInvitations: [...(store.accessInvitations ?? []), invitation],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: invitation };
  },

  async updateAccessInvitationStatus(
    invitationId: EntityId,
    status: AccessInvitationStatus
  ): Promise<RepositoryResult<AccessInvitation>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.accessInvitations ?? []).find(
      (i) => i.id === invitationId && i.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Convite demonstrativo não encontrado.' };

    const updated: AccessInvitation = {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      accessInvitations: (store.accessInvitations ?? []).map((i) =>
        i.id === updated.id ? updated : i
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createInternalTask(input: CreateInternalTaskInput): Promise<RepositoryResult<InternalTask>> {
    if (
      input.effectivePermissions &&
      !input.effectivePermissions.includes('tasks.manage') &&
      !input.effectivePermissions.includes('teams.manage')
    ) {
      return { ok: false, error: 'Permissão insuficiente para criar ou atribuir tarefas operacionais.' };
    }
    if (!input.title.trim()) return { ok: false, error: 'Informe o título da tarefa.' };
    if (!input.dueDate) return { ok: false, error: 'Informe o prazo da tarefa.' };

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    const assignedProfessional =
      input.responsibleKind === 'professional' && input.responsibleId
        ? store.professionals.find((p) => p.id === input.responsibleId)
        : undefined;
    if (input.responsibleKind === 'professional' && input.responsibleId && !assignedProfessional) {
      return {
        ok: false,
        error: 'Operação bloqueada: profissional responsável não encontrado na organização ativa.',
      };
    }

    const assignedEmployee =
      input.responsibleKind === 'employee' && input.responsibleId
        ? (store.employeeProfiles ?? []).find((e) => e.id === input.responsibleId)
        : undefined;
    if (input.responsibleKind === 'employee' && input.responsibleId && !assignedEmployee) {
      return {
        ok: false,
        error: 'Operação bloqueada: colaborador responsável não encontrado na organização ativa.',
      };
    }

    const assignedLocation = input.serviceLocationId
      ? (store.serviceLocations ?? []).find((l) => l.id === input.serviceLocationId)
      : undefined;
    if (input.serviceLocationId && !assignedLocation) {
      return {
        ok: false,
        error: 'Operação bloqueada: local de atendimento informado não existe na organização ativa.',
      };
    }

    const profProfile = assignedProfessional
      ? (store.professionalExtendedProfiles ?? []).find(
          (ep) => ep.professionalId === assignedProfessional.id && ep.organizationId === orgId
        )
      : undefined;

    const assignmentCheck = validateAuthorizedOperationalAssignment({
      activeOrganizationId: orgId,
      activeClinicId: store.selectedClinicId,
      professional: assignedProfessional,
      professionalExtendedProfile: profProfile,
      employee: assignedEmployee,
      serviceLocation: assignedLocation,
    });
    if (!assignmentCheck.valid) {
      return { ok: false, error: assignmentCheck.error };
    }

    const nowIso = new Date().toISOString();

    const task: InternalTask = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId: store.selectedClinicId,
      serviceLocationId: input.serviceLocationId || undefined,
      teamId: input.teamId || undefined,
      category: input.category,
      title: input.title.trim(),
      description: input.description.trim(),
      responsibleKind: input.responsibleKind,
      responsibleId: input.responsibleId,
      responsibleName: input.responsibleName.trim() || 'Não atribuído',
      dueDate: input.dueDate,
      priority: input.priority,
      relatedEntityType: input.relatedEntityType,
      relatedEntityId: input.relatedEntityId,
      relatedEntityLabel: input.relatedEntityLabel,
      status: 'pendente',
      notes: input.notes?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      internalTasks: [...(store.internalTasks ?? []), task],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: task };
  },

  async updateInternalTaskStatus(
    taskId: EntityId,
    status: InternalTaskStatus
  ): Promise<RepositoryResult<InternalTask>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.internalTasks ?? []).find(
      (t) => t.id === taskId && t.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Tarefa não encontrada.' };

    const nowIso = new Date().toISOString();
    const updated: InternalTask = {
      ...existing,
      status,
      completedAt: status === 'concluida' ? nowIso : undefined,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      internalTasks: (store.internalTasks ?? []).map((t) => (t.id === updated.id ? updated : t)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createRecurringTaskTemplate(
    input: CreateRecurringTaskTemplateInput
  ): Promise<RepositoryResult<RecurringTaskTemplate>> {
    if (!input.title.trim()) return { ok: false, error: 'Informe o título da tarefa recorrente.' };
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();

    const template: RecurringTaskTemplate = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      teamId: input.teamId || undefined,
      category: input.category,
      title: input.title.trim(),
      description: input.description.trim(),
      responsibleName: input.responsibleName.trim() || 'Equipe operacional',
      responsibleId: input.responsibleId,
      frequency: input.frequency,
      priority: input.priority,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      recurringTaskTemplates: [...(store.recurringTaskTemplates ?? []), template],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: template };
  },

  /**
   * Gera a ocorrência da tarefa recorrente para o período da data informada
   * de forma estritamente idempotente (`occurrenceKey` determinística).
   */
  async materializeRecurringTask(
    templateId: EntityId,
    referenceDateIso?: string
  ): Promise<RepositoryResult<{ task: InternalTask; alreadyExisted: boolean }>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const template = (store.recurringTaskTemplates ?? []).find(
      (t) => t.id === templateId && t.organizationId === orgId
    );
    if (!template) return { ok: false, error: 'Modelo de tarefa recorrente não encontrado.' };
    if (!template.active) return { ok: false, error: 'Modelo de tarefa recorrente está inativo.' };

    const refDate = referenceDateIso || getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const occurrenceKey = buildRecurringTaskOccurrenceKey(template.id, template.frequency, refDate);

    const existingOccurrence = (store.internalTasks ?? []).find(
      (t) => t.organizationId === orgId && t.occurrenceKey === occurrenceKey
    );
    if (existingOccurrence) {
      return { ok: true, data: { task: existingOccurrence, alreadyExisted: true } };
    }

    const nowIso = new Date().toISOString();
    const task: InternalTask = {
      id: generateUuid(),
      organizationId: orgId,
      clinicId: template.clinicId ?? store.selectedClinicId,
      teamId: template.teamId,
      category: template.category,
      title: template.title,
      description: template.description,
      responsibleKind: 'employee',
      responsibleId: template.responsibleId,
      responsibleName: template.responsibleName,
      dueDate: refDate,
      priority: template.priority,
      status: 'pendente',
      recurrenceTemplateId: template.id,
      occurrenceKey,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const nextTemplates = (store.recurringTaskTemplates ?? []).map((t) =>
      t.id === template.id
        ? { ...t, lastGeneratedOccurrenceKey: occurrenceKey, lastGeneratedAt: nowIso, updatedAt: nowIso }
        : t
    );

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      internalTasks: [...(store.internalTasks ?? []), task],
      recurringTaskTemplates: nextTemplates,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    return { ok: true, data: { task, alreadyExisted: false } };
  },

  async createInternalAnnouncement(
    input: CreateInternalAnnouncementInput
  ): Promise<RepositoryResult<InternalAnnouncement>> {
    if (!input.title.trim() || !input.body.trim()) {
      return { ok: false, error: 'Informe título e conteúdo do aviso administrativo.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();

    const announcement: InternalAnnouncement = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      title: input.title.trim(),
      body: input.body.trim(),
      targetScope: input.targetScope,
      targetUnitId: input.targetUnitId,
      targetTeamId: input.targetTeamId,
      authorizedRoles: input.authorizedRoles,
      validUntil: input.validUntil,
      authorUserId: input.authorUserId,
      authorName: input.authorName,
      readByUserIds: [input.authorUserId],
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      internalAnnouncements: [...(store.internalAnnouncements ?? []), announcement],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: announcement };
  },

  async markAnnouncementRead(
    announcementId: EntityId,
    userId: EntityId
  ): Promise<RepositoryResult<InternalAnnouncement>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.internalAnnouncements ?? []).find(
      (a) => a.id === announcementId && a.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Aviso administrativo não encontrado.' };

    const readSet = new Set(existing.readByUserIds);
    readSet.add(userId);
    const updated: InternalAnnouncement = {
      ...existing,
      readByUserIds: Array.from(readSet),
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      internalAnnouncements: (store.internalAnnouncements ?? []).map((a) =>
        a.id === updated.id ? updated : a
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },
};
