import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, FileCheck2, History, Save } from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, TextareaField } from '@/src/components/ui/FormFields';
import {
  canEditClinicalAlerts,
  formatMedicalHistoryFieldValueSummary,
} from '@/src/domain/anamnesisAndAlertsRules';
import { MedicalHistoryInput, validateMedicalHistoryInput } from '@/src/domain/clinicalRecordRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatDateTimePtBr } from '@/src/lib/date';
import { CLINICAL_FIELD_STATUS_LABELS } from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import { ClinicalFieldStatus, ClinicalFieldValue, Patient } from '@/src/types/models';

interface AnamnesisPanelProps {
  patient: Patient;
}

const DEFAULT_FIELD: ClinicalFieldValue = { status: 'unanswered', details: '' };

function createEmptyInput(): MedicalHistoryInput {
  return {
    chiefComplaint: { ...DEFAULT_FIELD },
    medicalHistory: { ...DEFAULT_FIELD },
    preexistingConditions: { ...DEFAULT_FIELD },
    allergies: { ...DEFAULT_FIELD },
    currentMedications: { ...DEFAULT_FIELD },
    surgicalHistory: { ...DEFAULT_FIELD },
    clinicalObservations: '',
  };
}

const STATUS_OPTIONS: Array<{ status: ClinicalFieldStatus; shortLabel: string }> = [
  { status: 'unanswered', shortLabel: 'Não respondido' },
  { status: 'unknown', shortLabel: 'Desconhecido' },
  { status: 'denied', shortLabel: 'Nega' },
  { status: 'informed', shortLabel: 'Confirmado' },
];

const CLINICAL_FIELDS_META: Array<{
  key: keyof Omit<MedicalHistoryInput, 'clinicalObservations'>;
  label: string;
  placeholder: string;
}> = [
  {
    key: 'chiefComplaint',
    label: 'Queixa principal',
    placeholder: 'Descreva o motivo principal relatado (dados fictícios)...',
  },
  {
    key: 'medicalHistory',
    label: 'História médica',
    placeholder: 'Resumo do histórico clínico pregresso...',
  },
  {
    key: 'preexistingConditions',
    label: 'Doenças e condições preexistentes',
    placeholder: 'Ex.: hipertensão, diabetes, asma (dados fictícios)...',
  },
  {
    key: 'allergies',
    label: 'Alergias conhecidas',
    placeholder: 'Ex.: fármacos, látex, alimentos (dados fictícios)...',
  },
  {
    key: 'currentMedications',
    label: 'Medicamentos em uso',
    placeholder: 'Nome, posologia aproximada ou uso eventual...',
  },
  {
    key: 'surgicalHistory',
    label: 'Histórico cirúrgico',
    placeholder: 'Cirurgias anteriores ou internações relevantes...',
  },
];

export function AnamnesisPanel({ patient }: AnamnesisPanelProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, effectivePermissions } = useSession();
  const { showToast } = useToast();

  const existingRecord = snapshot?.medicalHistories.find((m) => m.patientId === patient.id);
  const [form, setForm] = useState<MedicalHistoryInput>(createEmptyInput);
  const [correctionNote, setCorrectionNote] = useState('');
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  const canEdit = canEditClinicalAlerts(effectivePermissions);

  useEffect(() => {
    setErrors({});
    setCorrectionNote('');
    if (existingRecord) {
      setForm({
        chiefComplaint: { ...existingRecord.chiefComplaint },
        medicalHistory: { ...existingRecord.medicalHistory },
        preexistingConditions: { ...existingRecord.preexistingConditions },
        allergies: { ...existingRecord.allergies },
        currentMedications: { ...existingRecord.currentMedications },
        surgicalHistory: { ...existingRecord.surgicalHistory },
        clinicalObservations: existingRecord.clinicalObservations,
      });
    } else {
      setForm(createEmptyInput());
    }
  }, [patient.id, existingRecord]);

  if (!snapshot) return null;

  const responsibleProf = existingRecord
    ? snapshot.professionals.find((p) => p.id === existingRecord.updatedByProfessionalId)
    : null;
  const versionHistory = [...(existingRecord?.history ?? [])].reverse();
  const currentVersion = existingRecord?.versionNumber ?? (existingRecord ? 1 : 0);

  const handleFieldStatusChange = (
    key: keyof Omit<MedicalHistoryInput, 'clinicalObservations'>,
    status: ClinicalFieldStatus
  ) => {
    setForm((prev) => ({
      ...prev,
      [key]: {
        status,
        details: status === 'informed' ? prev[key].details : '',
      },
    }));
  };

  const handleFieldDetailsChange = (
    key: keyof Omit<MedicalHistoryInput, 'clinicalObservations'>,
    details: string
  ) => {
    setForm((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        details,
      },
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || !canEdit) return;

    const validationErrors = validateMedicalHistoryInput(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    const profId = activeProfessional?.id ?? snapshot.professionals[0]?.id;
    if (!profId) {
      showToast({
        variant: 'error',
        title: 'Profissional não identificado',
        description: 'Selecione um profissional demonstrativo para registrar a anamnese.',
      });
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const res = await clinicService.saveMedicalHistory(patient.id, profId, form, {
        correctionNote: correctionNote.trim() || undefined,
        rectifiesVersionNumber:
          existingRecord && correctionNote.trim() ? currentVersion : undefined,
        effectivePermissions: new Set(effectivePermissions),
      });

      if (!res.ok) {
        showToast({
          variant: 'error',
          title: 'Erro ao salvar anamnese',
          description: res.error,
        });
        return;
      }

      setCorrectionNote('');
      await refresh();
      showToast({
        variant: 'success',
        title: 'Anamnese salva com histórico preservado',
        description: `Registro de ${patient.fullName} salvo (v${res.data?.versionNumber ?? 1}). Versões anteriores permanecem no histórico.`,
      });
    } finally {
      setSaving(false);
      submittingRef.current = false;
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
            <FileCheck2 className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[#172B3A]">
                Anamnese Básica — Prontuário Demonstrativo
              </h3>
              {existingRecord && (
                <span className="px-2 py-0.5 rounded bg-[#F4F7FA] border border-slate-200 text-[11px] font-mono text-[#142D40]">
                  v{currentVersion}
                </span>
              )}
            </div>
            <p className="text-xs text-[#64748B] mt-0.5">
              {existingRecord ? (
                <>
                  Última revisão em{' '}
                  <span className="font-mono tabular-nums text-[#172B3A]">
                    {formatDateTimePtBr(existingRecord.updatedAt, snapshot.clinic.timezone)}
                  </span>{' '}
                  por{' '}
                  <span className="font-medium text-[#172B3A]">
                    {responsibleProf?.name ?? 'Profissional Demo'}
                  </span>
                </>
              ) : (
                'Nenhum registro de anamnese básica salvo ainda para este paciente.'
              )}
            </p>
            <p className="text-[11px] text-[#64748B] mt-1">
              Campos marcados como <strong>Não respondido</strong> ou <strong>Desconhecido</strong>{' '}
              nunca equivalem à ausência de doença ou risco clínico. Sem diagnóstico ou escore automático.
            </p>
          </div>
        </div>
        <span className="text-[11px] text-[#64748B] whitespace-nowrap">
          Paciente: {patient.internalCode}
        </span>
      </div>

      {/* Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
      >
        <div className="grid grid-cols-1 gap-5">
          {CLINICAL_FIELDS_META.map((fieldMeta) => {
            const currentVal = form[fieldMeta.key];
            const fieldError = errors[fieldMeta.key];

            return (
              <div
                key={fieldMeta.key}
                className="pb-5 border-b border-slate-100 last:border-b-0 last:pb-0 space-y-2.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label
                    htmlFor={`anam-${fieldMeta.key}`}
                    className="text-sm font-semibold text-[#172B3A]"
                  >
                    {fieldMeta.label}
                  </label>

                  <div
                    role="group"
                    aria-label={`Situação de ${fieldMeta.label}`}
                    className="inline-flex flex-wrap items-center p-1 bg-[#F4F7FA] rounded-lg border border-slate-200 self-start sm:self-auto gap-0.5"
                  >
                    {STATUS_OPTIONS.map(({ status: statusOpt, shortLabel }) => {
                      const active = currentVal.status === statusOpt;
                      return (
                        <button
                          key={statusOpt}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => handleFieldStatusChange(fieldMeta.key, statusOpt)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                            active
                              ? statusOpt === 'informed'
                                ? 'bg-[#142D40] text-white'
                                : statusOpt === 'denied'
                                  ? 'bg-emerald-700 text-white'
                                  : statusOpt === 'unknown'
                                    ? 'bg-slate-700 text-white'
                                    : 'bg-white text-[#172B3A] shadow-xs border border-slate-300'
                              : 'text-[#64748B] hover:text-[#172B3A]'
                          }`}
                        >
                          {shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {currentVal.status === 'informed' ? (
                  <div>
                    <textarea
                      id={`anam-${fieldMeta.key}`}
                      rows={2}
                      disabled={!canEdit}
                      placeholder={fieldMeta.placeholder}
                      value={currentVal.details}
                      onChange={(e) => handleFieldDetailsChange(fieldMeta.key, e.target.value)}
                      className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-[#172B3A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 disabled:bg-slate-50 ${
                        fieldError ? 'border-red-500' : 'border-slate-300 focus:border-[#24677D]'
                      }`}
                    />
                    {fieldError && <p className="text-xs text-red-700 mt-1">{fieldError}</p>}
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B]">
                    Situação registrada:{' '}
                    <span className="font-medium text-[#172B3A]">
                      {CLINICAL_FIELD_STATUS_LABELS[currentVal.status] ?? currentVal.status}
                    </span>
                    {currentVal.status === 'unanswered' &&
                      ' — pendente de entrevista; não significa ausência de condição.'}
                    {currentVal.status === 'unknown' &&
                      ' — paciente ou responsável não soube informar.'}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <TextareaField
          id="anam-clinicalObservations"
          label="Observações clínicas complementares"
          rows={3}
          disabled={!canEdit}
          placeholder="Notas gerais da entrevista clínica demonstrativa..."
          value={form.clinicalObservations}
          onChange={(e) => setForm({ ...form, clinicalObservations: e.target.value })}
        />

        {existingRecord && canEdit && (
          <InputField
            id="anam-correctionNote"
            label="Motivo da revisão / nota de atualização (opcional)"
            placeholder="Ex.: Paciente relatou novo medicamento em uso durante consulta de retorno..."
            value={correctionNote}
            onChange={(e) => setCorrectionNote(e.target.value)}
            hint="As informações da versão anterior permanecem registradas no histórico de versões abaixo."
          />
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
          <p className="text-xs text-[#64748B]">
            Responsável atual pelo salvamento:{' '}
            <span className="font-medium text-[#172B3A]">
              {activeProfessional?.name ?? snapshot.professionals[0]?.name}
            </span>
          </p>
          {canEdit && (
            <Button
              type="submit"
              variant="primary"
              disabled={saving}
              icon={<Save className="w-4 h-4" />}
            >
              {saving
                ? 'Salvando...'
                : existingRecord
                  ? `Salvar nova versão (v${currentVersion + 1})`
                  : 'Salvar anamnese'}
            </Button>
          )}
        </div>
      </form>

      {/* Version History */}
      {existingRecord && (
        <section
          data-testid="anamnesis-version-history"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <button
            type="button"
            onClick={() => setHistoryExpanded((prev) => !prev)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#24677D]" />
              <span className="text-xs font-semibold text-[#172B3A]">
                Histórico de versões da anamnese ({versionHistory.length} revisão(ões) registrada(s))
              </span>
            </div>
            {historyExpanded ? (
              <ChevronUp className="w-4 h-4 text-[#64748B]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#64748B]" />
            )}
          </button>

          {historyExpanded && (
            <div className="border-t border-slate-100 p-4 space-y-3 bg-[#F4F7FA]/50">
              {versionHistory.length === 0 ? (
                <p className="text-xs text-[#64748B]">
                  Versão inicial (v1) ainda sem revisões posteriores. Alterações futuras preservarão os
                  valores anteriores aqui com autor e data.
                </p>
              ) : (
                versionHistory.map((entry) => (
                  <article
                    key={entry.id}
                    className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#142D40]">
                        Versão v{entry.versionNumber}
                        {entry.rectifiesVersionNumber
                          ? ` (retificação vinculada à v${entry.rectifiesVersionNumber})`
                          : ''}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-[#64748B]">
                        {formatDateTimePtBr(entry.recordedAt, snapshot.clinic.timezone)} ·{' '}
                        {entry.authorName}
                      </span>
                    </div>
                    {entry.correctionNote && (
                      <p className="text-[#172B3A] bg-[#F4F7FA] border border-slate-200 rounded px-2.5 py-1.5">
                        <strong>Nota da revisão:</strong> {entry.correctionNote}
                      </p>
                    )}
                    {entry.changedFields.length > 0 && (
                      <ul className="space-y-1.5 pt-1">
                        {entry.changedFields.map((ch) => (
                          <li key={ch.fieldKey} className="text-[#172B3A]">
                            <span className="font-semibold">{ch.label}:</span>{' '}
                            <span className="text-[#64748B] line-through">
                              {formatMedicalHistoryFieldValueSummary(
                                ch.previousStatus,
                                ch.previousDetails
                              )}
                            </span>{' '}
                            <span aria-hidden="true">→</span>{' '}
                            <span className="font-medium text-[#142D40]">
                              {formatMedicalHistoryFieldValueSummary(
                                ch.currentStatus,
                                ch.currentDetails
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                ))
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
