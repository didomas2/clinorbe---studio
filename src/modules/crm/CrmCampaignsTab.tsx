import React, { useMemo, useState } from 'react';
import { DollarSign, Megaphone, Plus } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { computeCrmCommercialMetrics } from '@/src/domain/crm/crmAnalyticsAndAttributionRules';
import {
  CRM_CAMPAIGN_PLATFORM_LABELS,
  CRM_CAMPAIGN_STATUS_LABELS,
  CRM_INVESTMENT_CATEGORY_LABELS,
  CRM_INVESTMENT_KIND_LABELS,
  CRM_INVESTMENT_SOURCE_LABELS,
} from '@/src/domain/crm/crmLabelsAndDefaults';
import {
  formatCentsBRL,
  parseCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { getTodayIsoDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { crmService } from '@/src/services/crmService';
import type {
  CrmCampaign,
  CrmCampaignPlatform,
  CrmCampaignStatus,
  CrmInvestmentCategory,
  CrmInvestmentKind,
  CrmInvestmentSource,
} from '@/src/types/crm';

interface CrmCampaignsTabProps {
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: { type: 'success' | 'error'; text: string }) => void;
}

export function CrmCampaignsTab({
  snapshot,
  onRefresh,
  onFeedback,
}: CrmCampaignsTabProps) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const campaigns = snapshot.crmCampaigns ?? [];
  const investments = snapshot.crmCampaignInvestments ?? [];
  const channels = snapshot.crmAcquisitionChannels ?? [];

  // Campaign modal
  const [campModalOpen, setCampModalOpen] = useState(false);
  const [editingCamp, setEditingCamp] = useState<CrmCampaign | null>(null);
  const [name, setName] = useState('');
  const [channelId, setChannelId] = useState(channels[0]?.id ?? '');
  const [platform, setPlatform] = useState<CrmCampaignPlatform>('google_ads');
  const [externalId, setExternalId] = useState('');
  const [objective, setObjective] = useState('');
  const [promotedService, setPromotedService] = useState('');
  const [profId, setProfId] = useState(snapshot.professionals[0]?.id ?? '');
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState('');
  const [plannedStr, setPlannedStr] = useState('1000,00');
  const [status, setStatus] = useState<CrmCampaignStatus>('ativa');
  const [impressionsStr, setImpressionsStr] = useState('');
  const [reachStr, setReachStr] = useState('');
  const [clicksStr, setClicksStr] = useState('');
  const [manualContactsStr, setManualContactsStr] = useState('');

  // Investment modal
  const [invCamp, setInvCamp] = useState<CrmCampaign | null>(null);
  const [invCategory, setInvCategory] = useState<CrmInvestmentCategory>('midia');
  const [invKind, setInvKind] = useState<CrmInvestmentKind>('realizado');
  const [invSource, setInvSource] = useState<CrmInvestmentSource>('manual_gerencial');
  const [invPayableId, setInvPayableId] = useState('');
  const [invAmountStr, setInvAmountStr] = useState('');
  const [invDate, setInvDate] = useState(todayIso);
  const [invDesc, setInvDesc] = useState('');

  const channelMap = useMemo(() => new Map(channels.map((c) => [c.id, c])), [channels]);
  const linkedPayableIds = useMemo(
    () => new Set(investments.map((i) => i.linkedPayableTitleId).filter(Boolean)),
    [investments]
  );

  function openNewCamp() {
    setEditingCamp(null);
    setName('');
    setChannelId(channels[0]?.id ?? '');
    setPlatform('google_ads');
    setExternalId('');
    setObjective('');
    setPromotedService('');
    setProfId(snapshot.professionals[0]?.id ?? '');
    setStartDate(todayIso);
    setEndDate('');
    setPlannedStr('1000,00');
    setStatus('ativa');
    setImpressionsStr('');
    setReachStr('');
    setClicksStr('');
    setManualContactsStr('');
    setCampModalOpen(true);
  }

  function openEditCamp(c: CrmCampaign) {
    setEditingCamp(c);
    setName(c.name);
    setChannelId(c.channelId);
    setPlatform(c.platform);
    setExternalId(c.externalId ?? '');
    setObjective(c.administrativeObjective);
    setPromotedService(c.promotedService ?? '');
    setProfId(c.professionalId ?? '');
    setStartDate(c.startDate);
    setEndDate(c.endDate ?? '');
    setPlannedStr((c.plannedBudgetCents / 100).toFixed(2).replace('.', ','));
    setStatus(c.status);
    setImpressionsStr(c.manualMetrics?.impressions?.toString() ?? '');
    setReachStr(c.manualMetrics?.reach?.toString() ?? '');
    setClicksStr(c.manualMetrics?.clicks?.toString() ?? '');
    setManualContactsStr(c.manualMetrics?.manualReportedContacts?.toString() ?? '');
    setCampModalOpen(true);
  }

  async function handleSaveCampaign() {
    const parsed = parseCurrencyInputToCents(plannedStr, { allowZero: true });
    if (parsed === null) {
      onFeedback({ type: 'error', text: 'Orçamento previsto inválido. Use formato pt-BR (ex.: 1.250,00).' });
      return;
    }
    const prof = snapshot.professionals.find((p) => p.id === profId);
    const res = await crmService.saveCampaign({
      id: editingCamp?.id,
      name,
      channelId,
      platform,
      externalId,
      administrativeObjective: objective,
      specialty: prof?.specialty,
      promotedService,
      professionalId: profId || undefined,
      startDate,
      endDate: endDate || undefined,
      plannedBudgetCents: parsed,
      status,
      manualMetrics: {
        impressions: impressionsStr ? Number(impressionsStr) : undefined,
        reach: reachStr ? Number(reachStr) : undefined,
        clicks: clicksStr ? Number(clicksStr) : undefined,
        manualReportedContacts: manualContactsStr ? Number(manualContactsStr) : undefined,
      },
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar campanha.' });
      return;
    }
    setCampModalOpen(false);
    await onRefresh();
    onFeedback({ type: 'success', text: `Campanha ${res.data?.code} salva com sucesso.` });
  }

  async function handleSaveInvestment() {
    if (!invCamp) return;
    let cents = 0;
    if (invSource === 'financeiro_vinculado') {
      const p = snapshot.payableTitles.find((t) => t.id === invPayableId);
      cents = p?.amountCents ?? 0;
    } else {
      const parsed = parseCurrencyInputToCents(invAmountStr, { allowZero: false });
      if (parsed === null || parsed <= 0) {
        onFeedback({ type: 'error', text: 'Valor de investimento inválido. Use formato pt-BR positivo.' });
        return;
      }
      cents = parsed;
    }

    const res = await crmService.recordCampaignInvestment({
      campaignId: invCamp.id,
      category: invCategory,
      kind: invKind,
      source: invSource,
      linkedPayableTitleId: invSource === 'financeiro_vinculado' ? invPayableId : undefined,
      amountCents: cents,
      occurredDate: invDate,
      description: invDesc || `Investimento ${CRM_INVESTMENT_CATEGORY_LABELS[invCategory]}`,
    });
    if (!res.ok) {
      onFeedback({ type: 'error', text: res.error ?? 'Erro ao registrar investimento.' });
      return;
    }
    setInvCamp(null);
    setInvAmountStr('');
    setInvDesc('');
    setInvPayableId('');
    await onRefresh();
    onFeedback({
      type: 'success',
      text:
        invSource === 'financeiro_vinculado'
          ? 'Despesa do Financeiro vinculada à campanha sem duplicar lançamentos.'
          : 'Investimento gerencial manual registrado.',
    });
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#142D40]">
            Campanhas de Marketing e Investimentos de Aquisição
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Cadastro manual sem conexão externa com Google Ads ou Meta Ads. Métricas informadas manualmente são sempre separadas das métricas calculadas internamente.
          </p>
        </div>
        <Button size="sm" variant="primary" icon={<Plus className="w-3.5 h-3.5" />} onClick={openNewCamp}>
          Nova campanha
        </Button>
      </div>

      {/* Cards de campanhas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {campaigns.map((camp) => {
          const campInvs = investments.filter((i) => i.campaignId === camp.id);
          const metrics = computeCrmCommercialMetrics({
            leads: snapshot.crmLeads ?? [],
            opportunities: snapshot.crmOpportunities ?? [],
            stages: snapshot.crmPipelineStages ?? [],
            channels,
            contactLogs: snapshot.crmContactLogs ?? [],
            tasks: snapshot.crmTasks ?? [],
            campaigns,
            campaignInvestments: investments,
            patients: snapshot.patients,
            professionals: snapshot.professionals,
            appointments: snapshot.appointments,
            budgets: snapshot.budgets,
            receivableTitles: snapshot.receivableTitles,
            receiptRecords: snapshot.receiptRecords,
            technicalSheets: snapshot.procedureTechnicalSheets ?? [],
            settings: snapshot.crmSettings,
            todayIso,
            filters: { campaignId: camp.id },
          });

          return (
            <div key={camp.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Megaphone className="w-4 h-4 text-[#24677D]" />
                    <h3 className="text-sm font-semibold text-[#142D40]">{camp.name}</h3>
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-0.5">
                    {camp.code} · {CRM_CAMPAIGN_PLATFORM_LABELS[camp.platform]} · Canal:{' '}
                    {channelMap.get(camp.channelId)?.name ?? '—'} ·{' '}
                    {CRM_CAMPAIGN_STATUS_LABELS[camp.status]}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button size="sm" variant="ghost" onClick={() => openEditCamp(camp)}>
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<DollarSign className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setInvCamp(camp);
                      setInvSource('manual_gerencial');
                      setInvDate(todayIso);
                    }}
                  >
                    Investimento
                  </Button>
                </div>
              </div>

              {/* Métricas calculadas internamente */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#F4F7FA] border border-slate-200 rounded-lg p-3 text-xs">
                <div>
                  <div className="text-[10px] text-[#64748B]">Previsto / Realizado</div>
                  <div className="font-mono font-semibold text-[#142D40]">
                    {formatCentsBRL(metrics.totalAcquisitionInvestmentCents)}
                  </div>
                  <div className="text-[10px] text-[#64748B]">
                    Prev.: {formatCentsBRL(camp.plannedBudgetCents)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#64748B]">Leads (CRM)</div>
                  <div className="font-mono font-semibold text-[#142D40]">
                    {metrics.newLeadsCount}
                  </div>
                  <div className="text-[10px] text-[#64748B]">
                    Conv.: {metrics.convertedOpportunitiesCount}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#64748B]">CPL Mídia (calc.)</div>
                  <div className="font-mono font-semibold text-[#142D40]">
                    {metrics.cplMedia.costCents !== null
                      ? formatCentsBRL(metrics.cplMedia.costCents)
                      : 'Indisponível'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#64748B]">ROAS (calc.)</div>
                  <div className="font-mono font-semibold text-[#24677D]">
                    {metrics.roas.multiple !== null
                      ? `${metrics.roas.multiple.toFixed(2).replace('.', ',')}x`
                      : 'Indisponível'}
                  </div>
                </div>
              </div>

              {/* Métricas informadas manualmente */}
              {camp.manualMetrics && (
                <div className="text-[11px] text-[#64748B] border-t border-slate-100 pt-2">
                  <span className="font-semibold text-[#172B3A]">
                    Métricas informadas manualmente (sem sincronização externa):
                  </span>{' '}
                  Impressões: {camp.manualMetrics.impressions?.toLocaleString('pt-BR') ?? '—'} ·
                  Alcance: {camp.manualMetrics.reach?.toLocaleString('pt-BR') ?? '—'} · Cliques:{' '}
                  {camp.manualMetrics.clicks?.toLocaleString('pt-BR') ?? '—'} · Contatos reportados:{' '}
                  {camp.manualMetrics.manualReportedContacts ?? '—'}
                </div>
              )}

              {/* Lista resumida de investimentos */}
              {campInvs.length > 0 && (
                <div className="border-t border-slate-100 pt-2 space-y-1">
                  <div className="text-[11px] font-semibold text-[#172B3A]">
                    Investimentos registrados ({campInvs.length})
                  </div>
                  {campInvs.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between text-[11px] text-[#64748B]"
                    >
                      <span className="truncate">
                        {inv.occurredDate} · {CRM_INVESTMENT_CATEGORY_LABELS[inv.category]} (
                        {CRM_INVESTMENT_KIND_LABELS[inv.kind]} ·{' '}
                        {CRM_INVESTMENT_SOURCE_LABELS[inv.source]})
                      </span>
                      <span className="font-mono font-medium text-[#142D40] shrink-0 ml-2">
                        {formatCentsBRL(inv.amountCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Modal Campanha */}
      <Modal
        open={campModalOpen}
        onClose={() => setCampModalOpen(false)}
        title={editingCamp ? `Editar ${editingCamp.code}` : 'Nova Campanha de Marketing'}
        size="lg"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Nome da campanha *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Canal de aquisição</label>
              <select
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Plataforma</label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as CrmCampaignPlatform)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CRM_CAMPAIGN_PLATFORM_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Início *</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Término (opcional)</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Orçamento previsto (R$)
              </label>
              <input
                type="text"
                value={plannedStr}
                onChange={(e) => setPlannedStr(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Situação</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as CrmCampaignStatus)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CRM_CAMPAIGN_STATUS_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Profissional</label>
              <select
                value={profId}
                onChange={(e) => setProfId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Geral da clínica</option>
                {snapshot.professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">ID externo (manual)</label>
              <input
                type="text"
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3">
            <div className="text-xs font-semibold text-[#142D40] mb-2">
              Métricas informadas manualmente (opcional — sem integração externa)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <input
                type="number"
                min={0}
                placeholder="Impressões"
                value={impressionsStr}
                onChange={(e) => setImpressionsStr(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={0}
                placeholder="Alcance"
                value={reachStr}
                onChange={(e) => setReachStr(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={0}
                placeholder="Cliques"
                value={clicksStr}
                onChange={(e) => setClicksStr(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={0}
                placeholder="Contatos reportados"
                value={manualContactsStr}
                onChange={(e) => setManualContactsStr(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setCampModalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" variant="primary" onClick={handleSaveCampaign}>
              Salvar campanha
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Registrar Investimento */}
      <Modal
        open={Boolean(invCamp)}
        onClose={() => setInvCamp(null)}
        title={`Registrar Investimento — ${invCamp?.code ?? ''}`}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Categoria</label>
              <select
                value={invCategory}
                onChange={(e) => setInvCategory(e.target.value as CrmInvestmentCategory)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CRM_INVESTMENT_CATEGORY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Natureza</label>
              <select
                value={invKind}
                onChange={(e) => setInvKind(e.target.value as CrmInvestmentKind)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(CRM_INVESTMENT_KIND_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Origem do registro</label>
              <select
                value={invSource}
                onChange={(e) => setInvSource(e.target.value as CrmInvestmentSource)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="manual_gerencial">Registro gerencial manual</option>
                <option value="financeiro_vinculado">Vincular despesa existente do Financeiro</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Data *</label>
              <input
                type="date"
                value={invDate}
                onChange={(e) => setInvDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {invSource === 'financeiro_vinculado' ? (
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                Despesa em Contas a Pagar (sem duplicar despesa financeira)
              </label>
              <select
                value={invPayableId}
                onChange={(e) => setInvPayableId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Selecione uma conta a pagar...</option>
                {snapshot.payableTitles
                  .filter((p) => p.status !== 'cancelada' && !linkedPayableIds.has(p.id))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.dueDate} · {p.description} ({formatCentsBRL(p.amountCents)})
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-[#172B3A] mb-1">Valor (R$) *</label>
              <input
                type="text"
                value={invAmountStr}
                onChange={(e) => setInvAmountStr(e.target.value)}
                placeholder="500,00"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Descrição</label>
            <input
              type="text"
              value={invDesc}
              onChange={(e) => setInvDesc(e.target.value)}
              placeholder="Ex.: Mídia Google Ads semana 1"
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button size="sm" variant="ghost" onClick={() => setInvCamp(null)}>
              Cancelar
            </Button>
            <Button size="sm" variant="primary" onClick={handleSaveInvestment}>
              Salvar investimento
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
