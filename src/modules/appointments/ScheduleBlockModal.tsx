import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Lock, Trash2 } from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { WEEKDAY_ORDER } from '@/src/domain/availabilityRules';
import {
  ScheduleBlockInput,
  findAffectedAppointmentsForBlock,
  validateScheduleBlockInput,
} from '@/src/domain/scheduleBlockRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDatePtBr, getTodayIsoDate } from '@/src/lib/date';
import {
  SCHEDULE_BLOCK_MODALITY_LABELS,
  SCHEDULE_BLOCK_TYPE_LABELS,
  WEEKDAY_SHORT_LABELS,
} from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import {
  ScheduleBlock,
  ScheduleBlockModality,
  ScheduleBlockRecurrence,
  ScheduleBlockType,
  WeekdayKey,
} from '@/src/types/models';

interface ScheduleBlockModalProps {
  open: boolean;
  onClose: () => void;
  editingBlock?: ScheduleBlock | null;
  defaultDate?: string;
  defaultProfessionalId?: string;
}

export function ScheduleBlockModal({
  open,
  onClose,
  editingBlock,
  defaultDate,
  defaultProfessionalId,
}: ScheduleBlockModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, session } = useSession();
  const { showToast } = useToast();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const [form, setForm] = useState<ScheduleBlockInput>({
    professionalId: '',
    title: '',
    type: 'reuniao',
    modality: 'restritivo',
    startDate: todayIso,
    endDate: todayIso,
    allDay: false,
    startTime: '12:00',
    endTime: '13:30',
    recurrence: 'none',
    recurrenceWeekdays: [],
    reason: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmSaveWithAffected, setConfirmSaveWithAffected] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setConfirmSaveWithAffected(false);
    setConfirmDeleteOpen(false);

    if (editingBlock) {
      setForm({
        professionalId: editingBlock.professionalId ?? '',
        title: editingBlock.title,
        type: editingBlock.type,
        modality: editingBlock.modality,
        startDate: editingBlock.startDate,
        endDate: editingBlock.endDate,
        allDay: editingBlock.allDay,
        startTime: editingBlock.startTime ?? '08:00',
        endTime: editingBlock.endTime ?? '12:00',
        recurrence: editingBlock.recurrence,
        recurrenceWeekdays: editingBlock.recurrenceWeekdays ?? [],
        reason: editingBlock.reason ?? '',
      });
    } else {
      const baseDate = defaultDate ?? todayIso;
      setForm({
        professionalId: defaultProfessionalId ?? '',
        title: '',
        type: 'reuniao',
        modality: 'restritivo',
        startDate: baseDate,
        endDate: baseDate,
        allDay: false,
        startTime: '12:00',
        endTime: '13:30',
        recurrence: 'none',
        recurrenceWeekdays: [],
        reason: '',
      });
    }
  }, [open, editingBlock, defaultDate, defaultProfessionalId, todayIso]);

  const affectedAppointments = useMemo(() => {
    if (!snapshot || !open) return [];
    return findAffectedAppointmentsForBlock({
      organizationId: snapshot.selectedOrganizationId,
      candidate: {
        ...form,
        professionalId: form.professionalId || undefined,
      },
      appointments: snapshot.appointments,
      patients: snapshot.patients,
      professionals: snapshot.professionals,
      timezone,
    });
  }, [snapshot, open, form, timezone]);

  if (!snapshot) return null;

  const toggleWeekday = (day: WeekdayKey) => {
    const current = form.recurrenceWeekdays ?? [];
    const next = current.includes(day) ? current.filter((d) => d !== day) : [...current, day];
    setForm((prev) => ({ ...prev, recurrenceWeekdays: next }));
    setErrors((prev) => ({ ...prev, recurrenceWeekdays: '' }));
  };

  const performSave = async () => {
    setSubmitting(true);
    const payload: ScheduleBlockInput = {
      ...form,
      professionalId: form.professionalId || undefined,
    };

    const res = editingBlock
      ? await clinicService.updateScheduleBlock(editingBlock.id, payload)
      : await clinicService.createScheduleBlock(payload, {
          userId: session?.userId,
          name: activeProfessional?.name ?? 'Profissional demonstrativo',
        });
    setSubmitting(false);
    setConfirmSaveWithAffected(false);

    if (!res.ok || !res.data) {
      showToast({
        variant: 'error',
        title: 'Erro ao salvar bloqueio',
        description: res.error,
      });
      return;
    }

    await refresh();
    showToast({
      variant: 'success',
      title: editingBlock ? 'Bloqueio atualizado' : 'Bloqueio registrado na agenda',
      description: `${res.data.title} (${formatIsoDatePtBr(res.data.startDate)}).`,
    });
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const valErrors = validateScheduleBlockInput(form);
    if (Object.keys(valErrors).length > 0) {
      setErrors(valErrors);
      return;
    }

    if (affectedAppointments.length > 0) {
      setConfirmSaveWithAffected(true);
      return;
    }

    await performSave();
  };

  const handleDelete = async () => {
    if (!editingBlock) return;
    setSubmitting(true);
    const res = await clinicService.deleteScheduleBlock(editingBlock.id);
    setSubmitting(false);
    setConfirmDeleteOpen(false);
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao remover bloqueio',
        description: res.error,
      });
      return;
    }
    await refresh();
    showToast({
      variant: 'info',
      title: 'Bloqueio removido',
      description: 'O período voltou a ficar disponível conforme a configuração de expediente.',
    });
    onClose();
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={editingBlock ? 'Editar bloqueio de agenda' : 'Novo bloqueio de agenda'}
        subtitle="Configure indisponibilidades pontuais, períodos contínuos ou recorrência semanal."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <InputField
                id="block-title"
                label="Título do bloqueio"
                required
                placeholder="Ex.: Reunião clínica, Férias, Manutenção..."
                value={form.title}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, title: e.target.value }));
                  if (errors.title) setErrors((prev) => ({ ...prev, title: '' }));
                }}
                error={errors.title}
              />
            </div>

            <SelectField
              id="block-type"
              label="Tipo de bloqueio"
              required
              value={form.type}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, type: e.target.value as ScheduleBlockType }))
              }
            >
              {Object.entries(SCHEDULE_BLOCK_TYPE_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </SelectField>

            <SelectField
              id="block-modality"
              label="Modalidade"
              required
              value={form.modality}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, modality: e.target.value as ScheduleBlockModality }))
              }
            >
              {Object.entries(SCHEDULE_BLOCK_MODALITY_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </SelectField>

            <div className="sm:col-span-2">
              <SelectField
                id="block-professional"
                label="Abrangência"
                value={form.professionalId ?? ''}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, professionalId: e.target.value }))
                }
              >
                <option value="">Toda a clínica (bloqueio geral)</option>
                {snapshot.professionals.map((prof) => (
                  <option key={prof.id} value={prof.id}>
                    {prof.name} ({prof.category})
                  </option>
                ))}
              </SelectField>
            </div>

            <InputField
              id="block-startDate"
              label="Data inicial"
              type="date"
              required
              value={form.startDate}
              onChange={(e) => {
                const nextStart = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  startDate: nextStart,
                  endDate: prev.endDate < nextStart ? nextStart : prev.endDate,
                }));
                if (errors.startDate || errors.endDate) {
                  setErrors((prev) => ({ ...prev, startDate: '', endDate: '' }));
                }
              }}
              error={errors.startDate}
            />

            <InputField
              id="block-endDate"
              label="Data final"
              type="date"
              required
              value={form.endDate}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, endDate: e.target.value }));
                if (errors.endDate) setErrors((prev) => ({ ...prev, endDate: '' }));
              }}
              error={errors.endDate}
            />
          </div>

          <div className="p-3 rounded-lg border border-slate-200 bg-[#F4F7FA] space-y-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#172B3A] cursor-pointer">
              <input
                type="checkbox"
                checked={form.allDay}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, allDay: e.target.checked }))
                }
                className="rounded border-slate-300 text-[#24677D] focus:ring-[#24677D]"
              />
              <span>Dia inteiro</span>
            </label>

            {!form.allDay && (
              <div className="grid grid-cols-2 gap-3">
                <InputField
                  id="block-startTime"
                  label="Início"
                  type="time"
                  required
                  value={form.startTime ?? '08:00'}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, startTime: e.target.value }));
                    if (errors.startTime || errors.endTime) {
                      setErrors((prev) => ({ ...prev, startTime: '', endTime: '' }));
                    }
                  }}
                  error={errors.startTime}
                />
                <InputField
                  id="block-endTime"
                  label="Término"
                  type="time"
                  required
                  value={form.endTime ?? '12:00'}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, endTime: e.target.value }));
                    if (errors.endTime) setErrors((prev) => ({ ...prev, endTime: '' }));
                  }}
                  error={errors.endTime}
                />
              </div>
            )}
          </div>

          <div className="p-3 rounded-lg border border-slate-200 bg-white space-y-3">
            <SelectField
              id="block-recurrence"
              label="Recorrência"
              value={form.recurrence}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  recurrence: e.target.value as ScheduleBlockRecurrence,
                }))
              }
            >
              <option value="none">Sem recorrência (dia único ou período contínuo)</option>
              <option value="weekly">Recorrência semanal entre a data inicial e final</option>
            </SelectField>

            {form.recurrence === 'weekly' && (
              <div>
                <p className="text-xs font-medium text-[#172B3A] mb-2">
                  Dias da semana da recorrência
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAY_ORDER.map((day) => {
                    const selected = (form.recurrenceWeekdays ?? []).includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleWeekday(day)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#142D40] text-white border-[#142D40]'
                            : 'bg-[#F4F7FA] text-[#172B3A] border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {WEEKDAY_SHORT_LABELS[day]}
                      </button>
                    );
                  })}
                </div>
                {errors.recurrenceWeekdays && (
                  <p className="text-xs text-red-700 mt-1.5">{errors.recurrenceWeekdays}</p>
                )}
              </div>
            )}
          </div>

          <TextareaField
            id="block-reason"
            label="Observações / Motivo (opcional)"
            rows={2}
            placeholder="Detalhes administrativos do bloqueio..."
            value={form.reason ?? ''}
            onChange={(e) => setForm((prev) => ({ ...prev, reason: e.target.value }))}
          />

          {affectedAppointments.length > 0 && (
            <div className="p-3 rounded-lg border border-amber-400 bg-amber-50 text-xs text-amber-950 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0" />
                <span>
                  Atenção: {affectedAppointments.length} atendimento(s) existente(s) coincidem com
                  este bloqueio
                </span>
              </p>
              <p className="text-amber-900">
                Os agendamentos já registrados não serão cancelados automaticamente. Revise-os após
                salvar o bloqueio.
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-slate-200">
            {editingBlock ? (
              <Button
                variant="danger"
                size="sm"
                onClick={() => setConfirmDeleteOpen(true)}
                disabled={submitting}
                icon={<Trash2 className="w-3.5 h-3.5" />}
              >
                Excluir bloqueio
              </Button>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B]">
                <Lock className="w-3.5 h-3.5 text-[#24677D]" />
                <span>Bloqueios restritivos impedem novos encaixes.</span>
              </span>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <Button variant="secondary" onClick={onClose} disabled={submitting}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={submitting}>
                {submitting
                  ? 'Salvando...'
                  : editingBlock
                    ? 'Salvar alterações'
                    : 'Criar bloqueio'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmSaveWithAffected}
        onClose={() => setConfirmSaveWithAffected(false)}
        onConfirm={() => void performSave()}
        title="Salvar bloqueio com atendimentos existentes no período?"
        description={`Existem ${affectedAppointments.length} atendimento(s) não cancelado(s) no intervalo selecionado (ex.: ${affectedAppointments
          .slice(0, 3)
          .map((a) => `${formatIsoDatePtBr(a.appointment.date)} ${a.appointment.startTime} - ${a.patientName}`)
          .join('; ')}). Eles NÃO serão cancelados automaticamente.`}
        confirmLabel="Salvar bloqueio mesmo assim"
        variant="primary"
        loading={submitting}
      />

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => void handleDelete()}
        title="Remover bloqueio de agenda?"
        description={`O bloqueio "${editingBlock?.title ?? ''}" será removido permanentemente.`}
        confirmLabel="Remover bloqueio"
        variant="danger"
        loading={submitting}
      />
    </>
  );
}
