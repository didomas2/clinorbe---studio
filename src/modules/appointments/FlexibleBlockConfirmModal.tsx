import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { SCHEDULE_BLOCK_TYPE_LABELS } from '@/src/lib/locale';
import { ScheduleBlockConflictDetail } from '@/src/types/models';

interface FlexibleBlockConfirmModalProps {
  open: boolean;
  onBack: () => void;
  onConfirm: (justification: string) => void;
  conflicts: ScheduleBlockConflictDetail[];
  submitting?: boolean;
}

export function FlexibleBlockConfirmModal({
  open,
  onBack,
  onConfirm,
  conflicts,
  submitting = false,
}: FlexibleBlockConfirmModalProps) {
  const [justification, setJustification] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setJustification('');
      setError('');
    }
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!justification.trim()) {
      setError('Informe uma justificativa textual para agendar durante este bloqueio flexível.');
      return;
    }
    onConfirm(justification.trim());
  };

  return (
    <Modal
      open={open}
      onClose={onBack}
      title="Confirmar exceção em bloqueio flexível"
      subtitle="Este horário possui bloqueio flexível configurado na agenda."
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3.5 rounded-lg border border-amber-400 bg-amber-50 flex items-start gap-2.5 text-xs text-amber-950">
          <ShieldAlert className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">
              O horário selecionado coincide com bloqueio(s) flexível(is).
            </p>
            <p className="mt-1 text-amber-900">
              Para prosseguir, confirme a exceção e registre uma justificativa administrativa
              demonstrativa.
            </p>
          </div>
        </div>

        <div className="space-y-2 max-h-44 overflow-y-auto">
          {conflicts.map((c) => (
            <div
              key={c.blockId}
              className="p-3 rounded-lg border border-slate-200 bg-[#F4F7FA] text-xs space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#142D40]">{c.title}</span>
                <span className="font-mono tabular-nums text-[11px] text-[#64748B]">
                  {formatIsoDatePtBr(c.date)} · {c.timeRangeLabel}
                </span>
              </div>
              <div className="text-[#64748B]">
                {SCHEDULE_BLOCK_TYPE_LABELS[c.type] ?? c.type} · {c.scopeLabel}
              </div>
              {c.reason && <div className="text-[#172B3A]">Motivo: {c.reason}</div>}
            </div>
          ))}
        </div>

        <TextareaField
          id="flex-block-justification"
          label="Justificativa da exceção"
          required
          rows={3}
          placeholder="Descreva o motivo para realizar o atendimento neste bloqueio flexível..."
          value={justification}
          onChange={(e) => {
            setJustification(e.target.value);
            if (error) setError('');
          }}
          error={error}
        />

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <Button variant="secondary" onClick={onBack} disabled={submitting}>
            Voltar
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Confirmando...' : 'Confirmar exceção e prosseguir'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
