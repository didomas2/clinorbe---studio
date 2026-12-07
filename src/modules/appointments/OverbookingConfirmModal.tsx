import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, ShieldAlert, User } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { OVERBOOKING_CONFIRMATION_PROMPT } from '@/src/domain/appointmentRules';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { APPOINTMENT_TYPE_LABELS, OVERBOOKING_REASON_LABELS } from '@/src/lib/locale';
import { AppointmentConflictDetail, OverbookingReason } from '@/src/types/models';

export interface OverbookingConfirmationPayload {
  reason: OverbookingReason;
  justification: string;
  patientConflictJustification: string;
}

interface OverbookingConfirmModalProps {
  open: boolean;
  onBack: () => void;
  onConfirm: (payload: OverbookingConfirmationPayload) => void;
  conflictDetails: AppointmentConflictDetail[];
  patientConflictDetails: AppointmentConflictDetail[];
  submitting?: boolean;
}

const REASON_OPTIONS: OverbookingReason[] = [
  'urgencia_emergencia',
  'encaixe_autorizado',
  'atendimento_rapido',
  'outro',
];

export function OverbookingConfirmModal({
  open,
  onBack,
  onConfirm,
  conflictDetails,
  patientConflictDetails,
  submitting = false,
}: OverbookingConfirmModalProps) {
  const [reason, setReason] = useState<OverbookingReason>('encaixe_autorizado');
  const [justification, setJustification] = useState('');
  const [patientConflictJustification, setPatientConflictJustification] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setReason('encaixe_autorizado');
    setJustification('');
    setPatientConflictJustification('');
    setErrors({});
  }, [open, conflictDetails, patientConflictDetails]);

  const hasProfConflicts = conflictDetails.length > 0;
  const hasPatientConflicts = patientConflictDetails.length > 0;

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (hasProfConflicts && reason === 'outro' && !justification.trim()) {
      nextErrors.justification = 'Informe a justificativa textual para "Outro motivo".';
    }
    if (hasPatientConflicts && !patientConflictJustification.trim()) {
      nextErrors.patientConflictJustification =
        'Informe a justificativa adicional para o atendimento simultâneo do mesmo paciente.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    onConfirm({
      reason,
      justification: justification.trim(),
      patientConflictJustification: patientConflictJustification.trim(),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onBack}
      title="Confirmação de encaixe / sobreposição"
      subtitle="Os atendimentos já agendados permanecerão preservados sem alterações."
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleConfirm} noValidate className="space-y-4">
        {hasProfConflicts && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="font-semibold leading-relaxed">{OVERBOOKING_CONFIRMATION_PROMPT}</p>
          </div>
        )}

        {hasProfConflicts && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#172B3A]">
              Atendimentos conflitantes identificados ({conflictDetails.length})
            </p>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-lg bg-[#F4F7FA]">
              {conflictDetails.map((item) => (
                <div
                  key={item.conflictingAppointmentId}
                  className="p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-semibold text-[#172B3A] flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-[#24677D] shrink-0" />
                      <span className="truncate">
                        {item.patientName ?? 'Paciente demonstrativo'}
                      </span>
                    </div>
                    <div className="text-[#64748B]">
                      {item.professionalName ?? 'Profissional'} ·{' '}
                      <span className="text-[#172B3A] font-medium">
                        {APPOINTMENT_TYPE_LABELS[item.type] ?? item.type}
                      </span>
                    </div>
                  </div>
                  <div className="font-mono tabular-nums text-xs font-semibold text-[#142D40] bg-white border border-slate-200 rounded px-2.5 py-1 shrink-0 inline-flex items-center gap-1.5 self-start sm:self-center">
                    <Clock className="w-3 h-3 text-[#24677D]" />
                    <span>
                      {formatIsoDatePtBr(item.date)} · {item.startTime} – {item.endTime}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {hasPatientConflicts && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 space-y-2.5">
            <div className="flex items-start gap-2 text-xs text-red-900">
              <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Alerta de simultaneidade do mesmo paciente
                </p>
                <p className="leading-relaxed">
                  Este paciente já possui outro atendimento agendado neste mesmo período. A
                  autorização administrativa de encaixe não autoriza a realização simultânea de
                  procedimentos clínicos.
                </p>
              </div>
            </div>

            <div className="space-y-1 pl-6 text-xs text-red-900">
              {patientConflictDetails.map((item) => (
                <div key={item.conflictingAppointmentId} className="font-mono tabular-nums">
                  • {formatIsoDatePtBr(item.date)} · {item.startTime}–{item.endTime} ·{' '}
                  {APPOINTMENT_TYPE_LABELS[item.type] ?? item.type} (
                  {item.professionalName ?? 'Profissional'})
                </div>
              ))}
            </div>

            <TextareaField
              id="patient-conflict-justification"
              label="Justificativa adicional para simultaneidade do paciente"
              required
              rows={2}
              placeholder="Explique o motivo da sobreposição para este mesmo paciente..."
              value={patientConflictJustification}
              onChange={(e) => {
                setPatientConflictJustification(e.target.value);
                if (errors.patientConflictJustification) {
                  setErrors((prev) => ({ ...prev, patientConflictJustification: '' }));
                }
              }}
              error={errors.patientConflictJustification}
            />
          </div>
        )}

        {hasProfConflicts && (
          <div className="space-y-3 pt-1">
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-[#172B3A]">
                Motivo do encaixe <span className="text-red-600">*</span>
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {REASON_OPTIONS.map((option) => {
                  const selected = reason === option;
                  return (
                    <label
                      key={option}
                      className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        selected
                          ? 'border-[#24677D] bg-[#24677D]/5 text-[#142D40]'
                          : 'border-slate-200 bg-white text-[#172B3A] hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="overbooking-reason"
                        value={option}
                        checked={selected}
                        onChange={() => {
                          setReason(option);
                          if (option !== 'outro' && errors.justification) {
                            setErrors((prev) => ({ ...prev, justification: '' }));
                          }
                        }}
                        className="accent-[#142D40]"
                      />
                      <span>{OVERBOOKING_REASON_LABELS[option]}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {reason === 'outro' && (
              <TextareaField
                id="overbooking-justification"
                label="Justificativa do encaixe"
                required
                rows={2}
                placeholder="Descreva a justificativa para este encaixe..."
                value={justification}
                onChange={(e) => {
                  setJustification(e.target.value);
                  if (errors.justification) {
                    setErrors((prev) => ({ ...prev, justification: '' }));
                  }
                }}
                error={errors.justification}
              />
            )}
          </div>
        )}

        <p className="text-[11px] text-[#64748B] leading-relaxed">
          Autorização demonstrativa local — não representa controle seguro de permissões ou
          auditoria de produção.
        </p>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-slate-200">
          <Button variant="secondary" onClick={onBack} disabled={submitting}>
            Voltar e ajustar horário
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Salvando encaixe...' : 'Confirmar encaixe'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
