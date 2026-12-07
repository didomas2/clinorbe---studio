import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  CalendarRange,
  CreditCard,
  HandCoins,
  Info,
  Landmark,
  Receipt,
  Scale,
  TrendingUp,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { InputField } from '@/src/components/ui/FormFields';
import {
  computeFinancialOverviewMetrics,
  computeFiveBucketFinancialReconciliation,
} from '@/src/domain/financialReportingRules';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { useClinicData } from '@/src/hooks/useClinicData';
import {
  addDaysToIsoDate,
  addMonthsToIsoDate,
  formatIsoDatePtBr,
  getDaysInMonth,
  getTodayIsoDate,
  isValidCivilDate,
} from '@/src/lib/date';
import { MoneyCents } from '@/src/types/models';

function HorizontalBarList({
  title,
  subtitle,
  items,
  barColorClass,
}: {
  title: string;
  subtitle: string;
  items: Array<{ name: string; amountCents: MoneyCents }>;
  barColorClass: string;
}) {
  const maxVal = items.reduce((max, item) => Math.max(max, item.amountCents), 0);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-[#142D40]">{title}</h3>
        <p className="text-xs text-[#64748B] mt-0.5">{subtitle}</p>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-[#64748B] py-6 text-center border border-dashed border-slate-200 rounded-lg">
          Sem registros no período selecionado.
        </p>
      ) : (
        <div className="space-y-3">
          {items.slice(0, 6).map((item) => {
            const pct = maxVal > 0 ? Math.max(4, Math.round((item.amountCents / maxVal) * 100)) : 0;
            return (
              <div key={item.name} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#172B3A] truncate">{item.name}</span>
                  <span className="font-mono tabular-nums font-semibold text-[#142D40] shrink-0">
                    {formatCentsBRL(item.amountCents)}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${barColorClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function FinanceOverviewTab() {
  const { snapshot } = useClinicData();
  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const [startDate, setStartDate] = useState<string>(() => addDaysToIsoDate(todayIso, -29));
  const [endDate, setEndDate] = useState<string>(todayIso);

  const applyPreset = (preset: '30d' | 'this_month' | 'prev_month') => {
    if (preset === '30d') {
      setStartDate(addDaysToIsoDate(todayIso, -29));
      setEndDate(todayIso);
      return;
    }
    if (preset === 'this_month') {
      setStartDate(`${todayIso.slice(0, 7)}-01`);
      setEndDate(todayIso);
      return;
    }
    const prevAnchor = addMonthsToIsoDate(`${todayIso.slice(0, 7)}-01`, -1);
    const [y, m] = prevAnchor.split('-').map(Number);
    const lastDay = getDaysInMonth(y, m);
    setStartDate(`${prevAnchor.slice(0, 7)}-01`);
    setEndDate(`${prevAnchor.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`);
  };

  const validRange =
    isValidCivilDate(startDate) && isValidCivilDate(endDate) && startDate <= endDate;

  const metrics = useMemo(() => {
    if (!snapshot || !validRange) return null;
    return computeFinancialOverviewMetrics(snapshot, startDate, endDate, todayIso);
  }, [snapshot, startDate, endDate, todayIso, validRange]);

  const fiveBuckets = useMemo(() => {
    if (!snapshot || !validRange) return null;
    return computeFiveBucketFinancialReconciliation(snapshot, startDate, endDate, todayIso);
  }, [snapshot, startDate, endDate, todayIso, validRange]);

  if (!snapshot) return null;

  const projectedNetCents = metrics
    ? metrics.projectedInflowsCents - metrics.projectedOutflowsCents
    : 0;

  return (
    <div className="space-y-6">
      {/* Period Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md w-full">
          <InputField
            id="overview-start-date"
            label="Data inicial"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
          <InputField
            id="overview-end-date"
            label="Data final"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            error={
              !validRange
                ? 'Informe datas civis válidas com data final igual ou posterior à inicial.'
                : undefined
            }
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#64748B] flex items-center gap-1 mr-1">
            <CalendarRange className="w-3.5 h-3.5" />
            Atalhos:
          </span>
          <Button type="button" variant="secondary" size="sm" onClick={() => applyPreset('30d')}>
            Últimos 30 dias
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => applyPreset('this_month')}
          >
            Este mês
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => applyPreset('prev_month')}
          >
            Mês anterior
          </Button>
          <Link to="/financeiro/relatorios">
            <Button type="button" variant="ghost" size="sm">
              Abrir relatórios
            </Button>
          </Link>
        </div>
      </section>

      {metrics && (
        <>
          {/* 5-Bucket Financial Distinction (Contratado × Produção × Receita × Caixa × Repasses) */}
          {fiveBuckets && (
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-xs font-semibold text-[#142D40] uppercase tracking-wider">
                    Separação gerencial: Contratado × Produção clínica × Receita × Caixa × Repasses
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Cada indicador representa um momento econômico distinto e não deve ser somado nem confundido.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <div className="rounded-lg bg-[#F4F7FA] border border-slate-200 p-3">
                  <div className="text-[11px] text-[#64748B]">1. Valores contratados</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#142D40] mt-1">
                    {formatCentsBRL(fiveBuckets.contractedAmountsCents)}
                  </div>
                  <div className="text-[10px] text-[#64748B] mt-0.5">
                    {fiveBuckets.contractedBudgetsCount} orçamento(s) aceito(s)
                  </div>
                </div>
                <div className="rounded-lg bg-[#F4F7FA] border border-slate-200 p-3">
                  <div className="text-[11px] text-[#64748B]">2. Produção clínica</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#24677D] mt-1">
                    {formatCentsBRL(fiveBuckets.clinicalProductionCents)}
                  </div>
                  <div className="text-[10px] text-[#64748B] mt-0.5">
                    {fiveBuckets.completedProceduresCount} procedimento(s) concluído(s)
                  </div>
                </div>
                <div className="rounded-lg bg-[#F4F7FA] border border-slate-200 p-3">
                  <div className="text-[11px] text-[#64748B]">3. Receita (competência)</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#142D40] mt-1">
                    {formatCentsBRL(fiveBuckets.recognizedRevenueCents)}
                  </div>
                  <div className="text-[10px] text-[#64748B] mt-0.5">
                    Em aberto: {formatCentsBRL(fiveBuckets.outstandingReceivablesInPeriodCents)}
                  </div>
                </div>
                <div className="rounded-lg bg-emerald-50/70 border border-emerald-200 p-3">
                  <div className="text-[11px] text-emerald-900">4. Caixa recebido</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-emerald-800 mt-1">
                    {formatCentsBRL(fiveBuckets.cashReceivedCents)}
                  </div>
                  <div className="text-[10px] text-emerald-900/80 mt-0.5">
                    Estornos: {formatCentsBRL(fiveBuckets.refundsAndReversalsCents)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F4F7FA] border border-slate-200 p-3">
                  <div className="text-[11px] text-[#64748B]">5. Repasses profissionais</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#142D40] mt-1">
                    {formatCentsBRL(fiveBuckets.professionalPayoutsPaidCents)}
                  </div>
                  <div className="text-[10px] text-[#64748B] mt-0.5">
                    Apurado (comp.): {formatCentsBRL(fiveBuckets.professionalCommissionsAccruedCents)}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 11 Core Financial Indicators */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* 1. Faturamento reconhecido */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#64748B]">Faturamento reconhecido</p>
                <p className="text-lg font-semibold text-[#142D40] font-mono tabular-nums mt-1">
                  {formatCentsBRL(metrics.recognizedBillingCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  {metrics.billedTitlesCount} título(s) por competência
                </p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>

            {/* 2. Recebimentos efetivos */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#64748B]">Recebimentos efetivos</p>
                <p className="text-lg font-semibold text-emerald-700 font-mono tabular-nums mt-1">
                  {formatCentsBRL(metrics.effectiveReceiptsCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  Entradas em conta líquidas de estornos
                </p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                <ArrowUpRight className="w-4 h-4" />
              </div>
            </div>

            {/* 3. Despesas reconhecidas */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#64748B]">Despesas reconhecidas</p>
                <p className="text-lg font-semibold text-[#142D40] font-mono tabular-nums mt-1">
                  {formatCentsBRL(metrics.recognizedExpensesTotalCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  Contas a pagar + comissões + taxas cartão (competência)
                </p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
                <Receipt className="w-4 h-4" />
              </div>
            </div>

            {/* 4. Pagamentos efetivos */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#64748B]">Pagamentos efetivos</p>
                <p className="text-lg font-semibold text-red-700 font-mono tabular-nums mt-1">
                  {formatCentsBRL(metrics.effectivePaymentsCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  Saídas de caixa líquidas de estornos
                </p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center text-red-700 shrink-0">
                <ArrowDownRight className="w-4 h-4" />
              </div>
            </div>

            {/* 5. Resultado de caixa */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#64748B]">Resultado de caixa (período)</p>
                <p
                  className={`text-lg font-semibold font-mono tabular-nums mt-1 ${
                    metrics.cashResultCents >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {formatCentsBRL(metrics.cashResultCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  Entradas − saídas operacionais realizadas
                </p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
                <Banknote className="w-4 h-4" />
              </div>
            </div>

            {/* 6. Saldo disponível em contas (+ card clearing & cutoff date separated) */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#64748B]">Saldo disponível em contas</p>
                <p className="text-lg font-semibold text-[#142D40] font-mono tabular-nums mt-1">
                  {formatCentsBRL(metrics.availableAccountsBalanceCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1 flex items-center gap-1">
                  <CreditCard className="w-3 h-3 shrink-0" />
                  <span>
                    A liquidar cartão: {formatCentsBRL(metrics.pendingCardSettlementsCents)}
                  </span>
                </p>
                {endDate !== todayIso && (
                  <p className="text-[11px] text-[#24677D] mt-0.5 font-mono tabular-nums">
                    Em {formatIsoDatePtBr(endDate)}:{' '}
                    {formatCentsBRL(metrics.availableAccountsBalanceAtCutoffCents)}
                  </p>
                )}
              </div>
              <div className="w-8 h-8 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
                <Landmark className="w-4 h-4" />
              </div>
            </div>

            {/* 7. Contas a receber em aberto */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#64748B]">Contas a receber em aberto</p>
                <p className="text-lg font-semibold text-[#142D40] font-mono tabular-nums mt-1">
                  {formatCentsBRL(metrics.openReceivablesCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  Saldo total pendente de parcelas
                </p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
                <HandCoins className="w-4 h-4" />
              </div>
            </div>

            {/* 8. Contas a pagar em aberto */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#64748B]">Contas a pagar em aberto</p>
                <p className="text-lg font-semibold text-[#142D40] font-mono tabular-nums mt-1">
                  {formatCentsBRL(metrics.openPayablesCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  Saldo total pendente de despesas
                </p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
                <Receipt className="w-4 h-4" />
              </div>
            </div>

            {/* 9. Valores em atraso */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#64748B]">Valores em atraso</p>
                <p
                  className={`text-lg font-semibold font-mono tabular-nums mt-1 ${
                    metrics.overdueTotalCents > 0 ? 'text-amber-700' : 'text-[#142D40]'
                  }`}
                >
                  {formatCentsBRL(metrics.overdueTotalCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  Receber: {formatCentsBRL(metrics.overdueReceivablesCents)} · Pagar:{' '}
                  {formatCentsBRL(metrics.overduePayablesCents)}
                </p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
            </div>

            {/* 10. Previsão de fluxo projetado */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3 sm:col-span-2">
              <div>
                <p className="text-xs font-medium text-[#64748B]">
                  Previsão de fluxo projetado ({formatIsoDatePtBr(startDate)} –{' '}
                  {formatIsoDatePtBr(endDate)})
                </p>
                <p
                  className={`text-lg font-semibold font-mono tabular-nums mt-1 ${
                    projectedNetCents >= 0 ? 'text-[#24677D]' : 'text-amber-800'
                  }`}
                >
                  {formatCentsBRL(projectedNetCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  Entradas prev.: {formatCentsBRL(metrics.projectedInflowsCents)} (parcelas +
                  cartões) · Saídas prev.: {formatCentsBRL(metrics.projectedOutflowsCents)}
                </p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
                <CalendarRange className="w-4 h-4" />
              </div>
            </div>

            {/* 11. Ticket médio */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#64748B]">Ticket médio</p>
                <p className="text-lg font-semibold text-[#142D40] font-mono tabular-nums mt-1">
                  {formatCentsBRL(metrics.averageTicketCents)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  Faturamento líquido ÷ {metrics.billedTitlesCount} título(s) ativo(s)
                </p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-center text-[#24677D] shrink-0">
                <Scale className="w-4 h-4" />
              </div>
            </div>
          </div>

          {/* Managerial Accrual Result (explicitly separated from Cash Result & non-DRE) */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-semibold text-[#142D40]">
                  Resultado Gerencial Simplificado — Competência (Não Contábil / Não é DRE)
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Visão gerencial por competência no período, estritamente separada do Resultado de
                  Caixa ({formatCentsBRL(metrics.cashResultCents)}).
                </p>
              </div>
              <span
                className={`text-sm font-semibold font-mono tabular-nums px-3 py-1 rounded-lg border ${
                  metrics.managerialResultCents >= 0
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-red-50 text-red-800 border-red-200'
                }`}
              >
                Resultado: {formatCentsBRL(metrics.managerialResultCents)}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-between">
                <span className="text-[#172B3A] font-medium">(+) Faturamento reconhecido</span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700">
                  {formatCentsBRL(metrics.recognizedBillingCents)}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-between">
                <span className="text-[#172B3A]">(−) Despesas fixas (competência)</span>
                <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                  {formatCentsBRL(metrics.fixedPayablesCents)}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-between">
                <span className="text-[#172B3A]">(−) Despesas variáveis (competência)</span>
                <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                  {formatCentsBRL(metrics.variablePayablesCents)}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-between">
                <span className="text-[#172B3A]">(−) Despesas não classificadas</span>
                <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                  {formatCentsBRL(metrics.unclassifiedPayablesCents)}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-between">
                <span className="text-[#172B3A]">(−) Comissões reconhecidas (competência)</span>
                <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                  {formatCentsBRL(metrics.recognizedCommissionsCents)}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 flex items-center justify-between">
                <span className="text-[#172B3A]">(−) Taxas de cartão (data da transação)</span>
                <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                  {formatCentsBRL(metrics.recognizedCardFeesCents)}
                </span>
              </div>
            </div>

            {/* Strictly separated Cash Reference Strip (HT-MEL-007) */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
                Referência paralela em regime de caixa (não misturada ao quadro de competência acima)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-white border border-slate-200 flex items-center justify-between">
                  <span className="text-[#64748B]">Resultado de caixa (período)</span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      metrics.cashResultCents >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatCentsBRL(metrics.cashResultCents)}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-white border border-slate-200 flex items-center justify-between">
                  <span className="text-[#64748B]">Repasses efetivamente pagos (caixa)</span>
                  <span className="font-mono tabular-nums font-semibold text-[#172B3A]">
                    {formatCentsBRL(metrics.paidPayoutsCents)}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-white border border-slate-200 flex items-center justify-between">
                  <span className="text-[#64748B]">Taxas de cartão liquidadas (caixa)</span>
                  <span className="font-mono tabular-nums font-semibold text-[#172B3A]">
                    {formatCentsBRL(metrics.settledCardFeesCents)}
                  </span>
                </div>
              </div>
            </div>

            {metrics.inconsistentDateIssues.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <strong>Datas históricas inconsistentes detectadas:</strong>{' '}
                  {metrics.inconsistentDateIssues.length} campo(s) de data em registros existentes
                  não representam datas civis válidas e foram ignorados nos cálculos do período sem
                  alteração automática. Revise os registros afetados.
                </div>
              </div>
            )}

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-start gap-2 text-[11px] text-[#64748B]">
              <Info className="w-3.5 h-3.5 text-[#24677D] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium text-[#172B3A]">
                  Metodologia e limitações (ambiente demonstrativo — não substitui DRE oficial):
                </p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {metrics.methodologyNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* Visual Comparisons (Simple Horizontal Bars) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <HorizontalBarList
              title="Receitas por categoria"
              subtitle="Títulos a receber no período (competência)"
              items={metrics.incomeByCategory}
              barColorClass="bg-emerald-600"
            />
            <HorizontalBarList
              title="Despesas por categoria"
              subtitle="Contas a pagar e comissões reconhecidas (competência)"
              items={metrics.expenseByCategory}
              barColorClass="bg-[#24677D]"
            />
            <HorizontalBarList
              title="Faturamento por especialidade"
              subtitle="Vínculo com catálogo de procedimentos"
              items={metrics.billingBySpecialty}
              barColorClass="bg-[#142D40]"
            />
          </div>
        </>
      )}
    </div>
  );
}
