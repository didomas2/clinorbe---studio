import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarClock,
  FileSpreadsheet,
  ShieldCheck,
  Target,
  Wallet,
} from 'lucide-react';
import { validateDashboardPeriodRange } from '@/src/domain/analytics/executiveDashboardRules';
import {
  buildOperationalAlerts,
  runManagerialDiagnostics,
} from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import { computeExecutiveKpiSnapshot } from '@/src/domain/analytics/kpiCatalogAndComparisonRules';
import { APP_VERSION_LABEL } from '@/shared/version';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { getPersistenceMode, isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import type { AnalyticsGlobalFilters } from '@/src/types/analytics';
import { AnalyticsAlertsTab } from './AnalyticsAlertsTab';
import { AnalyticsDiagnosticsTab } from './AnalyticsDiagnosticsTab';
import { AnalyticsFinancialTab } from './AnalyticsFinancialTab';
import { AnalyticsGoalsTab } from './AnalyticsGoalsTab';
import { AnalyticsIndicatorsTab } from './AnalyticsIndicatorsTab';
import { AnalyticsOrganizationTab } from './AnalyticsOrganizationTab';
import { AnalyticsProductivityTab } from './AnalyticsProductivityTab';
import { AnalyticsReportsTab } from './AnalyticsReportsTab';

type AnalyticsTabId =
  | 'indicadores'
  | 'organizacao'
  | 'produtividade'
  | 'financeiro'
  | 'metas'
  | 'alertas'
  | 'relatorios'
  | 'diagnostico';

const TABS: Array<{
  id: AnalyticsTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'indicadores', label: 'Central de Indicadores', icon: BarChart3 },
  { id: 'organizacao', label: 'Organização & Unidades', icon: Activity },
  { id: 'produtividade', label: 'Produtividade & Agenda', icon: CalendarClock },
  { id: 'financeiro', label: 'Inteligência Financeira', icon: Wallet },
  { id: 'metas', label: 'Metas Gerenciais', icon: Target },
  { id: 'alertas', label: 'Alertas Administrativos', icon: Bell },
  { id: 'relatorios', label: 'Relatórios Integrados', icon: FileSpreadsheet },
  { id: 'diagnostico', label: 'Diagnóstico & Auditoria', icon: ShieldCheck },
];

export function AnalyticsPage() {
  const { snapshot, refresh } = useClinicData();
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const [periodStart, setPeriodStart] = useState<string>(() => addDaysToIsoDate(todayIso, -29));
  const [periodEnd, setPeriodEnd] = useState<string>(() => todayIso);
  const [professionalId, setProfessionalId] = useState<string>('all');
  const [careStructureProfileId, setCareStructureProfileId] = useState<string>('all');
  const [specialty, setSpecialty] = useState<string>('all');

  const activeTab: AnalyticsTabId = useMemo(() => {
    const valid = TABS.find((t) => t.id === tab);
    return valid ? valid.id : 'indicadores';
  }, [tab]);

  const periodValidation = useMemo(
    () =>
      validateDashboardPeriodRange({
        preset: 'custom',
        customStart: periodStart,
        customEnd: periodEnd,
        todayIso,
      }),
    [periodStart, periodEnd, todayIso]
  );

  const safeFilters: AnalyticsGlobalFilters | null = useMemo(() => {
    if (!periodValidation.valid || !periodValidation.periodStart || !periodValidation.periodEnd) {
      return null;
    }
    return {
      periodStart: periodValidation.periodStart,
      periodEnd: periodValidation.periodEnd,
      professionalId: professionalId || 'all',
      careStructureProfileId: careStructureProfileId || 'all',
      specialty: specialty || 'all',
    };
  }, [periodValidation, professionalId, careStructureProfileId, specialty]);

  const specialties = useMemo(() => {
    if (!snapshot) return [];
    const set = new Set<string>();
    for (const p of snapshot.professionals) {
      if (p.specialty) set.add(p.specialty);
    }
    for (const proc of snapshot.procedures) {
      if (proc.specialty) set.add(proc.specialty);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [snapshot]);

  const execSnapshot = useMemo(() => {
    if (!snapshot || !safeFilters) return null;
    return computeExecutiveKpiSnapshot(snapshot, safeFilters, todayIso);
  }, [snapshot, safeFilters, todayIso]);

  const alerts = useMemo(() => {
    if (!snapshot) return [];
    return buildOperationalAlerts(snapshot, snapshot.alertStates ?? [], todayIso);
  }, [snapshot, todayIso]);

  const diagnostics = useMemo(() => {
    if (!snapshot || !execSnapshot || !safeFilters) return null;
    return runManagerialDiagnostics(snapshot, safeFilters, todayIso, execSnapshot);
  }, [snapshot, safeFilters, todayIso, execSnapshot]);

  if (!snapshot) return null;

  const unreadAlertsCount = alerts.filter((a) => !a.isRead).length;

  const applyPreset = (days: number | 'month') => {
    if (days === 'month') {
      setPeriodStart(`${todayIso.slice(0, 7)}-01`);
      setPeriodEnd(todayIso);
    } else {
      setPeriodStart(addDaysToIsoDate(todayIso, -(days - 1)));
      setPeriodEnd(todayIso);
    }
  };

  const persistenceMode = getPersistenceMode();
  const isBackendMode = isBackendPersistenceMode(persistenceMode);

  if (isBackendMode) {
    return (
      <div className="space-y-5">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#24677D]" />
            <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
              Inteligência Gerencial & Relatórios Integrados
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
            Indicadores consolidados · {APP_VERSION_LABEL} ({persistenceMode})
          </p>
        </div>

        <ModuleBackendUnavailableBanner moduleName="Inteligência Gerencial e Relatórios Consolidados" />

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3 text-xs text-[#64748B]">
          <p className="text-sm font-semibold text-[#172B3A]">
            Indicadores cross-module pendentes de agregação no servidor
          </p>
          <p className="leading-relaxed">
            Para evitar apresentação de zeros artificiais ou mistura com dados locais do navegador,
            os relatórios consolidados de Financeiro, Cirurgias, Estoque, CRM, Produtividade, Metas
            e Diagnóstico ficam temporariamente indisponíveis no modo{' '}
            <span className="font-mono text-[#142D40]">{persistenceMode}</span>.
          </p>
          <p className="leading-relaxed">
            Indicadores operacionais já conectados ao backend (pacientes ativos e agenda da semana)
            estão disponíveis diretamente no Dashboard e nas telas de Pacientes e Agenda.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#24677D]" />
            <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
              Inteligência Gerencial & Relatórios Integrados
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
            Indicadores consolidados, produtividade, inteligência financeira, metas, alertas
            administrativos e auditoria cross-module · {APP_VERSION_LABEL} (Demo)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 print:hidden">
          <button
            type="button"
            onClick={() => applyPreset(7)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-[#172B3A] hover:bg-slate-50 cursor-pointer"
          >
            7 dias
          </button>
          <button
            type="button"
            onClick={() => applyPreset(30)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-[#172B3A] hover:bg-slate-50 cursor-pointer"
          >
            30 dias
          </button>
          <button
            type="button"
            onClick={() => applyPreset('month')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-[#172B3A] hover:bg-slate-50 cursor-pointer"
          >
            Mês atual
          </button>
          <button
            type="button"
            onClick={() => applyPreset(90)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-[#172B3A] hover:bg-slate-50 cursor-pointer"
          >
            90 dias
          </button>
        </div>
      </div>

      {/* Global Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 print:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">Data inicial</label>
            <input
              type="date"
              value={periodStart}
              aria-invalid={Boolean(periodValidation.fieldErrors?.start)}
              onChange={(e) => setPeriodStart(e.target.value)}
              className={`w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white text-[#172B3A] ${
                periodValidation.fieldErrors?.start ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
              }`}
            />
            {periodValidation.fieldErrors?.start && (
              <p className="text-[11px] text-rose-700 mt-1">{periodValidation.fieldErrors.start}</p>
            )}
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">Data final</label>
            <input
              type="date"
              value={periodEnd}
              aria-invalid={Boolean(periodValidation.fieldErrors?.end)}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className={`w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white text-[#172B3A] ${
                periodValidation.fieldErrors?.end ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
              }`}
            />
            {periodValidation.fieldErrors?.end && (
              <p className="text-[11px] text-rose-700 mt-1">{periodValidation.fieldErrors.end}</p>
            )}
          </div>
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">Profissional</label>
          <select
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#172B3A]"
          >
            <option value="all">Todos os profissionais</option>
            {snapshot.professionals
              .filter((p) => p.active)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">
            Estrutura / Local
          </label>
          <select
            value={careStructureProfileId}
            onChange={(e) => setCareStructureProfileId(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#172B3A]"
          >
            <option value="all">Todas as estruturas</option>
            {(snapshot.careStructureProfiles ?? [])
              .filter((c) => c.active)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-[#64748B] mb-1">
            Especialidade
          </label>
          <select
            value={specialty}
            onChange={(e) => setSpecialty(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#172B3A]"
          >
            <option value="all">Todas as especialidades</option>
            {specialties.map((sp) => (
              <option key={sp} value={sp}>
                {sp}
              </option>
            ))}
          </select>
        </div>
        </div>
        {!periodValidation.valid && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <p>{periodValidation.errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => applyPreset(30)}
              className="px-2.5 py-1 rounded-md border border-rose-300 bg-white text-[11px] font-medium text-rose-800 hover:bg-rose-100/60 cursor-pointer shrink-0"
            >
              Restaurar últimos 30 dias
            </button>
          </div>
        )}
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-slate-200 overflow-x-auto print:hidden">
        <nav className="flex gap-1 min-w-max" aria-label="Abas de Inteligência Gerencial">
          {TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => navigate(`/relatorios/${t.id}`)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'border-[#24677D] text-[#142D40] bg-white rounded-t-lg'
                    : 'border-transparent text-[#64748B] hover:text-[#172B3A] hover:border-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
                {t.id === 'alertas' && unreadAlertsCount > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-rose-100 text-rose-800">
                    {unreadAlertsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Active Tab Content */}
      <div>
        {!periodValidation.valid &&
        (activeTab === 'indicadores' ||
          activeTab === 'produtividade' ||
          activeTab === 'financeiro' ||
          activeTab === 'relatorios' ||
          activeTab === 'diagnostico') ? (
          <div
            role="status"
            className="bg-white border border-rose-200 rounded-xl p-6 text-center space-y-2"
          >
            <p className="text-sm font-semibold text-[#142D40]">
              Corrija o período selecionado para visualizar os indicadores
            </p>
            <p className="text-xs text-[#64748B]">{periodValidation.errorMessage}</p>
          </div>
        ) : (
          <>
            {activeTab === 'indicadores' && execSnapshot && (
              <AnalyticsIndicatorsTab exec={execSnapshot} />
            )}
            {activeTab === 'organizacao' && (
              <AnalyticsOrganizationTab snapshot={snapshot} todayIso={todayIso} />
            )}
            {activeTab === 'produtividade' && execSnapshot && (
              <AnalyticsProductivityTab productivity={execSnapshot.productivity} />
            )}
            {activeTab === 'financeiro' && execSnapshot && (
              <AnalyticsFinancialTab fin={execSnapshot.financialIntelligence} />
            )}
            {activeTab === 'metas' && (
              <AnalyticsGoalsTab snapshot={snapshot} todayIso={todayIso} onRefresh={refresh} />
            )}
            {activeTab === 'alertas' && <AnalyticsAlertsTab alerts={alerts} onRefresh={refresh} />}
            {activeTab === 'relatorios' && safeFilters && (
              <AnalyticsReportsTab
                snapshot={snapshot}
                filters={safeFilters}
                todayIso={todayIso}
                onRefresh={refresh}
              />
            )}
            {activeTab === 'diagnostico' && diagnostics && (
              <AnalyticsDiagnosticsTab diagnostics={diagnostics} />
            )}
          </>
        )}
      </div>
    </div>
  );
}
