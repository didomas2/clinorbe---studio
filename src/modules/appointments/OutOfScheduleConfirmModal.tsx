import React, { useEffect, useState } from 'react';
import { CalendarClock, Clock, AlertCircle } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { OUT_OF_SCHEDULE_REASON_LABELS } from '@/src/lib/locale';
import { OutOfScheduleDetail, OutOfScheduleReason } from '@/src/types/models';

export interface OutOfScheduleConfirmationPayload {
  reason: OutOfScheduleReason;
  justification: string;
}

interface OutOfScheduleConfirmModalProps {
  open: boolean;
  onBack: () => void;
  onConfirm: (payload: OutOfScheduleConfirmationPayload) => void;
  detail: OutOfScheduleDetail | null;
  submitting?: boolean;
}

const REASON_OPTIONS: OutOfScheduleReason[] = [
  'urgencia_emergencia',
  'atendimento_extraordinario',
  'procedimento_programado',
  'solicitacao_profissional',
  'outro',
];

export function OutOfScheduleConfirmModal({
  open,
  onBack,
  onConfirm,
  detail,
  submitting = false,
}: OutOfScheduleConfirmModalProps) {
  const [reason, setReason] = useState<OutOfScheduleReason>('atendimento_extraordinario');
  const [justification, setJustification] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setReason('atendimento_extraordinario');
    setJustification('');
    setError('');
  }, [open, detail]);

  if (!detail) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (reason === 'outro' && !justification.trim()) {
      setError('Informe a justificativa textual para "Outro motivo".');
      return;
    }
    onConfirm({
      reason,
      justification: justification.trim(),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onBack}
      title="Atendimento fora do expediente regular"
      subtitle="Confirmação excepcional independente de eventuais encaixes."
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 flex items-start gap-2.5 text-xs text-amber-950">
          <CalendarClock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">
              O horário pretendido está fora da disponibilidade regular configurada para este
              profissional.
            </p>
            <p className="text-amber-900">Deseja autorizar este atendimento excepcional?</p>
          </div>
        </div>

        <dl className="p-3.5 rounded-lg bg-[#F4F7FA] border border-slate-200 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <dt className="text-[#64748B] font-medium">Profissional</dt>
            <dd className="font-semibold text-[#142D40]">{detail.professionalName}</dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <dt className="text-[#64748B] font-medium">Horário pretendido</dt>
            <dd className="font-mono tabular-nums font-semibold text-[#172B3A]">
              {formatIsoDatePtBr(detail.date)} · {detail.intendedStartTime}–{detail.intendedEndTime}
            </dd>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <dt className="text-[#64748B] font-medium">Horários regulares do dia</dt>
            <dd className="font-mono tabular-nums text-[#172B3A] text-right">
              {detail.dayHasShift && detail.regularPeriods.length > 0
                ? detail.regularPeriods.map((p) => `${p.startTime}–${p.endTime}`).join(', ')
                : 'Sem expediente regular'}
            </dd>
          </div>
          <div className="pt-1 border-t border-slate-200 flex items-start gap-1.5 text-amber-900">
            <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="font-medium">{detail.outOfScheduleSummary}</span>
          </div>
        </dl>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-[#172B3A]">
            Motivo do atendimento excepcional <span className="text-red-600">*</span>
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
                    name="out-of-schedule-reason"
                    value={option}
                    checked={selected}
                    onChange={() => {
                      setReason(option);
                      if (option !== 'outro' && error) setError('');
                    }}
                    className="accent-[#142D40]"
                  />
                  <span>{OUT_OF_SCHEDULE_REASON_LABELS[option]}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {reason === 'outro' && (
          <TextareaField
            id="out-of-schedule-justification"
            label="Justificativa"
            required
            rows={2}
            placeholder="Descreva o motivo do atendimento fora do expediente regular..."
            value={justification}
            onChange={(e) => {
              setJustification(e.target.value);
              if (error) setError('');
            }}
            error={error}
          />
        )}

        {error && reason !== 'outro' && (
          <div className="flex items-center gap-1.5 text-xs text-red-700">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>{error}</span>
          </div>
        )}

        <p className="text-[11px] text-[#64748B] leading-relaxed">
          Autorização demonstrativa local — registrada apenas para simulação nesta sessão, sem
          controle seguro de permissões de produção.
        </p>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-slate-200">
          <Button variant="secondary" onClick={onBack} disabled={submitting}>
            Voltar e ajustar horário
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Salvando...' : 'Autorizar atendimento excepcional'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
