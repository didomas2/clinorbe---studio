import React, { useMemo, useState } from 'react';
import { CalendarPlus, Clock, Info, Pencil, Plus, Trash2 } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDatePtBr } from '@/src/lib/date';
import {
  APPOINTMENT_TYPE_LABELS,
  WAITLIST_PRIORITY_LABELS,
  WAITLIST_SHIFT_LABELS,
  WAITLIST_STATUS_LABELS,
} from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import { WaitlistEntry, WaitlistStatus } from '@/src/types/models';
import { WaitlistFormModal } from './WaitlistFormModal';

interface WaitlistPanelProps {
  onScheduleFromWaitlist: (entry: WaitlistEntry) => void;
}

const STATUS_BADGE_CLASSES: Record<WaitlistStatus, string> = {
  aguardando: 'border-amber-300 bg-amber-50 text-amber-900',
  contatado: 'border-sky-300 bg-sky-50 text-[#142D40]',
  agendado: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  cancelado: 'border-red-300 bg-red-50 text-red-900',
};

export function WaitlistPanel({ onScheduleFromWaitlist }: WaitlistPanelProps) {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const [statusFilter, setStatusFilter] = useState<'active' | WaitlistStatus | 'all'>('active');
  const [formOpen, setFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<WaitlistEntry | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<WaitlistEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const patientMap = useMemo(
    () => new Map((snapshot?.patients ?? []).map((p) => [p.id, p])),
    [snapshot?.patients]
  );
  const profMap = useMemo(
    () => new Map((snapshot?.professionals ?? []).map((p) => [p.id, p])),
    [snapshot?.professionals]
  );

  const filteredEntries = useMemo(() => {
    const list = snapshot?.waitlistEntries ?? [];
    const priorityRank: Record<string, number> = { alta: 0, media: 1, baixa: 2 };
    return list
      .filter((entry) => {
        if (statusFilter === 'active') {
          return entry.status === 'aguardando' || entry.status === 'contatado';
        }
        if (statusFilter !== 'all') {
          return entry.status === statusFilter;
        }
        return true;
      })
      .sort((a, b) => {
        const pDiff = (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9);
        return pDiff !== 0 ? pDiff : a.createdAt.localeCompare(b.createdAt);
      });
  }, [snapshot?.waitlistEntries, statusFilter]);

  if (!snapshot) return null;

  const handleConfirmDelete = async () => {
    if (!deletingEntry) return;
    setDeleting(true);
    const res = await clinicService.deleteWaitlistEntry(deletingEntry.id);
    setDeleting(false);
    setDeletingEntry(null);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao remover registro', description: res.error });
      return;
    }
    await refresh();
    showToast({ variant: 'info', title: 'Registro removido da lista de espera' });
  };

  return (
    <div className="space-y-4">
      {/* Disclaimer Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-[#64748B]">
          <Info className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-[#142D40]">
              Lista de espera demonstrativa (organização administrativa)
            </p>
            <p className="mt-0.5">
              A prioridade indicada é exclusivamente administrativa para controle de fila — não
              realiza triagem clínica automatizada nem atendimento automático.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Filtrar lista de espera por situação"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'active' | WaitlistStatus | 'all')
            }
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B3A]"
          >
            <option value="active">Pendentes (Aguardando / Contatado)</option>
            <option value="all">Todas as situações</option>
            {Object.entries(WAITLIST_STATUS_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>

          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingEntry(null);
              setFormOpen(true);
            }}
            icon={<Plus className="w-4 h-4" />}
          >
            Adicionar paciente
          </Button>
        </div>
      </div>

      {filteredEntries.length === 0 ? (
        <EmptyState
          icon={<Clock className="w-5 h-5" />}
          title="Nenhum paciente encontrado neste filtro da lista de espera"
          description="Adicione pacientes com preferência de horário para agilizar futuros encaixes ou desistências."
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setEditingEntry(null);
                setFormOpen(true);
              }}
            >
              Adicionar à lista de espera
            </Button>
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {filteredEntries.map((entry) => {
            const patient = patientMap.get(entry.patientId);
            const prof = entry.preferredProfessionalId
              ? profMap.get(entry.preferredProfessionalId)
              : undefined;
            const canSchedule = entry.status === 'aguardando' || entry.status === 'contatado';

            return (
              <div
                key={entry.id}
                className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#172B3A]">
                      {patient?.fullName ?? 'Paciente não identificado'}
                    </span>
                    <span className="font-mono text-xs text-[#64748B]">
                      {patient?.internalCode}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium ${
                        STATUS_BADGE_CLASSES[entry.status]
                      }`}
                    >
                      {WAITLIST_STATUS_LABELS[entry.status]}
                    </span>
                    <span className="text-[11px] font-medium text-[#142D40] bg-[#F4F7FA] border border-slate-200 rounded px-2 py-0.5">
                      Prioridade: {WAITLIST_PRIORITY_LABELS[entry.priority]}
                    </span>
                  </div>

                  <div className="text-xs text-[#64748B] flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-[#172B3A]">
                      {APPOINTMENT_TYPE_LABELS[entry.preferredAppointmentType]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{prof ? prof.name : 'Qualquer profissional'}</span>
                    <span aria-hidden="true">·</span>
                    <span>Turno: {WAITLIST_SHIFT_LABELS[entry.preferredShift]}</span>
                    {(entry.preferredDateStart || entry.preferredDateEnd) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Janela:{' '}
                          {entry.preferredDateStart
                            ? formatIsoDatePtBr(entry.preferredDateStart)
                            : '—'}{' '}
                          até{' '}
                          {entry.preferredDateEnd
                            ? formatIsoDatePtBr(entry.preferredDateEnd)
                            : '—'}
                        </span>
                      </>
                    )}
                  </div>

                  {entry.notes && (
                    <p className="text-xs text-[#172B3A] bg-[#F4F7FA] border border-slate-200/80 rounded px-2.5 py-1.5 mt-1">
                      {entry.notes}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canSchedule && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onScheduleFromWaitlist(entry)}
                      icon={<CalendarPlus className="w-3.5 h-3.5" />}
                    >
                      Agendar
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditingEntry(entry);
                      setFormOpen(true);
                    }}
                    icon={<Pencil className="w-3.5 h-3.5" />}
                  >
                    Editar
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Excluir da lista de espera"
                    onClick={() => setDeletingEntry(entry)}
                    icon={<Trash2 className="w-3.5 h-3.5 text-red-700" />}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <WaitlistFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingEntry={editingEntry}
      />

      <ConfirmDialog
        open={Boolean(deletingEntry)}
        onClose={() => setDeletingEntry(null)}
        onConfirm={() => void handleConfirmDelete()}
        title="Remover registro da lista de espera?"
        description="Este registro será removido da lista demonstrativa."
        confirmLabel="Remover"
        variant="danger"
        loading={deleting}
      />
    </div>
  );
}
