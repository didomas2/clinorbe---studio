import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileSpreadsheet,
  HandCoins,
  Pencil,
  Scissors,
  Trash2,
} from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { Modal } from '@/src/components/ui/Modal';
import {
  ACCEPTED_PLAN_DISCLAIMER,
  WORKFLOW_INDEPENDENCE_NOTICE,
  computeTreatmentPlanProgress,
} from '@/src/domain/treatmentPlanRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatDateTimePtBr, formatIsoDatePtBr } from '@/src/lib/date';
import {
  APPOINTMENT_STATUS_LABELS,
  TREATMENT_PLAN_STATUS_LABELS,
  TREATMENT_STAGE_STATUS_LABELS,
} from '@/src/lib/locale';
import { BudgetFormModal } from '@/src/modules/finance/BudgetFormModal';
import { ReceivableFormModal } from '@/src/modules/finance/ReceivableFormModal';
import { SurgeryCaseFormModal } from '@/src/modules/surgery/SurgeryCaseFormModal';
import { clinicService } from '@/src/services/clinicService';
import { TreatmentPlan, TreatmentPlanStage } from '@/src/types/models';

interface TreatmentPlanDetailModalProps {
  plan: TreatmentPlan | null;
  onClose: () => void;
  onEdit: (plan: TreatmentPlan) => void;
  onScheduleStage: (plan: TreatmentPlan, stage: TreatmentPlanStage) => void;
}

export function TreatmentPlanDetailModal({
  plan,
  onClose,
  onEdit,
  onScheduleStage,
}: TreatmentPlanDetailModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const [confirmConcludeOpen, setConfirmConcludeOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [receivableOpen, setReceivableOpen] = useState(false);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [surgeryCaseModalOpen, setSurgeryCaseModalOpen] = useState(false);
  const [alternativeFilter, setAlternativeFilter] = useState<string>('all');
  const [busy, setBusy] = useState(false);

  if (!plan || !snapshot) return null;

  const livePlan = snapshot.treatmentPlans.find((tp) => tp.id === plan.id) ?? plan;
  const patient = snapshot.patients.find((p) => p.id === livePlan.patientId);
  const profMap = new Map(snapshot.professionals.map((p) => [p.id, p]));
  const responsibleProf = profMap.get(livePlan.responsibleProfessionalId);
  const progress = computeTreatmentPlanProgress(livePlan.stages);
  const linkedSurgicalCases = (snapshot.surgicalCases ?? []).filter(
    (sc) => sc.treatmentPlanId === livePlan.id
  );
  const timezone = snapshot.clinic.timezone;

  const hasRealized = livePlan.stages.some((s) => s.status === 'realizada');
  const hasActiveLinkedAppt = livePlan.stages.some((s) => {
    if (!s.linkedAppointmentId) return false;
    const appt = snapshot.appointments.find((a) => a.id === s.linkedAppointmentId);
    return Boolean(appt && appt.status !== 'cancelado');
  });
  const canDelete = !hasRealized && !hasActiveLinkedAppt;

  const handleCompleteStage = async (stage: TreatmentPlanStage) => {
    setBusy(true);
    const res = await clinicService.completeTreatmentPlanStage(livePlan.id, stage.id);
    setBusy(false);
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Não foi possível concluir etapa',
        description: res.error,
      });
      return;
    }
    await refresh();
    showToast({
      variant: 'success',
      title: 'Etapa marcada como realizada',
      description: `${stage.title} concluída administrativamente.`,
    });
  };

  const handleConcludePlan = async () => {
    setBusy(true);
    const res = await clinicService.updateTreatmentPlanStatus(livePlan.id, 'concluido');
    setBusy(false);
    setConfirmConcludeOpen(false);
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Não foi possível finalizar plano',
        description: res.error,
      });
      return;
    }
    await refresh();
    showToast({
      variant: 'success',
      title: 'Plano finalizado',
      description: `${livePlan.title} marcado como concluído.`,
    });
  };

  const handleDeletePlan = async () => {
    setBusy(true);
    const res = await clinicService.deleteTreatmentPlan(livePlan.id);
    setBusy(false);
    setConfirmDeleteOpen(false);
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Exclusão bloqueada',
        description: res.error,
      });
      return;
    }
    await refresh();
    showToast({
      variant: 'info',
      title: 'Plano excluído',
      description: `${livePlan.title} foi removido do armazenamento demonstrativo.`,
    });
    onClose();
  };

  const alternatives = livePlan.alternatives ?? [];
  const alternativeMap = new Map(alternatives.map((a) => [a.id, a]));
  const stageMap = new Map(livePlan.stages.map((s) => [s.id, s]));
  const sortedStages = [...livePlan.stages]
    .filter((s) =>
      alternativeFilter === 'all' ? true : (s.alternativeId ?? '__common__') === alternativeFilter
    )
    .sort((a, b) => (a.phaseOrder ?? 999) - (b.phaseOrder ?? 999) || a.order - b.order);

  return (
    <>
      <Modal
        open={Boolean(plan)}
        onClose={onClose}
        title={livePlan.title}
        subtitle={`Especialidade: ${livePlan.specialty} · ${
          TREATMENT_PLAN_STATUS_LABELS[livePlan.status] ?? livePlan.status
        }`}
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-5">
          {/* Header metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-[#F4F7FA] border border-slate-200 text-xs">
            <div>
              <span className="text-[#64748B] font-semibold block">Paciente</span>
              <div className="mt-0.5 flex items-center gap-2">
                <span className="font-medium text-[#172B3A]">
                  {patient ? `${patient.fullName} (${patient.internalCode})` : 'Não localizado'}
                </span>
                {patient && (
                  <Link
                    to={`/pacientes/${patient.id}`}
                    onClick={onClose}
                    className="inline-flex items-center gap-1 text-[#24677D] font-medium hover:underline"
                  >
                    <span>Perfil</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                )}
              </div>
            </div>

            <div>
              <span className="text-[#64748B] font-semibold block">Profissional responsável</span>
              <span className="mt-0.5 block font-medium text-[#172B3A]">
                {responsibleProf?.name ?? 'Não identificado'}
              </span>
            </div>

            <div className="sm:col-span-2">
              <span className="text-[#64748B] font-semibold block">Objetivo</span>
              <p className="mt-0.5 text-[#172B3A] leading-relaxed">{livePlan.objective}</p>
            </div>

            {livePlan.acceptedAt && (
              <div className="sm:col-span-2 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Registro administrativo de aceite em{' '}
                <span className="font-mono tabular-nums">
                  {formatDateTimePtBr(livePlan.acceptedAt, timezone)}
                </span>
                . {ACCEPTED_PLAN_DISCLAIMER}
              </div>
            )}
            {linkedSurgicalCases.length > 0 && (
              <div className="sm:col-span-2 pt-1 space-y-1">
                <span className="text-[#64748B] font-semibold block">
                  Casos cirúrgicos vinculados ({linkedSurgicalCases.length})
                </span>
                <div className="flex flex-wrap gap-2">
                  {linkedSurgicalCases.map((sc) => (
                    <Link
                      key={sc.id}
                      to={`/cirurgias/caso/${sc.id}`}
                      onClick={onClose}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[#24677D] font-medium hover:underline"
                    >
                      <Scissors className="w-3 h-3" />
                      <span className="font-mono">{sc.code}</span>
                      <span>{sc.primaryProcedureNameSnapshot}</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Administrative Progress Bar */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#172B3A]">
                Progresso administrativo das etapas
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                {progress.completedCount}/{progress.activeStagesCount} etapa(s) realizada(s) ·{' '}
                {progress.percent}%
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-[#24677D] transition-all"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
            <p className="text-[11px] text-[#64748B]">
              Progresso administrativo de etapas (exclui etapas canceladas) — não representa
              prognóstico clínico.
            </p>
          </div>

          <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-[11px] text-[#64748B]">
            {WORKFLOW_INDEPENDENCE_NOTICE}
          </div>

          {alternatives.length > 0 && (
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
              <span className="text-xs font-semibold text-[#172B3A] block">
                Alternativas terapêuticas ({alternatives.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setAlternativeFilter('all')}
                  className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer ${
                    alternativeFilter === 'all'
                      ? 'bg-[#142D40] text-white border-[#142D40]'
                      : 'bg-white text-[#172B3A] border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Todas ({livePlan.stages.length})
                </button>
                {alternatives.map((alt) => (
                  <button
                    key={alt.id}
                    type="button"
                    onClick={() => setAlternativeFilter(alt.id)}
                    className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer ${
                      alternativeFilter === alt.id
                        ? 'bg-[#142D40] text-white border-[#142D40]'
                        : 'bg-white text-[#172B3A] border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {alt.label}
                    {alt.isRecommendedByClinician ? ' · Recomendada' : ''}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Ordered Stages */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Etapas do plano ({sortedStages.length})
            </h3>
            <div className="space-y-2.5">
              {sortedStages.map((stage) => {
                const stageProf = stage.professionalId
                  ? profMap.get(stage.professionalId)
                  : responsibleProf;
                const linkedAppt = stage.linkedAppointmentId
                  ? snapshot.appointments.find((a) => a.id === stage.linkedAppointmentId)
                  : undefined;
                const hasActiveAppt = Boolean(linkedAppt && linkedAppt.status !== 'cancelado');
                const isPlanCanceled = livePlan.status === 'cancelado';
                const canSchedule =
                  !isPlanCanceled &&
                  stage.status !== 'realizada' &&
                  stage.status !== 'cancelada' &&
                  !hasActiveAppt;
                const canMarkComplete =
                  !isPlanCanceled &&
                  stage.status !== 'realizada' &&
                  stage.status !== 'cancelada';

                return (
                  <div
                    key={stage.id}
                    className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                      stage.status === 'realizada'
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : stage.status === 'cancelada'
                          ? 'border-slate-200 bg-slate-50 opacity-70'
                          : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono tabular-nums font-semibold text-[#24677D]">
                            #{stage.order}
                          </span>
                          <span className="font-semibold text-[#172B3A]">{stage.title}</span>
                          {stage.plannedDurationMinutes && (
                            <span className="font-mono tabular-nums text-[11px] text-[#64748B]">
                              ({stage.plannedDurationMinutes} min)
                            </span>
                          )}
                        </div>
                        {stage.procedureNameSnapshot &&
                          stage.procedureNameSnapshot !== stage.title && (
                            <p className="text-[11px] text-[#64748B]">
                              Procedimento (snapshot): {stage.procedureNameSnapshot}
                            </p>
                          )}
                        <p className="text-[11px] text-[#64748B]">
                          Profissional: {stageProf?.name ?? 'Não definido'} · Situação:{' '}
                          <strong className="text-[#172B3A]">
                            {TREATMENT_STAGE_STATUS_LABELS[stage.status] ?? stage.status}
                          </strong>
                        </p>
                        {(stage.alternativeId ||
                          stage.phaseName ||
                          stage.anatomicalRegion ||
                          (stage.teeth && stage.teeth.length > 0) ||
                          stage.sourceOdontogramRecordId) && (
                          <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                            {stage.alternativeId && alternativeMap.get(stage.alternativeId) && (
                              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[#142D40] font-medium">
                                {alternativeMap.get(stage.alternativeId)!.label}
                              </span>
                            )}
                            {stage.phaseName && (
                              <span className="px-2 py-0.5 rounded bg-[#F4F7FA] border border-slate-200 text-[#24677D] font-medium">
                                {stage.phaseOrder ? `Fase ${stage.phaseOrder}: ` : ''}
                                {stage.phaseName}
                              </span>
                            )}
                            {stage.teeth && stage.teeth.length > 0 && (
                              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[#172B3A]">
                                FDI: {stage.teeth.join(', ')}
                              </span>
                            )}
                            {stage.anatomicalRegion && (
                              <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[#64748B]">
                                Região: {stage.anatomicalRegion}
                              </span>
                            )}
                            {stage.sourceOdontogramRecordId && (
                              <span className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-[#24677D]">
                                Origem: Odontograma confirmado
                              </span>
                            )}
                          </div>
                        )}
                        {stage.dependsOnStageIds && stage.dependsOnStageIds.length > 0 && (
                          <p className="text-[11px] text-amber-800 pt-0.5">
                            Pré-requisito(s):{' '}
                            {stage.dependsOnStageIds
                              .map((depId) => stageMap.get(depId)?.title ?? depId)
                              .join('; ')}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {canSchedule && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() => onScheduleStage(livePlan, stage)}
                            icon={<CalendarPlus className="w-3.5 h-3.5" />}
                          >
                            Agendar etapa
                          </Button>
                        )}
                        {canMarkComplete && (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleCompleteStage(stage)}
                            icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                          >
                            Marcar como realizada
                          </Button>
                        )}
                      </div>
                    </div>

                    {linkedAppt && (
                      <div className="text-[11px] text-[#142D40] bg-[#F4F7FA] border border-slate-200 rounded-md px-2.5 py-1.5 font-mono tabular-nums">
                        Agendamento vinculado: {formatIsoDatePtBr(linkedAppt.date)} ·{' '}
                        {linkedAppt.startTime}–{linkedAppt.endTime} (
                        {APPOINTMENT_STATUS_LABELS[linkedAppt.status] ?? linkedAppt.status})
                      </div>
                    )}

                    {stage.completedAt && (
                      <div className="text-[11px] text-emerald-800 font-mono tabular-nums">
                        Concluída em {formatDateTimePtBr(stage.completedAt, timezone)}
                      </div>
                    )}

                    {stage.notes && <p className="text-[11px] text-[#64748B]">{stage.notes}</p>}
                  </div>
                );
              })}
            </div>
          </div>

          {livePlan.generalNotes && (
            <div className="text-xs text-[#64748B] bg-[#F4F7FA] border border-slate-200 rounded-lg p-3">
              <span className="font-semibold text-[#172B3A] block mb-0.5">Observações gerais</span>
              {livePlan.generalNotes}
            </div>
          )}

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-slate-200">
            <div className="flex items-center gap-2">
              {canDelete && (
                <Button
                  variant="danger"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmDeleteOpen(true)}
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                >
                  Excluir plano
                </Button>
              )}
              {livePlan.status !== 'concluido' && livePlan.status !== 'cancelado' && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmConcludeOpen(true)}
                  icon={<ClipboardCheck className="w-3.5 h-3.5" />}
                >
                  Finalizar plano
                </Button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              {livePlan.status !== 'cancelado' && (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setSurgeryCaseModalOpen(true)}
                    icon={<Scissors className="w-3.5 h-3.5" />}
                  >
                    Criar caso cirúrgico
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setBudgetOpen(true)}
                    icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                  >
                    Gerar orçamento
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setReceivableOpen(true)}
                    icon={<HandCoins className="w-3.5 h-3.5" />}
                  >
                    Gerar conta a receber
                  </Button>
                </>
              )}
              <Button variant="secondary" size="sm" onClick={onClose}>
                Fechar
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  onClose();
                  onEdit(livePlan);
                }}
                icon={<Pencil className="w-3.5 h-3.5" />}
              >
                Editar
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmConcludeOpen}
        onClose={() => setConfirmConcludeOpen(false)}
        onConfirm={() => void handleConcludePlan()}
        title="Finalizar plano de tratamento?"
        description={`O plano "${livePlan.title}" será marcado como concluído no registro administrativo demonstrativo.`}
        confirmLabel="Finalizar plano"
        loading={busy}
      />

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => void handleDeletePlan()}
        title="Excluir plano de tratamento?"
        description={`O plano "${livePlan.title}" não possui etapas realizadas nem agendamentos ativos vinculados e será removido.`}
        confirmLabel="Excluir definitivamente"
        variant="danger"
        loading={busy}
      />

      <ReceivableFormModal
        open={receivableOpen}
        onClose={() => setReceivableOpen(false)}
        prefill={{
          origin: 'plano_tratamento',
          patientId: livePlan.patientId,
          professionalId: livePlan.responsibleProfessionalId,
          treatmentPlanId: livePlan.id,
          description: `Plano de tratamento — ${livePlan.title}`,
        }}
      />

      <BudgetFormModal
        open={budgetOpen}
        onClose={() => setBudgetOpen(false)}
        prefill={{
          patientId: livePlan.patientId,
          professionalId: livePlan.responsibleProfessionalId,
          treatmentPlanId: livePlan.id,
          title:
            alternativeFilter !== 'all' && alternativeMap.has(alternativeFilter)
              ? `Orçamento — ${livePlan.title} (${alternativeMap.get(alternativeFilter)?.label})`
              : `Orçamento — ${livePlan.title}`,
          items: sortedStages
            .filter((s) => s.status !== 'cancelada')
            .map((s) => {
              const proc = s.procedureId
                ? snapshot.procedures.find((p) => p.id === s.procedureId)
                : undefined;
              const approvedSnap = s.procedureId
                ? [...(snapshot.pricingSnapshots ?? [])]
                    .filter((snap) => snap.status === 'aprovada' && snap.procedureId === s.procedureId)
                    .sort((a, b) => (b.approvedAt ?? b.updatedAt).localeCompare(a.approvedAt ?? a.updatedAt))[0]
                : undefined;
              const resolvedUnitPrice =
                approvedSnap && approvedSnap.approvedPriceCents > 0
                  ? approvedSnap.approvedPriceCents
                  : (proc?.financialPrep?.referenceFeeCents ?? 0);
              return {
                procedureId: s.procedureId,
                procedureCodeSnapshot: proc?.code,
                nameSnapshot: s.title || s.procedureNameSnapshot,
                specialtySnapshot: proc?.specialty ?? livePlan.specialty,
                quantity: 1,
                unitPriceCents: resolvedUnitPrice,
                discountCents: 0,
                notes: s.notes,
                treatmentPlanStageId: s.id,
                alternativeId: s.alternativeId,
                phaseName: s.phaseName,
                phaseOrder: s.phaseOrder,
                teeth: s.teeth ? [...s.teeth] : undefined,
                anatomicalRegion: s.anatomicalRegion,
                pricingSnapshotId: approvedSnap?.id,
                pricingUnitSnapshotCents: resolvedUnitPrice,
                pricingSnapshotCapturedAt: approvedSnap?.approvedAt ?? approvedSnap?.updatedAt,
                internalCostSnapshotCents: approvedSnap?.memory?.totalEstimatedCostCents,
                internalMarginBpSnapshot: approvedSnap?.memory?.operatingMarginOnGrossBp,
              };
            }),
        }}
      />
      <SurgeryCaseFormModal
        open={surgeryCaseModalOpen}
        onClose={() => setSurgeryCaseModalOpen(false)}
        defaultPatientId={livePlan.patientId}
        defaultProfessionalId={livePlan.responsibleProfessionalId}
        defaultTreatmentPlanId={livePlan.id}
        defaultProcedureId={sortedStages[0]?.procedureId}
        defaultProcedureName={sortedStages[0]?.procedureNameSnapshot ?? livePlan.title}
        defaultDurationMinutes={sortedStages[0]?.plannedDurationMinutes}
      />
    </>
  );
}
