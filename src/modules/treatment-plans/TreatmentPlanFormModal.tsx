import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  ACCEPTED_PLAN_DISCLAIMER,
  TreatmentPlanAlternativeInput,
  TreatmentPlanInput,
  TreatmentPlanStageInput,
  WORKFLOW_INDEPENDENCE_NOTICE,
  reorderTreatmentStages,
  validateTreatmentPlanInput,
} from '@/src/domain/treatmentPlanRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import {
  TREATMENT_PLAN_STATUS_LABELS,
  TREATMENT_STAGE_STATUS_LABELS,
} from '@/src/lib/locale';
import { generateUuid } from '@/src/lib/uuid';
import { clinicService } from '@/src/services/clinicService';
import {
  TreatmentPlan,
  TreatmentPlanStatus,
  TreatmentStageStatus,
} from '@/src/types/models';

interface TreatmentPlanFormModalProps {
  open: boolean;
  onClose: () => void;
  editingPlan?: TreatmentPlan | null;
  defaultPatientId?: string;
  onSaved?: (plan: TreatmentPlan) => void;
}

function createEmptyStage(alternativeId?: string): TreatmentPlanStageInput {
  return {
    id: generateUuid(),
    procedureId: undefined,
    procedureNameSnapshot: '',
    title: '',
    description: '',
    professionalId: '',
    plannedDurationMinutes: 45,
    status: 'planejada',
    alternativeId,
    phaseName: '',
    phaseOrder: undefined,
    dependsOnStageIds: [],
    anatomicalRegion: '',
    teeth: [],
    notes: '',
  };
}

function createEmptyAlternative(index: number): TreatmentPlanAlternativeInput {
  return {
    id: generateUuid(),
    code: `ALT-${index + 1}`,
    label: `Alternativa ${String.fromCharCode(65 + (index % 26))}`,
    description: '',
    isRecommendedByClinician: index === 0,
    status: 'ativa',
  };
}

export function TreatmentPlanFormModal({
  open,
  onClose,
  editingPlan,
  defaultPatientId,
  onSaved,
}: TreatmentPlanFormModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const [form, setForm] = useState<TreatmentPlanInput>({
    patientId: '',
    responsibleProfessionalId: '',
    title: '',
    objective: '',
    specialty: '',
    status: 'rascunho',
    stages: [createEmptyStage()],
    generalNotes: '',
    financialPrep: { notes: '' },
  });
  const [acceptedAcknowledged, setAcceptedAcknowledged] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const patients = [...(snapshot?.patients ?? [])].sort((a, b) =>
    a.fullName.localeCompare(b.fullName, 'pt-BR')
  );
  const professionals = snapshot?.professionals ?? [];
  const procedures = snapshot?.procedures ?? [];

  useEffect(() => {
    if (!open || !snapshot) return;
    setErrors({});

    if (editingPlan) {
      setForm({
        patientId: editingPlan.patientId,
        responsibleProfessionalId: editingPlan.responsibleProfessionalId,
        title: editingPlan.title,
        objective: editingPlan.objective,
        specialty: editingPlan.specialty,
        status: editingPlan.status,
        alternatives: (editingPlan.alternatives ?? []).map((alt) => ({
          id: alt.id,
          code: alt.code ?? '',
          label: alt.label,
          description: alt.description ?? '',
          isRecommendedByClinician: Boolean(alt.isRecommendedByClinician),
          status: alt.status,
          notes: alt.notes ?? '',
        })),
        selectedAlternativeId: editingPlan.selectedAlternativeId,
        stages: [...editingPlan.stages]
          .sort((a, b) => a.order - b.order)
          .map((s) => ({
            id: s.id,
            procedureId: s.procedureId,
            procedureNameSnapshot: s.procedureNameSnapshot,
            title: s.title,
            description: s.description ?? '',
            professionalId: s.professionalId ?? '',
            plannedDurationMinutes: s.plannedDurationMinutes,
            status: s.status,
            linkedAppointmentId: s.linkedAppointmentId,
            completedAt: s.completedAt,
            alternativeId: s.alternativeId,
            phaseName: s.phaseName ?? '',
            phaseOrder: s.phaseOrder,
            dependsOnStageIds: s.dependsOnStageIds ?? [],
            anatomicalRegion: s.anatomicalRegion ?? '',
            teeth: s.teeth ?? [],
            surfaces: s.surfaces,
            sourceOdontogramRecordId: s.sourceOdontogramRecordId,
            notes: s.notes ?? '',
          })),
        generalNotes: editingPlan.generalNotes ?? '',
        financialPrep: {
          notes: editingPlan.financialPrep?.notes ?? '',
          estimatedFutureBillingCode: editingPlan.financialPrep?.estimatedFutureBillingCode ?? '',
        },
      });
      setAcceptedAcknowledged(editingPlan.status === 'aceito' || Boolean(editingPlan.acceptedAt));
    } else {
      const firstActivePatient = patients.find((p) => p.status === 'active') ?? patients[0];
      const firstProf = professionals[0];
      setForm({
        patientId: defaultPatientId ?? firstActivePatient?.id ?? '',
        responsibleProfessionalId: firstProf?.id ?? '',
        title: '',
        objective: '',
        specialty: firstProf?.specialty ?? '',
        status: 'rascunho',
        alternatives: [],
        selectedAlternativeId: undefined,
        stages: [createEmptyStage()],
        generalNotes: '',
        financialPrep: { notes: '' },
      });
      setAcceptedAcknowledged(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingPlan, defaultPatientId]);

  const existingRealizedIds = new Set(
    (editingPlan?.stages ?? []).filter((s) => s.status === 'realizada').map((s) => s.id)
  );

  const updateStage = (index: number, patch: Partial<TreatmentPlanStageInput>) => {
    setForm((prev) => ({
      ...prev,
      stages: prev.stages.map((st, idx) => (idx === index ? { ...st, ...patch } : st)),
    }));
    setErrors((prev) => ({
      ...prev,
      stages: '',
      [`stage_${index}`]: '',
      [`stage_duration_${index}`]: '',
    }));
  };

  const handleSelectStageProcedure = (index: number, procId: string) => {
    const current = form.stages[index];
    if (!procId) {
      updateStage(index, {
        procedureId: undefined,
      });
      return;
    }
    const proc = procedures.find((p) => p.id === procId);
    if (!proc) return;

    const shouldReplaceTitle =
      !current.title.trim() || current.title.trim() === current.procedureNameSnapshot.trim();

    updateStage(index, {
      procedureId: proc.id,
      procedureNameSnapshot: proc.name,
      title: shouldReplaceTitle ? proc.name : current.title,
      plannedDurationMinutes: proc.defaultDurationMinutes,
    });
  };

  const handleMoveStage = (index: number, direction: 'up' | 'down') => {
    setForm((prev) => ({
      ...prev,
      stages: reorderTreatmentStages(prev.stages, index, direction),
    }));
  };

  const handleAddAlternative = () => {
    setForm((prev) => {
      const current = prev.alternatives ?? [];
      return {
        ...prev,
        alternatives: [...current, createEmptyAlternative(current.length)],
      };
    });
  };

  const handleUpdateAlternative = (
    altId: string,
    patch: Partial<TreatmentPlanAlternativeInput>
  ) => {
    setForm((prev) => ({
      ...prev,
      alternatives: (prev.alternatives ?? []).map((alt) =>
        alt.id === altId ? { ...alt, ...patch } : alt
      ),
    }));
  };

  const handleRemoveAlternative = (altId: string) => {
    setForm((prev) => ({
      ...prev,
      alternatives: (prev.alternatives ?? []).filter((a) => a.id !== altId),
      selectedAlternativeId:
        prev.selectedAlternativeId === altId ? undefined : prev.selectedAlternativeId,
      stages: prev.stages.map((s) =>
        s.alternativeId === altId ? { ...s, alternativeId: undefined } : s
      ),
    }));
  };

  const handleAddStage = () => {
    setForm((prev) => ({
      ...prev,
      stages: [...prev.stages, createEmptyStage(prev.alternatives?.[0]?.id)],
    }));
    setErrors((prev) => ({ ...prev, stages: '' }));
  };

  const handleRemoveStage = (index: number) => {
    const stage = form.stages[index];
    if (stage.id && existingRealizedIds.has(stage.id)) return;
    const removedId = stage.id;
    setForm((prev) => ({
      ...prev,
      stages: prev.stages
        .filter((_, idx) => idx !== index)
        .map((st) =>
          removedId && st.dependsOnStageIds?.includes(removedId)
            ? {
                ...st,
                dependsOnStageIds: st.dependsOnStageIds.filter((id) => id !== removedId),
              }
            : st
        ),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const validation = validateTreatmentPlanInput(form, editingPlan ?? undefined);
    if (
      form.status === 'aceito' &&
      editingPlan?.status !== 'aceito' &&
      !acceptedAcknowledged
    ) {
      validation.acceptedAck =
        'Confirme ciência de que o status "Aceito" é apenas um registro administrativo demonstrativo.';
    }

    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    setSubmitting(true);
    const res = editingPlan
      ? await clinicService.updateTreatmentPlan(editingPlan.id, form)
      : await clinicService.createTreatmentPlan(form);
    setSubmitting(false);

    if (!res.ok || !res.data) {
      showToast({
        variant: 'error',
        title: 'Não foi possível salvar plano de tratamento',
        description: res.error,
      });
      return;
    }

    await refresh();
    showToast({
      variant: 'success',
      title: editingPlan ? 'Plano de tratamento atualizado' : 'Plano de tratamento cadastrado',
      description: `${res.data.title} (${res.data.stages.length} etapa(s)).`,
    });
    onSaved?.(res.data);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingPlan ? 'Editar plano de tratamento' : 'Novo plano de tratamento'}
      subtitle="Planejamento administrativo sequencial de etapas clínicas — sem orçamento ou assinatura legal."
      maxWidthClass="max-w-3xl"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SelectField
            id="tp-patientId"
            label="Paciente"
            required
            disabled={Boolean(editingPlan)}
            value={form.patientId}
            onChange={(e) => {
              setForm({ ...form, patientId: e.target.value });
              setErrors((p) => ({ ...p, patientId: '' }));
            }}
            error={errors.patientId}
          >
            <option value="">Selecione um paciente...</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName} ({p.internalCode})
                {p.status === 'inactive' ? ' [Inativo]' : ''}
              </option>
            ))}
          </SelectField>

          <SelectField
            id="tp-profId"
            label="Profissional responsável"
            required
            value={form.responsibleProfessionalId}
            onChange={(e) => {
              const nextProfId = e.target.value;
              const nextProf = professionals.find((p) => p.id === nextProfId);
              setForm((prev) => ({
                ...prev,
                responsibleProfessionalId: nextProfId,
                specialty: prev.specialty.trim() ? prev.specialty : nextProf?.specialty ?? '',
              }));
              setErrors((p) => ({ ...p, responsibleProfessionalId: '' }));
            }}
            error={errors.responsibleProfessionalId}
          >
            <option value="">Selecione um profissional...</option>
            {professionals.map((prof) => (
              <option key={prof.id} value={prof.id}>
                {prof.name} ({prof.specialty})
              </option>
            ))}
          </SelectField>

          <div className="sm:col-span-2">
            <InputField
              id="tp-title"
              label="Título do plano"
              required
              placeholder="Ex.: Reabilitação Preventiva e Dentística"
              value={form.title}
              onChange={(e) => {
                setForm({ ...form, title: e.target.value });
                setErrors((p) => ({ ...p, title: '' }));
              }}
              error={errors.title}
            />
          </div>

          <InputField
            id="tp-specialty"
            label="Especialidade principal"
            required
            placeholder="Ex.: Odontologia Clínica, Cirurgia Oral, Pediatria"
            value={form.specialty}
            onChange={(e) => {
              setForm({ ...form, specialty: e.target.value });
              setErrors((p) => ({ ...p, specialty: '' }));
            }}
            error={errors.specialty}
          />

          <SelectField
            id="tp-status"
            label="Situação administrativa"
            required
            value={form.status}
            onChange={(e) => {
              setForm({ ...form, status: e.target.value as TreatmentPlanStatus });
              setErrors((p) => ({ ...p, acceptedAck: '' }));
            }}
          >
            {Object.entries(TREATMENT_PLAN_STATUS_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </SelectField>

          <div className="sm:col-span-2">
            <TextareaField
              id="tp-objective"
              label="Objetivo do plano"
              required
              rows={2}
              placeholder="Descreva a sequência terapêutica/administrativa prevista..."
              value={form.objective}
              onChange={(e) => {
                setForm({ ...form, objective: e.target.value });
                setErrors((p) => ({ ...p, objective: '' }));
              }}
              error={errors.objective}
            />
          </div>
        </div>

        {form.status === 'aceito' && (
          <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 space-y-2 text-xs text-amber-950">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
              <p className="leading-relaxed">{ACCEPTED_PLAN_DISCLAIMER}</p>
            </div>
            {editingPlan?.status !== 'aceito' && (
              <label className="flex items-start gap-2 pl-6 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={acceptedAcknowledged}
                  onChange={(e) => {
                    setAcceptedAcknowledged(e.target.checked);
                    setErrors((p) => ({ ...p, acceptedAck: '' }));
                  }}
                  className="mt-0.5 rounded border-amber-400 text-[#24677D] focus:ring-[#24677D]"
                />
                <span>
                  Ciente: registrar aceite administrativo demonstrativo sem validade jurídica.
                </span>
              </label>
            )}
            {errors.acceptedAck && (
              <p className="text-red-700 font-medium pl-6">{errors.acceptedAck}</p>
            )}
          </div>
        )}

        <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#64748B]">
          {WORKFLOW_INDEPENDENCE_NOTICE}
        </div>

        {/* Therapeutic Alternatives */}
        <div className="space-y-2.5 pt-2 border-t border-slate-200">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#172B3A]">
                Alternativas terapêuticas ({(form.alternatives ?? []).length})
              </h3>
              <p className="text-[11px] text-[#64748B]">
                Opcional: organize opções clínicas distintas (ex.: Conservadora vs. Reabilitadora)
                para posterior orçamentação.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleAddAlternative}
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              Nova alternativa
            </Button>
          </div>
          {(form.alternatives ?? []).length > 0 && (
            <div className="space-y-2">
              {(form.alternatives ?? []).map((alt, idx) => (
                <div
                  key={alt.id}
                  className="p-3 rounded-lg border border-slate-200 bg-[#F4F7FA] grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                >
                  <div className="sm:col-span-4">
                    <InputField
                      id={`alt-label-${idx}`}
                      label="Nome da alternativa"
                      required
                      value={alt.label}
                      onChange={(e) => handleUpdateAlternative(alt.id, { label: e.target.value })}
                      error={errors[`alternative_${idx}`]}
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <InputField
                      id={`alt-desc-${idx}`}
                      label="Resumo clínico (opcional)"
                      value={alt.description ?? ''}
                      onChange={(e) =>
                        handleUpdateAlternative(alt.id, { description: e.target.value })
                      }
                    />
                  </div>
                  <div className="sm:col-span-3 flex items-center justify-between gap-2 pb-1">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-[#172B3A] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(alt.isRecommendedByClinician)}
                        onChange={(e) =>
                          handleUpdateAlternative(alt.id, {
                            isRecommendedByClinician: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 text-[#24677D]"
                      />
                      <span>Recomendada</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleRemoveAlternative(alt.id)}
                      className="p-1.5 rounded border border-slate-200 bg-white text-red-600 hover:bg-red-50 cursor-pointer"
                      title="Remover alternativa"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Ordered Stages */}
        <div className="space-y-3 pt-2 border-t border-slate-200">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#172B3A]">
                Etapas sequenciais ({form.stages.length})
              </h3>
              <p className="text-[11px] text-[#64748B]">
                Reordene as etapas com as setas. Etapas já marcadas como "Realizada" são
                preservadas.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleAddStage}
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              Adicionar etapa
            </Button>
          </div>

          {errors.stages && (
            <p className="text-xs text-red-700 font-medium bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {errors.stages}
            </p>
          )}

          <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
            {form.stages.map((stage, idx) => {
              const isProtectedRealized = Boolean(stage.id && existingRealizedIds.has(stage.id));
              const selectableProcedures = procedures
                .filter((p) => p.active || p.id === stage.procedureId)
                .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

              return (
                <div
                  key={stage.id ?? idx}
                  className="p-3.5 rounded-xl border border-slate-200 bg-[#F4F7FA] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#142D40] font-mono tabular-nums">
                      Etapa #{idx + 1}
                      {isProtectedRealized ? ' · Realizada (protegida)' : ''}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMoveStage(idx, 'up')}
                        disabled={idx === 0}
                        title="Mover etapa para cima"
                        aria-label={`Mover etapa ${idx + 1} para cima`}
                        className="p-1 rounded border border-slate-200 bg-white text-[#64748B] hover:text-[#142D40] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveStage(idx, 'down')}
                        disabled={idx === form.stages.length - 1}
                        title="Mover etapa para baixo"
                        aria-label={`Mover etapa ${idx + 1} para baixo`}
                        className="p-1 rounded border border-slate-200 bg-white text-[#64748B] hover:text-[#142D40] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      {!isProtectedRealized && (
                        <button
                          type="button"
                          onClick={() => handleRemoveStage(idx)}
                          disabled={form.stages.length <= 1}
                          title="Remover etapa"
                          aria-label={`Remover etapa ${idx + 1}`}
                          className="p-1 rounded border border-slate-200 bg-white text-red-600 hover:bg-red-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <SelectField
                      id={`stage-proc-${idx}`}
                      label="Procedimento do catálogo (opcional)"
                      value={stage.procedureId ?? ''}
                      onChange={(e) => handleSelectStageProcedure(idx, e.target.value)}
                    >
                      <option value="">Etapa personalizada (sem catálogo)</option>
                      {selectableProcedures.map((proc) => (
                        <option key={proc.id} value={proc.id}>
                          {proc.code ? `[${proc.code}] ` : ''}
                          {proc.name} ({proc.defaultDurationMinutes} min)
                          {!proc.active ? ' [Inativo]' : ''}
                        </option>
                      ))}
                    </SelectField>

                    <SelectField
                      id={`stage-status-${idx}`}
                      label="Situação da etapa"
                      disabled={isProtectedRealized}
                      value={stage.status}
                      onChange={(e) =>
                        updateStage(idx, { status: e.target.value as TreatmentStageStatus })
                      }
                    >
                      {Object.entries(TREATMENT_STAGE_STATUS_LABELS).map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </SelectField>

                    <InputField
                      id={`stage-title-${idx}`}
                      label="Descrição / Título da etapa"
                      required
                      placeholder="Ex.: Profilaxia e orientação de higiene"
                      value={stage.title}
                      onChange={(e) => updateStage(idx, { title: e.target.value })}
                      error={errors[`stage_${idx}`]}
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <SelectField
                        id={`stage-prof-${idx}`}
                        label="Profissional sugerido"
                        value={stage.professionalId ?? ''}
                        onChange={(e) =>
                          updateStage(idx, { professionalId: e.target.value || undefined })
                        }
                      >
                        <option value="">Padrão do plano</option>
                        {professionals.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </SelectField>

                      <InputField
                        id={`stage-dur-${idx}`}
                        label="Duração (min)"
                        type="number"
                        min={5}
                        max={480}
                        step={5}
                        value={
                          stage.plannedDurationMinutes !== undefined
                            ? String(stage.plannedDurationMinutes)
                            : ''
                        }
                        onChange={(e) =>
                          updateStage(idx, {
                            plannedDurationMinutes: e.target.value
                              ? Number(e.target.value)
                              : undefined,
                          })
                        }
                        error={errors[`stage_duration_${idx}`]}
                      />
                    </div>

                    {(form.alternatives ?? []).length > 0 && (
                      <SelectField
                        id={`stage-alt-${idx}`}
                        label="Alternativa terapêutica"
                        value={stage.alternativeId ?? ''}
                        onChange={(e) =>
                          updateStage(idx, { alternativeId: e.target.value || undefined })
                        }
                        error={errors[`stage_alternative_${idx}`]}
                      >
                        <option value="">Comum / sem alternativa específica</option>
                        {(form.alternatives ?? []).map((alt) => (
                          <option key={alt.id} value={alt.id}>
                            {alt.label}
                          </option>
                        ))}
                      </SelectField>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <InputField
                          id={`stage-phase-${idx}`}
                          label="Fase (opcional)"
                          placeholder="Ex.: Fase 1 — Adequação"
                          value={stage.phaseName ?? ''}
                          onChange={(e) => updateStage(idx, { phaseName: e.target.value })}
                        />
                      </div>
                      <InputField
                        id={`stage-phase-order-${idx}`}
                        label="Ordem"
                        type="number"
                        min={1}
                        max={99}
                        value={stage.phaseOrder !== undefined ? String(stage.phaseOrder) : ''}
                        onChange={(e) =>
                          updateStage(idx, {
                            phaseOrder: e.target.value ? Number(e.target.value) : undefined,
                          })
                        }
                        error={errors[`stage_phase_${idx}`]}
                      />
                    </div>

                    <InputField
                      id={`stage-region-${idx}`}
                      label="Região anatômica (opcional)"
                      placeholder="Ex.: Quadrante superior direito / Molar"
                      value={stage.anatomicalRegion ?? ''}
                      onChange={(e) => updateStage(idx, { anatomicalRegion: e.target.value })}
                      error={errors[`stage_region_${idx}`]}
                    />

                    <InputField
                      id={`stage-teeth-${idx}`}
                      label="Dentes FDI (opcional, ex.: 16, 26)"
                      placeholder="16, 26"
                      value={(stage.teeth ?? []).join(', ')}
                      onChange={(e) =>
                        updateStage(idx, {
                          teeth: e.target.value
                            .split(/[\s,;]+/)
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      error={errors[`stage_teeth_${idx}`]}
                    />

                    {form.stages.length > 1 && (
                      <div className="sm:col-span-2 space-y-1">
                        <label className="block text-xs font-medium text-[#172B3A]">
                          Pré-requisitos / dependências (opcional)
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {form.stages
                            .filter((other) => other.id && other.id !== stage.id)
                            .map((other, otherIdx) => {
                              const checked = (stage.dependsOnStageIds ?? []).includes(other.id!);
                              return (
                                <label
                                  key={other.id}
                                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-slate-200 bg-white text-[11px] text-[#172B3A] cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      const prevDeps = stage.dependsOnStageIds ?? [];
                                      const nextDeps = e.target.checked
                                        ? [...prevDeps, other.id!]
                                        : prevDeps.filter((id) => id !== other.id);
                                      updateStage(idx, { dependsOnStageIds: nextDeps });
                                    }}
                                    className="rounded border-slate-300 text-[#24677D]"
                                  />
                                  <span>
                                    #{otherIdx + 1} {other.title || 'Etapa sem título'}
                                  </span>
                                </label>
                              );
                            })}
                        </div>
                        {errors[`stage_deps_${idx}`] && (
                          <p className="text-xs text-red-700">{errors[`stage_deps_${idx}`]}</p>
                        )}
                      </div>
                    )}

                    <div className="sm:col-span-2">
                      <InputField
                        id={`stage-notes-${idx}`}
                        label="Observações da etapa (opcional)"
                        value={stage.notes ?? ''}
                        onChange={(e) => updateStage(idx, { notes: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
          <TextareaField
            id="tp-generalNotes"
            label="Observações gerais do plano (opcional)"
            rows={2}
            value={form.generalNotes ?? ''}
            onChange={(e) => setForm({ ...form, generalNotes: e.target.value })}
          />
          <TextareaField
            id="tp-financialPrep"
            label="Anotação administrativa futura (sem faturamento)"
            rows={2}
            placeholder="Campo estrutural preparatório para versões futuras (sem cálculo ou cobrança)..."
            value={form.financialPrep?.notes ?? ''}
            onChange={(e) =>
              setForm({
                ...form,
                financialPrep: { ...form.financialPrep, notes: e.target.value },
              })
            }
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting
              ? 'Salvando...'
              : editingPlan
                ? 'Salvar alterações'
                : 'Cadastrar plano'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
