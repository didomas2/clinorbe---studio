import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ExternalLink,
  MapPin,
  Plus,
  Save,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { formatCentsBRL, parseCurrencyInputToCents } from '@/src/domain/financialMath';
import { computePreOpPendingSummary } from '@/src/domain/surgery/preOpRules';
import {
  detectScheduleDivergence,
  SURGICAL_LOCATION_TYPE_LABELS,
  SURGICAL_STATUS_BADGE_CLASSES,
  SURGICAL_STATUS_LABELS,
  SURGICAL_TEAM_ROLE_LABELS,
} from '@/src/domain/surgery/surgicalCaseRules';
import {
  compareSurgeryDurations,
  formatDurationMinutesLabel,
} from '@/src/domain/surgery/operativeRecordRules';
import { formatIsoDateBR } from '@/src/lib/date';
import { AppointmentFormModal } from '@/src/modules/appointments/AppointmentFormModal';
import { surgeryService } from '@/src/services/surgeryService';
import type {
  Appointment,
  ClinicDataSnapshot,
  Patient,
  Professional,
  SurgicalCase,
  SurgicalOperativeRecord,
  SurgicalPlanningData,
  SurgicalTeamRole,
} from '@/src/types/models';

const TEAM_ROLES = Object.keys(SURGICAL_TEAM_ROLE_LABELS) as SurgicalTeamRole[];

function addMinutesToHHmm(startTime: string, minutes: number): string {
  const [h, m] = startTime.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '10:00';
  const total = Math.min(23 * 60 + 55, h * 60 + m + Math.max(15, minutes));
  const eh = Math.floor(total / 60);
  const em = total % 60;
  return `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
}

export function CaseSummaryTab({
  surgicalCase,
  patient,
  responsibleProf,
  linkedAppointment,
  operativeRecords,
  materialsCount,
  openComplicationsCount,
  onRefresh,
  onNavigateTab,
}: {
  surgicalCase: SurgicalCase;
  patient?: Patient;
  responsibleProf?: Professional;
  linkedAppointment?: Appointment;
  operativeRecords: SurgicalOperativeRecord[];
  materialsCount: number;
  openComplicationsCount: number;
  onRefresh: () => Promise<void>;
  onNavigateTab: (tab: string) => void;
}) {
  const { showToast } = useToast();
  const [apptModalOpen, setApptModalOpen] = useState(false);

  const pending = computePreOpPendingSummary(surgicalCase);
  const divergence = detectScheduleDivergence(surgicalCase, linkedAppointment);
  const durations = compareSurgeryDurations({
    surgicalCase,
    linkedAppointment,
    operativeRecords,
  });

  const handleAppointmentSaved = async (savedAppt: Appointment) => {
    const linkRes = await surgeryService.linkAppointmentToCase(surgicalCase.id, savedAppt.id, true);
    if (!linkRes.ok) {
      showToast('error', linkRes.error ?? 'Erro ao vincular agendamento ao caso cirúrgico.');
      return;
    }
    await onRefresh();
    showToast('success', 'Agendamento cirúrgico vinculado ao caso com sucesso.');
  };

  return (
    <div className="space-y-4">
      {divergence.hasDivergence && divergence.message && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <p className="font-semibold">Atenção à consistência entre planejamento e agenda</p>
            <p className="mt-0.5">{divergence.message}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-[#64748B]">Status do ciclo cirúrgico</p>
          <span
            className={`mt-1.5 inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
              SURGICAL_STATUS_BADGE_CLASSES[surgicalCase.status]
            }`}
          >
            {SURGICAL_STATUS_LABELS[surgicalCase.status]}
          </span>
          <p className="mt-2 text-[11px] text-[#64748B]">
            Atualizações manuais; nenhuma cirurgia é concluída automaticamente por data.
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-[#64748B]">Pendências pré-operatórias</p>
          <p className="mt-1 text-xl font-bold text-[#142D40]">{pending.totalPendingCount}</p>
          <p className="mt-1 text-[11px] text-[#64748B]">
            Admin: {pending.adminPendingCount} · Docs: {pending.docsPendingCount} · Exames:{' '}
            {pending.examsPendingCount} · Clín.: {pending.unrecordedClinicalChecksCount}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-[#64748B]">Tempos (Planejado vs Real)</p>
          <p className="mt-1 text-sm font-semibold text-[#172B3A]">
            Planejado: {formatDurationMinutesLabel(durations.plannedMinutes)}
          </p>
          <p className="text-xs text-[#64748B]">
            Real registrado:{' '}
            {durations.actualMinutes !== null
              ? formatDurationMinutesLabel(durations.actualMinutes)
              : 'Sem registro transoperatório'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-xs text-[#64748B]">Rastreabilidade e pós-op</p>
          <p className="mt-1 text-sm font-semibold text-[#172B3A]">
            {materialsCount} material(is) · {operativeRecords.length} registro(s)
          </p>
          <p className="text-xs text-[#64748B]">
            Intercorrências abertas: {openComplicationsCount}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#24677D]" />
            Identificação, local e logística
          </h3>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div>
              <dt className="text-[#64748B]">Paciente</dt>
              <dd className="font-medium text-[#172B3A]">
                {patient ? (
                  <Link
                    to={`/pacientes/${patient.id}`}
                    className="text-[#24677D] hover:underline inline-flex items-center gap-1"
                  >
                    {patient.fullName} ({patient.internalCode})
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div>
              <dt className="text-[#64748B]">Profissional responsável</dt>
              <dd className="font-medium text-[#172B3A]">{responsibleProf?.name ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-[#64748B]">Especialidade</dt>
              <dd className="font-medium text-[#172B3A]">{surgicalCase.specialty}</dd>
            </div>
            <div>
              <dt className="text-[#64748B]">Local</dt>
              <dd className="font-medium text-[#172B3A]">
                {surgicalCase.locationName} ({SURGICAL_LOCATION_TYPE_LABELS[surgicalCase.locationType]})
              </dd>
            </div>
            {surgicalCase.operatingRoom && (
              <div>
                <dt className="text-[#64748B]">Sala / Centro cirúrgico</dt>
                <dd className="font-medium text-[#172B3A]">{surgicalCase.operatingRoom}</dd>
              </div>
            )}
            {surgicalCase.protocolTemplateNameSnapshot && (
              <div>
                <dt className="text-[#64748B]">Modelo estrutural de origem</dt>
                <dd className="font-medium text-[#172B3A]">
                  {surgicalCase.protocolTemplateNameSnapshot} (v
                  {surgicalCase.protocolTemplateVersionSnapshot ?? 1})
                </dd>
              </div>
            )}
          </dl>
          <div className="pt-2 border-t border-slate-100 text-xs text-[#172B3A]">
            <p className="text-[#64748B] mb-0.5">Descrição do caso</p>
            <p>{surgicalCase.description}</p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#24677D]" />
              Vínculo com a Agenda Cirúrgica
            </h3>
            {!linkedAppointment && (
              <Button size="sm" onClick={() => setApptModalOpen(true)}>
                <Plus className="w-3.5 h-3.5" />
                Agendar na agenda
              </Button>
            )}
          </div>

          {linkedAppointment ? (
            <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] p-3 text-xs space-y-1.5">
              <p className="font-semibold text-[#142D40]">
                Agendado em {formatIsoDateBR(linkedAppointment.date)} ·{' '}
                {linkedAppointment.startTime} às {linkedAppointment.endTime}
              </p>
              <p className="text-[#64748B]">
                Status na agenda: <strong className="text-[#172B3A]">{linkedAppointment.status}</strong> · Tipo:{' '}
                {linkedAppointment.type}
              </p>
              <div className="pt-1 flex flex-wrap gap-2">
                <Link
                  to="/agenda"
                  className="text-[#24677D] font-medium hover:underline inline-flex items-center gap-1"
                >
                  Abrir na Agenda <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 p-3 text-xs text-[#64748B]">
              <p>
                Data prevista no planejamento:{' '}
                <strong className="text-[#172B3A]">
                  {surgicalCase.plannedDate ? formatIsoDateBR(surgicalCase.plannedDate) : 'Não definida'}
                  {surgicalCase.plannedStartTime ? ` às ${surgicalCase.plannedStartTime}` : ''}
                </strong>
              </p>
              <p className="mt-1">
                Ainda sem agendamento vinculado na agenda. Clique em "Agendar na agenda" para usar as validações de disponibilidade, bloqueios e encaixes autorizados.
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
            <Button size="sm" variant="secondary" onClick={() => onNavigateTab('pre-operatorio')}>
              Checklist pré-op
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onNavigateTab('registro')}>
              Registro cirúrgico
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onNavigateTab('materiais')}>
              Implantes e materiais
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onNavigateTab('pos-operatorio')}>
              Pós-operatório
            </Button>
          </div>
        </div>
      </div>

      <AppointmentFormModal
        open={apptModalOpen}
        onClose={() => setApptModalOpen(false)}
        defaultPatientId={surgicalCase.patientId}
        defaultProfessionalId={surgicalCase.responsibleProfessionalId}
        defaultDate={surgicalCase.plannedDate}
        defaultStartTime={surgicalCase.plannedStartTime ?? '09:00'}
        defaultEndTime={addMinutesToHHmm(
          surgicalCase.plannedStartTime ?? '09:00',
          surgicalCase.plannedDurationMinutes
        )}
        defaultType="cirurgia"
        defaultProcedureId={surgicalCase.primaryProcedureId}
        defaultTreatmentPlanId={surgicalCase.treatmentPlanId}
        defaultTreatmentStageId={surgicalCase.treatmentStageId}
        onSaved={handleAppointmentSaved}
      />
    </div>
  );
}

export function CasePlanningTab({
  surgicalCase,
  onRefresh,
}: {
  surgicalCase: SurgicalCase;
  onRefresh: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const [form, setForm] = useState<SurgicalPlanningData>(surgicalCase.planning);
  const [teethInput, setTeethInput] = useState(surgicalCase.planning.involvedTeeth.join(', '));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(surgicalCase.planning);
    setTeethInput(surgicalCase.planning.involvedTeeth.join(', '));
  }, [surgicalCase]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const teeth = teethInput
        .split(/[,;\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await surgeryService.updateSurgicalPlanning(surgicalCase.id, {
        ...form,
        involvedTeeth: teeth,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao salvar planejamento cirúrgico.');
        return;
      }
      await onRefresh();
      showToast('success', 'Planejamento cirúrgico salvo com sucesso.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-[#142D40]">Planejamento Cirúrgico Estruturado</h3>
          <p className="text-xs text-[#64748B]">
            Campos de registro livre preenchidos pelo profissional responsável (sem geração automática de diagnóstico ou conduta).
          </p>
        </div>
        <Button type="submit" size="sm" disabled={saving}>
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Salvando...' : 'Salvar planejamento'}
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">Indicação cirúrgica</label>
          <textarea
            rows={2}
            value={form.surgicalIndication}
            onChange={(e) => setForm({ ...form, surgicalIndication: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">
            Diagnóstico registrado pelo profissional
          </label>
          <textarea
            rows={2}
            value={form.professionalDiagnosis}
            onChange={(e) => setForm({ ...form, professionalDiagnosis: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">Região anatômica</label>
          <input
            type="text"
            value={form.anatomicalRegion}
            onChange={(e) => setForm({ ...form, anatomicalRegion: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">
            Dentes envolvidos — FDI (separados por vírgula)
          </label>
          <input
            type="text"
            value={teethInput}
            onChange={(e) => setTeethInput(e.target.value)}
            placeholder="Ex.: 36, 37 ou 38, 48"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">Objetivos do procedimento</label>
          <textarea
            rows={2}
            value={form.procedureObjectives}
            onChange={(e) => setForm({ ...form, procedureObjectives: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">
            Resumo dos procedimentos planejados
          </label>
          <textarea
            rows={2}
            value={form.plannedProceduresSummary}
            onChange={(e) => setForm({ ...form, plannedProceduresSummary: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">Técnica planejada</label>
          <textarea
            rows={2}
            value={form.plannedTechnique}
            onChange={(e) => setForm({ ...form, plannedTechnique: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">
            Tipo de anestesia prevista
          </label>
          <textarea
            rows={2}
            value={form.plannedAnesthesiaType}
            onChange={(e) => setForm({ ...form, plannedAnesthesiaType: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">
            Equipamentos e instrumentais necessários
          </label>
          <textarea
            rows={2}
            value={form.equipmentNeeds}
            onChange={(e) => setForm({ ...form, equipmentNeeds: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">
            Observações do planejamento
          </label>
          <textarea
            rows={2}
            value={form.observations}
            onChange={(e) => setForm({ ...form, observations: e.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
          />
        </div>
      </div>
    </form>
  );
}

export function CaseTeamTab({
  surgicalCase,
  snapshot,
  onRefresh,
}: {
  surgicalCase: SurgicalCase;
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const [isExternal, setIsExternal] = useState(false);
  const [role, setRole] = useState<SurgicalTeamRole>('cirurgiao_auxiliar');
  const [internalProfId, setInternalProfId] = useState(snapshot.professionals[0]?.id ?? '');
  const [name, setName] = useState('');
  const [council, setCouncil] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [estimatedFeeInput, setEstimatedFeeInput] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    let finalName = name.trim();
    let finalCouncil = council.trim();
    let finalContact = contactInfo.trim();

    if (!isExternal) {
      const prof = snapshot.professionals.find((p) => p.id === internalProfId);
      if (!prof) {
        showToast('error', 'Selecione um profissional cadastrado.');
        return;
      }
      finalName = prof.name;
      finalCouncil = `${prof.council} ${prof.registrationNumber}`;
      finalContact = prof.phone;
    }

    let estimatedFeeCents: number | undefined;
    if (estimatedFeeInput.trim()) {
      const parsed = parseCurrencyInputToCents(estimatedFeeInput);
      if (parsed === null || parsed < 0) {
        showToast('error', 'Honorário estimado inválido. Use formato pt-BR (ex.: 450,00).');
        return;
      }
      estimatedFeeCents = parsed;
    }

    setSaving(true);
    try {
      const res = await surgeryService.saveSurgicalTeamMember(surgicalCase.id, {
        role,
        professionalId: isExternal ? undefined : internalProfId,
        name: finalName,
        councilRegistration: finalCouncil || undefined,
        contactInfo: finalContact || undefined,
        isExternalContact: isExternal,
        estimatedFeeCents,
        notes: notes || undefined,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao adicionar participante.');
        return;
      }
      setName('');
      setCouncil('');
      setContactInfo('');
      setEstimatedFeeInput('');
      setNotes('');
      await onRefresh();
      showToast('success', 'Participante adicionado à equipe cirúrgica.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (memberId: string) => {
    const res = await surgeryService.removeSurgicalTeamMember(surgicalCase.id, memberId);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao remover participante.');
      return;
    }
    await onRefresh();
    showToast('success', 'Participante removido da equipe.');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] p-3 text-xs text-[#172B3A] flex items-start gap-2">
        <Users className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
        <p>
          <strong>Participantes externos</strong> (ex.: anestesiologista ou instrumentador hospitalar) são cadastrados exclusivamente para controle administrativo e registro do ato cirúrgico. Eles <strong>não possuem credenciais nem acesso a prontuários</strong> neste aplicativo.
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Participante</th>
              <th className="px-4 py-2.5 font-semibold">Função</th>
              <th className="px-4 py-2.5 font-semibold">Vínculo</th>
              <th className="px-4 py-2.5 font-semibold">Honorário estimado</th>
              <th className="px-4 py-2.5 font-semibold text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {surgicalCase.team.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-2.5">
                  <p className="font-medium text-[#172B3A]">{m.name}</p>
                  {m.councilRegistration && (
                    <p className="text-[11px] text-[#64748B]">{m.councilRegistration}</p>
                  )}
                  {m.notes && <p className="text-[11px] text-[#64748B]">{m.notes}</p>}
                </td>
                <td className="px-4 py-2.5 text-[#172B3A]">
                  {SURGICAL_TEAM_ROLE_LABELS[m.role]}
                </td>
                <td className="px-4 py-2.5">
                  {m.isExternalContact ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px]">
                      Contato externo (sem acesso clínico)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 text-[#142D40] text-[11px]">
                      <UserCheck className="w-3 h-3" /> Interno
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-[#172B3A]">
                  {m.estimatedFeeCents ? formatCentsBRL(m.estimatedFeeCents) : '—'}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleRemove(m.id)}
                    className="text-rose-700 hover:text-rose-900 p-1"
                    title="Remover participante"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form
        onSubmit={handleAddMember}
        className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
      >
        <h4 className="text-sm font-semibold text-[#142D40]">Adicionar participante à equipe</h4>
        <div className="flex items-center gap-4 text-xs">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              checked={!isExternal}
              onChange={() => setIsExternal(false)}
            />
            Profissional interno cadastrado
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              checked={isExternal}
              onChange={() => setIsExternal(true)}
            />
            Participante externo (apenas registro administrativo)
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Função *</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as SurgicalTeamRole)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B3A]"
            >
              {TEAM_ROLES.map((r) => (
                <option key={r} value={r}>
                  {SURGICAL_TEAM_ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          {!isExternal ? (
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Profissional interno *
              </label>
              <select
                value={internalProfId}
                onChange={(e) => setInternalProfId(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-[#172B3A]"
              >
                {snapshot.professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.specialty})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">
                  Nome do participante externo *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Dr. Anestesista Parceiro Demo"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1">
                  Conselho / Registro (opcional)
                </label>
                <input
                  type="text"
                  value={council}
                  onChange={(e) => setCouncil(e.target.value)}
                  placeholder="Ex.: CRM/CRO fictício"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
                />
              </div>
            </>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {isExternal && (
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Contato (opcional)
              </label>
              <input
                type="text"
                value={contactInfo}
                onChange={(e) => setContactInfo(e.target.value)}
                placeholder="E-mail ou telefone fictício"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Honorário estimado (R$, opcional)
            </label>
            <input
              type="text"
              value={estimatedFeeInput}
              onChange={(e) => setEstimatedFeeInput(e.target.value)}
              placeholder="Ex.: 450,00"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
            />
          </div>
          <div className={isExternal ? '' : 'sm:col-span-2'}>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Observações</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#172B3A]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={saving}>
            <Plus className="w-3.5 h-3.5" />
            {saving ? 'Adicionando...' : 'Adicionar à equipe'}
          </Button>
        </div>
      </form>
    </div>
  );
}
