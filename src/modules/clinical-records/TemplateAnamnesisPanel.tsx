import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  CornerDownRight,
  FileEdit,
  FilePlus2,
  Info,
  Lock,
  Pencil,
  Sparkles,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  ClinicalFormRecordInput,
  buildInitialResponsesForTemplate,
  canEditClinicalFormRecord,
  formatClinicalResponseValue,
  getFormRecordStatusLabel,
  resolveDefaultTemplateForProfessional,
  validateClinicalFormRecordInput,
} from '@/src/domain/clinicalTemplateRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatDateTimePtBr, getNowLocalDateTimeInput } from '@/src/lib/date';
import { CLINICAL_TEMPLATE_CATEGORY_LABELS } from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import {
  ClinicalFormRecord,
  ClinicalFormResponseItem,
  ClinicalTemplate,
  ClinicalTemplateField,
  ClinicalTemplateTargetKind,
  Patient,
  YesNoUnknownValue,
} from '@/src/types/models';

interface TemplateAnamnesisPanelProps {
  patient: Patient;
  preferredTargetKind?: ClinicalTemplateTargetKind;
  headingTitle?: string;
  headingSubtitle?: string;
}

export function TemplateAnamnesisPanel({
  patient,
  preferredTargetKind,
  headingTitle = 'Fichas e Modelos Clínicos Estruturados',
  headingSubtitle = 'Preenchimento com versionamento por modelo, rascunho editável, finalização preservada e retificação vinculada.',
}: TemplateAnamnesisPanelProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, effectivePermissions } = useSession();
  const { showToast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<ClinicalFormRecord | null>(null);
  const [rectifyingParent, setRectifyingParent] = useState<ClinicalFormRecord | null>(null);
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [professionalId, setProfessionalId] = useState<string>('');
  const [attendedAt, setAttendedAt] = useState<string>('');
  const [responses, setResponses] = useState<ClinicalFormResponseItem[]>([]);
  const [generalNotes, setGeneralNotes] = useState<string>('');
  const [plannedImplantSystem, setPlannedImplantSystem] = useState<string>('');
  const [componentSlotNote, setComponentSlotNote] = useState<string>('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';

  const activeTemplates = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.clinicalTemplates.filter((t) => t.active);
  }, [snapshot]);

  const suggestedTemplate = useMemo(() => {
    if (!snapshot) return undefined;
    return resolveDefaultTemplateForProfessional(
      activeProfessional ?? snapshot.professionals[0],
      snapshot.clinicalTemplates,
      preferredTargetKind
    );
  }, [snapshot, activeProfessional, preferredTargetKind]);

  const patientRecords = useMemo(() => {
    if (!snapshot) return [];
    const templateMap = new Map(snapshot.clinicalTemplates.map((t) => [t.id, t]));
    return snapshot.clinicalFormRecords
      .filter((r) => {
        if (r.patientId !== patient.id) return false;
        if (categoryFilter !== 'all' && r.templateCategorySnapshot !== categoryFilter) {
          return false;
        }
        if (!preferredTargetKind) return true;
        const tpl = templateMap.get(r.templateId);
        return tpl ? tpl.targetKind === preferredTargetKind : true;
      })
      .sort((a, b) => b.attendedAt.localeCompare(a.attendedAt));
  }, [snapshot, patient.id, preferredTargetKind, categoryFilter]);

  const activeFormTemplate = useMemo(() => {
    if (!snapshot) return undefined;
    return snapshot.clinicalTemplates.find((t) => t.id === selectedTemplateId);
  }, [snapshot, selectedTemplateId]);

  const openNewModal = (parentRecord?: ClinicalFormRecord) => {
    if (!snapshot) return;
    const defaultTpl =
      (parentRecord &&
        snapshot.clinicalTemplates.find((t) => t.id === parentRecord.templateId)) ??
      suggestedTemplate ??
      activeTemplates[0] ??
      snapshot.clinicalTemplates[0];

    setEditingRecord(null);
    setRectifyingParent(parentRecord ?? null);
    setErrors({});
    setProfessionalId(activeProfessional?.id ?? snapshot.professionals[0]?.id ?? '');
    setAttendedAt(getNowLocalDateTimeInput(timezone));
    setSelectedTemplateId(defaultTpl?.id ?? '');
    setResponses(defaultTpl ? buildInitialResponsesForTemplate(defaultTpl) : []);
    setGeneralNotes(
      parentRecord
        ? `Retificação vinculada ao registro de ${formatDateTimePtBr(parentRecord.attendedAt, timezone)}.`
        : ''
    );
    setPlannedImplantSystem(parentRecord?.implantTraceabilityPrep?.plannedImplantSystem ?? '');
    setComponentSlotNote(parentRecord?.implantTraceabilityPrep?.componentSlotNote ?? '');
    setModalOpen(true);
  };

  const openEditDraftModal = (record: ClinicalFormRecord) => {
    if (!snapshot || !canEditClinicalFormRecord(record)) return;
    const tpl = snapshot.clinicalTemplates.find((t) => t.id === record.templateId);
    setEditingRecord(record);
    setRectifyingParent(null);
    setErrors({});
    setProfessionalId(record.professionalId);
    setAttendedAt(record.attendedAt.slice(0, 16));
    setSelectedTemplateId(record.templateId);

    if (tpl) {
      const existingMap = new Map(record.responses.map((r) => [r.fieldKey, r]));
      const merged = buildInitialResponsesForTemplate(tpl).map((blank) => {
        const prev = existingMap.get(blank.fieldKey);
        return prev ? { ...blank, value: prev.value, details: prev.details ?? '' } : blank;
      });
      setResponses(merged);
    } else {
      setResponses(record.responses);
    }

    setGeneralNotes(record.generalNotes ?? '');
    setPlannedImplantSystem(record.implantTraceabilityPrep?.plannedImplantSystem ?? '');
    setComponentSlotNote(record.implantTraceabilityPrep?.componentSlotNote ?? '');
    setModalOpen(true);
  };

  useEffect(() => {
    // Keep draft form reset cleanly if patient changes
    setModalOpen(false);
  }, [patient.id]);

  if (!snapshot) return null;

  const profMap = new Map(snapshot.professionals.map((p) => [p.id, p]));
  const recordMap = new Map(snapshot.clinicalFormRecords.map((r) => [r.id, r]));

  const handleTemplateChange = (nextTplId: string) => {
    setSelectedTemplateId(nextTplId);
    const tpl = snapshot.clinicalTemplates.find((t) => t.id === nextTplId);
    if (tpl) {
      setResponses(buildInitialResponsesForTemplate(tpl));
      setErrors({});
      if (tpl.category !== 'implantodontia') {
        setPlannedImplantSystem('');
        setComponentSlotNote('');
      }
    }
  };

  const updateResponse = (
    fieldKey: string,
    patch: Partial<ClinicalFormResponseItem>
  ) => {
    setResponses((prev) =>
      prev.map((item) => (item.fieldKey === fieldKey ? { ...item, ...patch } : item))
    );
  };

  const toggleMultiSelectOption = (fieldKey: string, opt: string) => {
    setResponses((prev) =>
      prev.map((item) => {
        if (item.fieldKey !== fieldKey) return item;
        const curr = Array.isArray(item.value) ? item.value : [];
        const exists = curr.includes(opt);
        return {
          ...item,
          value: exists ? curr.filter((x) => x !== opt) : [...curr, opt],
        };
      })
    );
  };

  const buildInput = (): ClinicalFormRecordInput => ({
    patientId: patient.id,
    professionalId,
    attendedAt,
    templateId: selectedTemplateId,
    responses,
    generalNotes,
    implantTraceabilityPrep:
      activeFormTemplate?.category === 'implantodontia' &&
      (plannedImplantSystem.trim() || componentSlotNote.trim())
        ? {
            plannedImplantSystem: plannedImplantSystem.trim() || undefined,
            componentSlotNote: componentSlotNote.trim() || undefined,
            futureLotTraceabilityReady: true,
          }
        : undefined,
  });

  const persistRecord = async (finalize: boolean) => {
    if (submittingRef.current) return;
    const input = buildInput();
    const validationErrors = validateClinicalFormRecordInput(
      input,
      activeFormTemplate,
      finalize
    );
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setConfirmFinalizeOpen(false);
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const res = await clinicService.saveClinicalFormRecord({
        recordId: editingRecord?.id,
        input,
        finalize,
        parentRecordId: rectifyingParent?.id,
        effectivePermissions: new Set(effectivePermissions),
      });
      setConfirmFinalizeOpen(false);

      if (!res.ok || !res.data) {
        showToast({
          variant: 'error',
          title: 'Erro ao salvar ficha clínica',
          description: res.error,
        });
        return;
      }

      await refresh();
      setModalOpen(false);
      showToast({
        variant: 'success',
        title: finalize ? 'Registro clínico finalizado' : 'Rascunho salvo',
        description: finalize
          ? `Salvo na versão v${res.data.templateVersion} do modelo sem sobrescrever registros anteriores.`
          : 'Você poderá concluir ou editar este rascunho posteriormente.',
      });
    } finally {
      setSaving(false);
      submittingRef.current = false;
    }
  };

  const handleRequestFinalize = () => {
    const validationErrors = validateClinicalFormRecordInput(
      buildInput(),
      activeFormTemplate,
      true
    );
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      showToast({
        variant: 'error',
        title: 'Campos obrigatórios pendentes',
        description: Object.values(validationErrors)[0],
      });
      return;
    }
    setConfirmFinalizeOpen(true);
  };

  const renderFieldInput = (field: ClinicalTemplateField) => {
    const resp = responses.find((r) => r.fieldKey === field.key);
    const fieldError = errors[`resp_${field.key}`];

    switch (field.type) {
      case 'short_text':
        return (
          <InputField
            id={`fld-${field.key}`}
            label={field.label}
            required={field.required}
            placeholder={field.placeholder}
            value={typeof resp?.value === 'string' ? resp.value : ''}
            onChange={(e) => updateResponse(field.key, { value: e.target.value })}
            error={fieldError}
            hint={
              field.optionalByAgeGroup
                ? 'Campo opcional conforme faixa etária do paciente.'
                : field.helpText
            }
          />
        );
      case 'long_text':
      case 'observations':
        return (
          <TextareaField
            id={`fld-${field.key}`}
            label={field.label}
            required={field.required}
            rows={field.type === 'observations' ? 3 : 2}
            placeholder={field.placeholder ?? 'Descreva aqui (dados fictícios)...'}
            value={typeof resp?.value === 'string' ? resp.value : ''}
            onChange={(e) => updateResponse(field.key, { value: e.target.value })}
            error={fieldError}
            hint={
              field.optionalByAgeGroup
                ? `${field.helpText ? `${field.helpText} · ` : ''}Campo opcional conforme faixa etária do paciente.`
                : field.helpText
            }
          />
        );
      case 'number':
        return (
          <InputField
            id={`fld-${field.key}`}
            label={field.label}
            type="number"
            required={field.required}
            placeholder={field.placeholder}
            value={
              resp?.value !== null && resp?.value !== undefined ? String(resp.value) : ''
            }
            onChange={(e) =>
              updateResponse(field.key, {
                value: e.target.value === '' ? null : Number(e.target.value),
              })
            }
            error={fieldError}
            hint={
              field.optionalByAgeGroup
                ? `${field.helpText ? `${field.helpText} · ` : ''}Campo opcional conforme faixa etária do paciente.`
                : field.helpText
            }
          />
        );
      case 'date':
        return (
          <InputField
            id={`fld-${field.key}`}
            label={field.label}
            type="date"
            required={field.required}
            value={typeof resp?.value === 'string' ? resp.value : ''}
            onChange={(e) => updateResponse(field.key, { value: e.target.value })}
            error={fieldError}
          />
        );
      case 'single_select':
        return (
          <SelectField
            id={`fld-${field.key}`}
            label={field.label}
            required={field.required}
            value={typeof resp?.value === 'string' ? resp.value : ''}
            onChange={(e) => updateResponse(field.key, { value: e.target.value })}
            error={fieldError}
          >
            <option value="">Selecione...</option>
            {(field.options ?? []).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </SelectField>
        );
      case 'multi_select': {
        const selectedArr = Array.isArray(resp?.value) ? resp.value : [];
        return (
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#172B3A]">
              {field.label}
              {field.required && <span className="text-red-600 ml-0.5">*</span>}
            </span>
            <div className="flex flex-wrap gap-2">
              {(field.options ?? []).map((opt) => {
                const checked = selectedArr.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggleMultiSelectOption(field.key, opt)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      checked
                        ? 'bg-[#142D40] text-white border-[#142D40]'
                        : 'bg-white text-[#172B3A] border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
            {fieldError && <p className="text-xs text-red-700">{fieldError}</p>}
          </div>
        );
      }
      case 'yes_no': {
        const val = resp?.value;
        return (
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#172B3A]">
              {field.label}
              {field.required && <span className="text-red-600 ml-0.5">*</span>}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { v: true, label: 'Sim' },
                  { v: false, label: 'Não' },
                ] as const
              ).map((opt) => (
                <button
                  key={String(opt.v)}
                  type="button"
                  onClick={() => updateResponse(field.key, { value: opt.v })}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    val === opt.v
                      ? 'bg-[#142D40] text-white border-[#142D40]'
                      : 'bg-white text-[#172B3A] border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {fieldError && <p className="text-xs text-red-700">{fieldError}</p>}
          </div>
        );
      }
      case 'yes_no_unknown': {
        const val = resp?.value as YesNoUnknownValue | null;
        return (
          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#172B3A]">
                {field.label}
                {field.required && <span className="text-red-600 ml-0.5">*</span>}
              </span>
              <div className="inline-flex items-center p-1 bg-[#F4F7FA] rounded-lg border border-slate-200 self-start sm:self-auto">
                {(
                  [
                    { k: 'yes', label: 'Sim' },
                    { k: 'no', label: 'Não' },
                    { k: 'unknown', label: 'Desconhecido' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.k}
                    type="button"
                    onClick={() => updateResponse(field.key, { value: opt.k })}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      val === opt.k
                        ? opt.k === 'yes'
                          ? 'bg-[#142D40] text-white'
                          : opt.k === 'no'
                            ? 'bg-emerald-700 text-white'
                            : 'bg-white text-[#172B3A] shadow-xs'
                        : 'text-[#64748B] hover:text-[#172B3A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {val === 'yes' && (
              <input
                type="text"
                placeholder="Detalhes complementares (opcional, dados fictícios)..."
                value={resp?.details ?? ''}
                onChange={(e) => updateResponse(field.key, { details: e.target.value })}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
              />
            )}
            {(field.helpText || field.optionalByAgeGroup) && (
              <p className="text-[11px] text-[#64748B]">
                {field.helpText ? `${field.helpText} ` : ''}
                {field.optionalByAgeGroup
                  ? 'Campo opcional conforme faixa etária do paciente.'
                  : ''}
              </p>
            )}
            {fieldError && <p className="text-xs text-red-700">{fieldError}</p>}
          </div>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#172B3A]">{headingTitle}</h3>
          <p className="text-xs text-[#64748B] mt-0.5">{headingSubtitle}</p>
          {suggestedTemplate && (
            <p className="text-[11px] text-[#24677D] mt-1 inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3" />
              <span>
                Sugestão para {(activeProfessional ?? snapshot.professionals[0])?.specialty}:{' '}
                <strong>{suggestedTemplate.name}</strong> (v{suggestedTemplate.version})
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Filtrar fichas por especialidade"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
          >
            <option value="all">Todas as especialidades</option>
            {Object.entries(CLINICAL_TEMPLATE_CATEGORY_LABELS).map(([catKey, catLabel]) => (
              <option key={catKey} value={catKey}>
                {catLabel}
              </option>
            ))}
          </select>
          <Button
            variant="primary"
            size="sm"
            onClick={() => openNewModal()}
            icon={<FilePlus2 className="w-4 h-4" />}
          >
            Preencher novo modelo
          </Button>
        </div>
      </div>

      {/* Records List */}
      {patientRecords.length === 0 ? (
        <EmptyState
          icon={<FileEdit className="w-5 h-5" />}
          title="Nenhuma ficha registrada neste modelo"
          description={`Clique em "Preencher novo modelo" para iniciar um registro estruturado para ${patient.fullName}.`}
          action={
            <Button variant="primary" size="sm" onClick={() => openNewModal()}>
              Preencher agora
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {patientRecords.map((rec) => {
            const prof = profMap.get(rec.professionalId);
            const parentRec = rec.parentRecordId ? recordMap.get(rec.parentRecordId) : undefined;
            const isFinalized = rec.status === 'finalized';

            // Group response snapshots by sectionTitleSnapshot preserving order
            const grouped = new Map<string, ClinicalFormResponseItem[]>();
            rec.responses.forEach((item) => {
              const sec = item.sectionTitleSnapshot || 'Geral';
              if (!grouped.has(sec)) grouped.set(sec, []);
              grouped.get(sec)!.push(item);
            });

            return (
              <article
                key={rec.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {isFinalized ? (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-teal-200 bg-teal-50 text-[#24677D] text-xs font-medium">
                          <Lock className="w-3 h-3" />
                          <span>{getFormRecordStatusLabel(rec.status)}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-amber-200 bg-amber-50 text-amber-800 text-xs font-medium">
                          <FileEdit className="w-3 h-3" />
                          <span>{getFormRecordStatusLabel(rec.status)}</span>
                        </span>
                      )}

                      <span className="px-2 py-0.5 rounded bg-[#F4F7FA] border border-slate-200 text-[11px] font-mono text-[#142D40]">
                        Versão do modelo: v{rec.templateVersion}
                      </span>

                      <span className="text-[11px] text-[#64748B]">
                        {CLINICAL_TEMPLATE_CATEGORY_LABELS[rec.templateCategorySnapshot]}
                      </span>

                      {rec.isRectification && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#142D40]">
                          <CornerDownRight className="w-3.5 h-3.5 text-[#24677D]" />
                          <span>Retificação vinculada</span>
                        </span>
                      )}
                    </div>

                    <h4 className="text-sm font-semibold text-[#172B3A]">
                      {rec.templateNameSnapshot}
                    </h4>

                    <p className="text-xs text-[#64748B]">
                      <span className="font-mono tabular-nums">
                        {formatDateTimePtBr(rec.attendedAt, timezone)}
                      </span>{' '}
                      · {prof?.name ?? 'Profissional Demo'}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {!isFinalized ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditDraftModal(rec)}
                        icon={<Pencil className="w-3.5 h-3.5" />}
                      >
                        Editar rascunho
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openNewModal(rec)}
                        icon={<CornerDownRight className="w-3.5 h-3.5" />}
                      >
                        Acrescentar retificação
                      </Button>
                    )}
                  </div>
                </div>

                {parentRec && (
                  <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#64748B]">
                    Retificação vinculada ao registro original de{' '}
                    <span className="font-mono tabular-nums text-[#172B3A]">
                      {formatDateTimePtBr(parentRec.attendedAt, timezone)}
                    </span>{' '}
                    — "{parentRec.templateNameSnapshot} (v{parentRec.templateVersion})"
                  </div>
                )}

                {rec.pediatricInformantSnapshot && (
                  <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#172B3A] space-y-1">
                    <span className="font-semibold text-[#24677D] block">
                      Registro de informante e responsáveis legais à época do atendimento
                    </span>
                    <p>
                      Informante declarado:{' '}
                      <strong>
                        {rec.pediatricInformantSnapshot.informantName || 'Não informado'}
                      </strong>
                    </p>
                    <p className="text-[#64748B]">
                      Responsáveis legais vinculados:{' '}
                      {rec.pediatricInformantSnapshot.legalGuardiansSnapshot.length > 0
                        ? rec.pediatricInformantSnapshot.legalGuardiansSnapshot.join(', ')
                        : 'Nenhum responsável legal cadastrado no perfil à época.'}
                    </p>
                  </div>
                )}

                <div className="space-y-4">
                  {Array.from(grouped.entries()).map(([sectionTitle, items]) => (
                    <div key={sectionTitle} className="space-y-2">
                      <h5 className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                        {sectionTitle}
                      </h5>
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        {items.map((item) => (
                          <div
                            key={item.fieldKey}
                            className="p-2.5 rounded-lg bg-[#F4F7FA] border border-slate-100"
                          >
                            <dt className="font-medium text-[#64748B]">
                              {item.fieldLabelSnapshot}
                            </dt>
                            <dd className="text-[#172B3A] mt-0.5 whitespace-pre-wrap">
                              {formatClinicalResponseValue(item)}
                              {item.details ? ` — ${item.details}` : ''}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>

                {rec.implantTraceabilityPrep &&
                  (rec.implantTraceabilityPrep.plannedImplantSystem ||
                    rec.implantTraceabilityPrep.componentSlotNote) && (
                    <div className="text-xs text-[#172B3A] p-3 rounded-lg border border-slate-200 bg-[#F4F7FA] space-y-1">
                      <span className="font-semibold text-[#24677D] block">
                        Preparação estrutural — Rastreabilidade futura de implantes (sem controle de
                        estoque nesta versão)
                      </span>
                      {rec.implantTraceabilityPrep.plannedImplantSystem && (
                        <p>
                          Sistema planejado: {rec.implantTraceabilityPrep.plannedImplantSystem}
                        </p>
                      )}
                      {rec.implantTraceabilityPrep.componentSlotNote && (
                        <p>Componentes: {rec.implantTraceabilityPrep.componentSlotNote}</p>
                      )}
                    </div>
                  )}

                {rec.generalNotes && (
                  <div className="text-xs text-[#172B3A] p-3 rounded-lg border border-slate-200 bg-white">
                    <span className="font-semibold text-[#64748B] block mb-0.5">
                      Observações gerais
                    </span>
                    <span className="whitespace-pre-wrap">{rec.generalNotes}</span>
                  </div>
                )}

                {isFinalized && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#24677D]" />
                      <span>
                        Prontuário demonstrativo finalizado — imutável pela interface, sem
                        assinatura digital de produção.
                      </span>
                    </span>
                    {rec.finalizedAt && (
                      <span className="font-mono tabular-nums">
                        Finalizado em {formatDateTimePtBr(rec.finalizedAt, timezone)}
                      </span>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Form */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          rectifyingParent
            ? 'Nova retificação vinculada (Modelo clínico)'
            : editingRecord
              ? 'Editar rascunho de ficha clínica'
              : 'Preencher modelo clínico estruturado'
        }
        subtitle={`Paciente: ${patient.fullName} (${patient.internalCode}) · Prontuário demonstrativo`}
      >
        <div className="space-y-4">
          {rectifyingParent && (
            <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#172B3A]">
              Retificação vinculada a <strong>{rectifyingParent.templateNameSnapshot}</strong> (v
              {rectifyingParent.templateVersion}). O registro finalizado original permanecerá
              intacto.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SelectField
              id="form-template"
              label="Modelo clínico"
              required
              disabled={Boolean(editingRecord || rectifyingParent)}
              value={selectedTemplateId}
              onChange={(e) => handleTemplateChange(e.target.value)}
              error={errors.templateId}
            >
              {snapshot.clinicalTemplates
                .filter((t) => t.active || t.id === selectedTemplateId)
                .map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name} (v{tpl.version} · {CLINICAL_TEMPLATE_CATEGORY_LABELS[tpl.category]})
                  </option>
                ))}
            </SelectField>

            <SelectField
              id="form-professional"
              label="Profissional responsável"
              required
              value={professionalId}
              onChange={(e) => setProfessionalId(e.target.value)}
              error={errors.professionalId}
            >
              {snapshot.professionals.map((prof) => (
                <option key={prof.id} value={prof.id}>
                  {prof.name} ({prof.specialty})
                </option>
              ))}
            </SelectField>

            <InputField
              id="form-attendedAt"
              label="Data e hora do registro"
              type="datetime-local"
              required
              value={attendedAt}
              onChange={(e) => setAttendedAt(e.target.value)}
              error={errors.attendedAt}
            />
          </div>

          {activeFormTemplate?.professionalResponsibilityNotice && (
            <div className="p-3 rounded-lg bg-amber-50/80 border border-amber-200 flex items-start gap-2 text-xs text-amber-950">
              <Info className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
              <span>{activeFormTemplate.professionalResponsibilityNotice}</span>
            </div>
          )}

          {activeFormTemplate && (
            <div className="space-y-4 pt-2">
              {activeFormTemplate.sections
                .slice()
                .sort((a, b) => a.order - b.order)
                .map((sec) => (
                  <div
                    key={sec.id}
                    className="p-4 rounded-xl border border-slate-200 bg-[#F4F7FA]/60 space-y-3"
                  >
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-[#142D40] border-b border-slate-200 pb-2">
                      {sec.title}
                    </h4>
                    <div className="space-y-3.5">
                      {sec.fields
                        .slice()
                        .sort((a, b) => a.order - b.order)
                        .map((field) => (
                          <div key={field.id}>{renderFieldInput(field)}</div>
                        ))}
                    </div>
                  </div>
                ))}
            </div>
          )}

          {activeFormTemplate?.category === 'implantodontia' && (
            <div className="p-4 rounded-xl border border-slate-200 bg-[#F4F7FA] space-y-3">
              <div>
                <h4 className="text-xs font-semibold text-[#142D40]">
                  Preparo estrutural para rastreabilidade de implantes e componentes (futuro)
                </h4>
                <p className="text-[11px] text-[#64748B]">
                  Campos preparatórios descritivos. Não realiza controle de estoque nem baixa de
                  lote nesta versão.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <InputField
                  id="imp-prep-system"
                  label="Sistema planejado (descritivo)"
                  placeholder="Ex.: Sistema cônico demonstrativo"
                  value={plannedImplantSystem}
                  onChange={(e) => setPlannedImplantSystem(e.target.value)}
                />
                <InputField
                  id="imp-prep-comp"
                  label="Nota de componentes protéticos"
                  placeholder="Ex.: Pilar reto / cicatrizador"
                  value={componentSlotNote}
                  onChange={(e) => setComponentSlotNote(e.target.value)}
                />
              </div>
            </div>
          )}

          <TextareaField
            id="form-generalNotes"
            label="Observações gerais adicionais"
            rows={2}
            value={generalNotes}
            onChange={(e) => setGeneralNotes(e.target.value)}
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => void persistRecord(false)}
                disabled={saving}
              >
                Salvar como rascunho
              </Button>
              <Button
                variant="primary"
                onClick={handleRequestFinalize}
                disabled={saving}
                icon={<Lock className="w-3.5 h-3.5" />}
              >
                Finalizar registro
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmFinalizeOpen}
        onClose={() => setConfirmFinalizeOpen(false)}
        onConfirm={() => void persistRecord(true)}
        title="Finalizar registro clínico?"
        description="Após a finalização, esta ficha clínica ficará bloqueada para edição ou exclusão na interface, preservando os rótulos e a versão do modelo utilizados. Apenas retificações vinculadas poderão ser adicionadas."
        confirmLabel="Confirmar finalização"
        loading={saving}
      />
    </div>
  );
}
