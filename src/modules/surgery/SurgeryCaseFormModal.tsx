import React, { useEffect, useMemo, useState } from 'react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { SURGICAL_LOCATION_TYPE_LABELS } from '@/src/domain/surgery/surgicalCaseRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { surgeryService } from '@/src/services/surgeryService';
import type {
  EntityId,
  SurgicalCase,
  SurgicalLocationType,
} from '@/src/types/models';

export interface SurgeryCaseFormModalProps {
  open: boolean;
  onClose: () => void;
  editingCase?: SurgicalCase | null;
  defaultPatientId?: EntityId;
  defaultProfessionalId?: EntityId;
  defaultProcedureId?: EntityId;
  defaultProcedureName?: string;
  defaultDate?: string;
  defaultStartTime?: string;
  defaultDurationMinutes?: number;
  defaultAppointmentId?: EntityId;
  defaultTreatmentPlanId?: EntityId;
  defaultTreatmentStageId?: EntityId;
  defaultBudgetId?: EntityId;
  onSaved?: (savedCase: SurgicalCase) => void;
}

const LOCATION_TYPES = Object.keys(SURGICAL_LOCATION_TYPE_LABELS) as SurgicalLocationType[];

export function SurgeryCaseFormModal({
  open,
  onClose,
  editingCase,
  defaultPatientId,
  defaultProfessionalId,
  defaultProcedureId,
  defaultProcedureName,
  defaultDate,
  defaultStartTime,
  defaultDurationMinutes,
  defaultAppointmentId,
  defaultTreatmentPlanId,
  defaultTreatmentStageId,
  defaultBudgetId,
  onSaved,
}: SurgeryCaseFormModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional } = useSession();
  const { showToast } = useToast();

  const [patientId, setPatientId] = useState('');
  const [responsibleProfessionalId, setResponsibleProfessionalId] = useState('');
  const [protocolTemplateId, setProtocolTemplateId] = useState('');
  const [primaryProcedureId, setPrimaryProcedureId] = useState('');
  const [primaryProcedureName, setPrimaryProcedureName] = useState('');
  const [specialty, setSpecialty] = useState('Cirurgia Oral');
  const [careStructureProfileId, setCareStructureProfileId] = useState('');
  const [locationType, setLocationType] = useState<SurgicalLocationType>('consultorio_odontologico');
  const [locationName, setLocationName] = useState('');
  const [operatingRoom, setOperatingRoom] = useState('');
  const [locationAdminContact, setLocationAdminContact] = useState('');
  const [plannedDate, setPlannedDate] = useState('');
  const [plannedStartTime, setPlannedStartTime] = useState('');
  const [plannedDurationMinutes, setPlannedDurationMinutes] = useState('60');
  const [treatmentPlanId, setTreatmentPlanId] = useState('');
  const [linkedBudgetId, setLinkedBudgetId] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const activeTemplates = useMemo(
    () =>
      (snapshot?.surgicalProtocolTemplates ?? []).filter(
        (t) => t.active && t.isCurrentVersion
      ),
    [snapshot]
  );

  const patientPlans = useMemo(
    () => (snapshot?.treatmentPlans ?? []).filter((tp) => tp.patientId === patientId),
    [snapshot, patientId]
  );

  const patientBudgets = useMemo(
    () => (snapshot?.budgets ?? []).filter((b) => b.patientId === patientId),
    [snapshot, patientId]
  );

  useEffect(() => {
    if (!open || !snapshot) return;
    if (editingCase) {
      setPatientId(editingCase.patientId);
      setResponsibleProfessionalId(editingCase.responsibleProfessionalId);
      setProtocolTemplateId(editingCase.protocolTemplateId ?? '');
      setPrimaryProcedureId(editingCase.primaryProcedureId ?? '');
      setPrimaryProcedureName(editingCase.primaryProcedureNameSnapshot);
      setSpecialty(editingCase.specialty);
      setCareStructureProfileId(editingCase.careStructureProfileId ?? '');
      setLocationType(editingCase.locationType);
      setLocationName(editingCase.locationName);
      setOperatingRoom(editingCase.operatingRoom ?? '');
      setLocationAdminContact(editingCase.locationAdminContact ?? '');
      setPlannedDate(editingCase.plannedDate ?? '');
      setPlannedStartTime(editingCase.plannedStartTime ?? '');
      setPlannedDurationMinutes(String(editingCase.plannedDurationMinutes));
      setTreatmentPlanId(editingCase.treatmentPlanId ?? '');
      setLinkedBudgetId(editingCase.linkedBudgetId ?? '');
      setDescription(editingCase.description);
      setNotes(editingCase.notes ?? '');
      return;
    }

    const fallbackProf =
      defaultProfessionalId ?? activeProfessional?.id ?? snapshot.professionals[0]?.id ?? '';
    const profObj = snapshot.professionals.find((p) => p.id === fallbackProf);
    const procObj = defaultProcedureId
      ? snapshot.procedures.find((p) => p.id === defaultProcedureId)
      : undefined;
    const defaultProfile = snapshot.careStructureProfiles?.[0];

    setPatientId(defaultPatientId ?? snapshot.patients[0]?.id ?? '');
    setResponsibleProfessionalId(fallbackProf);
    setProtocolTemplateId('');
    setPrimaryProcedureId(procObj?.id ?? '');
    setPrimaryProcedureName(defaultProcedureName ?? procObj?.name ?? '');
    setSpecialty(procObj?.specialty ?? profObj?.specialty ?? 'Cirurgia Oral');
    setCareStructureProfileId(defaultProfile?.id ?? '');
    setLocationType('consultorio_odontologico');
    setLocationName(snapshot.clinic.tradeName || snapshot.clinic.name);
    setOperatingRoom('');
    setLocationAdminContact('');
    setPlannedDate(defaultDate ?? '');
    setPlannedStartTime(defaultStartTime ?? '');
    setPlannedDurationMinutes(
      String(defaultDurationMinutes ?? procObj?.defaultDurationMinutes ?? 60)
    );
    setTreatmentPlanId(defaultTreatmentPlanId ?? '');
    setLinkedBudgetId(defaultBudgetId ?? '');
    setDescription('');
    setNotes('');
  }, [
    open,
    snapshot,
    editingCase,
    defaultPatientId,
    defaultProfessionalId,
    defaultProcedureId,
    defaultProcedureName,
    defaultDate,
    defaultStartTime,
    defaultDurationMinutes,
    defaultTreatmentPlanId,
    defaultBudgetId,
    activeProfessional,
  ]);

  if (!snapshot) return null;

  const handleApplyTemplate = (tplId: string) => {
    setProtocolTemplateId(tplId);
    const tpl = activeTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    setSpecialty(tpl.specialty);
    if (tpl.defaultLocationType) setLocationType(tpl.defaultLocationType);
    if (tpl.defaultEstimatedDurationMinutes) {
      setPlannedDurationMinutes(String(tpl.defaultEstimatedDurationMinutes));
    }
    if (tpl.relatedProcedureId) {
      const proc = snapshot.procedures.find((p) => p.id === tpl.relatedProcedureId);
      if (proc) {
        setPrimaryProcedureId(proc.id);
        setPrimaryProcedureName(proc.name);
      }
    }
  };

  const handleProcedureSelect = (procId: string) => {
    setPrimaryProcedureId(procId);
    const proc = snapshot.procedures.find((p) => p.id === procId);
    if (proc) {
      setPrimaryProcedureName(proc.name);
      setSpecialty(proc.specialty);
      if (!editingCase) {
        setPlannedDurationMinutes(String(proc.defaultDurationMinutes));
      }
    }
  };

  const handleProfileSelect = (profId: string) => {
    setCareStructureProfileId(profId);
    const profile = (snapshot.careStructureProfiles ?? []).find((c) => c.id === profId);
    if (!profile) return;
    setLocationName(profile.name);
    if (profile.modelType === 'hospital') setLocationType('hospital');
    else if (profile.modelType === 'clinica_propria') setLocationType('clinica');
    else setLocationType('consultorio_odontologico');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const durationNum = Number(plannedDurationMinutes);
    if (!Number.isFinite(durationNum) || durationNum <= 0) {
      showToast('error', 'Informe uma duração estimada válida em minutos.');
      return;
    }

    setSaving(true);
    try {
      const res = editingCase
        ? await surgeryService.updateSurgicalCaseCore(editingCase.id, {
            responsibleProfessionalId,
            specialty,
            primaryProcedureId: primaryProcedureId || undefined,
            primaryProcedureNameSnapshot: primaryProcedureName,
            careStructureProfileId: careStructureProfileId || undefined,
            locationType,
            locationName,
            operatingRoom: operatingRoom || undefined,
            locationAdminContact: locationAdminContact || undefined,
            plannedDate: plannedDate || undefined,
            plannedStartTime: plannedStartTime || undefined,
            plannedDurationMinutes: durationNum,
            treatmentPlanId: treatmentPlanId || undefined,
            linkedBudgetId: linkedBudgetId || undefined,
            description,
            notes: notes || undefined,
          })
        : await surgeryService.createSurgicalCase({
            patientId,
            responsibleProfessionalId,
            specialty,
            primaryProcedureId: primaryProcedureId || undefined,
            primaryProcedureNameSnapshot: primaryProcedureName,
            careStructureProfileId: careStructureProfileId || undefined,
            locationType,
            locationName,
            operatingRoom: operatingRoom || undefined,
            locationAdminContact: locationAdminContact || undefined,
            plannedDate: plannedDate || undefined,
            plannedStartTime: plannedStartTime || undefined,
            plannedDurationMinutes: durationNum,
            treatmentPlanId: treatmentPlanId || undefined,
            treatmentStageId: defaultTreatmentStageId || undefined,
            linkedAppointmentId: defaultAppointmentId || undefined,
            linkedBudgetId: linkedBudgetId || undefined,
            protocolTemplateId: protocolTemplateId || undefined,
            description: description || primaryProcedureName,
            notes: notes || undefined,
            initialStatus: defaultAppointmentId ? 'programada' : 'em_planejamento',
          });

      if (!res.ok || !res.data) {
        showToast('error', res.error ?? 'Não foi possível salvar o caso cirúrgico.');
        return;
      }

      await refresh();
      showToast(
        'success',
        editingCase
          ? `Caso ${res.data.code} atualizado.`
          : `Caso cirúrgico ${res.data.code} criado com sucesso.`
      );
      onSaved?.(res.data);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingCase ? `Editar Caso ${editingCase.code}` : 'Novo Caso Cirúrgico'}
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {!editingCase && activeTemplates.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] p-3">
            <label className="block text-xs font-semibold text-[#142D40] mb-1">
              Modelo estrutural personalizável (opcional)
            </label>
            <select
              value={protocolTemplateId}
              onChange={(e) => handleApplyTemplate(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B3A]"
            >
              <option value="">Sem modelo estrutural (checklist padrão)</option>
              {activeTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} (v{tpl.versionNumber} · {tpl.specialty})
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-[#64748B]">
              Pré-preenche apenas tópicos administrativos, checklist pendente e materiais planejados. Nunca gera diagnósticos, condutas ou prescrições.
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Paciente *</label>
            <select
              required
              disabled={Boolean(editingCase) || Boolean(defaultPatientId)}
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B3A] disabled:bg-slate-100"
            >
              <option value="">Selecione o paciente</option>
              {snapshot.patients
                .filter((p) => p.status === 'active' || p.id === patientId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} — {p.fullName}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Profissional responsável *
            </label>
            <select
              required
              value={responsibleProfessionalId}
              onChange={(e) => setResponsibleProfessionalId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B3A]"
            >
              {snapshot.professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.specialty})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Procedimento do catálogo (opcional)
            </label>
            <select
              value={primaryProcedureId}
              onChange={(e) => handleProcedureSelect(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B3A]"
            >
              <option value="">Procedimento livre / não listado</option>
              {snapshot.procedures
                .filter((p) => p.active || p.id === primaryProcedureId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Nome do procedimento cirúrgico principal *
            </label>
            <input
              type="text"
              required
              value={primaryProcedureName}
              onChange={(e) => setPrimaryProcedureName(e.target.value)}
              placeholder="Ex.: Instalação de Implante Dentário"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Especialidade *</label>
            <input
              type="text"
              required
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Perfil econômico / estrutura (010)
            </label>
            <select
              value={careStructureProfileId}
              onChange={(e) => handleProfileSelect(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B3A]"
            >
              <option value="">Não vinculado</option>
              {(snapshot.careStructureProfiles ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Tipo de local *</label>
            <select
              value={locationType}
              onChange={(e) => setLocationType(e.target.value as SurgicalLocationType)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B3A]"
            >
              {LOCATION_TYPES.map((lt) => (
                <option key={lt} value={lt}>
                  {SURGICAL_LOCATION_TYPE_LABELS[lt]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Nome do local de realização *
            </label>
            <input
              type="text"
              required
              value={locationName}
              onChange={(e) => setLocationName(e.target.value)}
              placeholder="Clínica, consultório ou hospital"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Sala / Centro cirúrgico (opcional)
            </label>
            <input
              type="text"
              value={operatingRoom}
              onChange={(e) => setOperatingRoom(e.target.value)}
              placeholder="Ex.: Sala Cirúrgica 01"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Data prevista</label>
            <input
              type="date"
              value={plannedDate}
              onChange={(e) => setPlannedDate(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Horário previsto</label>
            <input
              type="time"
              value={plannedStartTime}
              onChange={(e) => setPlannedStartTime(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Duração estimada (min) *
            </label>
            <input
              type="number"
              min={10}
              max={1440}
              required
              value={plannedDurationMinutes}
              onChange={(e) => setPlannedDurationMinutes(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Plano de tratamento vinculado (opcional)
            </label>
            <select
              value={treatmentPlanId}
              onChange={(e) => setTreatmentPlanId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B3A]"
            >
              <option value="">Nenhum plano vinculado</option>
              {patientPlans.map((tp) => (
                <option key={tp.id} value={tp.id}>
                  {tp.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Orçamento vinculado (opcional)
            </label>
            <select
              value={linkedBudgetId}
              onChange={(e) => setLinkedBudgetId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B3A]"
            >
              <option value="">Nenhum orçamento vinculado</option>
              {patientBudgets.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">
            Resumo / descrição do caso cirúrgico *
          </label>
          <textarea
            rows={2}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descreva sucintamente o caso cirúrgico (dados fictícios)."
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">
            Contato administrativo do local / observações
          </label>
          <input
            type="text"
            value={locationAdminContact}
            onChange={(e) => setLocationAdminContact(e.target.value)}
            placeholder="Ex.: Recepção cirúrgica / agendamento hospitalar"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Salvando...' : editingCase ? 'Salvar alterações' : 'Criar caso cirúrgico'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
