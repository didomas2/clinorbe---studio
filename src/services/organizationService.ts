import type { PermissionCode } from '@/shared/authContracts';
import {
  ONBOARDING_PRESET_DEFINITIONS,
  upsertIsolatedUserPreference,
  validateOrganizationProfileInput,
} from '@/src/domain/organization/organizationAndTeamRules';
import {
  analyzeLocationOrRoomInactivation,
} from '@/src/domain/organization/resourceAndScheduleRules';
import {
  buildOrganizationalCsvReport,
  OrganizationalCsvReportId,
} from '@/src/domain/organization/remunerationAndTasksRules';
import { downloadCsvFile } from '@/src/lib/csvExport';
import { getTodayIsoDate } from '@/src/lib/date';
import { DEFAULT_LOCALE_CONFIG } from '@/src/lib/locale';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import {
  isValidAgendaColorMode,
  isValidAgendaViewPreference,
  normalizeAgendaColorOverrides,
  normalizeAgendaVisibleFields,
  resolveAuthorizedServiceLocations,
} from '@/src/domain/agendaPreferencesRules';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type {
  AgendaColorMode,
  AgendaDisplayPreferences,
  AgendaPaletteKey,
  AgendaViewPreference,
  AgendaVisibleFields,
  ClinicDataSnapshot,
  Department,
  EntityId,
  OnboardingProfilePreset,
  OrganizationAdministrativePreferences,
  OrganizationBusinessModel,
  OrganizationProfile,
  RepositoryResult,
  ServiceLocation,
  ServiceLocationKind,
  ServiceLocationOwnership,
  StorageSchemaV1,
  UserWorkspacePreference,
} from '@/src/types/models';

export interface SaveOrganizationProfileInput {
  commercialName: string;
  legalName?: string;
  entityKind: 'profissional_autonomo' | 'pessoa_juridica';
  taxIdDemo?: string;
  taxIdKind?: 'cpf_demo' | 'cnpj_demo' | 'nao_informado';
  businessModel: OrganizationBusinessModel;
  customBusinessModelLabel?: string;
  requiresOwnPhysicalClinic: boolean;
  address?: string;
  phone?: string;
  email?: string;
  logoMonogram?: string;
  specialties: string[];
  administrativeResponsibleName?: string;
  technicalResponsibleName?: string;
  technicalResponsibleCouncil?: string;
  timezone?: string;
  adminPreferences?: Partial<OrganizationAdministrativePreferences>;
}

export interface CreateDepartmentInput {
  name: string;
  code?: string;
  description?: string;
  coordinatorName?: string;
}

export interface ServiceLocationInput {
  ownership: ServiceLocationOwnership;
  kind: ServiceLocationKind;
  name: string;
  internalCode?: string;
  address?: string;
  phone?: string;
  email?: string;
  responsibleName?: string;
  businessHours?: string;
  specialties: string[];
  linkedProfessionalIds?: EntityId[];
  costCenterId?: EntityId;
  careStructureProfileId?: EntityId;
  notes?: string;
}

export interface ApplyOnboardingWizardInput {
  preset: OnboardingProfilePreset;
  commercialName: string;
  legalName?: string;
  specialties?: string[];
  createFirstLocation?: {
    name: string;
    ownership: ServiceLocationOwnership;
    kind: ServiceLocationKind;
    address?: string;
  };
  createFirstRoomName?: string;
}

export interface SaveUserPreferenceInput {
  userId: EntityId;
  defaultUnitId?: EntityId;
  defaultServiceLocationId?: EntityId;
  defaultAgendaView: AgendaViewPreference;
  preferredDashboardProfile?: UserWorkspacePreference['preferredDashboardProfile'];
  pinnedShortcuts: string[];
  compactNavigation?: boolean;
  agendaPreferences?: AgendaDisplayPreferences;
}

export interface SaveAgendaPreferencesInput {
  userId: EntityId;
  defaultAgendaView?: AgendaViewPreference;
  selectedLocationId?: string;
  colorBy?: AgendaColorMode;
  colorOverrides?: Record<string, AgendaPaletteKey>;
  visibleFields?: Partial<AgendaVisibleFields>;
}

async function readStoreGuarded(): Promise<RepositoryResult<StorageSchemaV1>> {
  const modeErr = getIncompatibleCrossModuleWriteError('Gestão Organizacional e Unidades');
  if (modeErr) return { ok: false, error: modeErr };
  const res = await clinicStoreRepository.getStore();
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error ?? 'Erro ao carregar dados organizacionais.' };
  }
  return { ok: true, data: res.data };
}

export const organizationService = {
  async saveOrganizationProfile(
    input: SaveOrganizationProfileInput
  ): Promise<RepositoryResult<OrganizationProfile>> {
    const validation = validateOrganizationProfileInput(input);
    if (!validation.valid) {
      return { ok: false, error: validation.error };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();
    const existingList = store.organizationProfiles ?? [];
    const existing = existingList.find((p) => p.organizationId === orgId);

    const profile: OrganizationProfile = {
      id: existing?.id ?? generateUuid(),
      organizationId: orgId,
      commercialName: input.commercialName.trim(),
      legalName: input.legalName?.trim() || undefined,
      entityKind: input.entityKind,
      taxIdDemo: input.taxIdDemo?.trim() || undefined,
      taxIdKind: input.taxIdKind ?? 'nao_informado',
      businessModel: input.businessModel,
      customBusinessModelLabel: input.customBusinessModelLabel?.trim() || undefined,
      requiresOwnPhysicalClinic:
        input.entityKind === 'profissional_autonomo' ? false : input.requiresOwnPhysicalClinic,
      address: input.address?.trim() || undefined,
      phone: input.phone?.trim() || undefined,
      email: input.email?.trim() || undefined,
      logoMonogram:
        input.logoMonogram?.trim().slice(0, 3).toUpperCase() ||
        input.commercialName.trim().slice(0, 2).toUpperCase(),
      specialties: input.specialties.map((s) => s.trim()).filter(Boolean),
      administrativeResponsibleName: input.administrativeResponsibleName?.trim() || undefined,
      technicalResponsibleName: input.technicalResponsibleName?.trim() || undefined,
      technicalResponsibleCouncil: input.technicalResponsibleCouncil?.trim() || undefined,
      timezone: input.timezone?.trim() || DEFAULT_LOCALE_CONFIG.defaultTimezone,
      currency: 'BRL',
      locale: 'pt-BR',
      adminPreferences: {
        requireDepartmentOnEmployees:
          input.adminPreferences?.requireDepartmentOnEmployees ??
          existing?.adminPreferences.requireDepartmentOnEmployees ??
          false,
        enableTeamsModule:
          input.adminPreferences?.enableTeamsModule ??
          existing?.adminPreferences.enableTeamsModule ??
          true,
        enableMultiLocationSchedule:
          input.adminPreferences?.enableMultiLocationSchedule ??
          existing?.adminPreferences.enableMultiLocationSchedule ??
          true,
        defaultAppointmentDurationMinutes:
          input.adminPreferences?.defaultAppointmentDurationMinutes ??
          existing?.adminPreferences.defaultAppointmentDurationMinutes ??
          45,
        allowExternalServiceLocations:
          input.adminPreferences?.allowExternalServiceLocations ??
          existing?.adminPreferences.allowExternalServiceLocations ??
          true,
      },
      onboardingCompleted: existing?.onboardingCompleted ?? true,
      onboardingPreset: existing?.onboardingPreset,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    const nextProfiles = existing
      ? existingList.map((p) => (p.id === profile.id ? profile : p))
      : [...existingList, profile];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      organizationProfiles: nextProfiles,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: profile };
  },

  /**
   * Executa o assistente de configuração inicial de forma não destrutiva.
   * Suporta profissional autônomo sem exigir clínica própria, departamentos ou funcionários.
   */
  async applyOnboardingWizard(input: ApplyOnboardingWizardInput): Promise<
    RepositoryResult<{
      profile: OrganizationProfile;
      createdLocation?: ServiceLocation;
    }>
  > {
    if (!input.commercialName.trim()) {
      return { ok: false, error: 'Informe o nome comercial ou nome do profissional.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const nowIso = new Date().toISOString();
    const presetDef = ONBOARDING_PRESET_DEFINITIONS[input.preset];
    const existingList = store.organizationProfiles ?? [];
    const existing = existingList.find((p) => p.organizationId === orgId);

    const profile: OrganizationProfile = {
      id: existing?.id ?? generateUuid(),
      organizationId: orgId,
      commercialName: input.commercialName.trim(),
      legalName: input.legalName?.trim() || existing?.legalName,
      entityKind: presetDef.entityKind,
      taxIdDemo: existing?.taxIdDemo,
      taxIdKind: existing?.taxIdKind ?? 'nao_informado',
      businessModel: presetDef.businessModel,
      requiresOwnPhysicalClinic: presetDef.requiresOwnPhysicalClinic,
      address: existing?.address,
      phone: existing?.phone,
      email: existing?.email,
      logoMonogram: input.commercialName.trim().slice(0, 2).toUpperCase(),
      specialties:
        input.specialties && input.specialties.length > 0
          ? input.specialties
          : presetDef.defaultSpecialties,
      administrativeResponsibleName: existing?.administrativeResponsibleName,
      technicalResponsibleName: existing?.technicalResponsibleName,
      technicalResponsibleCouncil: existing?.technicalResponsibleCouncil,
      timezone: existing?.timezone ?? DEFAULT_LOCALE_CONFIG.defaultTimezone,
      currency: 'BRL',
      locale: 'pt-BR',
      adminPreferences: {
        requireDepartmentOnEmployees: false,
        enableTeamsModule: presetDef.enableTeamsModule,
        enableMultiLocationSchedule: presetDef.enableMultiLocationSchedule,
        defaultAppointmentDurationMinutes: presetDef.defaultDurationMinutes,
        allowExternalServiceLocations: true,
      },
      onboardingCompleted: true,
      onboardingPreset: input.preset,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    const nextProfiles = existing
      ? existingList.map((p) => (p.id === profile.id ? profile : p))
      : [...existingList, profile];

    let nextLocations = store.serviceLocations ?? [];
    let nextRooms = store.careRooms ?? [];
    let createdLocation: ServiceLocation | undefined;

    if (input.createFirstLocation && input.createFirstLocation.name.trim()) {
      const codePrefix = input.createFirstLocation.ownership === 'unidade_propria' ? 'UNI' : 'EXT';
      const nextNum = nextLocations.length + 1;
      createdLocation = {
        id: generateUuid(),
        organizationId: orgId,
        clinicId:
          input.createFirstLocation.ownership === 'unidade_propria'
            ? store.selectedClinicId
            : undefined,
        ownership: input.createFirstLocation.ownership,
        kind: input.createFirstLocation.kind,
        name: input.createFirstLocation.name.trim(),
        internalCode: `${codePrefix}-${String(nextNum).padStart(3, '0')}`,
        address: input.createFirstLocation.address?.trim() || undefined,
        specialties: profile.specialties,
        linkedProfessionalIds: store.professionals.map((p) => p.id),
        isolateRecordsFromExternalOwner: true,
        notes: 'Criado via assistente de configuração inicial (não destrutivo).',
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextLocations = [...nextLocations, createdLocation];

      if (input.createFirstRoomName && input.createFirstRoomName.trim()) {
        nextRooms = [
          ...nextRooms,
          {
            id: generateUuid(),
            organizationId: orgId,
            serviceLocationId: createdLocation.id,
            clinicId: createdLocation.clinicId,
            name: input.createFirstRoomName.trim(),
            roomType: 'consultorio',
            capacity: 1,
            exclusive: true,
            active: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ];
      }
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      organizationProfiles: nextProfiles,
      serviceLocations: nextLocations,
      careRooms: nextRooms,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: { profile, createdLocation } };
  },

  async createDepartment(input: CreateDepartmentInput): Promise<RepositoryResult<Department>> {
    if (!input.name.trim()) {
      return { ok: false, error: 'Informe o nome do departamento.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const dept: Department = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      name: input.name.trim(),
      code:
        input.code?.trim().toUpperCase() ||
        `DEP-${String((store.departments ?? []).length + 1).padStart(2, '0')}`,
      description: input.description?.trim() || undefined,
      coordinatorName: input.coordinatorName?.trim() || undefined,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      departments: [...(store.departments ?? []), dept],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: dept };
  },

  async toggleDepartmentActive(departmentId: EntityId): Promise<RepositoryResult<Department>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.departments ?? []).find(
      (d) => d.id === departmentId && d.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Departamento não encontrado.' };

    const updated: Department = {
      ...existing,
      active: !existing.active,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      departments: (store.departments ?? []).map((d) => (d.id === updated.id ? updated : d)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async createServiceLocation(
    input: ServiceLocationInput
  ): Promise<RepositoryResult<ServiceLocation>> {
    if (!input.name.trim()) {
      return { ok: false, error: 'Informe o nome da unidade ou local de atendimento.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const list = store.serviceLocations ?? [];
    const prefix = input.ownership === 'unidade_propria' ? 'UNI' : 'EXT';

    const loc: ServiceLocation = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: input.ownership === 'unidade_propria' ? store.selectedClinicId : undefined,
      ownership: input.ownership,
      kind: input.kind,
      name: input.name.trim(),
      internalCode:
        input.internalCode?.trim().toUpperCase() ||
        `${prefix}-${String(list.length + 1).padStart(3, '0')}`,
      address: input.address?.trim() || undefined,
      phone: input.phone?.trim() || undefined,
      email: input.email?.trim() || undefined,
      responsibleName: input.responsibleName?.trim() || undefined,
      businessHours: input.businessHours?.trim() || undefined,
      specialties: input.specialties.map((s) => s.trim()).filter(Boolean),
      linkedProfessionalIds: input.linkedProfessionalIds ?? [],
      costCenterId: input.costCenterId || undefined,
      careStructureProfileId: input.careStructureProfileId || undefined,
      // Locais externos SEMPRE mantêm isolamento estrito de dados clínicos e financeiros
      isolateRecordsFromExternalOwner: true,
      notes: input.notes?.trim() || undefined,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      serviceLocations: [...list, loc],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: loc };
  },

  async inactivateServiceLocation(
    locationId: EntityId
  ): Promise<
    RepositoryResult<{
      location: ServiceLocation;
      historicalRecordsCount: number;
      futureReservationsCount: number;
      notice: string;
    }>
  > {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.serviceLocations ?? []).find(
      (l) => l.id === locationId && l.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Unidade ou local de atendimento não encontrado.' };

    const todayIso = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const impact = analyzeLocationOrRoomInactivation({
      entityKind: 'location',
      entityId: locationId,
      todayIso,
      appointments: store.appointments,
      reservations: store.resourceReservations ?? [],
    });

    const updated: ServiceLocation = {
      ...existing,
      active: false,
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      serviceLocations: (store.serviceLocations ?? []).map((l) =>
        l.id === updated.id ? updated : l
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return {
      ok: true,
      data: {
        location: updated,
        historicalRecordsCount: impact.historicalRecordsCount,
        futureReservationsCount: impact.futureReservationsCount,
        notice: impact.preservesHistoryNotice,
      },
    };
  },

  async reactivateServiceLocation(locationId: EntityId): Promise<RepositoryResult<ServiceLocation>> {
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const existing = (store.serviceLocations ?? []).find(
      (l) => l.id === locationId && l.organizationId === store.selectedOrganizationId
    );
    if (!existing) return { ok: false, error: 'Local não encontrado.' };

    const updated: ServiceLocation = {
      ...existing,
      active: true,
      updatedAt: new Date().toISOString(),
    };
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      serviceLocations: (store.serviceLocations ?? []).map((l) =>
        l.id === updated.id ? updated : l
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  /**
   * I013: Vincula um profissional ativo a múltiplos locais de atendimento autorizados
   * (unidades próprias e/ou clínicas parceiras externas), preservando isolamento por organização.
   */
  async assignProfessionalServiceLocations(input: {
    professionalId: EntityId;
    serviceLocationIds: EntityId[];
    effectivePermissions?: readonly PermissionCode[];
  }): Promise<
    RepositoryResult<{
      professionalId: EntityId;
      serviceLocationIds: EntityId[];
      ownedClinicCount: number;
      externalPartnerLocationCount: number;
    }>
  > {
    if (
      input.effectivePermissions &&
      !input.effectivePermissions.includes('professionals.manage') &&
      !input.effectivePermissions.includes('units.manage') &&
      !input.effectivePermissions.includes('organization.manage')
    ) {
      return {
        ok: false,
        error: 'Permissão insuficiente para configurar locais de atendimento de profissionais.',
      };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };
    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;

    const prof = store.professionals.find(
      (p) => p.id === input.professionalId && p.organizationId === orgId
    );
    if (!prof) {
      return { ok: false, error: 'Profissional não encontrado na organização ativa.' };
    }
    if (!prof.active) {
      return {
        ok: false,
        error: 'Profissional inativo não pode receber novos locais de atendimento.',
      };
    }

    const uniqueIds = Array.from(new Set(input.serviceLocationIds.filter(Boolean)));
    const orgLocations = (store.serviceLocations ?? []).filter((l) => l.organizationId === orgId);
    const resolvedLocations: ServiceLocation[] = [];

    for (const locId of uniqueIds) {
      const loc = orgLocations.find((l) => l.id === locId);
      if (!loc) {
        return {
          ok: false,
          error: `Local de atendimento "${locId}" não encontrado na organização ativa.`,
        };
      }
      if (!loc.active) {
        return {
          ok: false,
          error: `O local "${loc.name}" está inativo e não pode ser vinculado.`,
        };
      }
      resolvedLocations.push(loc);
    }

    const nowIso = new Date().toISOString();
    const updatedLocations = (store.serviceLocations ?? []).map((loc) => {
      if (loc.organizationId !== orgId) return loc;
      const shouldLink = uniqueIds.includes(loc.id);
      const hasLink = (loc.linkedProfessionalIds ?? []).includes(prof.id);
      if (shouldLink && !hasLink) {
        return {
          ...loc,
          linkedProfessionalIds: [...(loc.linkedProfessionalIds ?? []), prof.id],
          updatedAt: nowIso,
        };
      }
      if (!shouldLink && hasLink) {
        return {
          ...loc,
          linkedProfessionalIds: (loc.linkedProfessionalIds ?? []).filter((id) => id !== prof.id),
          updatedAt: nowIso,
        };
      }
      return loc;
    });

    const existingProfiles = store.professionalExtendedProfiles ?? [];
    const hasProfile = existingProfiles.some(
      (ep) => ep.professionalId === prof.id && ep.organizationId === orgId
    );
    const updatedProfiles = hasProfile
      ? existingProfiles.map((ep) =>
          ep.professionalId === prof.id && ep.organizationId === orgId
            ? { ...ep, serviceLocationIds: uniqueIds, updatedAt: nowIso }
            : ep
        )
      : [
          ...existingProfiles,
          {
            id: generateUuid(),
            organizationId: orgId,
            professionalId: prof.id,
            professionalDisplayName: prof.name,
            profession: prof.category,
            isCustomProfession: false,
            specialties: [prof.specialty || 'Geral'],
            practiceAreas: [],
            registrationUnverified: true as const,
            serviceLocationIds: uniqueIds,
            availableProcedureIds: [],
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      serviceLocations: updatedLocations,
      professionalExtendedProfiles: updatedProfiles,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };

    const ownedClinicCount = resolvedLocations.filter(
      (l) => l.ownership === 'unidade_propria'
    ).length;
    const externalPartnerLocationCount = resolvedLocations.length - ownedClinicCount;

    return {
      ok: true,
      data: {
        professionalId: prof.id,
        serviceLocationIds: uniqueIds,
        ownedClinicCount,
        externalPartnerLocationCount,
      },
    };
  },

  async saveUserWorkspacePreference(
    input: SaveUserPreferenceInput
  ): Promise<RepositoryResult<UserWorkspacePreference>> {
    if (!input.userId.trim()) {
      return { ok: false, error: 'Identificador de usuário obrigatório para preferências individuais.' };
    }
    if (!isValidAgendaViewPreference(input.defaultAgendaView)) {
      return { ok: false, error: 'Visualização padrão da agenda inválida.' };
    }
    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const authorizedLocations = resolveAuthorizedServiceLocations({
      serviceLocations: store.serviceLocations,
      organizationId: orgId,
      clinicId,
      includeInactive: false,
    });
    const authorizedLocationIds = new Set(authorizedLocations.map((l) => l.id));

    if (input.defaultServiceLocationId && !authorizedLocationIds.has(input.defaultServiceLocationId)) {
      return {
        ok: false,
        error: 'Local de atendimento padrão selecionado não está autorizado para a organização/clínica ativa.',
      };
    }

    const nowIso = new Date().toISOString();
    const existing = (store.userWorkspacePreferences ?? []).find(
      (p) => p.organizationId === orgId && p.userId === input.userId
    );

    let nextAgendaPreferences = existing?.agendaPreferences;
    if (input.agendaPreferences !== undefined) {
      const candidateLoc = input.agendaPreferences.selectedLocationId?.trim();
      if (candidateLoc && candidateLoc !== 'all' && !authorizedLocationIds.has(candidateLoc)) {
        return {
          ok: false,
          error: 'Filtro de local de atendimento não está autorizado para a organização/clínica ativa.',
        };
      }
      if (!isValidAgendaColorMode(input.agendaPreferences.colorBy)) {
        return { ok: false, error: 'Modo de coloração da agenda inválido.' };
      }
      nextAgendaPreferences = {
        selectedLocationId: candidateLoc && candidateLoc !== 'all' ? candidateLoc : 'all',
        colorBy: input.agendaPreferences.colorBy,
        colorOverrides: normalizeAgendaColorOverrides(input.agendaPreferences.colorOverrides),
        visibleFields: normalizeAgendaVisibleFields(input.agendaPreferences.visibleFields),
      };
    }

    const pref: UserWorkspacePreference = {
      id: existing?.id ?? generateUuid(),
      organizationId: orgId,
      userId: input.userId,
      defaultUnitId: input.defaultUnitId,
      defaultServiceLocationId: input.defaultServiceLocationId,
      defaultAgendaView: input.defaultAgendaView,
      preferredDashboardProfile: input.preferredDashboardProfile,
      pinnedShortcuts: input.pinnedShortcuts,
      compactNavigation: input.compactNavigation ?? false,
      ...(nextAgendaPreferences ? { agendaPreferences: nextAgendaPreferences } : {}),
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    const nextList = upsertIsolatedUserPreference(store.userWorkspacePreferences ?? [], pref);
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      userWorkspacePreferences: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: pref };
  },

  /**
   * Atualiza exclusivamente as preferências de exibição da Agenda para `(selectedOrganizationId, userId)`
   * preservando integralmente outras preferências do workspace (atalhos, perfil de dashboard, navegação compacta, unidade padrão).
   */
  async saveAgendaPreferences(
    input: SaveAgendaPreferencesInput
  ): Promise<RepositoryResult<UserWorkspacePreference>> {
    if (!input.userId.trim()) {
      return { ok: false, error: 'Identificador de usuário obrigatório para preferências da agenda.' };
    }
    if (input.defaultAgendaView !== undefined && !isValidAgendaViewPreference(input.defaultAgendaView)) {
      return { ok: false, error: 'Visualização padrão da agenda inválida.' };
    }
    if (input.colorBy !== undefined && !isValidAgendaColorMode(input.colorBy)) {
      return { ok: false, error: 'Critério de coloração da agenda inválido.' };
    }

    const storeRes = await readStoreGuarded();
    if (!storeRes.ok || !storeRes.data) return { ok: false, error: storeRes.error };

    const store = storeRes.data;
    const orgId = store.selectedOrganizationId;
    const clinicId = store.selectedClinicId;
    const authorizedLocations = resolveAuthorizedServiceLocations({
      serviceLocations: store.serviceLocations,
      organizationId: orgId,
      clinicId,
      includeInactive: false,
    });
    const authorizedLocationIds = new Set(authorizedLocations.map((l) => l.id));

    if (
      input.selectedLocationId !== undefined &&
      input.selectedLocationId !== 'all' &&
      input.selectedLocationId !== '' &&
      !authorizedLocationIds.has(input.selectedLocationId)
    ) {
      return {
        ok: false,
        error: 'Local de atendimento selecionado não está autorizado para o contexto ativo.',
      };
    }

    const nowIso = new Date().toISOString();
    const existing = (store.userWorkspacePreferences ?? []).find(
      (p) => p.organizationId === orgId && p.userId === input.userId
    );

    const prevAgenda = existing?.agendaPreferences;
    const nextSelectedLocation =
      input.selectedLocationId !== undefined
        ? input.selectedLocationId === '' || input.selectedLocationId === 'all'
          ? 'all'
          : input.selectedLocationId
        : prevAgenda?.selectedLocationId &&
            prevAgenda.selectedLocationId !== 'all' &&
            authorizedLocationIds.has(prevAgenda.selectedLocationId)
          ? prevAgenda.selectedLocationId
          : 'all';

    const nextAgendaPreferences: AgendaDisplayPreferences = {
      selectedLocationId: nextSelectedLocation,
      colorBy: input.colorBy ?? prevAgenda?.colorBy ?? 'status',
      colorOverrides:
        input.colorOverrides !== undefined
          ? normalizeAgendaColorOverrides(input.colorOverrides)
          : normalizeAgendaColorOverrides(prevAgenda?.colorOverrides),
      visibleFields: normalizeAgendaVisibleFields(
        input.visibleFields !== undefined
          ? { ...(prevAgenda?.visibleFields ?? {}), ...input.visibleFields }
          : prevAgenda?.visibleFields
      ),
    };

    const pref: UserWorkspacePreference = {
      id: existing?.id ?? generateUuid(),
      organizationId: orgId,
      userId: input.userId,
      defaultUnitId: existing?.defaultUnitId ?? clinicId,
      defaultServiceLocationId: existing?.defaultServiceLocationId,
      defaultAgendaView: input.defaultAgendaView ?? existing?.defaultAgendaView ?? 'week',
      preferredDashboardProfile: existing?.preferredDashboardProfile,
      pinnedShortcuts: existing?.pinnedShortcuts ?? ['/agenda', '/pacientes', '/organizacao'],
      compactNavigation: existing?.compactNavigation ?? false,
      agendaPreferences: nextAgendaPreferences,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    const nextList = upsertIsolatedUserPreference(store.userWorkspacePreferences ?? [], pref);
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      userWorkspacePreferences: nextList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: pref };
  },

  exportOrganizationalCsvReport(
    reportId: OrganizationalCsvReportId,
    snapshot: ClinicDataSnapshot
  ): { filename: string; rowsCount: number } {
    const dateTag = getTodayIsoDate(DEFAULT_LOCALE_CONFIG.defaultTimezone);
    const report = buildOrganizationalCsvReport(reportId, snapshot, dateTag);
    downloadCsvFile(report.filename, report.headers, report.rows);
    return { filename: report.filename, rowsCount: report.rows.length };
  },
};
