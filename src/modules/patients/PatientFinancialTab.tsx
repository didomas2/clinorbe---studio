import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRightCircle,
  ExternalLink,
  FileSpreadsheet,
  HandCoins,
  Plus,
  Printer,
  Wallet,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDatePtBr, getTodayIsoDate } from '@/src/lib/date';
import {
  BUDGET_STATUS_LABELS,
  RECEIVABLE_ORIGIN_LABELS,
  RECEIVABLE_STATUS_LABELS,
} from '@/src/lib/locale';
import { BudgetConvertModal } from '@/src/modules/finance/BudgetConvertModal';
import { BudgetFormModal } from '@/src/modules/finance/BudgetFormModal';
import { BudgetPrintPreview } from '@/src/modules/finance/BudgetPrintPreview';
import { ReceivableFormModal } from '@/src/modules/finance/ReceivableFormModal';
import { Budget, Patient } from '@/src/types/models';

interface PatientFinancialTabProps {
  patient: Patient;
}

export function PatientFinancialTab({ patient }: PatientFinancialTabProps) {
  const { snapshot } = useClinicData();
  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [printBudget, setPrintBudget] = useState<Budget | null>(null);
  const [convertBudget, setConvertBudget] = useState<Budget | null>(null);
  const [receivableModalOpen, setReceivableModalOpen] = useState(false);

  const patientBudgets = useMemo(
    () =>
      (snapshot?.budgets ?? [])
        .filter((b) => b.patientId === patient.id)
        .sort((a, b) => b.issueDate.localeCompare(a.issueDate)),
    [snapshot, patient.id]
  );

  const patientReceivables = useMemo(
    () =>
      (snapshot?.receivableTitles ?? [])
        .filter((r) => r.patientId === patient.id)
        .sort((a, b) => b.issueDate.localeCompare(a.issueDate)),
    [snapshot, patient.id]
  );

  const patientTitleIds = useMemo(
    () => new Set(patientReceivables.map((t) => t.id)),
    [patientReceivables]
  );

  const patientReceipts = useMemo(
    () =>
      (snapshot?.receiptRecords ?? [])
        .filter((rec) => patientTitleIds.has(rec.receivableTitleId))
        .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
    [snapshot, patientTitleIds]
  );

  const pmMap = useMemo(
    () => new Map((snapshot?.paymentMethods ?? []).map((pm) => [pm.id, pm])),
    [snapshot]
  );
  const titleMap = useMemo(
    () => new Map(patientReceivables.map((t) => [t.id, t])),
    [patientReceivables]
  );

  const summary = useMemo(() => {
    let contractedNetCents = 0;
    let openPendingCents = 0;
    let overdueCents = 0;

    for (const title of patientReceivables) {
      if (title.status === 'cancelada') continue;
      contractedNetCents += title.netAmountCents;
      for (const inst of title.installments) {
        const pending = Math.max(0, inst.amountCents - inst.paidAmountCents);
        if (pending > 0) {
          openPendingCents += pending;
          if (inst.dueDate < todayIso) {
            overdueCents += pending;
          }
        }
      }
    }

    const totalReceivedCents = patientReceipts.reduce(
      (sum, rec) => sum + Math.max(0, rec.grossAmountCents - rec.reversedAmountCents),
      0
    );

    return {
      budgetsCount: patientBudgets.length,
      contractedNetCents,
      totalReceivedCents,
      openPendingCents,
      overdueCents,
    };
  }, [patientBudgets.length, patientReceivables, patientReceipts, todayIso]);

  return (
    <div className="space-y-6">
      {/* Separation Notice & Quick Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#172B3A]">
            Financeiro individual — {patient.fullName}
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Visão administrativo-financeira isolada deste paciente, separada do prontuário clínico.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEditingBudget(null);
              setBudgetModalOpen(true);
            }}
            icon={<Plus className="w-3.5 h-3.5" />}
          >
            Novo orçamento
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setReceivableModalOpen(true)}
            icon={<HandCoins className="w-3.5 h-3.5" />}
          >
            Gerar conta a receber
          </Button>
          <Link to="/financeiro/receber">
            <Button variant="secondary" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />}>
              Abrir Contas a receber
            </Button>
          </Link>
        </div>
      </div>

      {/* Patient Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
            Total contratado (títulos ativos)
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#142D40]">
            {formatCentsBRL(summary.contractedNetCents)}
          </div>
          <p className="text-[11px] text-[#64748B]">{summary.budgetsCount} orçamento(s) registrado(s)</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
            Total já baixado (líq. estornos)
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-emerald-700">
            {formatCentsBRL(summary.totalReceivedCents)}
          </div>
          <p className="text-[11px] text-[#64748B]">{patientReceipts.length} recebimento(s)</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
            Saldo a receber
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#24677D]">
            {formatCentsBRL(summary.openPendingCents)}
          </div>
          <p className="text-[11px] text-[#64748B]">Parcelas em aberto ou vencidas</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
            Saldo em atraso
          </div>
          <div
            className={`text-lg font-bold font-mono tabular-nums ${
              summary.overdueCents > 0 ? 'text-red-700' : 'text-[#172B3A]'
            }`}
          >
            {formatCentsBRL(summary.overdueCents)}
          </div>
          <p className="text-[11px] text-[#64748B]">Vencimento anterior a hoje</p>
        </div>
      </div>

      {/* Patient Budgets */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#24677D]" />
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Orçamentos comerciais ({patientBudgets.length})
            </h3>
          </div>
        </div>

        {patientBudgets.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<FileSpreadsheet className="w-5 h-5" />}
              title="Nenhum orçamento para este paciente"
              description="Crie um orçamento comercial para propor procedimentos e converter em título a receber quando aceito."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                  <th className="py-2.5 px-4">Código / Data</th>
                  <th className="py-2.5 px-4">Título</th>
                  <th className="py-2.5 px-4">Situação</th>
                  <th className="py-2.5 px-4 text-right">Valor líquido</th>
                  <th className="py-2.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patientBudgets.map((b) => {
                  const canConvert =
                    !b.convertedReceivableTitleId &&
                    b.status !== 'cancelado' &&
                    b.status !== 'recusado' &&
                    b.status !== 'expirado';
                  return (
                    <tr key={b.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-[#142D40]">{b.code}</span>
                        <span className="block text-[11px] text-[#64748B]">
                          {formatIsoDatePtBr(b.issueDate)}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-[#172B3A]">
                        <div className="font-medium">{b.title}</div>
                        <div className="text-[11px] text-[#64748B]">{b.items.length} item(ns)</div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="text-[11px] font-medium text-[#172B3A]">
                          {BUDGET_STATUS_LABELS[b.status] ?? b.status}
                        </span>
                        {b.convertedReceivableTitleId && (
                          <span className="block text-[10px] text-emerald-700">
                            Convertido em título
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#142D40] whitespace-nowrap">
                        {formatCentsBRL(b.netTotalCents)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setPrintBudget(b)}
                            icon={<Printer className="w-3.5 h-3.5" />}
                          >
                            Imprimir
                          </Button>
                          {canConvert && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => setConvertBudget(b)}
                              icon={<ArrowRightCircle className="w-3.5 h-3.5" />}
                            >
                              Converter
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Patient Receivables & Installments */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HandCoins className="w-4 h-4 text-[#24677D]" />
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Títulos e parcelas a receber ({patientReceivables.length})
            </h3>
          </div>
        </div>

        {patientReceivables.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Wallet className="w-5 h-5" />}
              title="Nenhum título financeiro registrado"
              description="Este paciente ainda não possui lançamentos em Contas a receber."
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {patientReceivables.map((title) => {
              const paidTotal = title.installments.reduce((s, i) => s + i.paidAmountCents, 0);
              return (
                <div key={title.id} className="p-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[#142D40]">{title.description}</div>
                      <div className="text-[11px] text-[#64748B]">
                        Origem: {RECEIVABLE_ORIGIN_LABELS[title.origin] ?? title.origin} · Emissão{' '}
                        <span className="font-mono tabular-nums">
                          {formatIsoDatePtBr(title.issueDate)}
                        </span>{' '}
                        · Situação:{' '}
                        <strong className="text-[#172B3A]">
                          {RECEIVABLE_STATUS_LABELS[title.status] ?? title.status}
                        </strong>
                      </div>
                    </div>
                    <div className="text-left sm:text-right font-mono tabular-nums text-xs">
                      <div className="font-bold text-[#142D40]">
                        Líquido: {formatCentsBRL(title.netAmountCents)}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        Baixado: {formatCentsBRL(paidTotal)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {title.installments.map((inst) => {
                      const pending = Math.max(0, inst.amountCents - inst.paidAmountCents);
                      const isOverdue = pending > 0 && inst.dueDate < todayIso && title.status !== 'cancelada';
                      return (
                        <div
                          key={inst.id}
                          className={`rounded-lg border px-3 py-2 text-[11px] flex items-center justify-between gap-2 ${
                            isOverdue
                              ? 'border-red-200 bg-red-50/70'
                              : 'border-slate-200 bg-[#F4F7FA]'
                          }`}
                        >
                          <div>
                            <div className="font-semibold text-[#172B3A] font-mono tabular-nums">
                              Parc. {inst.installmentNumber}/{inst.totalInstallments} ·{' '}
                              {formatIsoDatePtBr(inst.dueDate)}
                            </div>
                            <div className="text-[#64748B]">
                              {RECEIVABLE_STATUS_LABELS[inst.status] ?? inst.status}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="font-semibold text-[#142D40]">
                              {formatCentsBRL(inst.amountCents)}
                            </div>
                            {pending > 0 && pending < inst.amountCents && (
                              <div className="text-[10px] text-amber-800">
                                Rest. {formatCentsBRL(pending)}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Patient Receipt History */}
      {patientReceipts.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Histórico de recebimentos ({patientReceipts.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                  <th className="py-2.5 px-4">Data</th>
                  <th className="py-2.5 px-4">Título</th>
                  <th className="py-2.5 px-4">Meio</th>
                  <th className="py-2.5 px-4 text-right">Valor bruto</th>
                  <th className="py-2.5 px-4 text-right">Estornado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patientReceipts.map((rec) => {
                  const title = titleMap.get(rec.receivableTitleId);
                  const pm = pmMap.get(rec.paymentMethodId);
                  return (
                    <tr key={rec.id}>
                      <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                        {formatIsoDatePtBr(rec.receivedAt)}
                      </td>
                      <td className="py-2.5 px-4 text-[#172B3A]">
                        {title?.description ?? 'Título a receber'}
                        {rec.isCardPendingSettlement && (
                          <span className="block text-[10px] text-amber-800">
                            Cartão aguardando liquidação bancária
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-[#64748B] whitespace-nowrap">
                        {pm?.name ?? '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                        {formatCentsBRL(rec.grossAmountCents)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-700 whitespace-nowrap">
                        {rec.reversedAmountCents > 0
                          ? formatCentsBRL(rec.reversedAmountCents)
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modals */}
      <BudgetFormModal
        open={budgetModalOpen}
        onClose={() => {
          setBudgetModalOpen(false);
          setEditingBudget(null);
        }}
        editingBudget={editingBudget}
        prefill={{ patientId: patient.id, professionalId: patient.referenceProfessionalId }}
      />

      <BudgetPrintPreview budget={printBudget} onClose={() => setPrintBudget(null)} />

      <BudgetConvertModal budget={convertBudget} onClose={() => setConvertBudget(null)} />

      <ReceivableFormModal
        open={receivableModalOpen}
        onClose={() => setReceivableModalOpen(false)}
        prefill={{
          origin: 'manual',
          patientId: patient.id,
          professionalId: patient.referenceProfessionalId,
          description: `Atendimento — ${patient.fullName}`,
        }}
      />
    </div>
  );
}
