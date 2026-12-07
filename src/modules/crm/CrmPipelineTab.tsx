import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  FileSpreadsheet,
  GripVertical,
  History,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import {
  CRM_NON_CONVERSION_REASON_LABELS,
  CRM_OPPORTUNITY_STATUS_LABELS,
} from '@/src/domain/crm/crmLabelsAndDefaults';
import {
  formatCentsBRL,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { getTodayIsoDate } from '@/src/lib/date';
import { AppointmentFormModal } from '@/src/modules/appointments/AppointmentFormModal';
import { BudgetFormModal } from '@/src/modules/finance/BudgetFormModal';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { crmService, type CrmActor } from '@/src/services/crmService';
import type { CrmNonConversionReason, CrmOpportunity } from '@/src/types/crm';

interface CrmPipelineTabProps {
  snapshot: ClinicDataSnapshot;
  actor: CrmActor;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: { type: 'success' | 'error'; text: string }) => void;
}

export function CrmPipelineTab({
  snapshot,
  actor,
  onRefresh,
  onFeedback,
}: CrmPipelineTabProps) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const stages = useMemo(
    () =>
      [...(snapshot.crmPipelineStages ?? [])]
        .filter((s) => s.active)
        .sort((a, b) => a.order - b.order),
    [snapshot.crmPipelineStages]
  );
  const opportunities = snapshot.crmOpportunities ?? [];
  const leads = snapshot.crmLeads ?? [];
  const channels = snapshot.crmAcquisitionChannels ?? [];
  const campaigns = snapshot.crmCampaigns ?? [];
  const careProfiles = snapshot.careStructureProfiles ?? [];

  // Filters (Section 13)
  const [search, setSearch] = useState('');
  const [profFilter, setProfFilter] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [campaignFilter, setCampaignFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');

  // Drag and drop state
  const [draggingOppId, setDraggingOppId] = useState<string | null>(null);
  const [dragOverStageId, setDragOverStageId] = useState<string | null>(null);

  // Create Opportunity Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newLeadId, setNewLeadId] = useState('');
  const [newPatientId, setNewPatientId] = useState('');
  const [newService, setNewService] = useState('');
  const [newProfId, setNewProfId] = useState(snapshot.professionals[0]?.id ?? '');
  const [newStageId, setNewStageId] = useState(stages[0]?.id ?? '');
  const [newEstStr, setNewEstStr] = useState('');
  const [newNextAction, setNewNextAction] = useState('');
  const [newNextActionDate, setNewNextActionDate] = useState(todayIso);
  const [newRecurring, setNewRecurring] = useState(false);

  // Detail & Reopen / Loss modals
  const [selectedOppId, setSelectedOppId] = useState<string | null>(null);
  const [lossModal, setLossModal] = useState<{ opp: CrmOpportunity; targetStageId: string } | null>(
    null
  );
  const [lossReason, setLossReason] = useState<CrmNonConversionReason>('nao_informado');
  const [lossNotes, setLossNotes] = useState('');

  const [reopenModal, setReopenModal] = useState<CrmOpportunity | null>(null);
  const [reopenStageId, setReopenStageId] = useState('');
  const [reopenJustification, setReopenJustification] = useState('');

  const [scheduleOpp, setScheduleOpp] = useState<CrmOpportunity | null>(null);
  const [budgetOpp, setBudgetOpp] = useState<CrmOpportunity | null>(null);

  const leadMap = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const patientMap = useMemo(
    () => new Map(snapshot.patients.map((p) => [p.id, p])),
    [snapshot.patients]
  );
  const channelMap = useMemo(() => new Map(channels.map((c) => [c.id, c])), [channels]);
  const budgetMap = useMemo(
    () => new Map(snapshot.budgets.map((b) => [b.id, b])),
    [snapshot.budgets]
  );
  const apptMap = useMemo(
    () => new Map(snapshot.appointments.map((a) => [a.id, a])),
    [snapshot.appointments]
  );
  const openTasksByOpp = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of snapshot.crmTasks ?? []) {
      if (t.opportunityId && (t.status === 'pendente' || t.status === 'em_andamento')) {
        map.set(t.opportunityId, (map.get(t.opportunityId) ?? 0) + 1);
      }
    }
    return map;
  }, [snapshot.crmTasks]);

  const ownerNames = useMemo(
    () => Array.from(new Set(opportunities.map((o) => o.commercialOwnerName).filter(Boolean))),
    [opportunities]
  );
  const specialties = useMemo(
    () => Array.from(new Set(opportunities.map((o) => o.specialty).filter(Boolean) as string[])),
    [opportunities]
  );

  const filteredOpps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return opportunities.filter((o) => {
      if (profFilter && o.professionalId !== profFilter) return false;
      if (ownerFilter && o.commercialOwnerName !== ownerFilter) return false;
      if (specialtyFilter && o.specialty !== specialtyFilter) return false;
      if (channelFilter && o.acquisitionChannelId !== channelFilter) return false;
      if (campaignFilter && o.campaignId !== campaignFilter) return false;
      if (statusFilter && o.status !== statusFilter) return false;
      if (locationFilter && o.careStructureProfileId !== locationFilter) return false;
      if (periodStart && o.createdAt.slice(0, 10) < periodStart) return false;
      if (periodEnd && o.createdAt.slice(0, 10) > periodEnd) return false;
      if (!q) return true;
      const lead = o.leadId ? leadMap.get(o.leadId) : undefined;
      const pat = o.patientId ? patientMap.get(o.patientId) : undefined;
      return (
        o.code.toLowerCase().includes(q) ||
        o.serviceInterest.toLowerCase().includes(q) ||
        (lead?.name.toLowerCase().includes(q) ?? false) ||
        (lead?.phone.toLowerCase().includes(q) ?? false) ||
        (pat?.fullName.toLowerCase().includes(q) ?? false)
      );
    });
  }, [
    opportunities,
    search,
    profFilter,
    ownerFilter,
    specialtyFilter,
    channelFilter,
    campaignFilter,
    statusFilter,
    locationFilter,
    periodStart,
    periodEnd,
    leadMap,
    patientMap,
  ]);

  const selectedOpp = useMemo(
    () => (selectedOppId ? opportunities.find((o) => o.id === selectedOppId) ?? null : null),
    [selectedOppId, opportunities]
  );

  async function executeStageMove(
    opp: CrmOpportunity,
    targetStageId: string,
    method: 'drag_and_drop' | 'selector'
  ) {
    if (opp.stageId === targetStageId) return;
    const targetStage = stages.find((s) => s.id === targetStageId);
    if (!targetStage) return;

    if (targetStage.semanticCategory === 'nao_convertido') {
      setLossModal({ opp, targetStageId });
      setLossReason('nao_informado');
      setLossNotes('');
      return;
    }

    const res = await crmService.moveOpportunityStage(
      {
        opportunityId: opp.id,
        targetStageId,
        method,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao movimentar oportunidade.' });
      return;
    }
    await onRefresh();
    onFeedback({
      type: 'success',
      text: res.warning
        ? `Oportunidade ${opp.code} movida para "${targetStage.name}". ${res.warning}`
        : `Oportunidade ${opp.code} movida para "${targetStage.name}".`,
    });
  }

  async function handleConfirmLoss() {
    if (!lossModal) return;
    const res = await crmService.moveOpportunityStage(
      {
        opportunityId: lossModal.opp.id,
        targetStageId: lossModal.targetStageId,
        method: 'workflow',
        nonConversionReason: lossReason,
        nonConversionNotes: lossNotes,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar não conversão.' });
      return;
    }
    setLossModal(null);
    await onRefresh();
    onFeedback({
      type: 'success',
      text: `Oportunidade ${lossModal.opp.code} marcada como não convertida com motivo administrativo preservado.`,
    });
  }

  async function handleConfirmReopen() {
    if (!reopenModal || !reopenStageId) return;
    const res = await crmService.reopenOpportunity(
      {
        opportunityId: reopenModal.id,
        targetStageId: reopenStageId,
        justification: reopenJustification,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao reabrir oportunidade.' });
      return;
    }
    setReopenModal(null);
    setReopenJustification('');
    await onRefresh();
    onFeedback({
      type: 'success',
      text: `Oportunidade ${reopenModal.code} reaberta preservando histórico anterior.`,
    });
  }

  async function handleCreateOpportunity() {
    let estCents: number | undefined;
    if (newEstStr.trim()) {
      const parsed = parseOptionalCurrencyInputToCents(newEstStr);
      if (parsed === null) {
        onFeedback({ type: 'error', text: 'Valor estimado inválido. Use formato pt-BR (ex.: 1.250,00).' });
        return;
      }
      estCents = parsed;
    }
    const prof = snapshot.professionals.find((p) => p.id === newProfId);
    const res = await crmService.saveOpportunity(
      {
        leadId: newLeadId || undefined,
        patientId: newPatientId || undefined,
        serviceInterest: newService,
        professionalId: newProfId || undefined,
        specialty: prof?.specialty,
        commercialOwnerName: actor.name,
        commercialOwnerProfessionalId: actor.professionalId,
        stageId: newStageId || stages[0]?.id || '',
        estimatedValueCents: estCents,
        nextAction: newNextAction,
        nextActionDate: newNextActionDate,
        isRecurringPatientConversion: newRecurring,
      },
      actor
    );
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao criar oportunidade.' });
      return;
    }
    setCreateOpen(false);
    setNewService('');
    setNewEstStr('');
    await onRefresh();
    onFeedback({ type: 'success', text: `Oportunidade ${res.data?.code} criada no pipeline.` });
  }

  return (
    <div className="space-y-4">
      {/* Filtros */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar nome, contato ou serviço..."
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <Button
            size="sm"
            variant="primary"
            icon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setNewStageId(stages[0]?.id ?? '');
              setCreateOpen(true);
            }}
          >
            Nova oportunidade
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          <select
            value={profFilter}
            onChange={(e) => setProfFilter(e.target.value)}
            className="px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Profissional</option>
            {snapshot.professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Responsável</option>
            {ownerNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <select
            value={specialtyFilter}
            onChange={(e) => setSpecialtyFilter(e.target.value)}
            className="px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Especialidade</option>
            {specialties.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Canal origem</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={campaignFilter}
            onChange={(e) => setCampaignFilter(e.target.value)}
            className="px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Campanha</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Situação</option>
            {Object.entries(CRM_OPPORTUNITY_STATUS_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Local atendimento</option>
            {careProfiles.map((cp) => (
              <option key={cp.id} value={cp.id}>
                {cp.name}
              </option>
            ))}
          </select>
          <div className="flex gap-1">
            <input
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              title="Período início"
              className="w-1/2 px-1.5 py-1 text-[10px] border border-slate-300 rounded-lg"
            />
            <input
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              title="Período fim"
              className="w-1/2 px-1.5 py-1 text-[10px] border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      </div>

      {/* Aviso de governança do Kanban */}
      <div className="text-[11px] text-[#64748B] bg-white border border-slate-200 rounded-lg px-3.5 py-2 flex items-center gap-2">
        <AlertCircle className="w-3.5 h-3.5 text-[#24677D] shrink-0" />
        <span>
          Arraste os cartões ou utilize o seletor acessível de etapa. Movimentar um cartão registra histórico comercial, mas nunca marca consultas como realizadas na Agenda nem gera lançamentos financeiros automaticamente.
        </span>
      </div>

      {/* Board Kanban Horizontal */}
      <div className="flex gap-3 overflow-x-auto pb-3 items-start">
        {stages.map((stage) => {
          const colOpps = filteredOpps.filter((o) => o.stageId === stage.id);
          const colEst = colOpps.reduce((s, o) => s + (o.estimatedValueCents ?? 0), 0);
          const isOver = dragOverStageId === stage.id;

          return (
            <div
              key={stage.id}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverStageId(stage.id);
              }}
              onDragLeave={() => {
                if (dragOverStageId === stage.id) setDragOverStageId(null);
              }}
              onDrop={async (e) => {
                e.preventDefault();
                setDragOverStageId(null);
                const oppId = e.dataTransfer.getData('text/plain') || draggingOppId;
                setDraggingOppId(null);
                if (!oppId) return;
                const opp = opportunities.find((o) => o.id === oppId);
                if (opp) await executeStageMove(opp, stage.id, 'drag_and_drop');
              }}
              className={`w-[272px] shrink-0 rounded-xl border transition-colors ${
                isOver
                  ? 'border-[#24677D] bg-[#24677D]/5'
                  : 'border-slate-200 bg-[#F4F7FA]/80'
              }`}
            >
              {/* Cabeçalho da coluna */}
              <div className="p-3 border-b border-slate-200 bg-white rounded-t-xl">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: stage.colorHex }}
                    />
                    <h3 className="text-xs font-semibold text-[#142D40] truncate">{stage.name}</h3>
                  </div>
                  <span className="text-[11px] font-mono font-semibold text-[#64748B] bg-slate-100 px-1.5 py-0.5 rounded">
                    {colOpps.length}
                  </span>
                </div>
                <div className="text-[10px] text-[#64748B] font-mono mt-1">
                  Est. comercial: {formatCentsBRL(colEst)}
                </div>
              </div>

              {/* Cartões */}
              <div className="p-2.5 space-y-2.5 min-h-[140px]">
                {colOpps.length === 0 ? (
                  <div className="text-[11px] text-[#64748B] text-center py-6">
                    Sem oportunidades
                  </div>
                ) : (
                  colOpps.map((opp) => {
                    const lead = opp.leadId ? leadMap.get(opp.leadId) : undefined;
                    const pat = opp.patientId ? patientMap.get(opp.patientId) : undefined;
                    const ch = opp.acquisitionChannelId
                      ? channelMap.get(opp.acquisitionChannelId)
                      : undefined;
                    const budget = opp.linkedBudgetId ? budgetMap.get(opp.linkedBudgetId) : undefined;
                    const pendingTasks = openTasksByOpp.get(opp.id) ?? 0;
                    const needsFollowUp =
                      opp.status === 'aberta' && (!opp.nextAction || pendingTasks > 0);

                    return (
                      <div
                        key={opp.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggingOppId(opp.id);
                          e.dataTransfer.setData('text/plain', opp.id);
                        }}
                        onDragEnd={() => {
                          setDraggingOppId(null);
                          setDragOverStageId(null);
                        }}
                        className={`bg-white border border-slate-200 rounded-lg p-3 shadow-xs hover:border-[#24677D]/60 transition-all cursor-grab active:cursor-grabbing ${
                          draggingOppId === opp.id ? 'opacity-60 ring-2 ring-[#24677D]' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedOppId(opp.id)}
                            className="text-left min-w-0 flex-1 cursor-pointer"
                          >
                            <div className="text-xs font-semibold text-[#172B3A] truncate hover:text-[#24677D]">
                              {lead?.name ?? pat?.fullName ?? 'Contato'}
                            </div>
                            <div className="text-[11px] text-[#24677D] font-medium truncate mt-0.5">
                              {opp.serviceInterest}
                            </div>
                          </button>
                          <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        </div>

                        <div className="mt-2 space-y-1 text-[11px] text-[#64748B]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate">Origem: {ch?.name ?? 'Não atribuída'}</span>
                            <span className="font-mono text-[10px] shrink-0">{opp.code}</span>
                          </div>
                          <div className="truncate">Resp.: {opp.commercialOwnerName}</div>
                          {opp.lastContactAt && (
                            <div>Últ. contato: {opp.lastContactAt.slice(0, 10)}</div>
                          )}
                          {opp.nextAction && (
                            <div className="text-[#172B3A] truncate">
                              Próx.: {opp.nextAction}
                            </div>
                          )}
                          {(budget || opp.estimatedValueCents !== undefined) && (
                            <div className="font-mono text-[#142D40] font-semibold pt-0.5">
                              {budget
                                ? `Orç. ${budget.code}: ${formatCentsBRL(budget.netTotalCents)}`
                                : `Est.: ${formatCentsBRL(opp.estimatedValueCents ?? 0)}`}
                            </div>
                          )}
                        </div>

                        {needsFollowUp && (
                          <div className="mt-2 text-[10px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                            {pendingTasks > 0
                              ? `${pendingTasks} tarefa(s) pendente(s)`
                              : 'Sem próxima ação definida'}
                          </div>
                        )}

                        {/* Alternativa acessível de movimentação (sem depender de mouse/drag) */}
                        <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center gap-1.5">
                          <select
                            aria-label={`Mover etapa da oportunidade ${opp.code}`}
                            value={opp.stageId}
                            onChange={(e) => executeStageMove(opp, e.target.value, 'selector')}
                            className="flex-1 text-[10px] px-1.5 py-1 border border-slate-200 rounded bg-[#F4F7FA] text-[#172B3A]"
                          >
                            {stages.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => setSelectedOppId(opp.id)}
                            className="text-[10px] font-medium text-[#24677D] hover:underline px-1 cursor-pointer"
                          >
                            Detalhes
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Nova Oportunidade */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nova Oportunidade Comercial">
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Lead (opcional)</label>
              <select
                value={newLeadId}
                onChange={(e) => setNewLeadId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Selecionar lead...</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.internalCode} · {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Paciente cadastrado (opcional)
              </label>
              <select
                value={newPatientId}
                onChange={(e) => {
                  setNewPatientId(e.target.value);
                  if (e.target.value && !newLeadId) setNewRecurring(true);
                }}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Selecionar paciente...</option>
                {snapshot.patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} · {p.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Serviço / Procedimento de interesse *
            </label>
            <input
              type="text"
              value={newService}
              onChange={(e) => setNewService(e.target.value)}
              placeholder="Ex.: Avaliação para Implante Dentário"
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Profissional</label>
              <select
                value={newProfId}
                onChange={(e) => setNewProfId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {snapshot.professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Etapa inicial</label>
              <select
                value={newStageId}
                onChange={(e) => setNewStageId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Valor estimado (R$)
              </label>
              <input
                type="text"
                value={newEstStr}
                onChange={(e) => setNewEstStr(e.target.value)}
                placeholder="0,00"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Próxima ação</label>
              <input
                type="text"
                value={newNextAction}
                onChange={(e) => setNewNextAction(e.target.value)}
                placeholder="Ex.: Retornar com horários disponíveis"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Data próxima ação</label>
              <input
                type="date"
                value={newNextActionDate}
                onChange={(e) => setNewNextActionDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
            <input
              type="checkbox"
              checked={newRecurring}
              onChange={(e) => setNewRecurring(e.target.checked)}
            />
            Oportunidade de paciente recorrente (não contabilizar como novo paciente adquirido no CAC)
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" variant="primary" onClick={handleCreateOpportunity}>
              Criar oportunidade
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Detalhes da Oportunidade */}
      <Modal
        open={Boolean(selectedOpp)}
        onClose={() => setSelectedOppId(null)}
        title={`Oportunidade ${selectedOpp?.code ?? ''}`}
        size="lg"
      >
        {selectedOpp && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#F4F7FA] border border-slate-200 rounded-lg p-3">
              <div>
                <span className="text-[#64748B]">Serviço de interesse:</span>
                <div className="font-semibold text-[#142D40]">{selectedOpp.serviceInterest}</div>
              </div>
              <div>
                <span className="text-[#64748B]">Situação comercial:</span>
                <div className="font-semibold text-[#142D40]">
                  {CRM_OPPORTUNITY_STATUS_LABELS[selectedOpp.status]}
                  {selectedOpp.isRecurringPatientConversion ? ' (Paciente recorrente)' : ''}
                </div>
              </div>
              <div>
                <span className="text-[#64748B]">Valor estimado (comercial):</span>
                <div className="font-mono font-semibold text-[#172B3A]">
                  {selectedOpp.estimatedValueCents !== undefined
                    ? formatCentsBRL(selectedOpp.estimatedValueCents)
                    : 'Não informado'}
                </div>
              </div>
              <div>
                <span className="text-[#64748B]">Avaliação na Agenda:</span>
                <div className="font-medium text-[#172B3A]">
                  {selectedOpp.linkedAppointmentId
                    ? (() => {
                        const a = apptMap.get(selectedOpp.linkedAppointmentId);
                        return a ? `${a.date} ${a.startTime} (${a.status})` : 'Vinculada';
                      })()
                    : 'Nenhuma vinculada'}
                </div>
              </div>
            </div>

            {selectedOpp.nonConversionReason && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-900">
                <div className="font-semibold">
                  Motivo de não conversão:{' '}
                  {CRM_NON_CONVERSION_REASON_LABELS[selectedOpp.nonConversionReason]}
                </div>
                {selectedOpp.nonConversionNotes && (
                  <p className="mt-1">{selectedOpp.nonConversionNotes}</p>
                )}
              </div>
            )}

            {/* Atalhos de integração */}
            <div className="flex flex-wrap gap-2">
              {selectedOpp.patientId && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<CalendarPlus className="w-3.5 h-3.5" />}
                    onClick={() => setScheduleOpp(selectedOpp)}
                  >
                    Agendar avaliação
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                    onClick={() => setBudgetOpp(selectedOpp)}
                  >
                    Criar orçamento vinculado
                  </Button>
                </>
              )}
              {selectedOpp.status !== 'aberta' && (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={() => {
                    setReopenModal(selectedOpp);
                    setReopenStageId(stages[0]?.id ?? '');
                  }}
                >
                  Reabrir oportunidade
                </Button>
              )}
            </div>

            {/* Histórico de movimentações */}
            <div className="border-t border-slate-200 pt-3">
              <div className="font-semibold text-[#142D40] mb-2 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" /> Histórico de etapas
              </div>
              {selectedOpp.stageHistory.length === 0 ? (
                <p className="text-[#64748B]">Sem movimentações registradas.</p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {selectedOpp.stageHistory.map((h) => (
                    <div key={h.id} className="bg-[#F4F7FA] rounded p-2 border border-slate-200">
                      <div className="font-medium text-[#172B3A]">
                        {h.fromStageNameSnapshot ? `${h.fromStageNameSnapshot} → ` : ''}
                        {h.toStageNameSnapshot}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {h.movedAt.slice(0, 16).replace('T', ' ')} · {h.movedByName} ({h.method})
                        {h.note ? ` · ${h.note}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Motivo de Não Conversão */}
      <Modal
        open={Boolean(lossModal)}
        onClose={() => setLossModal(null)}
        title="Registrar Motivo Administrativo de Não Conversão"
      >
        <div className="space-y-3">
          <p className="text-xs text-[#64748B]">
            Selecione apenas o motivo administrativamente declarado (não presuma razões não declaradas).
          </p>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Motivo</label>
            <select
              value={lossReason}
              onChange={(e) => setLossReason(e.target.value as CrmNonConversionReason)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {Object.entries(CRM_NON_CONVERSION_REASON_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Observação administrativa
            </label>
            <textarea
              rows={2}
              value={lossNotes}
              onChange={(e) => setLossNotes(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setLossModal(null)}>
              Cancelar
            </Button>
            <Button size="sm" variant="danger" onClick={handleConfirmLoss}>
              Confirmar não conversão
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Reabertura Explícita */}
      <Modal
        open={Boolean(reopenModal)}
        onClose={() => setReopenModal(null)}
        title={`Reabrir Oportunidade ${reopenModal?.code ?? ''}`}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Etapa de retorno
            </label>
            <select
              value={reopenStageId}
              onChange={(e) => setReopenStageId(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {stages
                .filter(
                  (s) =>
                    s.semanticCategory !== 'nao_convertido' && s.semanticCategory !== 'arquivado'
                )
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Justificativa da reabertura *
            </label>
            <input
              type="text"
              value={reopenJustification}
              onChange={(e) => setReopenJustification(e.target.value)}
              placeholder="Ex.: Lead retomou contato solicitando novo horário"
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setReopenModal(null)}>
              Cancelar
            </Button>
            <Button size="sm" variant="primary" onClick={handleConfirmReopen}>
              Reabrir preservando histórico
            </Button>
          </div>
        </div>
      </Modal>

      {/* Reutilização de AppointmentFormModal e BudgetFormModal */}
      <AppointmentFormModal
        open={Boolean(scheduleOpp)}
        onClose={() => setScheduleOpp(null)}
        defaultPatientId={scheduleOpp?.patientId}
        defaultProfessionalId={scheduleOpp?.professionalId}
        defaultType="avaliacao"
        onSaved={async (appt) => {
          if (scheduleOpp) {
            await crmService.linkAppointmentToOpportunity(
              { opportunityId: scheduleOpp.id, appointmentId: appt.id },
              actor
            );
            setScheduleOpp(null);
            await onRefresh();
            onFeedback({
              type: 'success',
              text: `Avaliação agendada (${appt.date} ${appt.startTime}) e associada à oportunidade ${scheduleOpp.code}.`,
            });
          }
        }}
      />

      <BudgetFormModal
        open={Boolean(budgetOpp)}
        onClose={() => setBudgetOpp(null)}
        prefill={
          budgetOpp
            ? {
                patientId: budgetOpp.patientId,
                professionalId: budgetOpp.professionalId,
                title: budgetOpp.serviceInterest,
              }
            : undefined
        }
        onSaved={async (budget) => {
          if (budgetOpp) {
            await crmService.linkBudgetToOpportunity(
              { opportunityId: budgetOpp.id, budgetId: budget.id },
              actor
            );
            setBudgetOpp(null);
            await onRefresh();
            onFeedback({
              type: 'success',
              text: `Orçamento ${budget.code} vinculado à oportunidade ${budgetOpp.code}.`,
            });
          }
        }}
      />
    </div>
  );
}
