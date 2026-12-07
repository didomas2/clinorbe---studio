import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarClock,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  computeProjectedCashFlow,
  computeRealizedCashFlow,
  getReversibleAmountCents,
} from '@/src/domain/cashFlowRules';
import {
  centsToInputValue,
  formatCentsBRL,
  parseCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addDaysToIsoDate, formatIsoDatePtBr, getTodayIsoDate } from '@/src/lib/date';
import { FINANCIAL_MOVEMENT_ORIGIN_LABELS } from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import { FinancialMovement, FinancialMovementOrigin, ReversalTargetType } from '@/src/types/models';

type CashFlowMode = 'realized' | 'projected' | 'reversals';

export function CashFlowTab() {
  const { snapshot, refresh } = useClinicData();
  const { session } = useSession();
  const { showToast } = useToast();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const [mode, setMode] = useState<CashFlowMode>('realized');
  const [startDate, setStartDate] = useState(() => addDaysToIsoDate(todayIso, -30));
  const [endDate, setEndDate] = useState(() => todayIso);
  const [projStartDate, setProjStartDate] = useState(() => addDaysToIsoDate(todayIso, -60));
  const [projEndDate, setProjEndDate] = useState(() => addDaysToIsoDate(todayIso, 90));
  const [accountId, setAccountId] = useState<string>('all');
  const [categoryId, setCategoryId] = useState<string>('all');
  const [costCenterId, setCostCenterId] = useState<string>('all');
  const [originFilter, setOriginFilter] = useState<'all' | FinancialMovementOrigin>('all');

  // Transfer modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [trSourceId, setTrSourceId] = useState('');
  const [trDestId, setTrDestId] = useState('');
  const [trAmountInput, setTrAmountInput] = useState('0,00');
  const [trDate, setTrDate] = useState(todayIso);
  const [trDesc, setTrDesc] = useState('');
  const [trNotes, setTrNotes] = useState('');
  const [trSaving, setTrSaving] = useState(false);

  // Reversal modal
  const [reversalOpen, setReversalOpen] = useState(false);
  const [revTargetType, setRevTargetType] = useState<ReversalTargetType>('receipt');
  const [revTargetId, setRevTargetId] = useState('');
  const [revAmountInput, setRevAmountInput] = useState('0,00');
  const [revDate, setRevDate] = useState(todayIso);
  const [revReason, setRevReason] = useState('');
  const [revConfirmed, setRevConfirmed] = useState(false);
  const [revSaving, setRevSaving] = useState(false);

  const accounts = snapshot?.financialAccounts ?? [];
  const activeAccounts = useMemo(() => accounts.filter((a) => a.active), [accounts]);
  const categories = snapshot?.financialCategories ?? [];
  const costCenters = snapshot?.costCenters ?? [];
  const movements = snapshot?.financialMovements ?? [];
  const receiptRecords = snapshot?.receiptRecords ?? [];
  const paymentRecords = snapshot?.paymentRecords ?? [];
  const cardSettlements = snapshot?.cardSettlements ?? [];
  const reversals = snapshot?.financialReversals ?? [];

  const accountsMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const categoriesMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const costCentersMap = useMemo(() => new Map(costCenters.map((cc) => [cc.id, cc])), [costCenters]);

  const realized = useMemo(
    () =>
      computeRealizedCashFlow(accounts, movements, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        accountId,
        categoryId,
        costCenterId,
        origin: originFilter,
      }),
    [accounts, movements, startDate, endDate, accountId, categoryId, costCenterId, originFilter]
  );

  const projected = useMemo(
    () =>
      computeProjectedCashFlow({
        receivableTitles: snapshot?.receivableTitles ?? [],
        cardSettlements,
        payableTitles: snapshot?.payableTitles ?? [],
        patients: snapshot?.patients ?? [],
        suppliers: snapshot?.suppliers ?? [],
        startDate: projStartDate || undefined,
        endDate: projEndDate || undefined,
        referenceDateIso: todayIso,
      }),
    [snapshot, cardSettlements, projStartDate, projEndDate, todayIso]
  );

  const eligibleReversalTargets = useMemo(() => {
    const recTitlesMap = new Map((snapshot?.receivableTitles ?? []).map((t) => [t.id, t]));
    const payTitlesMap = new Map((snapshot?.payableTitles ?? []).map((t) => [t.id, t]));

    if (revTargetType === 'receipt') {
      return receiptRecords
        .map((r) => {
          const info = getReversibleAmountCents({
            targetType: 'receipt',
            targetId: r.id,
            receiptRecords,
            paymentRecords,
            cardSettlements,
          });
          const t = recTitlesMap.get(r.receivableTitleId);
          return {
            id: r.id,
            label: `${formatIsoDatePtBr(r.receivedAt)} — ${t?.description ?? 'Recebimento'} (disponível ${formatCentsBRL(info.reversibleCents)})`,
            info,
          };
        })
        .filter((item) => !item.info.blockedReason && item.info.reversibleCents > 0);
    }

    if (revTargetType === 'card_settlement') {
      return cardSettlements
        .map((cs) => {
          const info = getReversibleAmountCents({
            targetType: 'card_settlement',
            targetId: cs.id,
            receiptRecords,
            paymentRecords,
            cardSettlements,
          });
          const t = recTitlesMap.get(cs.receivableTitleId);
          return {
            id: cs.id,
            label: `${formatIsoDatePtBr(cs.actualSettlementDate ?? cs.expectedSettlementDate)} — Liquidação cartão: ${t?.description ?? 'Recebível'} (${formatCentsBRL(info.reversibleCents)})`,
            info,
          };
        })
        .filter((item) => !item.info.blockedReason && item.info.reversibleCents > 0);
    }

    return paymentRecords
      .map((p) => {
        const info = getReversibleAmountCents({
          targetType: 'payment',
          targetId: p.id,
          receiptRecords,
          paymentRecords,
          cardSettlements,
        });
        const t = payTitlesMap.get(p.payableTitleId);
        return {
          id: p.id,
          label: `${formatIsoDatePtBr(p.paidAt)} — ${t?.description ?? 'Pagamento'} (disponível ${formatCentsBRL(info.reversibleCents)})`,
          info,
        };
      })
      .filter((item) => !item.info.blockedReason && item.info.reversibleCents > 0);
  }, [revTargetType, receiptRecords, paymentRecords, cardSettlements, snapshot]);

  const selectedReversalInfo = useMemo(() => {
    if (!revTargetId) return null;
    return getReversibleAmountCents({
      targetType: revTargetType,
      targetId: revTargetId,
      receiptRecords,
      paymentRecords,
      cardSettlements,
    });
  }, [revTargetType, revTargetId, receiptRecords, paymentRecords, cardSettlements]);

  const openTransferModal = () => {
    const a1 = activeAccounts.find((a) => a.type === 'caixa_fisico') ?? activeAccounts[0];
    const a2 = activeAccounts.find((a) => a.id !== a1?.id) ?? activeAccounts[1];
    setTrSourceId(a1?.id ?? '');
    setTrDestId(a2?.id ?? '');
    setTrAmountInput('0,00');
    setTrDate(todayIso);
    setTrDesc('Transferência entre contas');
    setTrNotes('');
    setTransferOpen(true);
  };

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseCurrencyInputToCents(trAmountInput);
    if (amountCents === null || amountCents <= 0) {
      showToast({ variant: 'error', title: 'Informe um valor positivo para transferir.' });
      return;
    }

    const currentProf = snapshot?.professionals.find((p) => p.id === session?.professionalId);
    setTrSaving(true);
    const res = await clinicService.createAccountTransfer(
      {
        sourceAccountId: trSourceId,
        destinationAccountId: trDestId,
        amountCents,
        transferDate: trDate,
        description: trDesc,
        notes: trNotes,
      },
      { userId: session?.userId, name: currentProf?.name ?? 'Operador Demo' }
    );
    setTrSaving(false);

    if (!res.ok) {
      showToast({ variant: 'error', title: 'Transferência recusada', description: res.error });
      return;
    }
    await refresh();
    setTransferOpen(false);
    showToast({
      variant: 'success',
      title: 'Transferência entre contas registrada',
      description: 'Os saldos individuais foram atualizados sem alterar o resultado operacional.',
    });
  };

  const openReversalForMovement = (mov?: FinancialMovement) => {
    let targetType: ReversalTargetType = 'receipt';
    let targetId = '';
    if (mov) {
      if (mov.sourceType === 'receipt') targetType = 'receipt';
      else if (mov.sourceType === 'payment') targetType = 'payment';
      else if (mov.sourceType === 'card_settlement') targetType = 'card_settlement';
      targetId = mov.sourceId;
    }

    setRevTargetType(targetType);
    setRevTargetId(targetId);

    if (targetId) {
      const info = getReversibleAmountCents({
        targetType,
        targetId,
        receiptRecords,
        paymentRecords,
        cardSettlements,
      });
      setRevAmountInput(centsToInputValue(info.reversibleCents));
    } else {
      setRevAmountInput('0,00');
    }
    setRevDate(todayIso);
    setRevReason('');
    setRevConfirmed(false);
    setReversalOpen(true);
  };

  const handleConfirmReversal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revConfirmed) {
      showToast({ variant: 'error', title: 'Confirme explicitamente o estorno antes de prosseguir.' });
      return;
    }
    const amountCents = parseCurrencyInputToCents(revAmountInput);
    if (amountCents === null || amountCents <= 0) {
      showToast({ variant: 'error', title: 'Informe um valor de estorno válido.' });
      return;
    }

    const currentProf = snapshot?.professionals.find((p) => p.id === session?.professionalId);
    setRevSaving(true);
    const res = await clinicService.createFinancialReversal(
      {
        targetType: revTargetType,
        targetId: revTargetId,
        amountCents,
        reversedAt: revDate,
        reason: revReason,
      },
      { userId: session?.userId, name: currentProf?.name ?? 'Operador Demo' }
    );
    setRevSaving(false);

    if (!res.ok) {
      showToast({ variant: 'error', title: 'Estorno não autorizado', description: res.error });
      return;
    }
    await refresh();
    setReversalOpen(false);
    showToast({
      variant: 'success',
      title: 'Estorno compensatório registrado',
      description: 'Movimentação compensatória lançada e título/parcela atualizados.',
    });
  };

  return (
    <div className="space-y-5">
      {/* Mode selector + actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 gap-1 self-start">
          <button
            type="button"
            onClick={() => setMode('realized')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              mode === 'realized'
                ? 'bg-[#24677D] text-white'
                : 'text-[#172B3A] hover:bg-slate-100'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            Fluxo Realizado (Caixa)
          </button>
          <button
            type="button"
            onClick={() => setMode('projected')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              mode === 'projected'
                ? 'bg-[#24677D] text-white'
                : 'text-[#172B3A] hover:bg-slate-100'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            Fluxo Projetado (Previsão)
          </button>
          <button
            type="button"
            onClick={() => setMode('reversals')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              mode === 'reversals'
                ? 'bg-[#24677D] text-white'
                : 'text-[#172B3A] hover:bg-slate-100'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Histórico de Estornos ({reversals.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => openReversalForMovement()}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Estornar lançamento
          </Button>
          <Button onClick={openTransferModal}>
            <ArrowLeftRight className="w-3.5 h-3.5 mr-1.5" />
            Transferência entre contas
          </Button>
        </div>
      </div>

      {/* MODE: REALIZED */}
      {mode === 'realized' && (
        <div className="space-y-4">
          {/* KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-[#64748B]">
                {realized.hasAnalyticalDimensionFilter ? 'Saldo inicial (filtro ativo)' : 'Saldo inicial'}
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#142D40] mt-1">
                {realized.hasAnalyticalDimensionFilter
                  ? 'N/A'
                  : formatCentsBRL(realized.openingBalanceCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Anterior a {formatIsoDatePtBr(startDate)}</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-[#64748B]">Entradas efetivas</div>
              <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {formatCentsBRL(realized.operationalInflowsCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Sem transferências internas</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-[#64748B]">Saídas efetivas</div>
              <div className="text-lg font-bold font-mono tabular-nums text-red-700 mt-1">
                {formatCentsBRL(realized.operationalOutflowsCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Sem transferências internas</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-[#64748B]">Resultado de caixa (período)</div>
              <div
                className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                  realized.periodCashResultCents >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatCentsBRL(realized.periodCashResultCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Entradas - Saídas</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-[#64748B]">
                {realized.hasAnalyticalDimensionFilter ? 'Líquido filtrado' : 'Saldo final'}
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#142D40] mt-1">
                {formatCentsBRL(realized.closingBalanceCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                Transf. internas: {formatCentsBRL(realized.transfersInCents)} /{' '}
                {formatCentsBRL(realized.transfersOutCents)}
              </div>
            </div>
          </div>

          {/* Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <InputField
              id="cf-start"
              label="Data inicial"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            <InputField
              id="cf-end"
              label="Data final"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
            <SelectField
              id="cf-acc"
              label="Conta financeira"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              <option value="all">Todas as contas</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="cf-cat"
              label="Categoria"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="all">Todas as categorias</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="cf-cc"
              label="Centro de custo"
              value={costCenterId}
              onChange={(e) => setCostCenterId(e.target.value)}
            >
              <option value="all">Todos os centros</option>
              {costCenters.map((cc) => (
                <option key={cc.id} value={cc.id}>
                  {cc.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="cf-origin"
              label="Origem"
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value as 'all' | FinancialMovementOrigin)}
            >
              <option value="all">Todas as origens</option>
              {(Object.keys(FINANCIAL_MOVEMENT_ORIGIN_LABELS) as FinancialMovementOrigin[]).map(
                (org) => (
                  <option key={org} value={org}>
                    {FINANCIAL_MOVEMENT_ORIGIN_LABELS[org]}
                  </option>
                )
              )}
            </SelectField>
          </div>

          {/* Movements table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {realized.movements.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<ArrowLeftRight className="w-5 h-5" />}
                  title="Nenhuma movimentação realizada no filtro"
                  description="Ajuste o período ou os filtros selecionados."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                      <th className="py-2.5 px-4">Data</th>
                      <th className="py-2.5 px-3">Descrição</th>
                      <th className="py-2.5 px-3">Conta</th>
                      <th className="py-2.5 px-3">Origem / Classificação</th>
                      <th className="py-2.5 px-3 text-right">Valor</th>
                      <th className="py-2.5 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {realized.movements.map((m) => {
                      const acc = accountsMap.get(m.accountId);
                      const cat = m.categoryId ? categoriesMap.get(m.categoryId) : undefined;
                      const cc = m.costCenterId ? costCentersMap.get(m.costCenterId) : undefined;
                      const canReverse =
                        !m.isReversal &&
                        !m.isTransfer &&
                        (m.sourceType === 'receipt' ||
                          m.sourceType === 'payment' ||
                          m.sourceType === 'card_settlement') &&
                        getReversibleAmountCents({
                          targetType: m.sourceType as ReversalTargetType,
                          targetId: m.sourceId,
                          receiptRecords,
                          paymentRecords,
                          cardSettlements,
                        }).reversibleCents > 0;

                      return (
                        <tr key={m.id} className="hover:bg-slate-50/80">
                          <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A]">
                            {formatIsoDatePtBr(m.occurredAt)}
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-medium text-[#142D40]">{m.description}</div>
                            {(cat || cc || m.justification) && (
                              <div className="text-[11px] text-[#64748B]">
                                {[cat?.name, cc?.name, m.justification].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-[#172B3A]">{acc?.name ?? '—'}</td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium ${
                                m.isReversal
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : m.isTransfer
                                    ? 'bg-slate-100 text-slate-700 border-slate-200'
                                    : m.direction === 'in'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-red-50 text-red-800 border-red-200'
                              }`}
                            >
                              {FINANCIAL_MOVEMENT_ORIGIN_LABELS[m.origin]}
                            </span>
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-mono tabular-nums font-semibold ${
                              m.direction === 'in' ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1 justify-end">
                              {m.direction === 'in' ? (
                                <ArrowDownLeft className="w-3.5 h-3.5" />
                              ) : (
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              )}
                              {m.direction === 'in' ? '+' : '-'}
                              {formatCentsBRL(m.amountCents)}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {canReverse ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => openReversalForMovement(m)}
                              >
                                <RotateCcw className="w-3.5 h-3.5 mr-1" />
                                Estornar
                              </Button>
                            ) : (
                              <span className="text-[11px] text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODE: PROJECTED */}
      {mode === 'projected' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-950 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div>
              <strong>Previsão financeira (não representa caixa disponível):</strong> O fluxo
              projetado reúne exclusivamente parcelas a receber em aberto, liquidações futuras de
              cartão e contas a pagar pendentes no horizonte selecionado.
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-[#64748B]">Entradas previstas</div>
              <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {formatCentsBRL(projected.projectedInflowsCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                Vencidas pendentes: {formatCentsBRL(projected.overdueInflowsCents)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-[#64748B]">Saídas previstas</div>
              <div className="text-xl font-bold font-mono tabular-nums text-red-700 mt-1">
                {formatCentsBRL(projected.projectedOutflowsCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                Vencidas pendentes: {formatCentsBRL(projected.overdueOutflowsCents)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-medium text-[#64748B]">Saldo líquido projetado</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                  projected.projectedNetCents >= 0 ? 'text-[#142D40]' : 'text-red-700'
                }`}
              >
                {formatCentsBRL(projected.projectedNetCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">Previsão do horizonte</div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg">
            <InputField
              id="proj-start"
              label="Previsão a partir de"
              type="date"
              value={projStartDate}
              onChange={(e) => setProjStartDate(e.target.value)}
            />
            <InputField
              id="proj-end"
              label="Previsão até"
              type="date"
              value={projEndDate}
              onChange={(e) => setProjEndDate(e.target.value)}
            />
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {projected.items.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<CalendarClock className="w-5 h-5" />}
                  title="Nenhuma previsão encontrada no horizonte"
                  description="Amplie o intervalo de datas para visualizar títulos ou liquidações pendentes."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                      <th className="py-2.5 px-4">Data prevista</th>
                      <th className="py-2.5 px-3">Tipo</th>
                      <th className="py-2.5 px-3">Descrição / Parte</th>
                      <th className="py-2.5 px-3">Situação</th>
                      <th className="py-2.5 px-4 text-right">Valor previsto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {projected.items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A]">
                          {formatIsoDatePtBr(item.date)}
                        </td>
                        <td className="py-3 px-3 text-[#64748B]">
                          {item.kind === 'receivable_installment'
                            ? 'Parcela a receber'
                            : item.kind === 'card_settlement'
                              ? 'Liquidação de cartão'
                              : 'Conta a pagar'}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-[#142D40]">{item.description}</div>
                          {item.partyName && (
                            <div className="text-[11px] text-[#64748B]">{item.partyName}</div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-medium ${
                              item.isOverdue
                                ? 'bg-red-50 text-red-800 border-red-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {item.isOverdue ? 'Em atraso (pendente)' : 'A vencer'}
                          </span>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                            item.direction === 'in' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {item.direction === 'in' ? '+' : '-'}
                          {formatCentsBRL(item.amountCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODE: REVERSALS HISTORY */}
      {mode === 'reversals' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {reversals.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<RotateCcw className="w-5 h-5" />}
                title="Nenhum estorno registrado"
                description="Quando um recebimento, pagamento ou liquidação for estornado, o histórico compensatório será exibido aqui."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    <th className="py-2.5 px-4">Data do estorno</th>
                    <th className="py-2.5 px-3">Alvo</th>
                    <th className="py-2.5 px-3">Conta</th>
                    <th className="py-2.5 px-3">Justificativa</th>
                    <th className="py-2.5 px-4 text-right">Valor estornado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {reversals.map((rev) => (
                    <tr key={rev.id}>
                      <td className="py-3 px-4 font-mono">{formatIsoDatePtBr(rev.reversedAt)}</td>
                      <td className="py-3 px-3">
                        {rev.targetType === 'receipt'
                          ? 'Recebimento'
                          : rev.targetType === 'card_settlement'
                            ? 'Liquidação de cartão'
                            : 'Pagamento'}
                      </td>
                      <td className="py-3 px-3">
                        {accountsMap.get(rev.accountId)?.name ?? '—'}
                      </td>
                      <td className="py-3 px-3 text-[#172B3A]">{rev.reason}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-amber-800">
                        {formatCentsBRL(rev.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Account Transfer */}
      <Modal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Transferência entre contas"
        subtitle="Movimentação interna neutra no caixa consolidado e excluída do resultado operacional."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveTransfer} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="tr-source"
              label="Conta de origem"
              required
              value={trSourceId}
              onChange={(e) => setTrSourceId(e.target.value)}
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="tr-dest"
              label="Conta de destino"
              required
              value={trDestId}
              onChange={(e) => setTrDestId(e.target.value)}
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </SelectField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField
              id="tr-amount"
              label="Valor (R$)"
              required
              value={trAmountInput}
              onChange={(e) => setTrAmountInput(e.target.value)}
            />
            <InputField
              id="tr-date"
              label="Data da transferência"
              type="date"
              required
              value={trDate}
              onChange={(e) => setTrDate(e.target.value)}
            />
          </div>

          <InputField
            id="tr-desc"
            label="Descrição"
            required
            value={trDesc}
            onChange={(e) => setTrDesc(e.target.value)}
          />
          <TextareaField
            id="tr-notes"
            label="Observações (opcional)"
            rows={2}
            value={trNotes}
            onChange={(e) => setTrNotes(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setTransferOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={trSaving}>
              {trSaving ? 'Transferindo...' : 'Confirmar transferência'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Financial Reversal */}
      <Modal
        open={reversalOpen}
        onClose={() => setReversalOpen(false)}
        title="Estornar lançamento financeiro"
        subtitle="Lançamentos originais são preservados; o estorno cria uma movimentação compensatória auditável."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleConfirmReversal} className="space-y-4">
          <SelectField
            id="rev-type"
            label="Tipo de lançamento"
            value={revTargetType}
            onChange={(e) => {
              setRevTargetType(e.target.value as ReversalTargetType);
              setRevTargetId('');
              setRevAmountInput('0,00');
            }}
          >
            <option value="receipt">Recebimento de cliente</option>
            <option value="card_settlement">Liquidação de cartão</option>
            <option value="payment">Pagamento de fornecedor/despesa</option>
          </SelectField>

          <SelectField
            id="rev-target"
            label="Lançamento elegível para estorno"
            required
            value={revTargetId}
            onChange={(e) => {
              const id = e.target.value;
              setRevTargetId(id);
              const found = eligibleReversalTargets.find((item) => item.id === id);
              if (found) {
                setRevAmountInput(centsToInputValue(found.info.reversibleCents));
              }
            }}
          >
            <option value="">Selecione um lançamento...</option>
            {eligibleReversalTargets.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </SelectField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField
              id="rev-amount"
              label="Valor a estornar (R$)"
              required
              disabled={Boolean(selectedReversalInfo?.requiresFullAmount)}
              value={revAmountInput}
              onChange={(e) => setRevAmountInput(e.target.value)}
            />
            <InputField
              id="rev-date"
              label="Data do estorno"
              type="date"
              required
              value={revDate}
              onChange={(e) => setRevDate(e.target.value)}
            />
          </div>

          <TextareaField
            id="rev-reason"
            label="Justificativa obrigatória do estorno"
            required
            rows={2}
            value={revReason}
            onChange={(e) => setRevReason(e.target.value)}
            placeholder="Descreva o motivo do estorno (mínimo 5 caracteres)"
          />

          <label className="flex items-start gap-2.5 text-xs text-[#172B3A] bg-amber-50 border border-amber-200 rounded-lg p-3 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={revConfirmed}
              onChange={(e) => setRevConfirmed(e.target.checked)}
            />
            <span>
              Confirmo o estorno compensatório acima e estou ciente de que o título/parcela
              associado voltará a refletir o saldo em aberto correspondente.
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setReversalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger" disabled={revSaving || !revConfirmed}>
              {revSaving ? 'Estornando...' : 'Confirmar estorno'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
