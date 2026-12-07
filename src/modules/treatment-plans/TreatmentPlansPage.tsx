import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Eye, Pencil, Plus, Search } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import { computeTreatmentPlanProgress } from '@/src/domain/treatmentPlanRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addMinutesToTime24h, formatDateTimePtBr } from '@/src/lib/date';
import { TREATMENT_PLAN_STATUS_LABELS } from '@/src/lib/locale';
import { AppointmentFormModal } from '@/src/modules/appointments/AppointmentFormModal';
import { TreatmentPlan, TreatmentPlanStage } from '@/src/types/models';
import { TreatmentPlanDetailModal } from './TreatmentPlanDetailModal';
import { TreatmentPlanFormModal } from './TreatmentPlanFormModal';

export function TreatmentPlansPage() {
  const { snapshot } = useClinicData();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [profFilter, setProfFilter] = useState<string>('all');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<TreatmentPlan | null>(null);
  const [detailPlan, setDetailPlan] = useState<TreatmentPlan | null>(null);

  const [scheduleTarget, setScheduleTarget] = useState<{
    plan: TreatmentPlan;
    stage: TreatmentPlanStage;
  } | null>(null);

  const plans = snapshot?.treatmentPlans ?? [];
  const patientMap = useMemo(
    () => new Map((snapshot?.patients ?? []).map((p) => [p.id, p])),
    [snapshot?.patients]
  );
  const profMap = useMemo(
    () => new Map((snapshot?.professionals ?? []).map((p) => [p.id, p])),
    [snapshot?.professionals]
  );

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...plans]
      .filter((plan) => {
        if (statusFilter !== 'all' && plan.status !== statusFilter) return false;
        if (profFilter !== 'all' && plan.responsibleProfessionalId !== profFilter) return false;
        if (q) {
          const patient = patientMap.get(plan.patientId);
          const hay = [
            plan.title,
            plan.specialty,
            plan.objective,
            patient?.fullName ?? '',
            patient?.internalCode ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [plans, statusFilter, profFilter, search, patientMap]);

  if (!snapshot) return null;

  const activeCount = plans.filter((p) =>
    ['aceito', 'em_andamento', 'proposto'].includes(p.status)
  ).length;
  const draftCount = plans.filter((p) => p.status === 'rascunho').length;
  const concludedCount = plans.filter((p) => p.status === 'concluido').length;

  const handleScheduleStage = (plan: TreatmentPlan, stage: TreatmentPlanStage) => {
    setDetailPlan(null);
    setScheduleTarget({ plan, stage });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            Planos de tratamento
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
            Estruturação sequencial de etapas clínicas e vinculação administrativa com a agenda
            demonstrativa
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          onClick={() => {
            setEditingPlan(null);
            setFormModalOpen(true);
          }}
          icon={<Plus className="w-4 h-4" />}
        >
          Novo plano de tratamento
        </Button>
      </div>

      <ModuleBackendUnavailableBanner moduleName="Planos de Tratamento" />

      {/* Indicators */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Total de planos</div>
          <div className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1">
            {plans.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Propostos / Em andamento</div>
          <div className="text-2xl font-semibold text-[#24677D] font-mono tabular-nums mt-1">
            {activeCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Rascunhos</div>
          <div className="text-2xl font-semibold text-[#172B3A] font-mono tabular-nums mt-1">
            {draftCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Concluídos</div>
          <div className="text-2xl font-semibold text-emerald-700 font-mono tabular-nums mt-1">
            {concludedCount}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Pesquisar plano de tratamento"
            placeholder="Buscar por paciente, código, título ou especialidade..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-xs text-[#172B3A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
          />
        </div>

        <select
          aria-label="Filtrar por situação do plano"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
        >
          <option value="all">Todas as situações</option>
          {Object.entries(TREATMENT_PLAN_STATUS_LABELS).map(([val, label]) => (
            <option key={val} value={val}>
              {label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar por profissional responsável"
          value={profFilter}
          onChange={(e) => setProfFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
        >
          <option value="all">Todos os profissionais</option>
          {snapshot.professionals.map((prof) => (
            <option key={prof.id} value={prof.id}>
              {prof.name}
            </option>
          ))}
        </select>
      </div>

      {/* Plans Table */}
      {filteredPlans.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="w-5 h-5" />}
          title="Nenhum plano de tratamento encontrado"
          description="Ajuste os filtros aplicados ou cadastre um novo plano terapêutico demonstrativo."
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setEditingPlan(null);
                setFormModalOpen(true);
              }}
            >
              Novo plano de tratamento
            </Button>
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[#64748B]">
                  <th className="py-3 px-4 font-semibold">Plano / Especialidade</th>
                  <th className="py-3 px-4 font-semibold">Paciente</th>
                  <th className="py-3 px-4 font-semibold">Profissional responsável</th>
                  <th className="py-3 px-4 font-semibold">Progresso administrativo</th>
                  <th className="py-3 px-4 font-semibold">Situação</th>
                  <th className="py-3 px-4 font-semibold">Atualização</th>
                  <th className="py-3 px-4 font-semibold text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPlans.map((plan) => {
                  const patient = patientMap.get(plan.patientId);
                  const prof = profMap.get(plan.responsibleProfessionalId);
                  const progress = computeTreatmentPlanProgress(plan.stages);
                  return (
                    <tr key={plan.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#172B3A]">{plan.title}</div>
                        <div className="text-[11px] text-[#64748B]">{plan.specialty}</div>
                      </td>
                      <td className="py-3 px-4">
                        {patient ? (
                          <Link
                            to={`/pacientes/${patient.id}`}
                            className="font-medium text-[#24677D] hover:underline"
                          >
                            {patient.fullName}
                          </Link>
                        ) : (
                          '—'
                        )}
                        {patient && (
                          <div className="text-[11px] font-mono tabular-nums text-[#64748B]">
                            {patient.internalCode}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#172B3A]">
                        {prof?.name ?? 'Não identificado'}
                      </td>
                      <td className="py-3 px-4 min-w-[160px]">
                        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#172B3A] mb-1">
                          <span>
                            {progress.completedCount}/{progress.activeStagesCount} etapas
                          </span>
                          <span>{progress.percent}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-[#24677D]"
                            style={{ width: `${progress.percent}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[#172B3A] whitespace-nowrap">
                        {TREATMENT_PLAN_STATUS_LABELS[plan.status] ?? plan.status}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-[#64748B] whitespace-nowrap">
                        {formatDateTimePtBr(plan.updatedAt, snapshot.clinic.timezone)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailPlan(plan)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-[#142D40] hover:bg-slate-100 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Abrir</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlan(plan);
                              setFormModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-[#24677D] hover:bg-[#24677D]/10 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modals */}
      <TreatmentPlanFormModal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        editingPlan={editingPlan}
      />

      <TreatmentPlanDetailModal
        plan={detailPlan}
        onClose={() => setDetailPlan(null)}
        onEdit={(p) => {
          setEditingPlan(p);
          setFormModalOpen(true);
        }}
        onScheduleStage={handleScheduleStage}
      />

      <AppointmentFormModal
        open={Boolean(scheduleTarget)}
        onClose={() => setScheduleTarget(null)}
        defaultPatientId={scheduleTarget?.plan.patientId}
        defaultProfessionalId={
          scheduleTarget?.stage.professionalId ?? scheduleTarget?.plan.responsibleProfessionalId
        }
        defaultProcedureId={scheduleTarget?.stage.procedureId}
        defaultEndTime={
          scheduleTarget?.stage.plannedDurationMinutes
            ? addMinutesToTime24h('09:00', scheduleTarget.stage.plannedDurationMinutes)
            : undefined
        }
        defaultTreatmentPlanId={scheduleTarget?.plan.id}
        defaultTreatmentStageId={scheduleTarget?.stage.id}
        defaultType="procedimento"
      />
    </div>
  );
}
