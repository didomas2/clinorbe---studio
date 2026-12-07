import type { PermissionCode } from '@/shared/authContracts';
import {
  ALL_EXECUTIVE_DASHBOARD_CARD_IDS,
  createDefaultExecutiveDashboardPreferences,
  createDefaultFavoriteReportIds,
  PROFILE_DEFAULT_CARDS,
} from '@/src/data/analyticsSeedData';
import { isDashboardCardAllowed } from '@/src/domain/analytics/executiveDashboardRules';
import { GOAL_METRIC_METADATA } from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import { upsertIsolatedUserPreference } from '@/src/domain/organization/organizationAndTeamRules';
import { isValidCivilDate } from '@/src/lib/date';
import { getIncompatibleCrossModuleWriteError } from '@/src/lib/persistenceMode';
import { generateUuid } from '@/src/lib/uuid';
import { clinicStoreRepository } from '@/src/repositories/persistenceAdapter';
import type {
  AnalyticsAlertState,
  AnalyticsReportId,
  ExecutiveDashboardCardId,
  ExecutiveDashboardPayerFilter,
  ExecutiveDashboardPreferences,
  ExecutiveProfileView,
  ManagerialGoal,
  ManagerialGoalDirection,
  ManagerialGoalMetricKey,
} from '@/src/types/analytics';
import type { EntityId, RepositoryResult, UserWorkspacePreference } from '@/src/types/models';

export interface SaveDashboardPreferencesContext {
  userId?: EntityId;
  organizationId?: EntityId;
  effectivePermissions?: readonly PermissionCode[];
}

export interface ManagerialGoalInput {
  title: string;
  metricKey: ManagerialGoalMetricKey;
  direction: ManagerialGoalDirection;
  targetValue: number;
  periodStart: string;
  periodEnd: string;
  professionalId?: EntityId;
  careStructureProfileId?: EntityId;
  notes?: string;
  active?: boolean;
}

export function validateManagerialGoalInput(input: ManagerialGoalInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.title.trim() || input.title.trim().length < 3) {
    errors.title = 'Informe um título descritivo com ao menos 3 caracteres.';
  }
  if (!GOAL_METRIC_METADATA[input.metricKey]) {
    errors.metricKey = 'Selecione um indicador válido para a meta.';
  }
  if (!Number.isFinite(input.targetValue) || input.targetValue < 0) {
    errors.targetValue = 'Informe um valor-alvo numérico igual ou maior que zero.';
  }
  const meta = GOAL_METRIC_METADATA[input.metricKey];
  if (meta?.unit === 'percent' && input.targetValue > 100) {
    errors.targetValue = 'Metas percentuais devem estar entre 0% e 100%.';
  }
  if (!isValidCivilDate(input.periodStart)) {
    errors.periodStart = 'Data inicial inválida.';
  }
  if (!isValidCivilDate(input.periodEnd)) {
    errors.periodEnd = 'Data final inválida.';
  }
  if (
    isValidCivilDate(input.periodStart) &&
    isValidCivilDate(input.periodEnd) &&
    input.periodStart > input.periodEnd
  ) {
    errors.periodEnd = 'A data final não pode ser anterior à data inicial.';
  }
  return errors;
}

export const analyticsService = {
  async saveDashboardPreferences(
    patch: Partial<{
      profileView: ExecutiveProfileView;
      visibleCardIds: ExecutiveDashboardCardId[];
      cardOrder: ExecutiveDashboardCardId[];
      defaultPeriodDays: 7 | 30 | 90;
      defaultServiceLocationId: EntityId | 'all';
      defaultPayerType: ExecutiveDashboardPayerFilter;
      applyProfileDefaults: boolean;
    }>,
    context?: SaveDashboardPreferencesContext
  ): Promise<RepositoryResult<ExecutiveDashboardPreferences>> {
    const modeErr = getIncompatibleCrossModuleWriteError('Preferências do Dashboard Executivo');
    if (modeErr) {
      return { ok: false, error: modeErr };
    }

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Erro ao carregar armazenamento.' };
    }
    const store = storeRes.data;
    const targetOrgId = context?.organizationId ?? store.selectedOrganizationId;
    if (targetOrgId !== store.selectedOrganizationId) {
      return {
        ok: false,
        error: 'Organização incompatível com o contexto ativo para salvar preferências.',
      };
    }

    const nowIso = new Date().toISOString();
    const existingUserPref = context?.userId
      ? (store.userWorkspacePreferences ?? []).find(
          (p) => p.organizationId === targetOrgId && p.userId === context.userId
        )
      : undefined;

    const current =
      existingUserPref?.dashboardPreferences ??
      store.executiveDashboardPrefs ??
      createDefaultExecutiveDashboardPreferences(nowIso);

    const nextProfile = patch.profileView ?? current.profileView;
    const rawVisible = patch.applyProfileDefaults
      ? [...PROFILE_DEFAULT_CARDS[nextProfile]]
      : (patch.visibleCardIds ?? current.visibleCardIds);

    const nextVisible = Array.from(
      new Set(
        rawVisible.filter(
          (id) =>
            ALL_EXECUTIVE_DASHBOARD_CARD_IDS.includes(id) &&
            isDashboardCardAllowed(id, context?.effectivePermissions)
        )
      )
    );

    const rawOrder = patch.cardOrder ?? current.cardOrder;
    const normalizedOrder: ExecutiveDashboardCardId[] = [
      ...rawOrder.filter((id) => ALL_EXECUTIVE_DASHBOARD_CARD_IDS.includes(id)),
      ...ALL_EXECUTIVE_DASHBOARD_CARD_IDS.filter((id) => !rawOrder.includes(id)),
    ];

    const validPeriodDays =
      patch.defaultPeriodDays === 7 || patch.defaultPeriodDays === 30 || patch.defaultPeriodDays === 90
        ? patch.defaultPeriodDays
        : current.defaultPeriodDays;

    const nextPayerType: ExecutiveDashboardPayerFilter =
      patch.defaultPayerType === 'particular' ||
      patch.defaultPayerType === 'convenio' ||
      patch.defaultPayerType === 'all'
        ? patch.defaultPayerType
        : (current.defaultPayerType ?? 'all');

    const updated: ExecutiveDashboardPreferences = {
      profileView: nextProfile,
      visibleCardIds: nextVisible,
      cardOrder: normalizedOrder,
      defaultPeriodDays: validPeriodDays,
      defaultServiceLocationId:
        patch.defaultServiceLocationId ?? current.defaultServiceLocationId ?? 'all',
      defaultPayerType: nextPayerType,
      updatedAt: nowIso,
    };

    if (context?.userId) {
      const nextWorkspacePref: UserWorkspacePreference = {
        id: existingUserPref?.id ?? generateUuid(),
        organizationId: targetOrgId,
        userId: context.userId,
        defaultUnitId: existingUserPref?.defaultUnitId ?? store.selectedClinicId,
        defaultServiceLocationId: existingUserPref?.defaultServiceLocationId,
        defaultAgendaView: existingUserPref?.defaultAgendaView ?? 'week',
        preferredDashboardProfile: nextProfile,
        pinnedShortcuts: existingUserPref?.pinnedShortcuts ?? ['/agenda', '/pacientes'],
        compactNavigation: existingUserPref?.compactNavigation ?? false,
        agendaPreferences: existingUserPref?.agendaPreferences,
        dashboardPreferences: updated,
        createdAt: existingUserPref?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      const nextList = upsertIsolatedUserPreference(
        store.userWorkspacePreferences ?? [],
        nextWorkspacePref
      );
      const saveRes = await clinicStoreRepository.saveStore({
        ...store,
        userWorkspacePreferences: nextList,
      });
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error };
      }
      return { ok: true, data: updated };
    }

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      executiveDashboardPrefs: updated,
    });
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error };
    }
    return { ok: true, data: updated };
  },

  async createManagerialGoal(
    input: ManagerialGoalInput
  ): Promise<RepositoryResult<ManagerialGoal>> {
    const errors = validateManagerialGoalInput(input);
    const firstErr = Object.values(errors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Erro ao carregar dados.' };
    }
    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const meta = GOAL_METRIC_METADATA[input.metricKey];

    const created: ManagerialGoal = {
      id: generateUuid(),
      organizationId: store.selectedOrganizationId,
      clinicId: store.selectedClinicId,
      title: input.title.trim(),
      metricKey: input.metricKey,
      direction: input.direction,
      targetValue:
        meta.unit === 'currency_cents' || meta.unit === 'integer'
          ? Math.round(input.targetValue)
          : Math.round(input.targetValue * 100) / 100,
      unit: meta.unit,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      professionalId: input.professionalId || undefined,
      careStructureProfileId: input.careStructureProfileId || undefined,
      notes: input.notes?.trim() || undefined,
      active: input.active ?? true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      managerialGoals: [...(store.managerialGoals ?? []), created],
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: created };
  },

  async updateManagerialGoal(
    goalId: EntityId,
    input: ManagerialGoalInput
  ): Promise<RepositoryResult<ManagerialGoal>> {
    const errors = validateManagerialGoalInput(input);
    const firstErr = Object.values(errors)[0];
    if (firstErr) return { ok: false, error: firstErr };

    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Erro ao carregar dados.' };
    }
    const store = storeRes.data;
    const existing = (store.managerialGoals ?? []).find((g) => g.id === goalId);
    if (!existing) {
      return { ok: false, error: 'Meta gerencial não encontrada.' };
    }

    const nowIso = new Date().toISOString();
    const meta = GOAL_METRIC_METADATA[input.metricKey];
    const updated: ManagerialGoal = {
      ...existing,
      title: input.title.trim(),
      metricKey: input.metricKey,
      direction: input.direction,
      targetValue:
        meta.unit === 'currency_cents' || meta.unit === 'integer'
          ? Math.round(input.targetValue)
          : Math.round(input.targetValue * 100) / 100,
      unit: meta.unit,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      professionalId: input.professionalId || undefined,
      careStructureProfileId: input.careStructureProfileId || undefined,
      notes: input.notes?.trim() || undefined,
      active: input.active ?? existing.active,
      updatedAt: nowIso,
    };

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      managerialGoals: (store.managerialGoals ?? []).map((g) => (g.id === goalId ? updated : g)),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },

  async archiveManagerialGoal(goalId: EntityId): Promise<RepositoryResult<void>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Erro ao carregar dados.' };
    }
    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      managerialGoals: (store.managerialGoals ?? []).map((g) =>
        g.id === goalId ? { ...g, active: false, updatedAt: nowIso } : g
      ),
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true };
  },

  /**
   * Marca ciência/leitura administrativa de um alerta.
   * NUNCA resolve a causa raiz: se o problema continuar no módulo de origem, o alerta continua ativo.
   */
  async setAlertReadState(params: {
    alertKey: string;
    isRead: boolean;
    readByName?: string;
  }): Promise<RepositoryResult<AnalyticsAlertState>> {
    if (!params.alertKey.trim()) {
      return { ok: false, error: 'Chave de alerta inválida.' };
    }
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Erro ao carregar dados.' };
    }
    const store = storeRes.data;
    const nowIso = new Date().toISOString();
    const nextEntry: AnalyticsAlertState = {
      alertKey: params.alertKey,
      isRead: params.isRead,
      readAt: params.isRead ? nowIso : undefined,
      readByName: params.isRead ? params.readByName : undefined,
      updatedAt: nowIso,
    };

    const existingList = store.alertStates ?? [];
    const exists = existingList.some((s) => s.alertKey === params.alertKey);
    const updatedList = exists
      ? existingList.map((s) => (s.alertKey === params.alertKey ? nextEntry : s))
      : [...existingList, nextEntry];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      alertStates: updatedList,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: nextEntry };
  },

  async toggleFavoriteReport(
    reportId: AnalyticsReportId
  ): Promise<RepositoryResult<AnalyticsReportId[]>> {
    const storeRes = await clinicStoreRepository.getStore();
    if (!storeRes.ok || !storeRes.data) {
      return { ok: false, error: storeRes.error ?? 'Erro ao carregar dados.' };
    }
    const store = storeRes.data;
    const current = store.favoriteReportIds ?? createDefaultFavoriteReportIds();
    const updated = current.includes(reportId)
      ? current.filter((id) => id !== reportId)
      : [...current, reportId];

    const saveRes = await clinicStoreRepository.saveStore({
      ...store,
      favoriteReportIds: updated,
    });
    if (!saveRes.ok) return { ok: false, error: saveRes.error };
    return { ok: true, data: updated };
  },
};
