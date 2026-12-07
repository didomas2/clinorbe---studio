import React, { useMemo, useState } from 'react';
import { APP_VERSION_LABEL } from '@/shared/version';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ClipboardCheck,
  FileCheck2,
  FolderKanban,
  Layers,
  Plus,
  Search,
  Scissors,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/src/components/ui/Button';
import { computePreOpPendingSummary } from '@/src/domain/surgery/preOpRules';
import { computePostOpPendingAlerts } from '@/src/domain/surgery/postOpRules';
import {
  computeSurgicalDashboardMetrics,
  filterSurgicalCases,
  SURGICAL_LOCATION_TYPE_LABELS,
  SURGICAL_STATUS_BADGE_CLASSES,
  SURGICAL_STATUS_LABELS,
} from '@/src/domain/surgery/surgicalCaseRules';
import { formatDurationMinutesLabel } from '@/src/domain/surgery/operativeRecordRules';
import { SURGICAL_MATERIAL_USAGE_LABELS } from '@/src/domain/surgery/traceabilityRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDateBR, getTodayIsoDate } from '@/src/lib/date';
import type { SurgicalCaseStatus, SurgicalLocationType } from '@/src/types/models';
import { SurgeryCaseFormModal } from './SurgeryCaseFormModal';
import { SurgeryIndicatorsTab } from './SurgeryIndicatorsTab';
import { SurgeryProtocolsTab } from './SurgeryProtocolsTab';

type CentralTabKey =
  | 'visao-geral'
  | 'cirurgias'
  | 'pre-operatorio'
  | 'registros-materiais'
  | 'pos-operatorio'
  | 'protocolos'
  | 'indicadores';

const CENTRAL_TABS: Array<{ key: CentralTabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'visao-geral', label: 'Visão geral', icon: FolderKanban },
  { key: 'cirurgias', label: 'Casos cirúrgicos', icon: Scissors },
  { key: 'pre-operatorio', label: 'Pré-operatório', icon: ClipboardCheck },
  { key: 'registros-materiais', label: 'Registros e materiais', icon: FileCheck2 },
  { key: 'pos-operatorio', label: 'Pós-operatório', icon: Activity },
  { key: 'protocolos', label: 'Modelos estruturais', icon: Layers },
  { key: 'indicadores', label: 'Indicadores', icon: BarChart3 },
];

export function SurgeryPage() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const { snapshot, refresh } = useClinicData();

  const activeTab: CentralTabKey = CENTRAL_TABS.some((t) => t.key === tab)
    ? (tab as CentralTabKey)
    : 'visao-geral';

  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<SurgicalCaseStatus | 'all'>('all');
  const [professionalFilter, setProfessionalFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<SurgicalLocationType | 'all'>('all');
  const [includeArchived, setIncludeArchived] = useState(false);

  const todayIso = getTodayIsoDate(snapshot?.clinic.timezone);

  const patientNameById = useMemo(
    () => new Map((snapshot?.patients ?? []).map((p) => [p.id, p.fullName])),
    [snapshot]
  );
  const profNameById = useMemo(
    () => new Map((snapshot?.professionals ?? []).map((p) => [p.id, p.name])),
    [snapshot]
  );

  const metrics = useMemo(
    () =>
      computeSurgicalDashboardMetrics({
        cases: snapshot?.surgicalCases ?? [],
        followUpPlans: snapshot?.postOpFollowUpPlans ?? [],
        complications: snapshot?.postOpComplications ?? [],
        todayIso,
      }),
    [snapshot, todayIso]
  );

  const filteredCases = useMemo(
    () =>
      filterSurgicalCases(
        snapshot?.surgicalCases ?? [],
        {
          searchTerm,
          status: statusFilter,
          professionalId: professionalFilter,
          locationType: locationFilter,
          includeArchived,
        },
        patientNameById
      ).sort((a, b) => (b.plannedDate ?? b.createdAt).localeCompare(a.plannedDate ?? a.createdAt)),
    [
      snapshot,
      searchTerm,
      statusFilter,
      professionalFilter,
      locationFilter,
      includeArchived,
      patientNameById,
    ]
  );

  const postOpAlerts = useMemo(
    () =>
      computePostOpPendingAlerts({
        cases: snapshot?.surgicalCases ?? [],
        plans: snapshot?.postOpFollowUpPlans ?? [],
        evolutions: snapshot?.postOpEvolutions ?? [],
        complications: snapshot?.postOpComplications ?? [],
        todayIso,
      }),
    [snapshot, todayIso]
  );

  if (!snapshot) return null;

  const setTab = (next: CentralTabKey) => {
    navigate(next === 'visao-geral' ? '/cirurgias' : `/cirurgias/${next}`);
  };

  const preOpCases = (snapshot.surgicalCases ?? []).filter(
    (c) =>
      !c.archived &&
      (c.status === 'em_planejamento' ||
        c.status === 'preparacao_pre_op' ||
        c.status === 'programada')
  );

  return (
    <div className="space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#142D40] tracking-tight">
            Central Cirúrgica e Pós-Operatório
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Planejamento, preparação pré-operatória, registro transoperatório, rastreabilidade de implantes/biomateriais e acompanhamento pós-operatório ({APP_VERSION_LABEL} · Demonstrativo).
          </p>
        </div>
        <Button onClick={() => setNewCaseOpen(true)}>
          <Plus className="w-4 h-4" />
          Novo caso cirúrgico
        </Button>
      </div>

      <ModuleBackendUnavailableBanner moduleName="Cirurgias e Pós-Operatório" />

      {/* Navegação interna por abas */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto">
        {CENTRAL_TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#142D40] text-white'
                  : 'text-[#64748B] hover:bg-slate-100 hover:text-[#142D40]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ABA 1: VISÃO GERAL */}
      {activeTab === 'visao-geral' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-[#64748B]">Em planejamento / Pré-op</p>
              <p className="text-2xl font-bold text-[#142D40] mt-1">
                {metrics.plannedCount + metrics.inPreOpPreparationCount}
              </p>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                {metrics.plannedCount} planej. · {metrics.inPreOpPreparationCount} preparação
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-[#64748B]">Programadas / Com pendências</p>
              <p className="text-2xl font-bold text-[#142D40] mt-1">
                {metrics.scheduledCount} / {metrics.withPreOpPendingsCount}
              </p>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                Próximas a partir de hoje: {metrics.upcomingSurgeriesCount}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-[#64748B]">Realizadas / Em pós-operatório</p>
              <p className="text-2xl font-bold text-[#142D40] mt-1">
                {metrics.performedInPeriodCount} / {metrics.inPostOpFollowUpCount}
              </p>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                Retornos pendentes: {metrics.pendingPostOpReturnsCount}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-[#64748B]">Intercorrências ativas</p>
              <p className="text-2xl font-bold text-amber-700 mt-1">
                {metrics.activeComplicationsCount}
              </p>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                Classificação manual pelo profissional
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Casos ativos recentes */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#142D40]">
                  Casos cirúrgicos ativos recentes
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('cirurgias')}
                  className="text-xs font-medium text-[#24677D] hover:underline"
                >
                  Ver todos
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {(snapshot.surgicalCases ?? [])
                  .filter((c) => !c.archived)
                  .slice(0, 6)
                  .map((c) => (
                    <Link
                      key={c.id}
                      to={`/cirurgias/caso/${c.id}`}
                      className="py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 px-2 rounded-md transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#142D40] truncate">
                          {c.code} · {c.primaryProcedureNameSnapshot}
                        </p>
                        <p className="text-[11px] text-[#64748B] truncate">
                          {patientNameById.get(c.patientId) ?? '—'} ·{' '}
                          {c.plannedDate ? formatIsoDateBR(c.plannedDate) : 'Sem data'} ·{' '}
                          {c.locationName}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${
                          SURGICAL_STATUS_BADGE_CLASSES[c.status]
                        }`}
                      >
                        {SURGICAL_STATUS_LABELS[c.status]}
                      </span>
                    </Link>
                  ))}
              </div>
            </div>

            {/* Pendências administrativas de pós-operatório */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#142D40] flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  Pendências administrativas de acompanhamento
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('pos-operatorio')}
                  className="text-xs font-medium text-[#24677D] hover:underline"
                >
                  Abrir pós-op
                </button>
              </div>
              {postOpAlerts.length === 0 ? (
                <p className="text-xs text-[#64748B] py-4">
                  Nenhuma pendência administrativa de retorno ou acompanhamento no momento.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {postOpAlerts.map((al, i) => (
                    <Link
                      key={`${al.surgicalCaseId}-${i}`}
                      to={`/cirurgias/caso/${al.surgicalCaseId}`}
                      className="block rounded-lg border border-slate-200 bg-[#F4F7FA] p-2.5 hover:border-[#24677D] transition-colors"
                    >
                      <p className="text-xs font-semibold text-[#142D40]">
                        {al.surgicalCaseCode} · {patientNameById.get(al.patientId) ?? 'Paciente'}
                      </p>
                      <p className="text-[11px] text-[#64748B] mt-0.5">{al.summary}</p>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: LISTA COMPLETA DE CASOS CIRÚRGICOS */}
      {activeTab === 'cirurgias' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por código, paciente, procedimento ou local..."
                className="w-full rounded-md border border-slate-300 pl-9 pr-3 py-1.5 text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as SurgicalCaseStatus | 'all')}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todos os status</option>
              {(Object.keys(SURGICAL_STATUS_LABELS) as SurgicalCaseStatus[]).map((st) => (
                <option key={st} value={st}>
                  {SURGICAL_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
            <select
              value={professionalFilter}
              onChange={(e) => setProfessionalFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todos os profissionais</option>
              {snapshot.professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value as SurgicalLocationType | 'all')}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todos os locais</option>
              {(Object.keys(SURGICAL_LOCATION_TYPE_LABELS) as SurgicalLocationType[]).map((lt) => (
                <option key={lt} value={lt}>
                  {SURGICAL_LOCATION_TYPE_LABELS[lt]}
                </option>
              ))}
            </select>
            <label className="sm:col-span-2 lg:col-span-5 inline-flex items-center gap-2 text-xs text-[#64748B]">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
              />
              Incluir casos arquivados
            </label>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Código / Procedimento</th>
                  <th className="px-4 py-2.5 font-semibold">Paciente</th>
                  <th className="px-4 py-2.5 font-semibold">Profissional</th>
                  <th className="px-4 py-2.5 font-semibold">Data / Local</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCases.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[#64748B]">
                      Nenhum caso cirúrgico encontrado com os filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  filteredCases.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#142D40]">
                          {c.code} — {c.primaryProcedureNameSnapshot}
                        </p>
                        <p className="text-[11px] text-[#64748B]">{c.specialty}</p>
                      </td>
                      <td className="px-4 py-3 text-[#172B3A]">
                        {patientNameById.get(c.patientId) ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-[#172B3A]">
                        {profNameById.get(c.responsibleProfessionalId) ?? '—'}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-[#172B3A]">
                          {c.plannedDate ? formatIsoDateBR(c.plannedDate) : 'Sem data'}
                          {c.plannedStartTime ? ` · ${c.plannedStartTime}` : ''}
                        </p>
                        <p className="text-[11px] text-[#64748B]">{c.locationName}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                            SURGICAL_STATUS_BADGE_CLASSES[c.status]
                          }`}
                        >
                          {SURGICAL_STATUS_LABELS[c.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          to={`/cirurgias/caso/${c.id}`}
                          className="text-[#24677D] font-semibold hover:underline"
                        >
                          Abrir caso
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ABA 3: CENTRAL DE PREPARAÇÃO PRÉ-OPERATÓRIA */}
      {activeTab === 'pre-operatorio' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <div className="p-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-[#142D40]">
              Acompanhamento de pendências pré-operatórias (sem liberação clínica automática)
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Organiza pendências administrativas, documentais, exames sem avaliação e verificações clínicas ainda sem registro.
            </p>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Caso / Paciente</th>
                <th className="px-4 py-2.5 font-semibold">Data prevista</th>
                <th className="px-4 py-2.5 font-semibold">Checklist</th>
                <th className="px-4 py-2.5 font-semibold">Exames pend.</th>
                <th className="px-4 py-2.5 font-semibold">Avaliação prof.</th>
                <th className="px-4 py-2.5 font-semibold text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {preOpCases.map((c) => {
                const p = computePreOpPendingSummary(c);
                return (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#142D40]">
                        {c.code} · {c.primaryProcedureNameSnapshot}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        {patientNameById.get(c.patientId) ?? '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {c.plannedDate ? formatIsoDateBR(c.plannedDate) : 'Sem data'}
                    </td>
                    <td className="px-4 py-3">
                      {p.checkedChecklistItems}/{p.totalChecklistItems} conferidos
                    </td>
                    <td className="px-4 py-3">{p.examsPendingCount}</td>
                    <td className="px-4 py-3">
                      {p.hasProfessionalAssessment ? 'Registrada' : 'Sem registro'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`/cirurgias/caso/${c.id}`}
                        className="text-[#24677D] font-semibold hover:underline"
                      >
                        Conferir caso
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ABA 4: REGISTROS TRANSOPERATÓRIOS E RASTREABILIDADE */}
      {activeTab === 'registros-materiais' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#142D40]">
              Registros transoperatórios ({(snapshot.surgicalOperativeRecords ?? []).length})
            </h2>
            <div className="divide-y divide-slate-100">
              {(snapshot.surgicalOperativeRecords ?? []).map((rec) => (
                <Link
                  key={rec.id}
                  to={`/cirurgias/caso/${rec.surgicalCaseId}`}
                  className="block py-2.5 hover:bg-slate-50 px-2 rounded"
                >
                  <p className="text-xs font-semibold text-[#142D40]">
                    {patientNameById.get(rec.patientId) ?? 'Paciente'} · {rec.proceduresPerformed}
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    {formatIsoDateBR(rec.startDateTimeIso.slice(0, 10))}{' '}
                    {rec.startDateTimeIso.slice(11, 16)} → {rec.endDateTimeIso.slice(11, 16)} (
                    {formatDurationMinutesLabel(rec.actualDurationMinutes)}) ·{' '}
                    {rec.status === 'finalizado' ? 'Finalizado' : 'Rascunho'}
                  </p>
                </Link>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h2 className="text-sm font-semibold text-[#142D40]">
              Rastreabilidade de implantes e biomateriais (
              {(snapshot.surgicalMaterialItems ?? []).length})
            </h2>
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {(snapshot.surgicalMaterialItems ?? []).map((m) => (
                <Link
                  key={m.id}
                  to={`/cirurgias/caso/${m.surgicalCaseId}`}
                  className="block py-2.5 hover:bg-slate-50 px-2 rounded"
                >
                  <p className="text-xs font-semibold text-[#142D40]">
                    {m.productName} ({String(m.quantity).replace('.', ',')} {m.unit})
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    {patientNameById.get(m.patientId) ?? 'Paciente'} ·{' '}
                    {SURGICAL_MATERIAL_USAGE_LABELS[m.usageStage]}
                    {m.lotNumber ? ` · Lote ${m.lotNumber}` : ''}
                    {m.toothFdi ? ` · FDI ${m.toothFdi}` : ''}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ABA 5: ACOMPANHAMENTO PÓS-OPERATÓRIO */}
      {activeTab === 'pos-operatorio' && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h2 className="text-sm font-semibold text-[#142D40]">
            Fila administrativa de acompanhamentos pós-operatórios e pendências
          </h2>
          {postOpAlerts.length === 0 ? (
            <p className="text-xs text-[#64748B]">
              Nenhuma pendência pós-operatória ativa encontrada.
            </p>
          ) : (
            <div className="space-y-2">
              {postOpAlerts.map((al, idx) => (
                <Link
                  key={`${al.surgicalCaseId}-${idx}`}
                  to={`/cirurgias/caso/${al.surgicalCaseId}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 hover:border-[#24677D]"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#142D40]">
                      {al.surgicalCaseCode} · {patientNameById.get(al.patientId) ?? 'Paciente'}
                    </p>
                    <p className="text-xs text-[#64748B]">{al.summary}</p>
                  </div>
                  <span className="text-xs font-semibold text-[#24677D] whitespace-nowrap">
                    Abrir caso →
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ABA 6: MODELOS ESTRUTURAIS */}
      {activeTab === 'protocolos' && (
        <SurgeryProtocolsTab snapshot={snapshot} onRefresh={refresh} />
      )}

      {/* ABA 7: INDICADORES */}
      {activeTab === 'indicadores' && <SurgeryIndicatorsTab snapshot={snapshot} />}

      <SurgeryCaseFormModal
        open={newCaseOpen}
        onClose={() => setNewCaseOpen(false)}
        onSaved={(created) => navigate(`/cirurgias/caso/${created.id}`)}
      />
    </div>
  );
}
