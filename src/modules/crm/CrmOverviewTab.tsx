import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  Clock,
  DollarSign,
  FileSpreadsheet,
  Info,
  Megaphone,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import {
  computeCrmCommercialMetrics,
  type CrmAnalyticsFilters,
} from '@/src/domain/crm/crmAnalyticsAndAttributionRules';
import { CRM_CONVERSION_EVENT_DEFINITIONS } from '@/src/domain/crm/crmLabelsAndDefaults';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { getTodayIsoDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import type { CrmAttributionModel } from '@/src/types/crm';

interface CrmOverviewTabProps {
  snapshot: ClinicDataSnapshot;
  onNavigateTab: (tab: string) => void;
}

export function CrmOverviewTab({ snapshot, onNavigateTab }: CrmOverviewTabProps) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [professionalId, setProfessionalId] = useState('');
  const [channelId, setChannelId] = useState('');
  const [attributionModel, setAttributionModel] = useState<CrmAttributionModel>(
    snapshot.crmSettings?.defaultAttributionModel ?? 'primeira_origem'
  );

  const metrics = useMemo(() => {
    const filters: CrmAnalyticsFilters = {
      periodStart: periodStart || undefined,
      periodEnd: periodEnd || undefined,
      professionalId: professionalId || undefined,
      channelId: channelId || undefined,
      attributionModel,
    };
    return computeCrmCommercialMetrics({
      leads: snapshot.crmLeads ?? [],
      opportunities: snapshot.crmOpportunities ?? [],
      stages: snapshot.crmPipelineStages ?? [],
      channels: snapshot.crmAcquisitionChannels ?? [],
      contactLogs: snapshot.crmContactLogs ?? [],
      tasks: snapshot.crmTasks ?? [],
      campaigns: snapshot.crmCampaigns ?? [],
      campaignInvestments: snapshot.crmCampaignInvestments ?? [],
      patients: snapshot.patients,
      professionals: snapshot.professionals,
      appointments: snapshot.appointments,
      budgets: snapshot.budgets,
      receivableTitles: snapshot.receivableTitles,
      receiptRecords: snapshot.receiptRecords,
      technicalSheets: snapshot.procedureTechnicalSheets ?? [],
      settings: snapshot.crmSettings,
      todayIso,
      filters,
    });
  }, [snapshot, todayIso, periodStart, periodEnd, professionalId, channelId, attributionModel]);

  const fmtPct = (v: number | null) =>
    v === null ? 'Indisponível' : `${v.toFixed(1).replace('.', ',')}%`;
  const fmtMoney = (c: number | null) => (c === null ? 'Indisponível' : formatCentsBRL(c));
  const fmtDays = (v: number | null) => (v === null ? 'Indisponível' : `${v} d`);

  return (
    <div className="space-y-6">
      {/* Filtros do Dashboard Comercial */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">
              Coorte (início)
            </label>
            <input
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">
              Coorte (fim)
            </label>
            <input
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">
              Profissional
            </label>
            <select
              value={professionalId}
              onChange={(e) => setProfessionalId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-[#172B3A]"
            >
              <option value="">Todos os profissionais</option>
              {snapshot.professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">
              Canal de aquisição
            </label>
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-[#172B3A]"
            >
              <option value="">Todos os canais</option>
              {(snapshot.crmAcquisitionChannels ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value="__unattributed__">Não atribuída</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#64748B] mb-1">
              Atribuição de origem
            </label>
            <select
              value={attributionModel}
              onChange={(e) => setAttributionModel(e.target.value as CrmAttributionModel)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-[#172B3A]"
            >
              <option value="primeira_origem">Primeira origem (padrão)</option>
              <option value="origem_recente">Origem mais recente</option>
            </select>
          </div>
        </div>
      </div>

      {/* Linha 1: Funil de Volume */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-[#64748B]">
            <span className="text-xs font-medium">Novos leads</span>
            <UserPlus className="w-4 h-4 text-[#24677D]" />
          </div>
          <p className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1">
            {metrics.newLeadsCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Contatados: {metrics.contactedLeadsCount}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-[#64748B]">
            <span className="text-xs font-medium">Avaliações (Agenda)</span>
            <CalendarCheck className="w-4 h-4 text-[#24677D]" />
          </div>
          <p className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1">
            {metrics.scheduledEvaluationsCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Realizadas (concluídas): {metrics.completedEvaluationsCount}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-[#64748B]">
            <span className="text-xs font-medium">Orçamentos</span>
            <FileSpreadsheet className="w-4 h-4 text-[#24677D]" />
          </div>
          <p className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1">
            {metrics.presentedBudgetsCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Aceitos: {metrics.acceptedBudgetsCount}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-[#64748B]">
            <span className="text-xs font-medium">Oportunidades convertidas</span>
            <Users className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="text-2xl font-semibold text-emerald-700 font-mono tabular-nums mt-1">
            {metrics.convertedOpportunitiesCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Perdidas: {metrics.lostOpportunitiesCount} · Recorrentes:{' '}
            {metrics.recurringPatientConversionsCount}
          </p>
        </div>
      </div>

      {/* Linha 2: Separação explícita de valores monetários (nunca mistura estimado com receita) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#172B3A]">
              Valores Comerciais × Financeiros Atribuídos (Sem Dupla Contagem)
            </h2>
          </div>
          <span className="text-[11px] text-[#64748B]">
            Valores estimados de pipeline não são receita reconhecida
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-4">
          <div>
            <p className="text-[11px] text-[#64748B]">Estimado em aberto (pipeline)</p>
            <p className="text-base font-semibold text-slate-600 font-mono tabular-nums mt-0.5">
              {formatCentsBRL(metrics.estimatedPipelineValueCents)}
            </p>
            <p className="text-[10px] text-[#64748B]">Estimativa comercial</p>
          </div>
          <div>
            <p className="text-[11px] text-[#64748B]">Propostas apresentadas</p>
            <p className="text-base font-semibold text-[#142D40] font-mono tabular-nums mt-0.5">
              {formatCentsBRL(metrics.presentedProposalsValueCents)}
            </p>
            <p className="text-[10px] text-[#64748B]">Orçamentos vinculados</p>
          </div>
          <div>
            <p className="text-[11px] text-[#64748B]">Valor contratado</p>
            <p className="text-base font-semibold text-[#24677D] font-mono tabular-nums mt-0.5">
              {formatCentsBRL(metrics.contractedValueCents)}
            </p>
            <p className="text-[10px] text-[#64748B]">Orçamentos aceitos / contratações</p>
          </div>
          <div>
            <p className="text-[11px] text-[#64748B]">Receita reconhecida atribuída</p>
            <p className="text-base font-semibold text-[#142D40] font-mono tabular-nums mt-0.5">
              {formatCentsBRL(metrics.attributedRecognizedRevenueCents)}
            </p>
            <p className="text-[10px] text-[#64748B]">Títulos a receber vinculados</p>
          </div>
          <div>
            <p className="text-[11px] text-[#64748B]">Recebimentos atribuídos</p>
            <p className="text-base font-semibold text-emerald-700 font-mono tabular-nums mt-0.5">
              {formatCentsBRL(metrics.attributedReceiptsCents)}
            </p>
            <p className="text-[10px] text-[#64748B]">Entradas efetivas em caixa</p>
          </div>
        </div>
      </section>

      {/* Linha 3: Taxas de Conversão da Coorte (Numerador e Denominador explícitos) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#172B3A]">
              Taxas de Conversão (Coorte com Numerador e Denominador Explícitos)
            </h2>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onNavigateTab('relatorios')}
            icon={<ArrowRight className="w-3.5 h-3.5" />}
          >
            Relatórios
          </Button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
          {[
            { title: 'Taxa de agendamento', data: metrics.schedulingRate },
            { title: 'Taxa de comparecimento', data: metrics.attendanceRate },
            { title: 'Aceitação de orçamento', data: metrics.budgetAcceptanceRate },
            { title: 'Conversão comercial', data: metrics.commercialConversionRate },
          ].map((item) => (
            <div key={item.title} className="rounded-lg border border-slate-200 p-3.5 bg-[#F4F7FA]/50">
              <p className="text-xs font-medium text-[#64748B]">{item.title}</p>
              <p className="text-xl font-semibold text-[#142D40] font-mono tabular-nums mt-1">
                {fmtPct(item.data.ratePercent)}
              </p>
              <p className="text-[11px] text-[#172B3A] font-mono mt-1">
                {item.data.numerator} / {item.data.denominator}
              </p>
              <p className="text-[10px] text-[#64748B] mt-1 leading-snug">
                {item.data.methodologyNote}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Linha 4: Economia de Aquisição (Investimento, CPL, CAC, ROAS, ROI) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#172B3A]">
              Investimento, CPL, CAC, ROAS e ROI Gerencial de Marketing
            </h2>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigateTab('campanhas')}
          >
            Gerenciar campanhas
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-4">
          <div className="rounded-lg border border-slate-200 p-3.5">
            <p className="text-xs font-medium text-[#64748B]">Investimento realizado</p>
            <p className="text-lg font-semibold text-[#142D40] font-mono tabular-nums mt-1">
              {formatCentsBRL(metrics.totalAcquisitionInvestmentCents)}
            </p>
            <p className="text-[11px] text-[#64748B] mt-1">
              Mídia: {formatCentsBRL(metrics.mediaInvestmentCents)}
            </p>
            <p className="text-[11px] text-[#64748B]">
              Outros: {formatCentsBRL(metrics.nonMediaAcquisitionInvestmentCents)}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 p-3.5">
            <p className="text-xs font-medium text-[#64748B]">CPL (Custo por Lead)</p>
            <p className="text-lg font-semibold text-[#142D40] font-mono tabular-nums mt-1">
              {fmtMoney(metrics.cplMedia.costCents)}
            </p>
            <p className="text-[11px] text-[#64748B] mt-1">
              Mídia ({metrics.cplMedia.denominator} leads)
            </p>
            <p className="text-[11px] text-[#64748B]">
              CPL Total: {fmtMoney(metrics.cplTotal.costCents)}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 p-3.5">
            <p className="text-xs font-medium text-[#64748B]">CAC (Novos Pacientes)</p>
            <p className="text-lg font-semibold text-[#142D40] font-mono tabular-nums mt-1">
              {fmtMoney(metrics.cacExpanded.costCents)}
            </p>
            <p className="text-[11px] text-[#64748B] mt-1">
              Ampliado ({metrics.newlyAcquiredPatientsCount} novos)
            </p>
            <p className="text-[11px] text-[#64748B]">
              CAC Mídia: {fmtMoney(metrics.cacMedia.costCents)}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 p-3.5">
            <p className="text-xs font-medium text-[#64748B]">ROAS (Mídia)</p>
            <p className="text-lg font-semibold text-[#24677D] font-mono tabular-nums mt-1">
              {metrics.roas.multiple !== null
                ? `${metrics.roas.multiple.toFixed(2).replace('.', ',')}x`
                : 'Indisponível'}
            </p>
            <p className="text-[11px] text-[#64748B] mt-1">
              Base: receita {metrics.roas.revenueBasis}
            </p>
            <p className="text-[10px] text-amber-700 mt-0.5">ROAS não representa lucro.</p>
          </div>

          <div className="rounded-lg border border-slate-200 p-3.5">
            <p className="text-xs font-medium text-[#64748B]">ROI Gerencial</p>
            <p className="text-lg font-semibold text-[#142D40] font-mono tabular-nums mt-1">
              {fmtPct(metrics.marketingRoi.roiPercent)}
            </p>
            <p className="text-[10px] text-[#64748B] mt-1 leading-snug">
              {metrics.marketingRoi.available
                ? metrics.marketingRoi.isEstimated
                  ? 'Estimado (margem configurada)'
                  : 'Apurado (fichas técnicas)'
                : 'Dados variáveis insuficientes'}
            </p>
          </div>
        </div>

        <p className="text-[11px] text-[#64748B] mt-3 bg-[#F4F7FA] border border-slate-200 rounded-lg px-3 py-2">
          <Info className="w-3.5 h-3.5 inline mr-1.5 text-[#24677D]" />
          {metrics.marketingRoi.methodologyNote}
        </p>
      </section>

      {/* Linha 5: Tempo de Conversão e Glossário de Eventos */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Clock className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#172B3A]">
              Tempo de Conversão (Média e Mediana)
            </h2>
          </div>
          <div className="divide-y divide-slate-100 mt-2">
            {[
              { label: '1º contato → 1ª avaliação', stat: metrics.timeFirstContactToEvaluation },
              { label: 'Avaliação → Contratação', stat: metrics.timeEvaluationToConversion },
              { label: '1º contato → Conversão', stat: metrics.timeFirstContactToConversion },
            ].map((row) => (
              <div key={row.label} className="py-3 flex items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-medium text-[#172B3A]">{row.label}</div>
                  <div className="text-[11px] text-[#64748B]">
                    Amostra válida: {row.stat.sampleSize} (incompletos excluídos:{' '}
                    {row.stat.incompleteExcludedCount})
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="font-semibold text-[#142D40]">
                    Média: {fmtDays(row.stat.meanDays)}
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    Mediana: {fmtDays(row.stat.medianDays)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-[#172B3A] pb-3 border-b border-slate-100">
            Definições Explícitas dos Eventos de Conversão (Sem Equivalência Artificial)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-3">
            {Object.entries(CRM_CONVERSION_EVENT_DEFINITIONS).map(([key, item]) => (
              <div key={key} className="rounded-lg bg-[#F4F7FA] border border-slate-200/80 p-2.5">
                <div className="text-xs font-semibold text-[#142D40]">{item.label}</div>
                <div className="text-[11px] text-[#64748B] mt-0.5 leading-snug">
                  {item.definition}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
