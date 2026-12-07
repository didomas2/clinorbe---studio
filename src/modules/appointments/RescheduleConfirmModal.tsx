import React, { useEffect, useState } from 'react';
import { ArrowRight, Calendar, Clock, ShieldAlert, User, UserCheck } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { SelectField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { APPOINTMENT_TYPE_LABELS, RESCHEDULE_REASON_LABELS } from '@/src/lib/locale';
import { Appointment, Patient, Professional, RescheduleReason } from '@/src/types/models';

export interface RescheduleProposalView {
  appointment: Appointment;
  targetDate: string;
  targetProfessionalId: string;
  newStartTime: string;
  newEndTime: string;
}

interface RescheduleConfirmModalProps {
  proposal: RescheduleProposalView | null;
  patient?: Patient;
  previousProfessional?: Professional;
  targetProfessional?: Professional;
  submitting?: boolean;
  onCancel: () => void;
  onConfirm: (payload: {
    reason: RescheduleReason;
    professionalChangeConfirmed: boolean;
  }) => void;
}

const REASON_OPTIONS: RescheduleReason[] = [
  'nao_informado',
  'solicitacao_paciente',
  'solicitacao_profissional',
  'reorganizacao_agenda',
  'outro',
];

export function RescheduleConfirmModal({
  proposal,
  patient,
  previousProfessional,
  targetProfessional,
  submitting = false,
  onCancel,
  onConfirm,
}: RescheduleConfirmModalProps) {
  const [reason, setReason] = useState<RescheduleReason>('nao_informado');
  const [professionalChangeConfirmed, setProfessionalChangeConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isProfessionalChange = Boolean(
    proposal && proposal.targetProfessionalId !== proposal.appointment.professionalId
  );

  useEffect(() => {
    if (!proposal) return;
    setReason('nao_informado');
    setProfessionalChangeConfirmed(false);
    setError(null);
  }, [proposal]);

  if (!proposal) return null;

  const { appointment, targetDate, newStartTime, newEndTime } = proposal;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isProfessionalChange && !professionalChangeConfirmed) {
      setError('Confirme explicitamente a alteração de profissional para prosseguir.');
      return;
    }
    setError(null);
    onConfirm({
      reason,
      professionalChangeConfirmed: isProfessionalChange ? professionalChangeConfirmed : true,
    });
  };

  return (
    <Modal
      open={Boolean(proposal)}
      onClose={onCancel}
      title="Confirmar reagendamento"
      subtitle="Revise os dados antes de aplicar a movimentação na agenda."
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {/* Patient Summary */}
        <div className="p-3.5 rounded-lg bg-[#F4F7FA] border border-slate-200 space-y-1">
          <div className="text-xs text-[#64748B]">Paciente</div>
          <div className="text-sm font-semibold text-[#142D40] flex items-center gap-1.5">
            <User className="w-4 h-4 text-[#24677D] shrink-0" />
            <span>
              {patient ? `${patient.fullName} (${patient.internalCode})` : 'Paciente demonstrativo'}
            </span>
          </div>
          <div className="text-xs text-[#64748B]">
            {APPOINTMENT_TYPE_LABELS[appointment.type] ?? appointment.type}
          </div>
        </div>

        {/* Before / After Comparison */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="p-3 rounded-lg border border-slate-200 bg-white space-y-1">
            <div className="text-[11px] font-semibold text-[#64748B]">Posição anterior</div>
            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-[#172B3A]">
              <Calendar className="w-3.5 h-3.5 text-[#64748B]" />
              <span>{formatIsoDatePtBr(appointment.date)}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums font-semibold text-[#172B3A]">
              <Clock className="w-3.5 h-3.5 text-[#64748B]" />
              <span>
                {appointment.startTime} – {appointment.endTime}
              </span>
            </div>
            {isProfessionalChange && (
              <div className="text-xs text-[#64748B] pt-1 border-t border-slate-100">
                {previousProfessional?.name ?? 'Profissional anterior'}
              </div>
            )}
          </div>

          <div className="hidden sm:flex items-center justify-center text-[#24677D]">
            <ArrowRight className="w-4 h-4" />
          </div>

          <div className="p-3 rounded-lg border border-[#24677D]/40 bg-[#24677D]/[0.04] space-y-1">
            <div className="text-[11px] font-semibold text-[#24677D]">Nova posição</div>
            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-[#142D40]">
              <Calendar className="w-3.5 h-3.5 text-[#24677D]" />
              <span>{formatIsoDatePtBr(targetDate)}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums font-semibold text-[#142D40]">
              <Clock className="w-3.5 h-3.5 text-[#24677D]" />
              <span>
                {newStartTime} – {newEndTime}
              </span>
            </div>
            {isProfessionalChange && (
              <div className="text-xs font-semibold text-[#142D40] pt-1 border-t border-[#24677D]/15">
                {targetProfessional?.name ?? 'Novo profissional'}
              </div>
            )}
          </div>
        </div>

        {/* Professional Change Explicit Alert & Confirmation */}
        {isProfessionalChange && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 space-y-2.5 text-xs">
            <div className="flex items-start gap-2 text-amber-950">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Alteração de profissional identificada</p>
                <p className="text-amber-900 leading-relaxed">
                  O atendimento será transferido de{' '}
                  <span className="font-semibold">{previousProfessional?.name}</span> para{' '}
                  <span className="font-semibold">{targetProfessional?.name}</span>. Os vínculos
                  clínicos e autores de prontuários anteriores serão preservados.
                </p>
              </div>
            </div>

            <label className="flex items-start gap-2 cursor-pointer pt-1 text-amber-950 font-medium">
              <input
                type="checkbox"
                checked={professionalChangeConfirmed}
                onChange={(e) => {
                  setProfessionalChangeConfirmed(e.target.checked);
                  if (e.target.checked) setError(null);
                }}
                className="mt-0.5 accent-[#142D40]"
              />
              <span>
                Confirmo explicitamente a transferência deste atendimento para{' '}
                {targetProfessional?.name ?? 'o novo profissional'}.
              </span>
            </label>
            {error && <p className="text-xs text-red-700 font-medium">{error}</p>}
          </div>
        )}

        {/* Unchanged Professional Context */}
        {!isProfessionalChange && targetProfessional && (
          <div className="flex items-center gap-2 text-xs text-[#64748B]">
            <UserCheck className="w-3.5 h-3.5 text-[#24677D] shrink-0" />
            <span>
              Profissional mantido: <strong className="text-[#172B3A]">{targetProfessional.name}</strong>
            </span>
          </div>
        )}

        {/* Optional Reschedule Reason */}
        <SelectField
          id="reschedule-reason"
          label="Motivo do reagendamento (opcional)"
          value={reason}
          onChange={(e) => setReason(e.target.value as RescheduleReason)}
        >
          {REASON_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {RESCHEDULE_REASON_LABELS[opt] ?? opt}
            </option>
          ))}
        </SelectField>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-slate-200">
          <Button variant="secondary" onClick={onCancel} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Verificando...' : 'Confirmar alteração'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
