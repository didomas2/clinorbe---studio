import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  FilePlus2,
  Lock,
  Pencil,
  CornerDownRight,
  FileText,
  CheckCircle2,
  FileEdit,
  LayoutTemplate,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  ClinicalNoteInput,
  canEditClinicalNote,
  validateClinicalNoteInput,
} from '@/src/domain/clinicalRecordRules';
import {
  NEUTRAL_CLINICAL_NOTE_TEMPLATES,
  findExistingEncounterDraftNote,
} from '@/src/domain/encounterWorkflowRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import {
  formatDateTimePtBr,
  formatIsoDatePtBr,
  getNowLocalDateTimeInput,
} from '@/src/lib/date';
import { APPOINTMENT_TYPE_LABELS, CLINICAL_NOTE_FORMAT_LABELS } from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import { Appointment, ClinicalNote, ClinicalNoteFormat, Patient } from '@/src/types/models';

interface ClinicalNotesPanelProps {
  patient: Patient;
  autoOpenNew?: boolean;
  onAutoOpenHandled?: () => void;
  encounterAppointment?: Appointment | null;
}

export function ClinicalNotesPanel({
  patient,
  autoOpenNew = false,
  onAutoOpenHandled,
  encounterAppointment = null,
}: ClinicalNotesPanelProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, effectivePermissions, hasPermission } = useSession();
  const canCreateNote = hasPermission('clinical_records.create');
  const { showToast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<ClinicalNote | null>(null);
  const [rectifyingParentNote, setRectifyingParentNote] = useState<ClinicalNote | null>(null);
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string>('');
  const [allowSeparateEncounterEntry, setAllowSeparateEncounterEntry] = useState(false);

  const [form, setForm] = useState<ClinicalNoteInput>({
    patientId: patient.id,
    professionalId: '',
    dateTime: getNowLocalDateTimeInput(),
    reason: '',
    evolutionFormat: 'livre',
    soap: { subjective: '', objective: '', assessment: '', plan: '' },
    evolutionDescription: '',
    conduct: '',
    guidance: '',
    complementaryNotes: '',
    templateKey: undefined,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';

  const patientNotes = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.clinicalNotes
      .filter((n) => n.patientId === patient.id)
      .sort((a, b) => b.dateTime.localeCompare(a.dateTime));
  }, [snapshot, patient.id]);

  const appointmentMap = useMemo(() => {
    if (!snapshot) return new Map<string, Appointment>();
    return new Map(
      snapshot.appointments
        .filter((a) => a.patientId === patient.id)
        .map((a) => [a.id, a])
    );
  }, [snapshot, patient.id]);

  const activeEncounterAppointment = useMemo(() => {
    if (!encounterAppointment) return null;
    if (encounterAppointment.patientId !== patient.id) return null;
    if (encounterAppointment.status === 'cancelado') return null;
    return encounterAppointment;
  }, [encounterAppointment, patient.id]);

  const existingEncounterDraft = useMemo(() => {
    if (!snapshot || !activeEncounterAppointment) return undefined;
    return findExistingEncounterDraftNote(patientNotes, {
      organizationId: snapshot.selectedOrganizationId,
      clinicId: snapshot.selectedClinicId,
      patientId: patient.id,
      appointmentId: activeEncounterAppointment.id,
    });
  }, [snapshot, activeEncounterAppointment, patientNotes, patient.id]);

  const openEditDraftModal = (note: ClinicalNote) => {
    if (!canEditClinicalNote(note)) return;
    setEditingNote(note);
    setRectifyingParentNote(null);
    setAllowSeparateEncounterEntry(false);
    setSelectedTemplateKey(note.templateKey ?? '');
    setErrors({});
    setForm({
      patientId: note.patientId,
      professionalId: note.professionalId,
      appointmentId: note.appointmentId,
      dateTime: note.dateTime.slice(0, 16),
      reason: note.reason,
      evolutionFormat: note.evolutionFormat ?? 'livre',
      soap: {
        subjective: note.soap?.subjective ?? '',
        objective: note.soap?.objective ?? '',
        assessment: note.soap?.assessment ?? '',
        plan: note.soap?.plan ?? '',
      },
      evolutionDescription: note.evolutionDescription,
      conduct: note.conduct,
      guidance: note.guidance,
      complementaryNotes: note.complementaryNotes,
      templateKey: note.templateKey,
    });
    setModalOpen(true);
  };

  const openNewModal = (options?: {
    parentToRectify?: ClinicalNote;
    linkToEncounter?: boolean;
    forceSeparateEntry?: boolean;
  }) => {
    const parentToRectify = options?.parentToRectify;
    const shouldLinkToEncounter =
      !parentToRectify && Boolean(activeEncounterAppointment) && (options?.linkToEncounter ?? true);

    // Prevenção de rascunho duplicado em cliques repetidos no mesmo atendimento
    if (
      shouldLinkToEncounter &&
      !options?.forceSeparateEntry &&
      existingEncounterDraft
    ) {
      openEditDraftModal(existingEncounterDraft);
      return;
    }

    setEditingNote(null);
    setRectifyingParentNote(parentToRectify ?? null);
    setAllowSeparateEncounterEntry(Boolean(options?.forceSeparateEntry));
    setSelectedTemplateKey('');
    setErrors({});

    const defaultReason = parentToRectify
      ? `Retificação — ${parentToRectify.reason}`
      : shouldLinkToEncounter && activeEncounterAppointment
        ? activeEncounterAppointment.procedureNameSnapshot ||
          APPOINTMENT_TYPE_LABELS[activeEncounterAppointment.type] ||
          'Atendimento clínico'
        : '';

    setForm({
      patientId: patient.id,
      professionalId:
        (shouldLinkToEncounter ? activeEncounterAppointment?.professionalId : undefined) ??
        activeProfessional?.id ??
        snapshot?.professionals[0]?.id ??
        '',
      appointmentId: shouldLinkToEncounter
        ? activeEncounterAppointment?.id
        : parentToRectify?.appointmentId,
      dateTime: getNowLocalDateTimeInput(timezone),
      reason: defaultReason,
      evolutionFormat: parentToRectify?.evolutionFormat ?? 'livre',
      soap: { subjective: '', objective: '', assessment: '', plan: '' },
      evolutionDescription: '',
      conduct: '',
      guidance: '',
      complementaryNotes: '',
      templateKey: undefined,
    });
    setModalOpen(true);
  };

  const handleApplyNeutralTemplate = (templateKey: string) => {
    setSelectedTemplateKey(templateKey);
    if (!templateKey) {
      setForm((prev) => ({ ...prev, templateKey: undefined }));
      return;
    }
    const tpl = NEUTRAL_CLINICAL_NOTE_TEMPLATES.find((t) => t.key === templateKey);
    if (!tpl) return;
    setErrors({});
    setForm((prev) => ({
      ...prev,
      templateKey: tpl.key,
      reason: prev.reason.trim() ? prev.reason : tpl.defaultReason,
      evolutionFormat: tpl.recommendedFormat,
      evolutionDescription: tpl.freeText.evolutionDescription,
      conduct: tpl.freeText.conduct,
      guidance: tpl.freeText.guidance,
      soap: { ...tpl.soap },
    }));
  };

  useEffect(() => {
    if (autoOpenNew) {
      openNewModal();
      onAutoOpenHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenNew]);

  if (!snapshot) return null;

  const profMap = new Map(snapshot.professionals.map((p) => [p.id, p]));
  const noteMap = new Map(patientNotes.map((n) => [n.id, n]));

  const persistNote = async (finalize: boolean) => {
    if (submittingRef.current) return;
    const validationErrors = validateClinicalNoteInput(form, finalize);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setConfirmFinalizeOpen(false);
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const res = await clinicService.saveClinicalNote({
        noteId: editingNote?.id,
        input: form,
        finalize,
        parentNoteId: rectifyingParentNote?.id,
        preventDuplicateDraftForAppointment:
          !editingNote && !rectifyingParentNote && !allowSeparateEncounterEntry && Boolean(form.appointmentId),
        effectivePermissions,
      });
      setConfirmFinalizeOpen(false);

      if (!res.ok || !res.data) {
        showToast({
          variant: 'error',
          title: 'Erro ao salvar evolução clínica',
          description: res.error,
        });
        return;
      }

      await refresh();
      showToast({
        variant: 'success',
        title: finalize ? 'Evolução demonstrativa finalizada' : 'Rascunho salvo',
        description: finalize
          ? 'O registro foi preservado como finalizado e não poderá ser sobrescrito.'
          : 'Você poderá continuar editando este rascunho posteriormente.',
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
      submittingRef.current = false;
    }
  };

  const handleRequestFinalize = () => {
    const validationErrors = validateClinicalNoteInput(form, true);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }
    setConfirmFinalizeOpen(true);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#172B3A]">
            Evoluções Clínicas — Prontuário Demonstrativo
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Rascunhos são editáveis. Registros finalizados permanecem imutáveis e aceitam apenas
            retificações vinculadas.
          </p>
        </div>
        {canCreateNote && (
          <div className="flex flex-wrap items-center gap-2">
            {activeEncounterAppointment ? (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => openNewModal({ linkToEncounter: true })}
                  icon={<FilePlus2 className="w-4 h-4" />}
                >
                  {existingEncounterDraft
                    ? 'Continuar rascunho do atendimento'
                    : 'Nova evolução do atendimento'}
                </Button>
                {existingEncounterDraft && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      openNewModal({ linkToEncounter: true, forceSeparateEntry: true })
                    }
                  >
                    Nova entrada separada
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openNewModal({ linkToEncounter: false })}
                >
                  Evolução avulsa
                </Button>
              </>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => openNewModal({ linkToEncounter: false })}
                icon={<FilePlus2 className="w-4 h-4" />}
              >
                Nova evolução clínica
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Notes Timeline */}
      {patientNotes.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-5 h-5" />}
          title="Nenhuma evolução clínica registrada"
          description={`Ainda não existem evoluções clínicas vinculadas a ${patient.fullName}.`}
          action={
            canCreateNote ? (
              <Button variant="primary" size="sm" onClick={() => openNewModal()}>
                Registrar primeira evolução
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {patientNotes.map((note) => {
            const prof = profMap.get(note.professionalId);
            const parentNote = note.parentNoteId ? noteMap.get(note.parentNoteId) : undefined;
            const linkedAppt = note.appointmentId
              ? appointmentMap.get(note.appointmentId)
              : undefined;
            const isFinalized = note.status === 'finalized';

            return (
              <article
                key={note.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {isFinalized ? (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-teal-200 bg-teal-50 text-[#24677D] text-xs font-medium">
                          <Lock className="w-3 h-3" />
                          <span>Finalizado (Demonstrativo)</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-amber-200 bg-amber-50 text-amber-800 text-xs font-medium">
                          <FileEdit className="w-3 h-3" />
                          <span>Rascunho</span>
                        </span>
                      )}

                      {note.evolutionFormat === 'soap' && (
                        <span className="px-2 py-0.5 rounded bg-[#F4F7FA] border border-slate-200 text-[11px] font-medium text-[#142D40]">
                          {CLINICAL_NOTE_FORMAT_LABELS.soap}
                        </span>
                      )}

                      {linkedAppt && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F4F7FA] border border-[#24677D]/30 text-[11px] font-medium text-[#142D40]">
                          <Calendar className="w-3 h-3 text-[#24677D]" />
                          <span className="font-mono tabular-nums">
                            {formatIsoDatePtBr(linkedAppt.date)} {linkedAppt.startTime}–
                            {linkedAppt.endTime}
                          </span>
                          <span>·</span>
                          <span>{APPOINTMENT_TYPE_LABELS[linkedAppt.type] ?? linkedAppt.type}</span>
                        </span>
                      )}

                      {note.isRectification && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#142D40]">
                          <CornerDownRight className="w-3.5 h-3.5 text-[#24677D]" />
                          <span>Retificação vinculada</span>
                        </span>
                      )}
                    </div>

                    <h4 className="text-sm font-semibold text-[#172B3A]">{note.reason}</h4>

                    <div className="text-xs text-[#64748B] flex flex-wrap items-center gap-2">
                      <span className="font-mono tabular-nums">
                        {formatDateTimePtBr(note.dateTime, timezone)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{prof?.name ?? 'Profissional Demo'}</span>
                      {prof && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {prof.council} {prof.registrationNumber}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {canCreateNote && (
                    <div className="flex items-center gap-2 shrink-0">
                      {!isFinalized ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openEditDraftModal(note)}
                          icon={<Pencil className="w-3.5 h-3.5" />}
                        >
                          Editar rascunho
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openNewModal({ parentToRectify: note })}
                          icon={<CornerDownRight className="w-3.5 h-3.5" />}
                        >
                          Acrescentar retificação
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {parentNote && (
                  <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#64748B]">
                    Vinculada ao registro original de{' '}
                    <span className="font-mono tabular-nums text-[#172B3A]">
                      {formatDateTimePtBr(parentNote.dateTime, timezone)}
                    </span>{' '}
                    — "{parentNote.reason}"
                  </div>
                )}

                {note.evolutionFormat === 'soap' && note.soap ? (
                  <div className="space-y-3 text-sm">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200">
                        <p className="text-xs font-semibold text-[#142D40] mb-1">Subjetivo (S)</p>
                        <p className="text-xs text-[#172B3A] whitespace-pre-wrap leading-relaxed">
                          {note.soap.subjective || '—'}
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200">
                        <p className="text-xs font-semibold text-[#142D40] mb-1">Objetivo (O)</p>
                        <p className="text-xs text-[#172B3A] whitespace-pre-wrap leading-relaxed">
                          {note.soap.objective || '—'}
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200">
                        <p className="text-xs font-semibold text-[#142D40] mb-1">Avaliação (A)</p>
                        <p className="text-xs text-[#172B3A] whitespace-pre-wrap leading-relaxed">
                          {note.soap.assessment || '—'}
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200">
                        <p className="text-xs font-semibold text-[#142D40] mb-1">Plano (P)</p>
                        <p className="text-xs text-[#172B3A] whitespace-pre-wrap leading-relaxed">
                          {note.soap.plan || '—'}
                        </p>
                      </div>
                    </div>

                    {note.guidance && (
                      <div>
                        <p className="text-xs font-semibold text-[#64748B] mb-1">Orientações</p>
                        <p className="text-xs text-[#172B3A] whitespace-pre-wrap leading-relaxed">
                          {note.guidance}
                        </p>
                      </div>
                    )}

                    {note.complementaryNotes && (
                      <div>
                        <p className="text-xs font-semibold text-[#64748B] mb-1">
                          Observações complementares
                        </p>
                        <p className="text-xs text-[#172B3A] whitespace-pre-wrap leading-relaxed">
                          {note.complementaryNotes}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                    <div className="md:col-span-2">
                      <p className="text-xs font-semibold text-[#64748B] mb-1">
                        Descrição da evolução
                      </p>
                      <p className="text-[#172B3A] whitespace-pre-wrap leading-relaxed">
                        {note.evolutionDescription || '—'}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-[#64748B] mb-1">Conduta adotada</p>
                      <p className="text-[#172B3A] whitespace-pre-wrap leading-relaxed">
                        {note.conduct || '—'}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-[#64748B] mb-1">Orientações</p>
                      <p className="text-[#172B3A] whitespace-pre-wrap leading-relaxed">
                        {note.guidance || '—'}
                      </p>
                    </div>

                    {note.complementaryNotes && (
                      <div className="md:col-span-2">
                        <p className="text-xs font-semibold text-[#64748B] mb-1">
                          Observações complementares
                        </p>
                        <p className="text-[#172B3A] whitespace-pre-wrap leading-relaxed">
                          {note.complementaryNotes}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {isFinalized && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#24677D]" />
                      <span>
                        Registro demonstrativo finalizado — sem assinatura digital ou validade
                        legal de produção.
                      </span>
                    </span>
                    {note.finalizedAt && (
                      <span className="font-mono tabular-nums">
                        Finalizado em {formatDateTimePtBr(note.finalizedAt, timezone)}
                      </span>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Draft / Rectify Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          rectifyingParentNote
            ? 'Nova retificação vinculada'
            : editingNote
              ? 'Editar rascunho de evolução'
              : 'Nova evolução clínica'
        }
        subtitle={`Paciente: ${patient.fullName} (${patient.internalCode}) · Prontuário demonstrativo`}
      >
        <div className="space-y-4">
          {rectifyingParentNote && (
            <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#172B3A]">
              Retificação vinculada ao registro original de{' '}
              <span className="font-mono tabular-nums">
                {formatDateTimePtBr(rectifyingParentNote.dateTime, timezone)}
              </span>{' '}
              ({rectifyingParentNote.reason}). O registro original permanecerá preservado sem
              alterações.
            </div>
          )}

          {form.appointmentId && (() => {
            const modalAppt = appointmentMap.get(form.appointmentId);
            if (!modalAppt) return null;
            return (
              <div className="p-3 rounded-lg bg-[#F4F7FA] border border-[#24677D]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-[#142D40]">
                  <Calendar className="w-3.5 h-3.5 text-[#24677D] shrink-0" />
                  <span>
                    <strong>Atendimento vinculado:</strong>{' '}
                    <span className="font-mono tabular-nums">
                      {formatIsoDatePtBr(modalAppt.date)} {modalAppt.startTime}–{modalAppt.endTime}
                    </span>{' '}
                    · {APPOINTMENT_TYPE_LABELS[modalAppt.type] ?? modalAppt.type}
                  </span>
                </div>
                {!editingNote && !rectifyingParentNote && (
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, appointmentId: undefined }))}
                    className="text-[11px] font-medium text-[#64748B] hover:text-[#172B3A] underline cursor-pointer"
                  >
                    Salvar como avulsa
                  </button>
                )}
              </div>
            );
          })()}

          {!rectifyingParentNote && (
            <div className="p-3 rounded-lg border border-slate-200 bg-white space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#172B3A]">
                <LayoutTemplate className="w-3.5 h-3.5 text-[#24677D]" />
                <label htmlFor="note-neutral-template">
                  Modelo estrutural neutro (opcional e editável)
                </label>
              </div>
              <select
                id="note-neutral-template"
                value={selectedTemplateKey}
                onChange={(e) => handleApplyNeutralTemplate(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
              >
                <option value="">Sem modelo (texto em branco)</option>
                {NEUTRAL_CLINICAL_NOTE_TEMPLATES.map((tpl) => (
                  <option key={tpl.key} value={tpl.key}>
                    {tpl.label} — {tpl.specialtyLabel}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#64748B]">
                Insere apenas tópicos estruturais neutros para preenchimento pelo profissional, sem
                achados clínicos pré-preenchidos.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SelectField
              id="note-professionalId"
              label="Profissional responsável"
              required
              value={form.professionalId}
              onChange={(e) => setForm({ ...form, professionalId: e.target.value })}
              error={errors.professionalId}
            >
              <option value="">Selecione...</option>
              {snapshot.professionals.map((prof) => (
                <option key={prof.id} value={prof.id}>
                  {prof.name} ({prof.council})
                </option>
              ))}
            </SelectField>

            <InputField
              id="note-dateTime"
              label="Data e horário"
              type="datetime-local"
              required
              value={form.dateTime}
              onChange={(e) => setForm({ ...form, dateTime: e.target.value })}
              error={errors.dateTime}
            />

            <div className="sm:col-span-2">
              <span className="block text-xs font-medium text-[#172B3A] mb-1.5">
                Estrutura do registro
              </span>
              <div className="inline-flex items-center p-1 bg-[#F4F7FA] border border-slate-200 rounded-lg">
                {(['livre', 'soap'] as ClinicalNoteFormat[]).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => {
                      setErrors({});
                      setForm({ ...form, evolutionFormat: fmt });
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      (form.evolutionFormat ?? 'livre') === fmt
                        ? 'bg-[#142D40] text-white'
                        : 'text-[#64748B] hover:text-[#172B3A]'
                    }`}
                  >
                    {CLINICAL_NOTE_FORMAT_LABELS[fmt]}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm:col-span-2">
              <InputField
                id="note-reason"
                label="Motivo do atendimento"
                required
                placeholder="Ex.: Consulta de avaliação / Retorno clínico"
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                error={errors.reason}
              />
            </div>

            {(form.evolutionFormat ?? 'livre') === 'soap' ? (
              <>
                <div className="sm:col-span-2">
                  <TextareaField
                    id="note-soap-s"
                    label="Subjetivo (S) — Queixa e relato informado"
                    rows={2}
                    placeholder="Relato do paciente ou responsável (dados fictícios)..."
                    value={form.soap?.subjective ?? ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        soap: {
                          subjective: e.target.value,
                          objective: form.soap?.objective ?? '',
                          assessment: form.soap?.assessment ?? '',
                          plan: form.soap?.plan ?? '',
                        },
                      })
                    }
                    error={errors.soapSubjective}
                  />
                </div>
                <div className="sm:col-span-2">
                  <TextareaField
                    id="note-soap-o"
                    label="Objetivo (O) — Achados de exame e medidas"
                    rows={2}
                    placeholder="Exame físico, sinais aferidos e achados objetivos..."
                    value={form.soap?.objective ?? ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        soap: {
                          subjective: form.soap?.subjective ?? '',
                          objective: e.target.value,
                          assessment: form.soap?.assessment ?? '',
                          plan: form.soap?.plan ?? '',
                        },
                      })
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <TextareaField
                    id="note-soap-a"
                    label="Avaliação (A) — Impressão clínica descritiva"
                    rows={2}
                    placeholder="Síntese descritiva registrada pelo profissional..."
                    value={form.soap?.assessment ?? ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        soap: {
                          subjective: form.soap?.subjective ?? '',
                          objective: form.soap?.objective ?? '',
                          assessment: e.target.value,
                          plan: form.soap?.plan ?? '',
                        },
                      })
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <TextareaField
                    id="note-soap-p"
                    label="Plano (P) — Conduta e encaminhamentos"
                    rows={2}
                    placeholder="Conduta adotada, orientações e próximos passos..."
                    value={form.soap?.plan ?? ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        soap: {
                          subjective: form.soap?.subjective ?? '',
                          objective: form.soap?.objective ?? '',
                          assessment: form.soap?.assessment ?? '',
                          plan: e.target.value,
                        },
                      })
                    }
                    error={errors.soapPlan}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="sm:col-span-2">
                  <TextareaField
                    id="note-evolution"
                    label="Descrição da evolução"
                    rows={4}
                    placeholder="Descreva os achados e a evolução clínica (dados exclusivamente fictícios)..."
                    value={form.evolutionDescription}
                    onChange={(e) => setForm({ ...form, evolutionDescription: e.target.value })}
                    error={errors.evolutionDescription}
                  />
                </div>

                <div className="sm:col-span-2">
                  <TextareaField
                    id="note-conduct"
                    label="Conduta adotada"
                    rows={3}
                    placeholder="Descreva a conduta realizada no atendimento..."
                    value={form.conduct}
                    onChange={(e) => setForm({ ...form, conduct: e.target.value })}
                    error={errors.conduct}
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-2">
              <TextareaField
                id="note-guidance"
                label="Orientações ao paciente / responsável"
                rows={2}
                placeholder="Orientações gerais demonstrativas..."
                value={form.guidance}
                onChange={(e) => setForm({ ...form, guidance: e.target.value })}
              />
            </div>

            <div className="sm:col-span-2">
              <TextareaField
                id="note-complementary"
                label="Observações complementares"
                rows={2}
                value={form.complementaryNotes}
                onChange={(e) => setForm({ ...form, complementaryNotes: e.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancelar
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => void persistNote(false)}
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

      {/* Finalize Confirmation Dialog */}
      <ConfirmDialog
        open={confirmFinalizeOpen}
        onClose={() => setConfirmFinalizeOpen(false)}
        onConfirm={() => void persistNote(true)}
        title="Finalizar registro demonstrativo?"
        description="Após a finalização, esta evolução clínica não poderá mais ser editada ou excluída pela interface (apenas retificada por um registro vinculado). Esta operação não constitui assinatura digital nem garantia legal de produção."
        confirmLabel="Confirmar finalização"
        loading={saving}
      />
    </div>
  );
}
