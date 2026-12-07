import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  Calendar,
  CheckCircle2,
  PhoneCall,
  Plus,
  Save,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import {
  buildPainEvolutionSeries,
  POSTOP_COMPLICATION_PRIORITY_LABELS,
  POSTOP_COMPLICATION_STATUS_LABELS,
  POSTOP_CONTACT_CHANNEL_LABELS,
  POSTOP_FINDING_STATE_LABELS,
  POSTOP_INFO_SOURCE_LABELS,
  POSTOP_RETURN_STATUS_LABELS,
  validatePainScaleInput,
} from '@/src/domain/surgery/postOpRules';
import { formatIsoDateBR, getTodayIsoDate } from '@/src/lib/date';
import { AppointmentFormModal } from '@/src/modules/appointments/AppointmentFormModal';
import { surgeryService } from '@/src/services/surgeryService';
import type {
  Appointment,
  PostOpComplication,
  PostOpComplicationPriority,
  PostOpComplicationStatus,
  PostOpContactChannel,
  PostOpContactLog,
  PostOpEvolutionEntry,
  PostOpFindingState,
  PostOpFollowUpPlan,
  PostOpInfoSource,
  PostOpReturnStatus,
  PostOpScheduledReturn,
  SurgicalCase,
} from '@/src/types/models';

const FINDING_STATES: PostOpFindingState[] = [
  'nao_avaliado',
  'negado',
  'presente',
  'desconhecido',
];

export function CasePostOpTab({
  surgicalCase,
  followUpPlan,
  evolutions,
  complications,
  contacts,
  onRefresh,
}: {
  surgicalCase: SurgicalCase;
  followUpPlan?: PostOpFollowUpPlan;
  evolutions: PostOpEvolutionEntry[];
  complications: PostOpComplication[];
  contacts: PostOpContactLog[];
  onRefresh: () => Promise<void>;
}) {
  const { activeProfessional } = useSession();
  const { showToast } = useToast();

  // Plano de acompanhamento
  const [planOrientations, setPlanOrientations] = useState(
    followUpPlan?.orientationsRecorded ?? ''
  );
  const [planNotes, setPlanNotes] = useState(followUpPlan?.notes ?? '');
  const [applyOffsets, setApplyOffsets] = useState(true);

  // Novo retorno
  const [retDate, setRetDate] = useState(getTodayIsoDate());
  const [retType, setRetType] = useState('Retorno 7 dias — avaliação cicatricial');
  const [schedulingReturn, setSchedulingReturn] = useState<PostOpScheduledReturn | null>(null);

  // Nova evolução
  const [evRecordedAt, setEvRecordedAt] = useState(`${getTodayIsoDate()}T10:00`);
  const [evSource, setEvSource] = useState<PostOpInfoSource>('observacao_profissional');
  const [evPainStr, setEvPainStr] = useState(''); // vazio = null (NUNCA 0)
  const [evEdema, setEvEdema] = useState<PostOpFindingState>('nao_avaliado');
  const [evBleeding, setEvBleeding] = useState<PostOpFindingState>('nao_avaliado');
  const [evSensory, setEvSensory] = useState<PostOpFindingState>('nao_avaliado');
  const [evComplaints, setEvComplaints] = useState('');
  const [evWound, setEvWound] = useState('');
  const [evConduct, setEvConduct] = useState('');
  const [evOrientations, setEvOrientations] = useState('');

  // Nova intercorrência
  const [compDate, setCompDate] = useState(getTodayIsoDate());
  const [compOrigin, setCompOrigin] = useState<'relato_paciente' | 'achado_profissional'>(
    'achado_profissional'
  );
  const [compCategory, setCompCategory] = useState('');
  const [compPriority, setCompPriority] = useState<PostOpComplicationPriority>('baixa');
  const [compDesc, setCompDesc] = useState('');
  const [compConduct, setCompConduct] = useState('');

  // Novo contato manual
  const [contactDate, setContactDate] = useState(getTodayIsoDate());
  const [contactChannel, setContactChannel] = useState<PostOpContactChannel>('telefone');
  const [contactSummary, setContactSummary] = useState('');

  // Encerramento explícito
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);
  const [closureNotes, setClosureNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const painSeries = buildPainEvolutionSeries(evolutions);

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfessional) return;
    setSaving(true);
    try {
      const res = await surgeryService.saveFollowUpPlan({
        surgicalCaseId: surgicalCase.id,
        responsibleProfessionalId: activeProfessional.id,
        procedureDate: surgicalCase.plannedDate || getTodayIsoDate(),
        orientationsRecorded: planOrientations,
        notes: planNotes,
        applyTemplateOffsets: !followUpPlan && applyOffsets,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao salvar plano de acompanhamento.');
        return;
      }
      await onRefresh();
      showToast('success', 'Plano de acompanhamento pós-operatório salvo.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followUpPlan || !activeProfessional) return;
    setSaving(true);
    try {
      const res = await surgeryService.saveScheduledReturn(followUpPlan.id, {
        plannedDate: retDate,
        followUpType: retType,
        professionalId: activeProfessional.id,
        status: 'programado',
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao incluir retorno.');
        return;
      }
      setRetType('Retorno pós-operatório');
      await onRefresh();
      showToast('success', 'Retorno pós-operatório adicionado.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateReturnStatus = async (
    ret: PostOpScheduledReturn,
    nextStatus: PostOpReturnStatus
  ) => {
    if (!followUpPlan) return;
    const res = await surgeryService.saveScheduledReturn(followUpPlan.id, {
      ...ret,
      status: nextStatus,
      actualDate: nextStatus === 'realizado' ? ret.actualDate || getTodayIsoDate() : ret.actualDate,
    });
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao atualizar status do retorno.');
      return;
    }
    await onRefresh();
    showToast('success', 'Status do retorno atualizado.');
  };

  const handleReturnAppointmentCreated = async (appt: Appointment) => {
    if (!followUpPlan || !schedulingReturn) return;
    await surgeryService.saveScheduledReturn(followUpPlan.id, {
      ...schedulingReturn,
      plannedDate: appt.date,
      linkedAppointmentId: appt.id,
    });
    setSchedulingReturn(null);
    await onRefresh();
    showToast('success', 'Retorno pós-operatório agendado e vinculado à agenda.');
  };

  const handleAddEvolution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followUpPlan || !activeProfessional) return;
    const painCheck = validatePainScaleInput(evPainStr);
    if (!painCheck.valid) {
      showToast('error', painCheck.error ?? 'Escala de dor inválida.');
      return;
    }

    setSaving(true);
    try {
      const res = await surgeryService.addPostOpEvolution({
        surgicalCaseId: surgicalCase.id,
        followUpPlanId: followUpPlan.id,
        recordedAt: evRecordedAt,
        professionalId: activeProfessional.id,
        sourceOfInfo: evSource,
        complaints: evComplaints,
        painScale0To10: painCheck.value, // null quando em branco
        edema: evEdema,
        bleeding: evBleeding,
        sensoryAlteration: evSensory,
        woundCondition: evWound,
        hygiene: '',
        diet: '',
        adherenceToOrientations: '',
        reportedMedications: '',
        clinicalFindings: '',
        professionalConduct: evConduct,
        orientations: evOrientations,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao registrar evolução pós-operatória.');
        return;
      }
      setEvPainStr('');
      setEvComplaints('');
      setEvWound('');
      setEvConduct('');
      setEvOrientations('');
      await onRefresh();
      showToast('success', 'Evolução pós-operatória registrada.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddComplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfessional) return;
    setSaving(true);
    try {
      const res = await surgeryService.savePostOpComplication({
        surgicalCaseId: surgicalCase.id,
        recordedDate: compDate,
        description: compDesc,
        findingOrigin: compOrigin,
        userCategory: compCategory,
        manualPriority: compPriority,
        conductRecorded: compConduct,
        responsibleProfessionalId: activeProfessional.id,
        status: 'registrada',
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao registrar intercorrência.');
        return;
      }
      setCompCategory('');
      setCompDesc('');
      setCompConduct('');
      await onRefresh();
      showToast('success', 'Intercorrência registrada manualmente.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateComplicationStatus = async (
    comp: PostOpComplication,
    nextStatus: PostOpComplicationStatus
  ) => {
    const res = await surgeryService.savePostOpComplication({
      ...comp,
      status: nextStatus,
    });
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao atualizar intercorrência.');
      return;
    }
    await onRefresh();
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfessional) return;
    setSaving(true);
    try {
      const res = await surgeryService.addPostOpContactLog({
        surgicalCaseId: surgicalCase.id,
        contactDate,
        channel: contactChannel,
        responsibleProfessionalId: activeProfessional.id,
        summary: contactSummary,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao registrar contato.');
        return;
      }
      setContactSummary('');
      await onRefresh();
      showToast('success', 'Contato pós-operatório registrado manualmente.');
    } finally {
      setSaving(false);
    }
  };

  const handleCloseFollowUp = async () => {
    if (!followUpPlan || !activeProfessional) return;
    setSaving(true);
    try {
      const res = await surgeryService.closeFollowUpPlan({
        planId: followUpPlan.id,
        professionalId: activeProfessional.id,
        closureNotes,
        alsoCloseSurgicalCase: true,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao encerrar acompanhamento.');
        return;
      }
      setCloseDialogOpen(false);
      await onRefresh();
      showToast('success', 'Acompanhamento pós-operatório e caso cirúrgico encerrados explicitamente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Plano individual de acompanhamento */}
      <form
        onSubmit={handleSavePlan}
        className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#142D40]">
              Plano individual de acompanhamento pós-operatório
            </h3>
            <p className="text-xs text-[#64748B]">
              {followUpPlan
                ? `Status: ${followUpPlan.status === 'ativo' ? 'Ativo' : 'Encerrado pelo profissional'}`
                : 'Inicie o plano de acompanhamento pós-operatório para gerenciar retornos e evoluções.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {followUpPlan && followUpPlan.status === 'ativo' && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setCloseDialogOpen(true)}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Encerrar acompanhamento
              </Button>
            )}
            <Button type="submit" size="sm" disabled={saving}>
              <Save className="w-3.5 h-3.5" />
              {followUpPlan ? 'Atualizar plano' : 'Iniciar plano pós-op'}
            </Button>
          </div>
        </div>

        <textarea
          rows={2}
          value={planOrientations}
          onChange={(e) => setPlanOrientations(e.target.value)}
          placeholder="Orientações pós-operatórias registradas individualmente pelo profissional..."
          className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-[#172B3A]"
        />

        {!followUpPlan && surgicalCase.protocolTemplateId && (
          <label className="inline-flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
            <input
              type="checkbox"
              checked={applyOffsets}
              onChange={(e) => setApplyOffsets(e.target.checked)}
            />
            Gerar datas sugeridas de retorno a partir do modelo estrutural (editáveis e sem marcação automática)
          </label>
        )}
      </form>

      {followUpPlan && (
        <>
          {/* Retornos pós-operatórios integrados à agenda */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#24677D]" />
              Retornos pós-operatórios ({followUpPlan.scheduledReturns.length})
            </h3>
            <p className="text-[11px] text-[#64748B]">
              Nenhum retorno é marcado automaticamente como realizado pela passagem da data.
            </p>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {followUpPlan.scheduledReturns.length === 0 ? (
                <p className="p-3 text-xs text-[#64748B]">Nenhum retorno programado.</p>
              ) : (
                followUpPlan.scheduledReturns.map((ret) => (
                  <div
                    key={ret.id}
                    className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-medium text-[#172B3A]">{ret.followUpType}</p>
                      <p className="text-[11px] text-[#64748B]">
                        Previsto: {formatIsoDateBR(ret.plannedDate)}
                        {ret.actualDate ? ` · Efetivo: ${formatIsoDateBR(ret.actualDate)}` : ''}
                        {ret.linkedAppointmentId ? ' · Vinculado à agenda' : ' · Sem agendamento na agenda'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!ret.linkedAppointmentId && ret.status === 'programado' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setSchedulingReturn(ret)}
                        >
                          Agendar retorno
                        </Button>
                      )}
                      <select
                        value={ret.status}
                        onChange={(e) =>
                          handleUpdateReturnStatus(ret, e.target.value as PostOpReturnStatus)
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {(Object.keys(POSTOP_RETURN_STATUS_LABELS) as PostOpReturnStatus[]).map(
                          (st) => (
                            <option key={st} value={st}>
                              {POSTOP_RETURN_STATUS_LABELS[st]}
                            </option>
                          )
                        )}
                      </select>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddReturn} className="flex flex-col sm:flex-row gap-2">
              <input
                type="date"
                required
                value={retDate}
                onChange={(e) => setRetDate(e.target.value)}
                className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                required
                value={retType}
                onChange={(e) => setRetType(e.target.value)}
                placeholder="Ex.: Retorno 14 dias — remoção de sutura"
                className="flex-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <Button type="submit" size="sm" disabled={saving}>
                <Plus className="w-3.5 h-3.5" />
                Incluir retorno
              </Button>
            </form>
          </div>

          {/* Gráfico cronológico de dor (NUNCA preenche ausentes como 0) */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#24677D]" />
                Evolução cronológica da escala de dor (0 a 10)
              </h3>
              {painSeries.omittedUninformedCount > 0 && (
                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-[#64748B]">
                  {painSeries.omittedUninformedCount} registro(s) sem dor informada omitido(s) do gráfico
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#64748B]">{painSeries.disclaimer}</p>

            {painSeries.points.length === 0 ? (
              <p className="text-xs text-[#64748B] py-3">
                Nenhum valor numérico de escala de dor registrado até o momento.
              </p>
            ) : (
              <div className="w-full overflow-x-auto pt-2">
                <svg
                  viewBox="0 0 560 150"
                  className="w-full max-w-2xl h-36"
                  role="img"
                  aria-label="Gráfico cronológico da escala de dor registrada"
                >
                  {[0, 2, 5, 8, 10].map((tick) => {
                    const y = 120 - tick * 10;
                    return (
                      <g key={tick}>
                        <line x1={38} y1={y} x2={540} y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
                        <text x={28} y={y + 3} fontSize={10} textAnchor="end" fill="#64748B">
                          {tick}
                        </text>
                      </g>
                    );
                  })}
                  {painSeries.points.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#24677D"
                      strokeWidth={2}
                      points={painSeries.points
                        .map((pt, idx) => {
                          const x =
                            55 +
                            (idx * 465) / Math.max(1, painSeries.points.length - 1);
                          const y = 120 - pt.painValue * 10;
                          return `${x},${y}`;
                        })
                        .join(' ')}
                    />
                  )}
                  {painSeries.points.map((pt, idx) => {
                    const x =
                      painSeries.points.length === 1
                        ? 280
                        : 55 + (idx * 465) / (painSeries.points.length - 1);
                    const y = 120 - pt.painValue * 10;
                    return (
                      <g key={pt.evolutionId}>
                        <circle cx={x} cy={y} r={4.5} fill="#142D40" />
                        <text x={x} y={y - 8} fontSize={10} textAnchor="middle" fill="#142D40" fontWeight="600">
                          {pt.painValue}
                        </text>
                        <text x={x} y={138} fontSize={9} textAnchor="middle" fill="#64748B">
                          {pt.dateLabel}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </div>

          {/* Evoluções pós-operatórias */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#142D40]">
              Evoluções pós-operatórias ({evolutions.length})
            </h3>
            {evolutions.length > 0 && (
              <div className="space-y-2">
                {evolutions
                  .slice()
                  .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
                  .map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-slate-200 p-3 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#142D40]">
                          {formatIsoDateBR(ev.recordedAt.slice(0, 10))} {ev.recordedAt.slice(11, 16)} ·{' '}
                          {ev.professionalNameSnapshot}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {POSTOP_INFO_SOURCE_LABELS[ev.sourceOfInfo]}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B]">
                        Dor (0–10):{' '}
                        <strong className="text-[#172B3A]">
                          {ev.painScale0To10 === null || ev.painScale0To10 === undefined
                            ? 'Não informada'
                            : ev.painScale0To10}
                        </strong>{' '}
                        · Edema: {POSTOP_FINDING_STATE_LABELS[ev.edema]} · Sangramento:{' '}
                        {POSTOP_FINDING_STATE_LABELS[ev.bleeding]} · Alteração sensitiva:{' '}
                        {POSTOP_FINDING_STATE_LABELS[ev.sensoryAlteration]}
                      </p>
                      {ev.complaints && <p className="text-[#172B3A]">Queixas: {ev.complaints}</p>}
                      {ev.woundCondition && (
                        <p className="text-[#172B3A]">Ferida cirúrgica: {ev.woundCondition}</p>
                      )}
                      {ev.professionalConduct && (
                        <p className="text-[#172B3A]">Conduta: {ev.professionalConduct}</p>
                      )}
                    </div>
                  ))}
              </div>
            )}

            <form
              onSubmit={handleAddEvolution}
              className="pt-3 border-t border-slate-100 space-y-2.5"
            >
              <p className="text-xs font-semibold text-[#142D40]">Nova evolução pós-operatória</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#64748B] mb-1">Data e hora *</label>
                  <input
                    type="datetime-local"
                    required
                    value={evRecordedAt}
                    onChange={(e) => setEvRecordedAt(e.target.value)}
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#64748B] mb-1">Origem da informação *</label>
                  <select
                    value={evSource}
                    onChange={(e) => setEvSource(e.target.value as PostOpInfoSource)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {(Object.keys(POSTOP_INFO_SOURCE_LABELS) as PostOpInfoSource[]).map((s) => (
                      <option key={s} value={s}>
                        {POSTOP_INFO_SOURCE_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#64748B] mb-1">
                    Escala de dor 0–10 (vazio = não informada)
                  </label>
                  <input
                    type="text"
                    value={evPainStr}
                    onChange={(e) => setEvPainStr(e.target.value)}
                    placeholder="Deixe vazio se não avaliada"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#64748B] mb-1">Edema</label>
                  <select
                    value={evEdema}
                    onChange={(e) => setEvEdema(e.target.value as PostOpFindingState)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {FINDING_STATES.map((st) => (
                      <option key={st} value={st}>
                        {POSTOP_FINDING_STATE_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#64748B] mb-1">Sangramento</label>
                  <select
                    value={evBleeding}
                    onChange={(e) => setEvBleeding(e.target.value as PostOpFindingState)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {FINDING_STATES.map((st) => (
                      <option key={st} value={st}>
                        {POSTOP_FINDING_STATE_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#64748B] mb-1">Alteração sensitiva</label>
                  <select
                    value={evSensory}
                    onChange={(e) => setEvSensory(e.target.value as PostOpFindingState)}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    {FINDING_STATES.map((st) => (
                      <option key={st} value={st}>
                        {POSTOP_FINDING_STATE_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={evComplaints}
                  onChange={(e) => setEvComplaints(e.target.value)}
                  placeholder="Queixas relatadas"
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={evWound}
                  onChange={(e) => setEvWound(e.target.value)}
                  placeholder="Aspecto da ferida cirúrgica / sutura"
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={evConduct}
                  onChange={(e) => setEvConduct(e.target.value)}
                  placeholder="Conduta profissional registrada"
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={evOrientations}
                  onChange={(e) => setEvOrientations(e.target.value)}
                  placeholder="Orientações registradas"
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>

              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={saving}>
                  <Plus className="w-3.5 h-3.5" />
                  Registrar evolução
                </Button>
              </div>
            </form>
          </div>
        </>
      )}

      {/* Intercorrências pós-operatórias + Registro manual de contatos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-700" />
              Intercorrências pós-operatórias ({complications.length})
            </h3>
            <p className="text-[11px] text-[#64748B]">
              Categoria e prioridade são sempre definidas manualmente pelo profissional (sem triagem clínica automática).
            </p>
          </div>

          {complications.map((c) => (
            <div key={c.id} className="rounded border border-slate-200 p-2.5 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#172B3A]">
                  {c.userCategory} · {formatIsoDateBR(c.recordedDate)}
                </span>
                <select
                  value={c.status}
                  onChange={(e) =>
                    handleUpdateComplicationStatus(c, e.target.value as PostOpComplicationStatus)
                  }
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px]"
                >
                  {(
                    Object.keys(POSTOP_COMPLICATION_STATUS_LABELS) as PostOpComplicationStatus[]
                  ).map((st) => (
                    <option key={st} value={st}>
                      {POSTOP_COMPLICATION_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[#172B3A]">{c.description}</p>
              <p className="text-[11px] text-[#64748B]">
                Prioridade: {POSTOP_COMPLICATION_PRIORITY_LABELS[c.manualPriority]}
                {c.conductRecorded ? ` · Conduta: ${c.conductRecorded}` : ''}
              </p>
            </div>
          ))}

          <form onSubmit={handleAddComplication} className="space-y-2 pt-2 border-t border-slate-100">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={compDate}
                onChange={(e) => setCompDate(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1.5 text-xs"
              />
              <select
                value={compPriority}
                onChange={(e) => setCompPriority(e.target.value as PostOpComplicationPriority)}
                className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="baixa">Prioridade baixa (manual)</option>
                <option value="media">Prioridade média (manual)</option>
                <option value="alta">Prioridade alta (manual)</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={compCategory}
                onChange={(e) => setCompCategory(e.target.value)}
                placeholder="Categoria (ex.: Edema persistente)"
                className="rounded border border-slate-300 px-2 py-1.5 text-xs"
              />
              <select
                value={compOrigin}
                onChange={(e) =>
                  setCompOrigin(e.target.value as 'relato_paciente' | 'achado_profissional')
                }
                className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="achado_profissional">Achado profissional</option>
                <option value="relato_paciente">Relato do paciente</option>
              </select>
            </div>
            <textarea
              rows={2}
              required
              value={compDesc}
              onChange={(e) => setCompDesc(e.target.value)}
              placeholder="Descrição da intercorrência..."
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              value={compConduct}
              onChange={(e) => setCompConduct(e.target.value)}
              placeholder="Conduta registrada pelo profissional"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <Button type="submit" size="sm" disabled={saving}>
              <Plus className="w-3.5 h-3.5" />
              Registrar intercorrência
            </Button>
          </form>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-[#24677D]" />
              Registro manual de contatos ({contacts.length})
            </h3>
            <p className="text-[11px] text-[#64748B]">
              Histórico manual de contatos realizados com paciente/responsável (sem integração com WhatsApp, SMS ou envio automático).
            </p>
          </div>

          <div className="space-y-2 max-h-56 overflow-y-auto">
            {contacts.map((ct) => (
              <div key={ct.id} className="rounded border border-slate-200 p-2.5 text-xs">
                <p className="font-medium text-[#172B3A]">
                  {formatIsoDateBR(ct.contactDate)} · {POSTOP_CONTACT_CHANNEL_LABELS[ct.channel]}
                </p>
                <p className="text-[#64748B] mt-0.5">{ct.summary}</p>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddContact} className="space-y-2 pt-2 border-t border-slate-100">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={contactDate}
                onChange={(e) => setContactDate(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1.5 text-xs"
              />
              <select
                value={contactChannel}
                onChange={(e) => setContactChannel(e.target.value as PostOpContactChannel)}
                className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                {(Object.keys(POSTOP_CONTACT_CHANNEL_LABELS) as PostOpContactChannel[]).map(
                  (ch) => (
                    <option key={ch} value={ch}>
                      {POSTOP_CONTACT_CHANNEL_LABELS[ch]}
                    </option>
                  )
                )}
              </select>
            </div>
            <textarea
              rows={2}
              required
              value={contactSummary}
              onChange={(e) => setContactSummary(e.target.value)}
              placeholder="Resumo do contato manual realizado..."
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <Button type="submit" size="sm" disabled={saving}>
              <Plus className="w-3.5 h-3.5" />
              Registrar contato manual
            </Button>
          </form>
        </div>
      </div>

      <AppointmentFormModal
        open={Boolean(schedulingReturn)}
        onClose={() => setSchedulingReturn(null)}
        defaultPatientId={surgicalCase.patientId}
        defaultProfessionalId={schedulingReturn?.professionalId ?? surgicalCase.responsibleProfessionalId}
        defaultDate={schedulingReturn?.plannedDate}
        defaultStartTime="09:00"
        defaultEndTime="09:30"
        defaultType="pos_operatorio"
        onSaved={handleReturnAppointmentCreated}
      />

      <ConfirmDialog
        open={closeDialogOpen}
        onClose={() => setCloseDialogOpen(false)}
        onConfirm={handleCloseFollowUp}
        title="Confirmar encerramento do acompanhamento pós-operatório"
        description="Esta ação confirma explicitamente o encerramento do acompanhamento pós-operatório e atualiza o caso cirúrgico para 'Encerrada'. Todos os registros clínicos permanecem preservados."
        confirmLabel="Confirmar encerramento"
        loading={saving}
      />
    </div>
  );
}
