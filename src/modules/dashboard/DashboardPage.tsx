import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Clock,
  FileCheck2,
  Filter,
  HandCoins,
  HelpCircle,
  Package,
  Scale,
  Scissors,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/shared/brand';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { AppointmentStatusIndicator } from '@/src/components/ui/StatusText';
import { resolveAuthorizedServiceLocations } from '@/src/domain/agendaPreferencesRules';
import {
  computeExecutiveDashboardModel,
  isDashboardCardAllowed,
  resolveUserDashboardPreferences,
  validateDashboardPeriodRange,
} from '@/src/domain/analytics/executiveDashboardRules';
import {
  buildOperationalAlerts,
  evaluateManagerialGoal,
  formatKpiValue,
  resolveGoalCurrentValue,
} from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { useClinicData } from '@/src/hooks/useClinicData';
import {
  addDaysToIsoDate,
  formatIsoDatePtBr,
  formatLongDatePtBr,
  getContextualGreeting,
  getTodayIsoDate,
  getWeekDates,
} from '@/src/lib/date';
import { APPOINTMENT_TYPE_LABELS } from '@/src/lib/locale';
import { getPersistenceMode, isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { AppointmentFormModal } from '@/src/modules/appointments/AppointmentFormModal';
import { PatientFormModal } from '@/src/modules/patients/PatientFormModal';
import { analyticsService } from '@/src/services/analyticsService';
import type {
  AnalyticsAlertCategory,
  ExecutiveDashboardCardId,
  ExecutiveDashboardPayerFilter,
  KpiDataBasis,
} from '@/src/types/analytics';
import {
  DASHBOARD_PROFILE_VIEW_LABELS,
  DashboardCustomizationPanel,
  type DashboardCustomizationDraft,
} from './DashboardCustomizationPanel';
import { WeeklyChart, WeeklyDayCount } from './WeeklyChart';

const CARD_ICONS: Record<ExecutiveDashboardCardId, React.ComponentType<{ className?: string }>> = {
  today_appointments: CalendarDays,
  today_confirmed: CalendarCheck2,
  active_patients: Users,
  today_surgeries: Scissors,
  period_attendance_summary: Activity,
  new_patients_and_channels: UserPlus,
  clinical_production: Activity,
  quotation_acceptance: FileCheck2,
  monthly_billing: Wallet,
  monthly_receipts: TrendingUp,
  cash_result: BarChart3,
  receivables_portfolio: HandCoins,
  professional_remuneration: Briefcase,
  partner_clinic_revenue: Building2,
  profitability_comparison: Scale,
  insurance_billing_summary: ShieldCheck,
  agenda_occupancy: CalendarClock,
  crm_conversion: UserPlus,
  inventory_own_value: Package,
  open_alerts_summary: Bell,
  goals_progress_summary: Target,
};

function renderDataBasisLabel(basis: KpiDataBasis): { text: string; className: string } {
  if (basis === 'estimado') {
    return {
      text: 'Estimado',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  if (basis === 'previsto') {
    return {
      text: 'Previsto',
      className: 'bg-sky-50 text-sky-800 border-sky-200',
    };
  }
  if (basis === 'indisponivel') {
    return {
      text: 'Indisponível',
      className: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  }
  return {
    text: 'Apurado',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  };
}

export function DashboardPage() {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, session, effectivePermissions } = useSession();
  const { showToast } = useToast();

  const [patientModalOpen, setPatientModalOpen] = useState(false);
  const [appointmentModalOpen, setAppointmentModalOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [explainedCardId, setExplainedCardId] = useState<ExecutiveDashboardCardId | null>(null);

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);
  const greeting = getContextualGreeting(timezone);
  const formattedToday = formatLongDatePtBr(todayIso, timezone);

  const prefs = useMemo(() => {
    if (!snapshot) return null;
    return resolveUserDashboardPreferences({
      snapshot,
      userId: session?.userId,
      effectivePermissions,
    });
  }, [snapshot, session?.userId, effectivePermissions]);

  const [periodPreset, setPeriodPreset] = useState<'7' | '30' | '90' | 'custom'>('30');
  const [customStart, setCustomStart] = useState(() => addDaysToIsoDate(todayIso, -29));
  const [customEnd, setCustomEnd] = useState(todayIso);
  const [selectedProfessionalId, setSelectedProfessionalId] = useState<string>('all');
  const [selectedLocationId, setSelectedLocationId] = useState<string>('all');
  const [selectedPayerType, setSelectedPayerType] =
    useState<ExecutiveDashboardPayerFilter>('all');

  useEffect(() => {
    if (!prefs) return;
    setPeriodPreset(String(prefs.defaultPeriodDays) as '7' | '30' | '90');
    setSelectedLocationId(prefs.defaultServiceLocationId ?? 'all');
    setSelectedPayerType(prefs.defaultPayerType ?? 'all');
    if (prefs.profileView === 'profissional_autonomo' && activeProfessional) {
      setSelectedProfessionalId(activeProfessional.id);
    } else {
      setSelectedProfessionalId('all');
    }
  }, [
    prefs?.defaultPeriodDays,
    prefs?.defaultServiceLocationId,
    prefs?.defaultPayerType,
    prefs?.profileView,
    activeProfessional?.id,
  ]);

  const periodValidation = useMemo(
    () =>
      validateDashboardPeriodRange({
        preset: periodPreset,
        customStart,
        customEnd,
        todayIso,
      }),
    [periodPreset, customStart, customEnd, todayIso]
  );

  const authorizedServiceLocations = useMemo(() => {
    if (!snapshot) return [];
    return resolveAuthorizedServiceLocations({
      serviceLocations: snapshot.serviceLocations,
      organizationId: snapshot.selectedOrganizationId,
      clinicId: snapshot.selectedClinicId,
      includeInactive: false,
    });
  }, [snapshot]);

  const persistenceMode = getPersistenceMode();
  const isBackendMode = isBackendPersistenceMode(persistenceMode);

  const dashboardData = useMemo(() => {
    if (!snapshot || !prefs) return null;

    const model = computeExecutiveDashboardModel({
      snapshot,
      filters: {
        periodStart: periodValidation.valid ? periodValidation.periodStart! : customStart,
        periodEnd: periodValidation.valid ? periodValidation.periodEnd! : customEnd,
        professionalId: selectedProfessionalId,
        serviceLocationId: selectedLocationId,
        payerType: selectedPayerType,
      },
      todayIso,
      effectivePermissions,
      isBackendMode,
    });

    const secPerms = model.sectionPermissions;
    const allowedAlertCategories = new Set<AnalyticsAlertCategory>(['qualidade_dados']);
    if (secPerms.canViewAgenda) allowedAlertCategories.add('agenda');
    if (secPerms.canViewFinancial) allowedAlertCategories.add('financeiro');
    if (secPerms.canViewClinical) {
      allowedAlertCategories.add('cirurgia');
      allowedAlertCategories.add('pos_operatorio');
    }
    if (secPerms.canViewInventory) allowedAlertCategories.add('estoque');
    if (secPerms.canViewCrm) allowedAlertCategories.add('crm');

    const rawAlerts = buildOperationalAlerts(snapshot, snapshot.alertStates ?? [], todayIso);
    const alerts = rawAlerts.filter((a) => allowedAlertCategories.has(a.category));

    const evaluatedGoals = secPerms.canViewAnalyticsReports
      ? (snapshot.managerialGoals ?? [])
          .filter((g) => g.active)
          .map((g) =>
            evaluateManagerialGoal(g, resolveGoalCurrentValue(g, snapshot, todayIso), todayIso)
          )
      : [];

    const todayAppointments = snapshot.appointments
      .filter((a) => {
        if (a.date !== todayIso) return false;
        if (selectedProfessionalId !== 'all' && a.professionalId !== selectedProfessionalId) {
          return false;
        }
        if (selectedLocationId !== 'all' && a.serviceLocationId !== selectedLocationId) {
          return false;
        }
        if (selectedPayerType === 'convenio') {
          if (a.billingType !== 'convenio' && a.billingType !== 'misto') return false;
        } else if (selectedPayerType === 'particular') {
          if (a.billingType && a.billingType !== 'particular') return false;
        }
        return true;
      })
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    const weekDates = getWeekDates(todayIso);
    const weeklyCounts: WeeklyDayCount[] = weekDates.map((date) => {
      const dayAppts = snapshot.appointments.filter((a) => {
        if (a.date !== date) return false;
        if (selectedProfessionalId !== 'all' && a.professionalId !== selectedProfessionalId) {
          return false;
        }
        if (selectedLocationId !== 'all' && a.serviceLocationId !== selectedLocationId) {
          return false;
        }
        return true;
      });
      return {
        date,
        activeCount: dayAppts.filter((a) => a.status !== 'cancelado').length,
        cancelledCount: dayAppts.filter((a) => a.status === 'cancelado').length,
        isToday: date === todayIso,
      };
    });

    const crmOpenOpportunitiesCount = (snapshot.crmOpportunities ?? []).filter(
      (o) => o.status === 'aberta'
    ).length;

    const unreadAlertsCount = alerts.filter((a) => !a.isRead).length;
    const achievedGoalsCount = evaluatedGoals.filter((g) => g.achieved).length;

    if (!isBackendMode && periodValidation.valid) {
      model.cardsById.open_alerts_summary = {
        ...model.cardsById.open_alerts_summary,
        value: String(alerts.length),
        detail: `${unreadAlertsCount} não lido(s) · Domínios autorizados`,
        accentClass: alerts.some((a) => a.severity === 'critico') ? 'text-rose-700' : undefined,
      };
      model.cardsById.goals_progress_summary = {
        ...model.cardsById.goals_progress_summary,
        value: `${achievedGoalsCount}/${evaluatedGoals.length}`,
        detail:
          evaluatedGoals.length > 0
            ? 'Metas gerenciais atingidas'
            : 'Nenhuma meta ativa no período',
        dataBasis: evaluatedGoals.length > 0 ? 'apurado' : 'indisponivel',
      };
    }

    return {
      model,
      alerts,
      evaluatedGoals,
      todayList: todayAppointments.filter((a) => a.status !== 'cancelado'),
      weeklyCounts,
      crmOpenOpportunitiesCount,
    };
  }, [
    snapshot,
    prefs,
    periodValidation,
    customStart,
    customEnd,
    selectedProfessionalId,
    selectedLocationId,
    selectedPayerType,
    todayIso,
    effectivePermissions,
    isBackendMode,
  ]);

  if (!snapshot || !prefs || !dashboardData) return null;

  const { model, alerts, evaluatedGoals, todayList, weeklyCounts, crmOpenOpportunitiesCount } =
    dashboardData;
  const { sectionPermissions } = model;

  const patientMap = new Map(snapshot.patients.map((p) => [p.id, p]));
  const profMap = new Map(snapshot.professionals.map((p) => [p.id, p]));

  const orderedVisibleCards = prefs.cardOrder.filter(
    (id) => prefs.visibleCardIds.includes(id) && isDashboardCardAllowed(id, effectivePermissions)
  );

  const handleSavePreferences = async (draft: DashboardCustomizationDraft): Promise<boolean> => {
    const res = await analyticsService.saveDashboardPreferences(
      {
        profileView: draft.profileView,
        visibleCardIds: draft.visibleCardIds,
        cardOrder: draft.cardOrder,
        defaultPeriodDays: draft.defaultPeriodDays,
        defaultServiceLocationId: draft.defaultServiceLocationId,
        defaultPayerType: draft.defaultPayerType,
      },
      {
        userId: session?.userId,
        organizationId: snapshot.selectedOrganizationId,
        effectivePermissions,
      }
    );
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Não foi possível salvar a personalização',
        description: res.error,
      });
      return false;
    }
    await refresh();
    showToast({
      variant: 'success',
      title: 'Personalização do dashboard salva',
      description: `${draft.visibleCardIds.length} indicador(es) salvos para o seu usuário na organização ativa.`,
    });
    return true;
  };

  const finSummary = model.exec.financialIntelligence.financialOverview;
  const surgSummary = model.exec.surgicalMetrics;
  const crmSummary = model.exec.crmMetrics;
  const hasActiveFilters =
    selectedProfessionalId !== 'all' ||
    selectedLocationId !== 'all' ||
    selectedPayerType !== 'all' ||
    periodPreset === 'custom';

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium text-[#24677D] mb-0.5">
            {BRAND_CONFIG.productName} — {BRAND_CONFIG.descriptor} · {BRAND_CONFIG.tagline}
          </p>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            {greeting}, {activeProfessional?.name ?? 'Profissional Demo'}
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-0.5 capitalize">
            {formattedToday} · {DASHBOARD_PROFILE_VIEW_LABELS[prefs.profileView]}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={customizeOpen ? 'primary' : 'ghost'}
            size="sm"
            onClick={() => setCustomizeOpen((v) => !v)}
            icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
          >
            Personalizar indicadores
          </Button>
          {sectionPermissions.canViewPatients && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPatientModalOpen(true)}
              icon={<UserPlus className="w-4 h-4" />}
            >
              Novo paciente
            </Button>
          )}
          {sectionPermissions.canViewAgenda && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setAppointmentModalOpen(true)}
              icon={<CalendarPlus className="w-4 h-4" />}
            >
              Novo agendamento
            </Button>
          )}
          {sectionPermissions.canViewAnalyticsReports && (
            <Link to="/relatorios">
              <Button variant="secondary" size="sm" icon={<BarChart3 className="w-4 h-4" />}>
                Central de Indicadores
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Executive Filters Bar */}
      <section
        aria-label="Filtros do Dashboard Executivo"
        className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#172B3A]">
            <Filter className="w-3.5 h-3.5 text-[#24677D]" />
            <span>Filtros analíticos</span>
            {periodValidation.valid ? (
              <span className="font-normal text-[#64748B]">
                · Período: {formatIsoDatePtBr(model.filters.periodStart)} a{' '}
                {formatIsoDatePtBr(model.filters.periodEnd)} (comparado a{' '}
                {formatIsoDatePtBr(model.previousPeriodStart)}–
                {formatIsoDatePtBr(model.previousPeriodEnd)})
              </span>
            ) : (
              <span className="font-medium text-rose-700">
                · Período inválido — corrija as datas para calcular os indicadores
              </span>
            )}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setPeriodPreset(String(prefs.defaultPeriodDays) as '7' | '30' | '90');
                setCustomStart(addDaysToIsoDate(todayIso, -(prefs.defaultPeriodDays - 1)));
                setCustomEnd(todayIso);
                setSelectedProfessionalId('all');
                setSelectedLocationId('all');
                setSelectedPayerType('all');
              }}
              className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
            >
              Limpar filtros
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div>
            <label
              htmlFor="dash-filter-period"
              className="block text-[11px] font-medium text-[#64748B] mb-1"
            >
              Período
            </label>
            <select
              id="dash-filter-period"
              value={periodPreset}
              onChange={(e) =>
                setPeriodPreset(e.target.value as '7' | '30' | '90' | 'custom')
              }
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#142D40]"
            >
              <option value="7">Últimos 7 dias</option>
              <option value="30">Últimos 30 dias</option>
              <option value="90">Últimos 90 dias</option>
              <option value="custom">Período personalizado</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="dash-filter-professional"
              className="block text-[11px] font-medium text-[#64748B] mb-1"
            >
              Profissional
            </label>
            <select
              id="dash-filter-professional"
              value={selectedProfessionalId}
              onChange={(e) => setSelectedProfessionalId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#142D40]"
            >
              <option value="all">Todos os profissionais</option>
              {snapshot.professionals
                .filter((p) => p.active)
                .map((prof) => (
                  <option key={prof.id} value={prof.id}>
                    {prof.name}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="dash-filter-location"
              className="block text-[11px] font-medium text-[#64748B] mb-1"
            >
              Local de atendimento
            </label>
            <select
              id="dash-filter-location"
              value={selectedLocationId}
              onChange={(e) => setSelectedLocationId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#142D40]"
            >
              <option value="all">Todos os locais autorizados</option>
              {authorizedServiceLocations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="dash-filter-payer"
              className="block text-[11px] font-medium text-[#64748B] mb-1"
            >
              Pagador
            </label>
            <select
              id="dash-filter-payer"
              value={selectedPayerType}
              onChange={(e) =>
                setSelectedPayerType(e.target.value as ExecutiveDashboardPayerFilter)
              }
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#142D40]"
            >
              <option value="all">Todos (Particular + Convênio)</option>
              <option value="particular">Particular</option>
              <option value="convenio">Convênio</option>
            </select>
          </div>
        </div>

        {periodPreset === 'custom' && (
          <div className="space-y-2 pt-1 text-xs">
            <div className="flex flex-wrap items-start gap-3">
              <div className="flex flex-col gap-1">
                <label className="flex items-center gap-1.5 text-[#64748B]">
                  <span>Início:</span>
                  <input
                    id="dash-filter-custom-start"
                    type="date"
                    value={customStart}
                    aria-invalid={Boolean(periodValidation.fieldErrors?.start)}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className={`px-2 py-1 border rounded-md text-[#142D40] ${
                      periodValidation.fieldErrors?.start
                        ? 'border-rose-400 bg-rose-50/40'
                        : 'border-slate-200'
                    }`}
                  />
                </label>
                {periodValidation.fieldErrors?.start && (
                  <span className="text-[11px] text-rose-700">
                    {periodValidation.fieldErrors.start}
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <label className="flex items-center gap-1.5 text-[#64748B]">
                  <span>Fim:</span>
                  <input
                    id="dash-filter-custom-end"
                    type="date"
                    value={customEnd}
                    aria-invalid={Boolean(periodValidation.fieldErrors?.end)}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className={`px-2 py-1 border rounded-md text-[#142D40] ${
                      periodValidation.fieldErrors?.end
                        ? 'border-rose-400 bg-rose-50/40'
                        : 'border-slate-200'
                    }`}
                  />
                </label>
                {periodValidation.fieldErrors?.end && (
                  <span className="text-[11px] text-rose-700">
                    {periodValidation.fieldErrors.end}
                  </span>
                )}
              </div>
            </div>

            {!periodValidation.valid && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Período personalizado inválido</p>
                    <p className="text-[11px] text-rose-800 mt-0.5">
                      {periodValidation.errorMessage} Os indicadores não são substituídos
                      automaticamente pelos últimos 30 dias para evitar leitura incorreta.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPeriodPreset(String(prefs.defaultPeriodDays) as '7' | '30' | '90');
                    setCustomStart(addDaysToIsoDate(todayIso, -(prefs.defaultPeriodDays - 1)));
                    setCustomEnd(todayIso);
                  }}
                  className="px-2.5 py-1 rounded-md border border-rose-300 bg-white text-[11px] font-medium text-rose-800 hover:bg-rose-100/60 cursor-pointer shrink-0"
                >
                  Usar período padrão ({prefs.defaultPeriodDays} dias)
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Customizable Cards Panel with explicit Save / Cancel / Preview */}
      <DashboardCustomizationPanel
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        preferences={prefs}
        effectivePermissions={effectivePermissions}
        cardsById={model.cardsById}
        serviceLocations={authorizedServiceLocations}
        isBackendMode={isBackendMode}
        onSavePreferences={handleSavePreferences}
      />

      {/* Customizable Executive KPI Grid (never shows misleading numbers for invalid filters) */}
      {!periodValidation.valid ? (
        <section
          role="status"
          aria-live="polite"
          className="bg-white border border-rose-200 rounded-xl p-6 text-center space-y-2"
        >
          <div className="mx-auto w-10 h-10 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-700">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-semibold text-[#142D40]">
            Indicadores pausados até a correção do período
          </h2>
          <p className="text-xs text-[#64748B] max-w-xl mx-auto leading-relaxed">
            {periodValidation.errorMessage} Ajuste as datas de início e fim acima ou selecione um
            período predefinido para recalcular os indicadores, comparações e links filtrados.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {orderedVisibleCards.map((cardId) => {
            const card = model.cardsById[cardId];
            const Icon = CARD_ICONS[cardId];
            const basisMeta = renderDataBasisLabel(card.dataBasis);
            const isExplained = explainedCardId === cardId;
            const varPct = card.variation?.isAvailable ? card.variation.percentChange : null;

            return (
              <div
                key={cardId}
                className="bg-white border border-slate-200 hover:border-[#24677D]/50 rounded-xl p-4 flex flex-col justify-between gap-2.5 transition-colors"
              >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-xs font-medium text-[#64748B] truncate">{card.label}</p>
                    <span
                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${basisMeta.className}`}
                    >
                      {basisMeta.text}
                    </span>
                  </div>
                  <p
                    className={`text-xl font-semibold font-mono tabular-nums mt-1.5 ${
                      card.accentClass ?? 'text-[#142D40]'
                    }`}
                  >
                    {card.value}
                  </p>
                  <p className="text-[11px] text-[#64748B] mt-1 leading-snug">{card.detail}</p>
                </div>

                <div className="w-9 h-9 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                <div className="min-w-0 truncate">
                  {card.variation ? (
                    varPct !== null ? (
                      <span
                        className={`font-mono font-medium ${
                          varPct > 0
                            ? 'text-emerald-700'
                            : varPct < 0
                              ? 'text-rose-700'
                              : 'text-[#64748B]'
                        }`}
                      >
                        {varPct > 0 ? `+${varPct}%` : `${varPct}%`} vs per. ant.
                      </span>
                    ) : (
                      <span className="text-[#64748B]">Sem base anterior</span>
                    )
                  ) : (
                    <span className="text-[#64748B]">Posição atual</span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setExplainedCardId((cur) => (cur === cardId ? null : cardId))}
                    aria-label={`Ver fórmula de ${card.label}`}
                    className="inline-flex items-center gap-0.5 text-[#64748B] hover:text-[#142D40] cursor-pointer"
                    title="Explicação do cálculo"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                  <Link
                    to={card.targetRoute}
                    className="inline-flex items-center gap-0.5 font-medium text-[#24677D] hover:underline"
                  >
                    <span>Ver registros</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>

              {isExplained && (
                <div className="p-2.5 rounded-lg bg-[#F4F7FA] border border-slate-200 text-[11px] text-[#172B3A] space-y-1">
                  <p className="font-semibold text-[#142D40]">Como é calculado</p>
                  <p className="text-[#475569] leading-relaxed">{card.formulaExplanation}</p>
                  {card.availabilityNote && (
                    <p className="text-amber-800">{card.availabilityNote}</p>
                  )}
                </div>
              )}
            </div>
            );
          })}
        </div>
      )}

      {/* Profitability (Estimated vs Actual) + Acquisition Channels Executive Strip (RBAC gated) */}
      {periodValidation.valid &&
        !isBackendMode &&
        (sectionPermissions.canViewPricing || sectionPermissions.canViewCrm) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {(sectionPermissions.canViewPricing || sectionPermissions.canViewFinancial) && (
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Scale className="w-4 h-4 text-[#24677D]" />
                  <h2 className="text-sm font-semibold text-[#172B3A]">
                    Rentabilidade (Estimada × Apurada) e Separação Parceira
                  </h2>
                </div>
                <Link
                  to={model.cardsById.profitability_comparison.targetRoute}
                  className="text-xs font-medium text-[#24677D] hover:underline"
                >
                  Abrir Precificação
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-2.5 rounded-lg bg-amber-50/60 border border-amber-200/70">
                  <span className="text-[10px] font-semibold uppercase text-amber-800">
                    Estimado (fichas)
                  </span>
                  <p className="text-[#64748B] mt-0.5">Margem contribuição</p>
                  <p className="text-base font-semibold font-mono text-[#142D40] mt-0.5">
                    {model.profitability.estimatedMarginPercent !== null
                      ? formatKpiValue(model.profitability.estimatedMarginPercent, 'percent')
                      : 'Indisponível'}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-50/60 border border-emerald-200/70">
                  <span className="text-[10px] font-semibold uppercase text-emerald-800">
                    Apurado (caixa)
                  </span>
                  <p className="text-[#64748B] mt-0.5">Margem operacional</p>
                  <p className="text-base font-semibold font-mono text-[#142D40] mt-0.5">
                    {model.profitability.actualOperationalMarginPercent !== null
                      ? formatKpiValue(
                          model.profitability.actualOperationalMarginPercent,
                          'percent'
                        )
                      : 'Indisponível'}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F4F7FA] border border-slate-200">
                  <span className="text-[10px] font-semibold uppercase text-[#24677D]">
                    Remuneração prof.
                  </span>
                  <p className="text-[#64748B] mt-0.5">Comissões / Pagos</p>
                  <p className="text-sm font-semibold font-mono text-[#142D40] mt-0.5">
                    {formatCentsBRL(model.partnerVsRemuneration.professionalCommissionsAccruedCents)}
                  </p>
                  <p className="text-[10px] text-[#64748B]">
                    Pago: {formatCentsBRL(model.partnerVsRemuneration.professionalPayoutsPaidCents)}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F4F7FA] border border-slate-200">
                  <span className="text-[10px] font-semibold uppercase text-slate-700">
                    Clínica parceira
                  </span>
                  <p className="text-[#64748B] mt-0.5">Receita de terceiros</p>
                  <p className="text-sm font-semibold font-mono text-[#142D40] mt-0.5">
                    {model.partnerVsRemuneration.hasPartnerRevenueData
                      ? formatCentsBRL(model.partnerVsRemuneration.partnerClinicGrossRevenueCents)
                      : 'Indisponível'}
                  </p>
                  <p className="text-[10px] text-[#64748B]">
                    Própria: {formatCentsBRL(model.partnerVsRemuneration.ownRevenueCents)}
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-[#64748B]">{model.profitability.methodologyNote}</p>
            </section>
          )}

          {(sectionPermissions.canViewCrm || sectionPermissions.canViewPatients) && (
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[#24677D]" />
                  <h2 className="text-sm font-semibold text-[#172B3A]">
                    Canais de Aquisição no Período
                  </h2>
                </div>
                {sectionPermissions.canViewCrm && (
                  <Link
                    to={model.cardsById.crm_conversion.targetRoute}
                    className="text-xs font-medium text-[#24677D] hover:underline"
                  >
                    Abrir CRM
                  </Link>
                )}
              </div>
              {model.acquisitionChannels.length === 0 ? (
                <p className="text-xs text-[#64748B]">
                  Informação indisponível: nenhum lead ou paciente com canal registrado no período
                  filtrado.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {model.acquisitionChannels.slice(0, 5).map((ch) => (
                    <div
                      key={ch.channelId}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-[#172B3A] truncate">{ch.channelName}</span>
                      <span className="font-mono text-[11px] text-[#64748B] shrink-0">
                        {ch.leadsCount} lead(s) · {ch.patientsCount} paciente(s)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Executive Alerts & Goals Quick Strip (RBAC filtered) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#24677D]" />
              <h2 className="text-sm font-semibold text-[#172B3A]">
                Alertas Administrativos ({alerts.length})
              </h2>
            </div>
            {sectionPermissions.canViewAnalyticsReports && (
              <Link
                to="/relatorios/alertas"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#24677D] hover:underline"
              >
                Abrir central
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
          {alerts.length === 0 ? (
            <p className="text-xs text-[#64748B] pt-3">
              Nenhuma pendência administrativa ativa nos domínios autorizados.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 mt-1">
              {alerts.slice(0, 3).map((al) => (
                <div key={al.alertKey} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#172B3A] truncate">{al.title}</div>
                    <div className="text-[11px] text-[#64748B] truncate">{al.description}</div>
                  </div>
                  <Link
                    to={al.sourceRoute}
                    className="text-[11px] font-medium text-[#24677D] hover:underline shrink-0"
                  >
                    {al.sourceModuleLabel}
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        {sectionPermissions.canViewAnalyticsReports && (
          <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-[#24677D]" />
                <h2 className="text-sm font-semibold text-[#172B3A]">
                  Metas Gerenciais em Acompanhamento ({evaluatedGoals.length})
                </h2>
              </div>
              <Link
                to="/relatorios/metas"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#24677D] hover:underline"
              >
                Gerenciar metas
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {evaluatedGoals.length === 0 ? (
              <p className="text-xs text-[#64748B] pt-3">
                Nenhuma meta gerencial cadastrada para o período atual.
              </p>
            ) : (
              <div className="space-y-3 pt-3">
                {evaluatedGoals.slice(0, 3).map((ev) => (
                  <div key={ev.goal.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#172B3A] truncate">{ev.goal.title}</span>
                      <span className="font-mono text-[11px] text-[#142D40] shrink-0">
                        {formatKpiValue(ev.currentValue, ev.goal.unit)} /{' '}
                        {formatKpiValue(ev.goal.targetValue, ev.goal.unit)}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${ev.achieved ? 'bg-emerald-600' : 'bg-[#24677D]'}`}
                        style={{
                          width: `${Math.min(100, Math.max(0, ev.progressPercent ?? 0))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Main Content Split: Today's Chronological List + Weekly Summary */}
      {sectionPermissions.canViewAgenda && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#172B3A]">
                  Atendimentos de hoje em ordem cronológica
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Lista atualizada conforme os registros da agenda e filtros ativos
                </p>
              </div>
              <Link
                to={model.cardsById.today_appointments.targetRoute}
                className="text-xs font-medium text-[#24677D] hover:underline whitespace-nowrap shrink-0"
              >
                Ver agenda completa
              </Link>
            </div>

            {todayList.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Clock className="w-5 h-5" />}
                  title="Sem atendimentos ativos para hoje"
                  description="Não há atendimentos agendados ou em andamento para os filtros selecionados."
                  action={
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setAppointmentModalOpen(true)}
                    >
                      Agendar atendimento
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {todayList.map((appt) => {
                  const patient = patientMap.get(appt.patientId);
                  const professional = profMap.get(appt.professionalId);
                  return (
                    <div
                      key={appt.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                        <div className="font-mono tabular-nums text-xs font-semibold text-[#142D40] bg-[#F4F7FA] border border-slate-200 rounded-md px-2.5 py-1.5 shrink-0">
                          {appt.startTime} – {appt.endTime}
                        </div>
                        <div className="min-w-0">
                          {patient && sectionPermissions.canViewPatients ? (
                            <Link
                              to={`/pacientes/${patient.id}`}
                              className="text-sm font-semibold text-[#172B3A] hover:text-[#24677D] hover:underline block truncate"
                            >
                              {patient.fullName}
                            </Link>
                          ) : (
                            <span className="text-sm font-semibold text-[#172B3A]">
                              {patient?.fullName ?? 'Paciente não identificado'}
                            </span>
                          )}
                          <div className="text-xs text-[#64748B] flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span>{APPOINTMENT_TYPE_LABELS[appt.type] ?? appt.type}</span>
                            {appt.modality === 'teleconsulta' && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-violet-50 text-violet-800 border border-violet-200">
                                Teleconsulta
                              </span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="truncate">
                              {professional?.name ?? 'Profissional'}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0">
                        <AppointmentStatusIndicator status={appt.status} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-semibold text-[#172B3A]">
                  Resumo dos atendimentos da semana
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Distribuição diária de segunda a domingo
                </p>
              </div>
            </div>

            <WeeklyChart days={weeklyCounts} />
          </section>
        </div>
      )}

      {/* Compact Financial Summary Card (gated strictly by finance.view) */}
      {periodValidation.valid && sectionPermissions.canViewFinancial && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#172B3A]">
                  Resumo Financeiro {isBackendMode ? '(Pendente no Backend)' : '(Demo)'}
                </h2>
                <p className="text-xs text-[#64748B]">
                  {isBackendMode
                    ? 'Indicadores financeiros consolidados ainda não migrados para a API REST v1 — valores locais não são exibidos como dados remotos.'
                    : `Indicadores gerenciais apurados no período selecionado (${formatIsoDatePtBr(model.filters.periodStart)} a ${formatIsoDatePtBr(model.filters.periodEnd)})`}
                </p>
              </div>
            </div>
            <Link to={model.cardsById.monthly_billing.targetRoute}>
              <Button variant="secondary" size="sm" icon={<ArrowRight className="w-3.5 h-3.5" />}>
                Abrir Financeiro
              </Button>
            </Link>
          </div>

          {isBackendMode ? (
            <div className="pt-4 text-xs text-[#64748B]">
              Indicador indisponível no modo <span className="font-mono">{persistenceMode}</span> até
              a migração do painel financeiro para a API REST v1 (sem zeros artificiais).
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
              <div>
                <p className="text-xs text-[#64748B]">Saldo disponível em contas</p>
                <p className="text-base font-semibold text-[#142D40] font-mono tabular-nums mt-0.5">
                  {formatCentsBRL(finSummary.availableAccountsBalanceCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  A liquidar cartão: {formatCentsBRL(finSummary.pendingCardSettlementsCents)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Recebimentos no período</p>
                <p className="text-base font-semibold text-emerald-700 font-mono tabular-nums mt-0.5">
                  {formatCentsBRL(model.filteredFinancial.effectiveReceiptsCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">Entradas líquidas em conta</p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">A receber em aberto</p>
                <p className="text-base font-semibold text-[#142D40] font-mono tabular-nums mt-0.5">
                  {formatCentsBRL(model.filteredFinancial.openReceivablesCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  Em atraso: {formatCentsBRL(model.filteredFinancial.overdueReceivablesCents)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748B]">A pagar em aberto</p>
                <p className="text-base font-semibold text-[#142D40] font-mono tabular-nums mt-0.5">
                  {formatCentsBRL(finSummary.openPayablesCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  Em atraso: {formatCentsBRL(finSummary.overduePayablesCents)}
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Compact Surgical & CRM Summary Split (RBAC gated) */}
      {periodValidation.valid &&
        (sectionPermissions.canViewClinical || sectionPermissions.canViewCrm) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {sectionPermissions.canViewClinical && (
            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Scissors className="w-4 h-4 text-[#24677D]" />
                  <h2 className="text-sm font-semibold text-[#172B3A]">
                    Resumo Cirúrgico {isBackendMode ? '(Pendente)' : '(Demo)'}
                  </h2>
                </div>
                <Link
                  to={model.cardsById.today_surgeries.targetRoute}
                  className="text-xs font-medium text-[#24677D] hover:underline"
                >
                  Abrir Cirurgias
                </Link>
              </div>
              {isBackendMode ? (
                <p className="pt-3 text-xs text-[#64748B]">
                  Indicadores cirúrgicos indisponíveis no modo {persistenceMode} (módulo pendente de
                  migração).
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-4 pt-3 text-xs">
                  <div>
                    <p className="text-[#64748B]">Próximas programadas</p>
                    <p className="text-base font-semibold text-[#142D40] font-mono">
                      {surgSummary.upcomingSurgeriesCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">Com pendência pré-op</p>
                    <p className="text-base font-semibold text-amber-800 font-mono">
                      {surgSummary.withPreOpPendingsCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">Em acompanhamento pós-op</p>
                    <p className="text-base font-semibold text-[#24677D] font-mono">
                      {surgSummary.inPostOpFollowUpCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">Retornos pendentes</p>
                    <p className="text-base font-semibold text-[#142D40] font-mono">
                      {surgSummary.pendingPostOpReturnsCount}
                    </p>
                  </div>
                </div>
              )}
            </section>
          )}

          {sectionPermissions.canViewCrm && (
            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[#24677D]" />
                  <h2 className="text-sm font-semibold text-[#172B3A]">
                    Resumo Comercial / CRM {isBackendMode ? '(Pendente)' : '(Demo)'}
                  </h2>
                </div>
                <Link
                  to={model.cardsById.crm_conversion.targetRoute}
                  className="text-xs font-medium text-[#24677D] hover:underline"
                >
                  Abrir CRM
                </Link>
              </div>
              {isBackendMode ? (
                <p className="pt-3 text-xs text-[#64748B]">
                  Indicadores comerciais/CRM indisponíveis no modo {persistenceMode} (módulo pendente
                  de migração).
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-4 pt-3 text-xs">
                  <div>
                    <p className="text-[#64748B]">Novos leads no período</p>
                    <p className="text-base font-semibold text-[#142D40] font-mono">
                      {crmSummary.newLeadsCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">Oportunidades abertas</p>
                    <p className="text-base font-semibold text-[#24677D] font-mono">
                      {crmOpenOpportunitiesCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">Tarefas comerciais pendentes</p>
                    <p className="text-base font-semibold text-[#142D40] font-mono">
                      {crmSummary.pendingCommercialTasksCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">Orçamentos em acompanhamento</p>
                    <p className="text-base font-semibold text-[#142D40] font-mono">
                      {crmSummary.budgetsAwaitingFollowUpCount}
                    </p>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Quick Action Modals */}
      <PatientFormModal open={patientModalOpen} onClose={() => setPatientModalOpen(false)} />
      <AppointmentFormModal
        open={appointmentModalOpen}
        onClose={() => setAppointmentModalOpen(false)}
      />
    </div>
  );
}
