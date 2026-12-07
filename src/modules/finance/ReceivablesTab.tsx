import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Eye,
  HandCoins,
  Plus,
  Search,
  XCircle,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  centsToInputValue,
  formatBasisPointsPct,
  formatCentsBRL,
  parseCurrencyInputToCents,
  parsePctInputToBasisPoints,
} from '@/src/domain/financialMath';
import {
  computeCardReceiptAmounts,
  computeDelinquencyAging,
  computeReceivableTotals,
  getPendingCardSettlementsTotalCents,
} from '@/src/domain/receivablesRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addDaysToIsoDate, formatIsoDatePtBr, getTodayIsoDate } from '@/src/lib/date';
import {
  CARD_SETTLEMENT_STATUS_LABELS,
  RECEIVABLE_ORIGIN_LABELS,
  RECEIVABLE_STATUS_LABELS,
} from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import {
  CardSettlementRecord,
  ReceivableInstallment,
  ReceivableTitle,
  ReceivableTitleStatus,
} from '@/src/types/models';
import { ReceivableFormModal } from './ReceivableFormModal';

type SubView = 'titles' | 'card_settlements' | 'delinquency';

export function ReceivablesTab() {
  const { snapshot, refresh } = useClinicData();
  const { session } = useSession();
  const { showToast } = useToast();

  const [subView, setSubView] = useState<SubView>('titles');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ReceivableTitleStatus>('all');
  const [createOpen, setCreateOpen] = useState(false);

  const [detailTitle, setDetailTitle] = useState<ReceivableTitle | null>(null);

  // Receipt modal state
  const [receiptTarget, setReceiptTarget] = useState<{
    title: ReceivableTitle;
    installment: ReceivableInstallment;
  } | null>(null);
  const [recPaymentMethodId, setRecPaymentMethodId] = useState('');
  const [recAccountId, setRecAccountId] = useState('');
  const [recDate, setRecDate] = useState('');
  const [recAmountInput, setRecAmountInput] = useState('');
  const [recFeeInput, setRecFeeInput] = useState('0,00');
  const [recExpectedSettlementDate, setRecExpectedSettlementDate] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recSaving, setRecSaving] = useState(false);

  // Settle card modal state
  const [settleTarget, setSettleTarget] = useState<CardSettlementRecord | null>(null);
  const [settleDate, setSettleDate] = useState('');
  const [settleAccountId, setSettleAccountId] = useState('');
  const [settleNetInput, setSettleNetInput] = useState('');
  const [settleNotes, setSettleNotes] = useState('');
  const [settleSaving, setSettleSaving] = useState(false);

  // Cancel title modal
  const [cancelTarget, setCancelTarget] = useState<ReceivableTitle | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelSaving, setCancelSaving] = useState(false);

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);
  const titles = snapshot?.receivableTitles ?? [];
  const cardSettlements = snapshot?.cardSettlements ?? [];
  const patientsMap = useMemo(
    () => new Map((snapshot?.patients ?? []).map((p) => [p.id, p])),
    [snapshot]
  );
  const categoriesMap = useMemo(
    () => new Map((snapshot?.financialCategories ?? []).map((c) => [c.id, c])),
    [snapshot]
  );
  const accountsMap = useMemo(
    () => new Map((snapshot?.financialAccounts ?? []).map((a) => [a.id, a])),
    [snapshot]
  );
  const methodsMap = useMemo(
    () => new Map((snapshot?.paymentMethods ?? []).map((m) => [m.id, m])),
    [snapshot]
  );

  const kpis = useMemo(() => {
    let totalOpenCents = 0;
    let totalReceivedGrossCents = 0;
    for (const t of titles) {
      const tot = computeReceivableTotals(t, todayIso);
      totalOpenCents += tot.pendingCents;
      totalReceivedGrossCents += tot.paidCents;
    }
    const aging = computeDelinquencyAging(titles, todayIso);
    const pendingCardCents = getPendingCardSettlementsTotalCents(cardSettlements);
    return {
      totalOpenCents,
      totalReceivedGrossCents,
      aging,
      pendingCardCents,
    };
  }, [titles, cardSettlements, todayIso]);

  const filteredTitles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return titles.filter((t) => {
      const tot = computeReceivableTotals(t, todayIso);
      if (statusFilter !== 'all' && tot.derivedStatus !== statusFilter) return false;
      if (!q) return true;
      const patient = t.patientId ? patientsMap.get(t.patientId) : undefined;
      return (
        t.description.toLowerCase().includes(q) ||
        (patient?.fullName.toLowerCase().includes(q) ?? false) ||
        (patient?.internalCode.toLowerCase().includes(q) ?? false)
      );
    });
  }, [titles, statusFilter, search, todayIso, patientsMap]);

  if (!snapshot) return null;

  const liveDetailTitle = detailTitle
    ? titles.find((t) => t.id === detailTitle.id) ?? detailTitle
    : null;

  const openReceiptModal = (title: ReceivableTitle, inst: ReceivableInstallment) => {
    const remaining = Math.max(0, inst.amountCents - inst.paidAmountCents);
    const defaultPm =
      snapshot.paymentMethods.find((m) => m.id === title.paymentMethodId && m.active) ??
      snapshot.paymentMethods.find((m) => m.active);
    const defaultAcc =
      snapshot.financialAccounts.find((a) => a.id === defaultPm?.defaultAccountId && a.active) ??
      snapshot.financialAccounts.find((a) => a.active);

    setReceiptTarget({ title, installment: inst });
    setRecPaymentMethodId(defaultPm?.id ?? '');
    setRecAccountId(defaultAcc?.id ?? '');
    setRecDate(todayIso);
    setRecAmountInput(centsToInputValue(remaining));
    setRecFeeInput(
      defaultPm ? (defaultPm.defaultFeeBp / 100).toFixed(2).replace('.', ',') : '0,00'
    );
    setRecExpectedSettlementDate(
      defaultPm
        ? addDaysToIsoDate(todayIso, defaultPm.defaultSettlementDays || 0)
        : todayIso
    );
    setRecNotes('');
  };

  const selectedRecPm = methodsMap.get(recPaymentMethodId);
  const parsedRecAmount = parseCurrencyInputToCents(recAmountInput) ?? 0;
  const parsedRecFeeBp = parsePctInputToBasisPoints(recFeeInput) ?? 0;
  const cardPreview = selectedRecPm?.requiresCardSettlement
    ? computeCardReceiptAmounts(parsedRecAmount, parsedRecFeeBp)
    : null;

  const handlePaymentMethodChange = (pmId: string) => {
    setRecPaymentMethodId(pmId);
    const pm = methodsMap.get(pmId);
    if (!pm) return;
    setRecFeeInput((pm.defaultFeeBp / 100).toFixed(2).replace('.', ','));
    setRecExpectedSettlementDate(
      addDaysToIsoDate(recDate || todayIso, pm.defaultSettlementDays || 0)
    );
    if (pm.defaultAccountId) {
      setRecAccountId(pm.defaultAccountId);
    }
  };

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptTarget) return;
    const amountCents = parseCurrencyInputToCents(recAmountInput, { allowZero: false });
    if (amountCents === null) {
      showToast({ variant: 'error', title: 'Valor inválido' });
      return;
    }

    const currentProf = snapshot.professionals.find((p) => p.id === session?.professionalId);
    setRecSaving(true);
    const res = await clinicService.registerReceivableReceipt(
      {
        receivableTitleId: receiptTarget.title.id,
        installmentId: receiptTarget.installment.id,
        paymentMethodId: recPaymentMethodId,
        financialAccountId: recAccountId,
        receivedAt: recDate,
        amountCents,
        operatorFeeBp: selectedRecPm?.requiresCardSettlement ? parsedRecFeeBp : 0,
        expectedSettlementDate: selectedRecPm?.requiresCardSettlement
          ? recExpectedSettlementDate
          : undefined,
        notes: recNotes,
      },
      { userId: session?.userId, name: currentProf?.name ?? 'Operador Demo' }
    );
    setRecSaving(false);

    if (!res.ok) {
      showToast({ variant: 'error', title: 'Recebimento recusado', description: res.error });
      return;
    }

    await refresh();
    setReceiptTarget(null);
    showToast({
      variant: 'success',
      title: selectedRecPm?.requiresCardSettlement
        ? 'Recebimento em cartão registrado (a liquidar)'
        : 'Recebimento registrado no caixa/banco',
      description: selectedRecPm?.requiresCardSettlement
        ? 'A parcela foi baixada e o valor líquido ficará pendente até a liquidação na conta destino.'
        : 'Movimentação de entrada registrada imediatamente na conta selecionada.',
    });
  };

  const openSettleModal = (settlement: CardSettlementRecord) => {
    setSettleTarget(settlement);
    setSettleDate(todayIso);
    setSettleAccountId(settlement.destinationAccountId);
    setSettleNetInput(centsToInputValue(settlement.expectedNetAmountCents));
    setSettleNotes('');
  };

  const handleConfirmSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTarget) return;
    const netCents = parseCurrencyInputToCents(settleNetInput, { allowZero: false });
    if (netCents === null) {
      showToast({ variant: 'error', title: 'Valor líquido inválido' });
      return;
    }

    const currentProf = snapshot.professionals.find((p) => p.id === session?.professionalId);
    setSettleSaving(true);
    const res = await clinicService.settleCardSettlement(
      {
        cardSettlementId: settleTarget.id,
        actualSettlementDate: settleDate,
        destinationAccountId: settleAccountId,
        settledNetAmountCents: netCents,
        notes: settleNotes,
      },
      { userId: session?.userId, name: currentProf?.name ?? 'Operador Demo' }
    );
    setSettleSaving(false);

    if (!res.ok) {
      showToast({ variant: 'error', title: 'Liquidação recusada', description: res.error });
      return;
    }

    await refresh();
    setSettleTarget(null);
    showToast({
      variant: 'success',
      title: 'Recebível de cartão liquidado',
      description: `Valor líquido de ${formatCentsBRL(netCents)} creditado na conta bancária destino.`,
    });
  };

  const handleConfirmCancelTitle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelSaving(true);
    const res = await clinicService.cancelReceivableTitle(cancelTarget.id, cancelReason);
    setCancelSaving(false);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Não foi possível cancelar', description: res.error });
      return;
    }
    await refresh();
    setCancelTarget(null);
    setCancelReason('');
    showToast({ variant: 'info', title: 'Título a receber cancelado' });
  };

  return (
    <div className="space-y-6">
      {/* Header & Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#142D40]">Contas a receber</h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Títulos parcelados, recebimentos parciais/totais, liquidação de cartões e
            acompanhamento de inadimplência.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => setCreateOpen(true)}
          icon={<Plus className="w-4 h-4" />}
        >
          Novo título a receber
        </Button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Saldo a receber (em aberto)
          </div>
          <div className="mt-1 text-xl font-semibold text-[#142D40] font-mono tabular-nums">
            {formatCentsBRL(kpis.totalOpenCents)}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">
            {titles.length} título(s) cadastrado(s)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Inadimplência (vencidos)
          </div>
          <div className="mt-1 text-xl font-semibold text-red-700 font-mono tabular-nums">
            {formatCentsBRL(kpis.aging.totalOverdueCents)}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">
            {kpis.aging.overdueTitlesCount} título(s) vencido(s)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Cartões a liquidar (líquido prev.)
          </div>
          <div className="mt-1 text-xl font-semibold text-amber-800 font-mono tabular-nums">
            {formatCentsBRL(kpis.pendingCardCents)}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">
            Não compõe saldo bancário até liquidação
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Total baixado (bruto)
          </div>
          <div className="mt-1 text-xl font-semibold text-emerald-700 font-mono tabular-nums">
            {formatCentsBRL(kpis.totalReceivedGrossCents)}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">
            Soma de parcelas liquidadas/recebidas
          </div>
        </div>
      </div>

      {/* Sub-view Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setSubView('titles')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            subView === 'titles'
              ? 'bg-[#142D40] text-white'
              : 'bg-white border border-slate-200 text-[#64748B] hover:text-[#172B3A]'
          }`}
        >
          Títulos e parcelas ({titles.length})
        </button>
        <button
          type="button"
          onClick={() => setSubView('card_settlements')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            subView === 'card_settlements'
              ? 'bg-[#142D40] text-white'
              : 'bg-white border border-slate-200 text-[#64748B] hover:text-[#172B3A]'
          }`}
        >
          Liquidação de cartões (
          {cardSettlements.filter((s) => s.status === 'pendente').length} pendente(s))
        </button>
        <button
          type="button"
          onClick={() => setSubView('delinquency')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            subView === 'delinquency'
              ? 'bg-[#142D40] text-white'
              : 'bg-white border border-slate-200 text-[#64748B] hover:text-[#172B3A]'
          }`}
        >
          Inadimplência e faixas de atraso
        </button>
      </div>

      {/* View 1: Titles */}
      {subView === 'titles' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por descrição, paciente ou código..."
                aria-label="Buscar títulos a receber"
                className="h-9 w-full pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-xs text-[#172B3A] focus:outline-none focus:border-[#24677D]"
              />
            </div>
            <select
              aria-label="Filtrar por situação"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ReceivableTitleStatus)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-[#172B3A]"
            >
              <option value="all">Todas as situações</option>
              {Object.entries(RECEIVABLE_STATUS_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {filteredTitles.length === 0 ? (
            <EmptyState
              icon={<HandCoins className="w-5 h-5" />}
              title="Nenhum título encontrado"
              description="Ajuste os filtros ou cadastre um novo título a receber."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[#64748B] font-semibold">
                      <th className="py-3 px-4">Descrição / Origem</th>
                      <th className="py-3 px-4">Paciente</th>
                      <th className="py-3 px-4">Categoria</th>
                      <th className="py-3 px-4">Venc. inicial</th>
                      <th className="py-3 px-4 text-right">Líquido</th>
                      <th className="py-3 px-4 text-right">Pendente</th>
                      <th className="py-3 px-4">Situação</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTitles.map((title) => {
                      const patient = title.patientId ? patientsMap.get(title.patientId) : undefined;
                      const cat = categoriesMap.get(title.categoryId);
                      const tot = computeReceivableTotals(title, todayIso);
                      const firstOpenInst = title.installments.find(
                        (i) => i.paidAmountCents < i.amountCents
                      );
                      const statusColor =
                        tot.derivedStatus === 'recebida'
                          ? 'text-emerald-700'
                          : tot.derivedStatus === 'vencida'
                            ? 'text-red-700 font-semibold'
                            : tot.derivedStatus === 'parcial'
                              ? 'text-amber-700 font-medium'
                              : tot.derivedStatus === 'cancelada'
                                ? 'text-slate-400'
                                : 'text-[#24677D] font-medium';

                      return (
                        <tr key={title.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-[#172B3A]">{title.description}</div>
                            <div className="text-[11px] text-[#64748B]">
                              {RECEIVABLE_ORIGIN_LABELS[title.origin]} ·{' '}
                              {title.installments.length} parcela(s)
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[#172B3A]">
                            {patient ? `${patient.fullName}` : '—'}
                          </td>
                          <td className="py-3 px-4 text-[#64748B]">{cat?.name ?? '—'}</td>
                          <td className="py-3 px-4 font-mono tabular-nums text-[#64748B]">
                            {formatIsoDatePtBr(title.dueDate)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172B3A]">
                            {formatCentsBRL(title.netAmountCents)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#142D40]">
                            {formatCentsBRL(tot.pendingCents)}
                          </td>
                          <td className={`py-3 px-4 ${statusColor}`}>
                            {RECEIVABLE_STATUS_LABELS[tot.derivedStatus]}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              {firstOpenInst && tot.derivedStatus !== 'cancelada' && (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() => openReceiptModal(title, firstOpenInst)}
                                >
                                  Receber
                                </Button>
                              )}
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setDetailTitle(title)}
                                icon={<Eye className="w-3.5 h-3.5" />}
                              >
                                Parcelas
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* View 2: Card Settlements */}
      {subView === 'card_settlements' && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-[#F4F7FA] border border-slate-200 text-xs text-[#172B3A]">
            Vendas em cartão de débito ou crédito baixam o título do paciente no momento do
            atendimento, mas <strong>não</strong> entram no saldo bancário disponível até que a
            liquidação seja confirmada abaixo (com desconto único da taxa da operadora).
          </div>

          {cardSettlements.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="w-5 h-5" />}
              title="Nenhuma venda em cartão registrada"
              description="Recebimentos via cartão aparecerão aqui para controle de taxas e liquidação."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[#64748B] font-semibold">
                      <th className="py-3 px-4">Data venda / Prev. liq.</th>
                      <th className="py-3 px-4">Meio / Conta destino</th>
                      <th className="py-3 px-4 text-right">Bruto</th>
                      <th className="py-3 px-4 text-right">Taxa</th>
                      <th className="py-3 px-4 text-right">Líquido</th>
                      <th className="py-3 px-4">Situação</th>
                      <th className="py-3 px-4 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cardSettlements.map((cs) => {
                      const pm = methodsMap.get(cs.paymentMethodId);
                      const destAcc = accountsMap.get(cs.destinationAccountId);
                      return (
                        <tr key={cs.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono tabular-nums">
                            <div className="text-[#172B3A] font-medium">
                              Venda: {formatIsoDatePtBr(cs.transactionDate)}
                            </div>
                            <div className="text-[11px] text-[#64748B]">
                              Prev.: {formatIsoDatePtBr(cs.expectedSettlementDate)}
                              {cs.actualSettlementDate
                                ? ` · Liq.: ${formatIsoDatePtBr(cs.actualSettlementDate)}`
                                : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#172B3A]">{pm?.name ?? 'Cartão'}</div>
                            <div className="text-[11px] text-[#64748B]">
                              Destino: {destAcc?.name ?? 'Conta bancária'}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172B3A]">
                            {formatCentsBRL(cs.grossAmountCents)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-[#64748B]">
                            {formatCentsBRL(cs.operatorFeeCents)} (
                            {formatBasisPointsPct(cs.operatorFeeBp)})
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#142D40]">
                            {formatCentsBRL(cs.settledNetAmountCents ?? cs.expectedNetAmountCents)}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={
                                cs.status === 'liquidada'
                                  ? 'text-emerald-700 font-medium'
                                  : cs.status === 'estornada'
                                    ? 'text-red-700 font-medium'
                                    : 'text-amber-800 font-medium'
                              }
                            >
                              {CARD_SETTLEMENT_STATUS_LABELS[cs.status]}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            {cs.status === 'pendente' ? (
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => openSettleModal(cs)}
                                icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                              >
                                Liquidar no banco
                              </Button>
                            ) : (
                              <span className="text-[11px] text-[#64748B]">Concluída</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* View 3: Delinquency Aging */}
      {subView === 'delinquency' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {kpis.aging.buckets.map((bucket) => (
              <div
                key={bucket.key}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-1"
              >
                <div className="text-[11px] font-semibold text-[#64748B] uppercase">
                  {bucket.label}
                </div>
                <div className="text-lg font-semibold text-red-700 font-mono tabular-nums">
                  {formatCentsBRL(bucket.pendingCents)}
                </div>
                <div className="text-[11px] text-[#64748B]">
                  {bucket.installmentsCount} parcela(s) em atraso
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-[#F4F7FA]">
              <h3 className="text-xs font-semibold text-[#142D40]">
                Pacientes com parcelas vencidas ({kpis.aging.overdueByPatient.length})
              </h3>
            </div>
            {kpis.aging.overdueByPatient.length === 0 ? (
              <div className="p-6 text-xs text-[#64748B]">
                Nenhum paciente com parcelas em atraso na data de referência ({formatIsoDatePtBr(todayIso)}).
              </div>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {kpis.aging.overdueByPatient.map((row) => {
                  const patient = patientsMap.get(row.patientId);
                  return (
                    <div
                      key={row.patientId}
                      className="px-4 py-3 flex items-center justify-between gap-4"
                    >
                      <div>
                        <div className="font-semibold text-[#172B3A]">
                          {patient ? `${patient.fullName} (${patient.internalCode})` : 'Paciente'}
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          {row.overdueInstallments} parcela(s) vencida(s) · maior atraso:{' '}
                          <span className="font-mono tabular-nums">{row.maxDaysOverdue}</span> dia(s)
                        </div>
                      </div>
                      <div className="font-mono tabular-nums font-semibold text-red-700">
                        {formatCentsBRL(row.overdueCents)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Receivable Modal */}
      <ReceivableFormModal open={createOpen} onClose={() => setCreateOpen(false)} />

      {/* Title Detail & Installments Modal */}
      <Modal
        open={Boolean(liveDetailTitle)}
        onClose={() => setDetailTitle(null)}
        title={liveDetailTitle?.description ?? 'Detalhes do título'}
        subtitle={
          liveDetailTitle
            ? `Emitido em ${formatIsoDatePtBr(liveDetailTitle.issueDate)} · Líquido ${formatCentsBRL(liveDetailTitle.netAmountCents)}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {liveDetailTitle && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-lg bg-[#F4F7FA] border border-slate-200">
              <div>
                <span className="text-[#64748B] block">Bruto</span>
                <span className="font-mono tabular-nums font-semibold text-[#172B3A]">
                  {formatCentsBRL(liveDetailTitle.grossAmountCents)}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block">Desconto</span>
                <span className="font-mono tabular-nums text-[#172B3A]">
                  {formatCentsBRL(liveDetailTitle.discountCents)}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block">Acréscimo</span>
                <span className="font-mono tabular-nums text-[#172B3A]">
                  {formatCentsBRL(liveDetailTitle.additionCents)}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block">Líquido</span>
                <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                  {formatCentsBRL(liveDetailTitle.netAmountCents)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="font-semibold text-[#142D40]">
                Parcelas ({liveDetailTitle.installments.length})
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {liveDetailTitle.installments.map((inst) => {
                  const remaining = Math.max(0, inst.amountCents - inst.paidAmountCents);
                  return (
                    <div
                      key={inst.id}
                      className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white"
                    >
                      <div className="space-y-0.5">
                        <div className="font-semibold text-[#172B3A] font-mono tabular-nums">
                          Parcela {inst.installmentNumber}/{inst.totalInstallments} · Vencimento{' '}
                          {formatIsoDatePtBr(inst.dueDate)}
                        </div>
                        <div className="text-[11px] text-[#64748B] font-mono tabular-nums">
                          Valor: {formatCentsBRL(inst.amountCents)} · Pago:{' '}
                          {formatCentsBRL(inst.paidAmountCents)} · Pendente:{' '}
                          {formatCentsBRL(remaining)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-medium text-[#142D40]">
                          {RECEIVABLE_STATUS_LABELS[inst.status] ?? inst.status}
                        </span>
                        {remaining > 0 && liveDetailTitle.status !== 'cancelada' && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => openReceiptModal(liveDetailTitle, inst)}
                          >
                            Registrar recebimento
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              {liveDetailTitle.status !== 'cancelada' &&
              liveDetailTitle.installments.every((i) => i.paidAmountCents === 0) ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setCancelTarget(liveDetailTitle);
                    setDetailTitle(null);
                  }}
                  icon={<XCircle className="w-3.5 h-3.5" />}
                >
                  Cancelar título
                </Button>
              ) : (
                <span className="text-[11px] text-[#64748B]">
                  {liveDetailTitle.canceledAt
                    ? `Cancelado: ${liveDetailTitle.cancelReason}`
                    : 'Títulos com recebimentos exigem estorno antes do cancelamento.'}
                </span>
              )}
              <Button variant="secondary" size="sm" onClick={() => setDetailTitle(null)}>
                Fechar
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Register Receipt Modal */}
      <Modal
        open={Boolean(receiptTarget)}
        onClose={() => setReceiptTarget(null)}
        title="Registrar recebimento de parcela"
        subtitle={
          receiptTarget
            ? `${receiptTarget.title.description} · Parcela ${receiptTarget.installment.installmentNumber}/${receiptTarget.installment.totalInstallments}`
            : undefined
        }
        maxWidthClass="max-w-lg"
      >
        {receiptTarget && (
          <form onSubmit={(e) => void handleSaveReceipt(e)} className="space-y-4">
            <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs flex justify-between">
              <span className="text-[#64748B]">Saldo pendente da parcela:</span>
              <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                {formatCentsBRL(
                  Math.max(
                    0,
                    receiptTarget.installment.amountCents -
                      receiptTarget.installment.paidAmountCents
                  )
                )}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SelectField
                id="rr-pm"
                label="Meio de pagamento"
                required
                value={recPaymentMethodId}
                onChange={(e) => handlePaymentMethodChange(e.target.value)}
              >
                {snapshot.paymentMethods
                  .filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </SelectField>

              <SelectField
                id="rr-acc"
                label={
                  selectedRecPm?.requiresCardSettlement
                    ? 'Conta destino após liquidação'
                    : 'Conta financeira de entrada'
                }
                required
                value={recAccountId}
                onChange={(e) => setRecAccountId(e.target.value)}
              >
                {snapshot.financialAccounts
                  .filter((a) => a.active)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </SelectField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <InputField
                id="rr-date"
                label="Data do recebimento"
                type="date"
                required
                value={recDate}
                onChange={(e) => setRecDate(e.target.value)}
              />
              <InputField
                id="rr-amt"
                label="Valor recebido (R$)"
                required
                value={recAmountInput}
                onChange={(e) => setRecAmountInput(e.target.value)}
                hint="Permite recebimento parcial."
              />
            </div>

            {selectedRecPm?.requiresCardSettlement && (
              <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50/70 space-y-3 text-xs">
                <div className="flex items-start gap-2 text-amber-950 font-medium">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    Meio com liquidação de cartão: o saldo bancário disponível não será creditado
                    agora. O valor ficará em "Cartões a liquidar" até confirmação.
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <InputField
                    id="rr-fee"
                    label="Taxa da operadora (%)"
                    value={recFeeInput}
                    onChange={(e) => setRecFeeInput(e.target.value)}
                  />
                  <InputField
                    id="rr-exp-date"
                    label="Liquidação prevista"
                    type="date"
                    value={recExpectedSettlementDate}
                    onChange={(e) => setRecExpectedSettlementDate(e.target.value)}
                  />
                </div>
                {cardPreview && (
                  <div className="font-mono tabular-nums text-[11px] text-amber-900">
                    Taxa estimada: {formatCentsBRL(cardPreview.feeCents)} · Líquido previsto:{' '}
                    <strong>{formatCentsBRL(cardPreview.netCents)}</strong>
                  </div>
                )}
              </div>
            )}

            <TextareaField
              id="rr-notes"
              label="Observações"
              rows={2}
              value={recNotes}
              onChange={(e) => setRecNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <Button variant="secondary" type="button" onClick={() => setReceiptTarget(null)}>
                Cancelar
              </Button>
              <Button variant="primary" type="submit" disabled={recSaving}>
                {recSaving ? 'Registrando...' : 'Confirmar recebimento'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Settle Card Modal */}
      <Modal
        open={Boolean(settleTarget)}
        onClose={() => setSettleTarget(null)}
        title="Liquidar recebível de cartão"
        subtitle="Confirma a entrada do valor líquido na conta bancária destino sem duplicar taxas."
        maxWidthClass="max-w-md"
      >
        {settleTarget && (
          <form onSubmit={(e) => void handleConfirmSettle(e)} className="space-y-4">
            <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs space-y-1 font-mono tabular-nums">
              <div>Bruto da venda: {formatCentsBRL(settleTarget.grossAmountCents)}</div>
              <div>
                Taxa prevista ({formatBasisPointsPct(settleTarget.operatorFeeBp)}):{' '}
                {formatCentsBRL(settleTarget.operatorFeeCents)}
              </div>
              <div className="font-semibold text-[#142D40]">
                Líquido esperado: {formatCentsBRL(settleTarget.expectedNetAmountCents)}
              </div>
            </div>

            <InputField
              id="cs-date"
              label="Data efetiva da liquidação"
              type="date"
              required
              value={settleDate}
              onChange={(e) => setSettleDate(e.target.value)}
            />

            <SelectField
              id="cs-acc"
              label="Conta bancária / destino"
              required
              value={settleAccountId}
              onChange={(e) => setSettleAccountId(e.target.value)}
            >
              {snapshot.financialAccounts
                .filter((a) => a.active && a.type !== 'cartao_recebimento')
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </SelectField>

            <InputField
              id="cs-net"
              label="Valor líquido creditado (R$)"
              required
              value={settleNetInput}
              onChange={(e) => setSettleNetInput(e.target.value)}
            />

            <TextareaField
              id="cs-notes"
              label="Observações"
              rows={2}
              value={settleNotes}
              onChange={(e) => setSettleNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <Button variant="secondary" type="button" onClick={() => setSettleTarget(null)}>
                Cancelar
              </Button>
              <Button variant="primary" type="submit" disabled={settleSaving}>
                {settleSaving ? 'Liquidando...' : 'Confirmar liquidação'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Cancel Title Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancelar título a receber"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleConfirmCancelTitle(e)} className="space-y-4">
          <TextareaField
            id="rt-cancel-reason"
            label="Motivo do cancelamento"
            required
            rows={3}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Descreva o motivo do cancelamento deste título..."
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button variant="secondary" type="button" onClick={() => setCancelTarget(null)}>
              Voltar
            </Button>
            <Button variant="danger" type="submit" disabled={cancelSaving}>
              Confirmar cancelamento
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
