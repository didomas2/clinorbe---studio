import React, { useEffect, useState } from 'react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  WaitlistEntryInput,
  validateWaitlistEntryInput,
} from '@/src/domain/waitlistRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import {
  APPOINTMENT_TYPE_LABELS,
  WAITLIST_PRIORITY_LABELS,
  WAITLIST_SHIFT_LABELS,
  WAITLIST_STATUS_LABELS,
} from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import {
  AppointmentType,
  WaitlistEntry,
  WaitlistPriority,
  WaitlistShift,
  WaitlistStatus,
} from '@/src/types/models';

interface WaitlistFormModalProps {
  open: boolean;
  onClose: () => void;
  editingEntry?: WaitlistEntry | null;
}

export function WaitlistFormModal({ open, onClose, editingEntry }: WaitlistFormModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const [form, setForm] = useState<WaitlistEntryInput>({
    patientId: '',
    preferredProfessionalId: '',
    preferredAppointmentType: 'consulta',
    preferredShift: 'qualquer',
    preferredDateStart: '',
    preferredDateEnd: '',
    priority: 'media',
    status: 'aguardando',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const activePatients = (snapshot?.patients ?? [])
    .filter((p) => p.status === 'active' || p.id === editingEntry?.patientId)
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));

  useEffect(() => {
    if (!open || !snapshot) return;
    setErrors({});
    if (editingEntry) {
      setForm({
        patientId: editingEntry.patientId,
        preferredProfessionalId: editingEntry.preferredProfessionalId ?? '',
        preferredAppointmentType: editingEntry.preferredAppointmentType,
        preferredShift: editingEntry.preferredShift,
        preferredDateStart: editingEntry.preferredDateStart ?? '',
        preferredDateEnd: editingEntry.preferredDateEnd ?? '',
        priority: editingEntry.priority,
        status: editingEntry.status,
        notes: editingEntry.notes,
      });
    } else {
      setForm({
        patientId: activePatients[0]?.id ?? '',
        preferredProfessionalId: '',
        preferredAppointmentType: 'consulta',
        preferredShift: 'qualquer',
        preferredDateStart: '',
        preferredDateEnd: '',
        priority: 'media',
        status: 'aguardando',
        notes: '',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingEntry]);

  if (!snapshot) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const valErrors = validateWaitlistEntryInput(form);
    if (Object.keys(valErrors).length > 0) {
      setErrors(valErrors);
      return;
    }

    setSubmitting(true);
    const res = editingEntry
      ? await clinicService.updateWaitlistEntry(editingEntry.id, form)
      : await clinicService.createWaitlistEntry(form);
    setSubmitting(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro na lista de espera',
        description: res.error,
      });
      return;
    }

    await refresh();
    showToast({
      variant: 'success',
      title: editingEntry ? 'Lista de espera atualizada' : 'Paciente adicionado à lista de espera',
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingEntry ? 'Editar registro na lista de espera' : 'Adicionar à lista de espera'}
      subtitle="Preferências administrativas de agendamento (não representa triagem clínica)."
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <SelectField
              id="waitlist-patient"
              label="Paciente"
              required
              value={form.patientId}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, patientId: e.target.value }));
                if (errors.patientId) setErrors((prev) => ({ ...prev, patientId: '' }));
              }}
              error={errors.patientId}
            >
              <option value="">Selecione um paciente...</option>
              {activePatients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} ({p.internalCode})
                </option>
              ))}
            </SelectField>
          </div>

          <div className="sm:col-span-2">
            <SelectField
              id="waitlist-prof"
              label="Profissional de preferência (opcional)"
              value={form.preferredProfessionalId ?? ''}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, preferredProfessionalId: e.target.value }))
              }
            >
              <option value="">Qualquer profissional disponível</option>
              {snapshot.professionals.map((prof) => (
                <option key={prof.id} value={prof.id}>
                  {prof.name} ({prof.category})
                </option>
              ))}
            </SelectField>
          </div>

          <SelectField
            id="waitlist-type"
            label="Tipo de atendimento"
            value={form.preferredAppointmentType}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                preferredAppointmentType: e.target.value as AppointmentType,
              }))
            }
          >
            {Object.entries(APPOINTMENT_TYPE_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </SelectField>

          <SelectField
            id="waitlist-shift"
            label="Turno preferencial"
            value={form.preferredShift}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, preferredShift: e.target.value as WaitlistShift }))
            }
          >
            {Object.entries(WAITLIST_SHIFT_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </SelectField>

          <InputField
            id="waitlist-date-start"
            label="Período desejado — início (opcional)"
            type="date"
            value={form.preferredDateStart ?? ''}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, preferredDateStart: e.target.value }))
            }
            error={errors.preferredDateStart}
          />

          <InputField
            id="waitlist-date-end"
            label="Período desejado — fim (opcional)"
            type="date"
            value={form.preferredDateEnd ?? ''}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, preferredDateEnd: e.target.value }))
            }
            error={errors.preferredDateEnd}
          />

          <SelectField
            id="waitlist-priority"
            label="Prioridade administrativa"
            value={form.priority}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, priority: e.target.value as WaitlistPriority }))
            }
          >
            {Object.entries(WAITLIST_PRIORITY_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </SelectField>

          <SelectField
            id="waitlist-status"
            label="Situação na fila"
            value={form.status}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, status: e.target.value as WaitlistStatus }))
            }
          >
            {Object.entries(WAITLIST_STATUS_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </SelectField>

          <div className="sm:col-span-2">
            <TextareaField
              id="waitlist-notes"
              label="Observações administrativas"
              rows={2}
              placeholder="Disponibilidade informada pelo paciente, preferências de contato..."
              value={form.notes}
              onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Salvando...' : editingEntry ? 'Salvar alterações' : 'Adicionar à lista'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
