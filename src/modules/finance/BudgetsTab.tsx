import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRightCircle,
  CheckCircle2,
  CopyPlus,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Printer,
  Search,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  computePartialAcceptanceTotals,
  isBudgetEditable,
} from '@/src/domain/budgetRules';
import { formatCentsBRL } from '@/src/domain/financialMath';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { BUDGET_STATUS_LABELS } from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import { Budget, BudgetStatus } from '@/src/types/models';
import { BudgetConvertModal } from './BudgetConvertModal';
import { BudgetFormModal } from './BudgetFormModal';
import { BudgetPrintPreview } from './BudgetPrintPreview';

const BUDGET_STATUS_BADGE: Record<BudgetStatus, string> = {
  rascunho: 'bg-slate-100 text-[#172B3A] border-slate-300',
  apresentado: 'bg-sky-50 text-[#24677D] border-sky-200',
  em_negociacao: 'bg-amber-50 text-amber-900 border-amber-300',
  aceito: 'bg-emerald-50 text-emerald-900 border-emerald-300',
  recusado: 'bg-red-50 text-red-800 border-red-200',
  expirado: 'bg-orange-50 text-orange-900 border-orange-200',
  cancelado: 'bg-slate-100 text-slate-600 border-slate-300',
};

export function BudgetsTab() {
  const { snapshot, refresh } = useClinicData();
  const { effectivePermissions, hasPermission } = useSession();
  const canManageBudgets = hasPermission('finance.manage_budgets');
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BudgetStatus>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [printBudget, setPrintBudget] = useState<Budget | null>(null);
  const [convertBudget, setConvertBudget] = useState<Budget | null>(null);

  // Partial / full acceptance modal state
  const [acceptingBudget, setAcceptingBudget] = useState<Budget | null>(null);
  const [acceptSelectedItemIds, setAcceptSelectedItemIds] = useState<string[]>([]);
  const [acceptLegalName, setAcceptLegalName] = useState('');
  const [acceptLegalContact, setAcceptLegalContact] = useState('');
  const [acceptFinancialName, setAcceptFinancialName] = useState('');
  const [acceptFinancialContact, setAcceptFinancialContact] = useState('');
  const [acceptFinancialRelation, setAcceptFinancialRelation] = useState('');
  const [acceptBusy, setAcceptBusy] = useState(false);

  const budgets = snapshot?.budgets ?? [];
  const patients = snapshot?.patients ?? [];
  const professionals = snapshot?.professionals ?? [];
  const receivableTitles = snapshot?.receivableTitles ?? [];

  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);
  const profMap = useMemo(() => new Map(professionals.map((p) => [p.id, p])), [professionals]);
  const receivableMap = useMemo(
    () => new Map(receivableTitles.map((r) => [r.id, r])),
    [receivableTitles]
  );
  const contractsByBudget = useMemo(() => {
    const map = new Map<string, number>();
    for (const doc of snapshot?.clinicalDocuments ?? []) {
      if (doc.category === 'service_agreement' && doc.budgetId) {
        map.set(doc.budgetId, (map.get(doc.budgetId) ?? 0) + 1);
      }
    }
    return map;
  }, [snapshot?.clinicalDocuments]);

  const kpis = useMemo(() => {
    const activeOpen = budgets.filter(
      (b) =>
        !b.supersededByBudgetId &&
        (b.status === 'rascunho' || b.status === 'apresentado' || b.status === 'em_negociacao')
    );
    const openTotalCents = activeOpen.reduce((sum, b) => sum + b.netTotalCents, 0);
    const acceptedOrConverted = budgets.filter(
      (b) => b.status === 'aceito' || Boolean(b.convertedReceivableTitleId)
    );
    const convertedCount = budgets.filter((b) => Boolean(b.convertedReceivableTitleId)).length;
    const validDenominator = budgets.filter(
      (b) => b.status !== 'cancelado' && !b.supersededByBudgetId
    ).length;
    const conversionPct =
      validDenominator > 0 ? Math.round((acceptedOrConverted.length / validDenominator) * 100) : 0;

    return {
      totalCount: budgets.length,
      openCount: activeOpen.length,
      openTotalCents,
      convertedCount,
      conversionPct,
    };
  }, [budgets]);

  const filteredBudgets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return budgets
      .filter((b) => {
        if (statusFilter !== 'all' && b.status !== statusFilter) return false;
        if (!q) return true;
        const pat = patientMap.get(b.patientId);
        const prof = profMap.get(b.professionalId);
        return (
          b.code.toLowerCase().includes(q) ||
          b.title.toLowerCase().includes(q) ||
          (pat?.fullName.toLowerCase().includes(q) ?? false) ||
          (prof?.name.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.code.localeCompare(a.code));
  }, [budgets, statusFilter, search, patientMap, profMap]);

  const handleStatusChange = async (budget: Budget, nextStatus: BudgetStatus) => {
    if (
      nextStatus === 'aceito' &&
      budget.status !== 'cancelado' &&
      budget.status !== 'recusado' &&
      budget.status !== 'expirado'
    ) {
      openAcceptModal(budget);
      return;
    }
    const res = await clinicService.updateBudgetStatus(budget.id, nextStatus, {
      effectivePermissions,
    });
    if (!res.ok) {
      showToast({ variant: 'error', title: res.error ?? 'Erro ao atualizar situação.' });
      return;
    }
    await refresh();
    showToast({
      variant: 'success',
      title: `Situação do orçamento ${budget.code} atualizada para ${BUDGET_STATUS_LABELS[nextStatus]}.`,
    });
  };

  const handleCreateRevision = async (budget: Budget) => {
    const res = await clinicService.createBudgetRevision(
      budget.id,
      {
        negotiationSummary: `Nova revisão criada a partir de ${budget.code}.`,
      },
      { effectivePermissions }
    );
    if (!res.ok || !res.data) {
      showToast({
        variant: 'error',
        title: res.error ?? 'Não foi possível criar revisão do orçamento.',
      });
      return;
    }
    await refresh();
    showToast({
      variant: 'success',
      title: `Revisão ${res.data.revision.code} (v${res.data.revision.versionNumber}) criada.`,
      description: `A versão anterior ${budget.code} foi preservada como histórico.`,
    });
  };

  const openAcceptModal = (budget: Budget) => {
    const patient = patientMap.get(budget.patientId);
    setAcceptingBudget(budget);
    setAcceptSelectedItemIds(budget.items.map((it) => it.id));
    setAcceptLegalName(budget.legalGuardianName ?? patient?.guardianName ?? '');
    setAcceptLegalContact(budget.legalGuardianContact ?? patient?.guardianContact ?? '');
    setAcceptFinancialName(budget.financialResponsibleName ?? '');
    setAcceptFinancialContact(budget.financialResponsibleContact ?? '');
    setAcceptFinancialRelation(budget.financialResponsibleRelation ?? '');
  };

  const acceptPreview = useMemo(() => {
    if (!acceptingBudget) return null;
    return computePartialAcceptanceTotals(acceptingBudget, {
      acceptedItemIds: acceptSelectedItemIds,
    });
  }, [acceptingBudget, acceptSelectedItemIds]);

  const handleConfirmAcceptance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptingBudget) return;
    setAcceptBusy(true);
    try {
      const res = await clinicService.acceptBudget(
        acceptingBudget.id,
        {
          acceptedItemIds: acceptSelectedItemIds,
          legalGuardianName: acceptLegalName || undefined,
          legalGuardianContact: acceptLegalContact || undefined,
          financialResponsibleName: acceptFinancialName || undefined,
          financialResponsibleContact: acceptFinancialContact || undefined,
          financialResponsibleRelation: acceptFinancialRelation || undefined,
        },
        { effectivePermissions }
      );
      if (!res.ok || !res.data) {
        showToast({
          variant: 'error',
          title: res.error ?? 'Não foi possível registrar o aceite comercial.',
        });
        return;
      }
      await refresh();
      showToast({
        variant: 'success',
        title: res.data.partialAcceptance
          ? `Aceite parcial registrado (${res.data.code}): ${formatCentsBRL(res.data.acceptedTotalCents ?? res.data.netTotalCents)}.`
          : `Aceite comercial registrado para ${res.data.code}.`,
      });
      setAcceptingBudget(null);
    } finally {
      setAcceptBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Orçamentos registrados
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#142D40]">
            {kpis.totalCount}
          </div>
          <p className="text-[11px] text-[#64748B]">
            {kpis.openCount} vigentes em negociação / rascunho
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Propostas em aberto
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#24677D]">
            {formatCentsBRL(kpis.openTotalCents)}
          </div>
          <p className="text-[11px] text-[#64748B]">
            Não integra saldo disponível nem fluxo realizado
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Convertidos em recebíveis
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-700">
            {kpis.convertedCount}
          </div>
          <p className="text-[11px] text-[#64748B]">
            Vínculo único por orçamento (sem duplicação)
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Aceitação comercial (demo)
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#142D40]">
            {kpis.conversionPct}%
          </div>
          <p className="text-[11px] text-[#64748B]">Sobre orçamentos vigentes</p>
        </div>
      </div>

      {/* Filters & Action Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código ORC, título, paciente..."
              aria-label="Buscar orçamentos"
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]"
            />
          </div>

          <div className="w-full sm:w-56">
            <SelectField
              id="budgets-status-filter"
              label="Filtrar situação"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | BudgetStatus)}
            >
              <option value="all">Todas as situações</option>
              {(Object.keys(BUDGET_STATUS_LABELS) as BudgetStatus[]).map((st) => (
                <option key={st} value={st}>
                  {BUDGET_STATUS_LABELS[st]}
                </option>
              ))}
            </SelectField>
          </div>
        </div>

        {canManageBudgets && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingBudget(null);
              setFormOpen(true);
            }}
            icon={<Plus className="w-4 h-4" />}
          >
            Novo orçamento
          </Button>
        )}
      </div>

      {/* Explicit Governance Disclaimer */}
      <div className="bg-[#F4F7FA] border border-slate-200 rounded-xl px-4 py-2.5 text-[11px] text-[#64748B]">
        Orçamentos comerciais são propostas demonstrativas. O status &ldquo;Aceito (comercial demo)&rdquo;
        não substitui termo de consentimento, assinatura digital ou registro de recebimento financeiro.
      </div>

      {/* Budgets Table */}
      {filteredBudgets.length === 0 ? (
        <EmptyState
          icon={<FileSpreadsheet className="w-5 h-5" />}
          title="Nenhum orçamento encontrado"
          description="Ajuste os filtros ou cadastre um novo orçamento comercial demonstrativo."
          action={
            canManageBudgets ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setEditingBudget(null);
                  setFormOpen(true);
                }}
              >
                Novo orçamento
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B]">
                  <th className="py-3 px-4 whitespace-nowrap">Código / Data</th>
                  <th className="py-3 px-4">Orçamento & Paciente</th>
                  <th className="py-3 px-4">Profissional</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Valor líquido</th>
                  <th className="py-3 px-4 whitespace-nowrap">Situação</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredBudgets.map((b) => {
                  const patient = patientMap.get(b.patientId);
                  const prof = profMap.get(b.professionalId);
                  const editable = isBudgetEditable(b);
                  const isSuperseded = Boolean(b.supersededByBudgetId);
                  const convertedTitle = b.convertedReceivableTitleId
                    ? receivableMap.get(b.convertedReceivableTitleId)
                    : undefined;
                  const canAccept =
                    canManageBudgets &&
                    !isSuperseded &&
                    !b.convertedReceivableTitleId &&
                    b.status !== 'aceito' &&
                    b.status !== 'cancelado' &&
                    b.status !== 'recusado' &&
                    b.status !== 'expirado';
                  const canConvert =
                    canManageBudgets &&
                    !isSuperseded &&
                    !b.convertedReceivableTitleId &&
                    b.status === 'aceito';

                  return (
                    <tr
                      key={b.id}
                      className={`hover:bg-slate-50/70 ${isSuperseded ? 'opacity-70 bg-slate-50/40' : ''}`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap align-top">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                            {b.code}
                          </span>
                          {(b.versionNumber ?? 1) > 1 && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono text-[#142D40]">
                              v{b.versionNumber}
                            </span>
                          )}
                        </div>
                        <div className="font-mono tabular-nums text-[11px] text-[#64748B]">
                          Emissão: {formatIsoDatePtBr(b.issueDate)}
                        </div>
                        {b.validUntil && (
                          <div className="font-mono tabular-nums text-[11px] text-[#64748B]">
                            Val.: {formatIsoDatePtBr(b.validUntil)}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="font-semibold text-[#172B3A]">{b.title}</div>
                        <div className="text-[11px] text-[#64748B]">
                          Paciente: {patient?.fullName ?? '—'} · {b.items.length} item(ns)
                        </div>
                        {isSuperseded && (
                          <div className="inline-flex items-center gap-1 mt-1 text-[11px] text-slate-600 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5">
                            Histórico substituído por revisão posterior
                          </div>
                        )}
                        {b.partialAcceptance && b.acceptedTotalCents !== undefined && (
                          <div className="inline-flex items-center gap-1 mt-1 mr-1.5 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
                            <span>
                              Aceite parcial ({b.acceptedItemIds?.length ?? 0}/{b.items.length}):{' '}
                              <strong className="font-mono">
                                {formatCentsBRL(b.acceptedTotalCents)}
                              </strong>
                            </span>
                          </div>
                        )}
                        {convertedTitle && (
                          <div className="inline-flex items-center gap-1 mt-1 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Título gerado ({convertedTitle.installments.length} parc.)</span>
                          </div>
                        )}
                        {(contractsByBudget.get(b.id) ?? 0) > 0 && (
                          <Link
                            to={`/documentos/contratos?patientId=${b.patientId}`}
                            className="inline-flex items-center gap-1 mt-1 ml-1.5 text-[11px] text-[#24677D] bg-[#F4F7FA] border border-slate-200 rounded px-1.5 py-0.5 hover:underline"
                          >
                            <FileText className="w-3 h-3" />
                            <span>{contractsByBudget.get(b.id)} contrato(s)</span>
                          </Link>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top text-[#172B3A] whitespace-nowrap">
                        {prof?.name ?? '—'}
                      </td>

                      <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                        <div className="font-mono tabular-nums font-bold text-[#142D40]">
                          {formatCentsBRL(b.netTotalCents)}
                        </div>
                        {b.partialAcceptance && b.acceptedTotalCents !== undefined && (
                          <div className="font-mono tabular-nums text-[11px] font-semibold text-emerald-700">
                            Aceito: {formatCentsBRL(b.acceptedTotalCents)}
                          </div>
                        )}
                        {b.itemDiscountsTotalCents + b.globalDiscountCents > 0 && (
                          <div className="font-mono tabular-nums text-[11px] text-[#64748B]">
                            Desc.:{' '}
                            {formatCentsBRL(b.itemDiscountsTotalCents + b.globalDiscountCents)}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${
                            BUDGET_STATUS_BADGE[b.status]
                          }`}
                        >
                          {BUDGET_STATUS_LABELS[b.status] ?? b.status}
                        </span>
                        {canManageBudgets && !b.convertedReceivableTitleId && !isSuperseded && (
                          <div className="mt-1.5">
                            <select
                              aria-label={`Alterar situação do orçamento ${b.code}`}
                              value={b.status}
                              onChange={(e) =>
                                void handleStatusChange(b, e.target.value as BudgetStatus)
                              }
                              className="text-[11px] border border-slate-200 rounded px-1.5 py-0.5 bg-white text-[#172B3A]"
                            >
                              {(Object.keys(BUDGET_STATUS_LABELS) as BudgetStatus[]).map((st) => (
                                <option key={st} value={st}>
                                  {BUDGET_STATUS_LABELS[st]}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                        <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setPrintBudget(b)}
                            icon={<Printer className="w-3.5 h-3.5" />}
                          >
                            Imprimir
                          </Button>
                          {canManageBudgets && editable && (
                            <>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setEditingBudget(b);
                                  setFormOpen(true);
                                }}
                                icon={<Pencil className="w-3.5 h-3.5" />}
                              >
                                Editar
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => void handleCreateRevision(b)}
                                icon={<CopyPlus className="w-3.5 h-3.5" />}
                              >
                                Nova revisão
                              </Button>
                            </>
                          )}
                          {canAccept && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openAcceptModal(b)}
                              icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                            >
                              Aceite / Parcial
                            </Button>
                          )}
                          {b.status === 'aceito' && !isSuperseded && (
                            <Link to={`/documentos/contratos?patientId=${b.patientId}&budgetId=${b.id}`}>
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={<FileText className="w-3.5 h-3.5" />}
                              >
                                Contrato
                              </Button>
                            </Link>
                          )}
                          {canConvert && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => setConvertBudget(b)}
                              icon={<ArrowRightCircle className="w-3.5 h-3.5" />}
                            >
                              Converter em título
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
        </div>
      )}

      <BudgetFormModal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingBudget(null);
        }}
        editingBudget={editingBudget}
      />

      <BudgetPrintPreview budget={printBudget} onClose={() => setPrintBudget(null)} />

      <BudgetConvertModal budget={convertBudget} onClose={() => setConvertBudget(null)} />

      {/* Full or Partial Commercial Acceptance Modal */}
      <Modal
        open={Boolean(acceptingBudget)}
        onClose={() => setAcceptingBudget(null)}
        title={
          acceptingBudget
            ? `Registrar Aceite Comercial — ${acceptingBudget.code}`
            : 'Registrar Aceite Comercial'
        }
        maxWidthClass="max-w-2xl"
      >
        {acceptingBudget && (
          <form onSubmit={(e) => void handleConfirmAcceptance(e)} className="space-y-4">
            <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-3 text-xs text-[#64748B]">
              Selecione todos os itens (aceite integral) ou apenas os procedimentos/fases acordados
              (aceite parcial). O aceite comercial não gera título financeiro nem conclui etapas clínicas.
            </div>

            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-56 overflow-y-auto">
              {acceptingBudget.items.map((item) => {
                const checked = acceptSelectedItemIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-slate-50"
                  >
                    <span className="inline-flex items-center gap-2 text-[#172B3A]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAcceptSelectedItemIds((prev) =>
                            prev.includes(item.id)
                              ? prev.filter((id) => id !== item.id)
                              : [...prev, item.id]
                          )
                        }
                        className="rounded border-slate-300"
                      />
                      <span>
                        <strong className="font-medium">{item.nameSnapshot}</strong>
                        {item.phaseName && (
                          <span className="ml-1.5 text-[11px] text-[#24677D]">
                            ({item.phaseName})
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-[#142D40]">
                      {formatCentsBRL(item.totalCents)}
                    </span>
                  </label>
                );
              })}
            </div>

            {acceptPreview && acceptPreview.ok && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-emerald-900 font-medium">
                  {acceptPreview.data.isPartial
                    ? `Aceite parcial (${acceptPreview.data.acceptedItemIds.length}/${acceptingBudget.items.length} itens)`
                    : 'Aceite integral de todos os itens'}
                </span>
                <span className="font-mono tabular-nums font-bold text-emerald-950">
                  Total aceito: {formatCentsBRL(acceptPreview.data.acceptedTotalCents)}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <InputField
                id="accept-legal-name"
                label="Responsável legal (quando aplicável)"
                value={acceptLegalName}
                onChange={(e) => setAcceptLegalName(e.target.value)}
                placeholder="Nome do responsável legal"
              />
              <InputField
                id="accept-legal-contact"
                label="Contato do responsável legal"
                value={acceptLegalContact}
                onChange={(e) => setAcceptLegalContact(e.target.value)}
                placeholder="Telefone / e-mail demo"
              />
              <InputField
                id="accept-financial-name"
                label="Responsável financeiro (distinto se aplicável)"
                value={acceptFinancialName}
                onChange={(e) => setAcceptFinancialName(e.target.value)}
                placeholder="Nome de quem responderá pelo pagamento"
              />
              <InputField
                id="accept-financial-contact"
                label="Contato / vínculo do responsável financeiro"
                value={acceptFinancialContact}
                onChange={(e) => setAcceptFinancialContact(e.target.value)}
                placeholder="Telefone / e-mail demo"
              />
              <div className="sm:col-span-2">
                <InputField
                  id="accept-financial-relation"
                  label="Vínculo do responsável financeiro (opcional)"
                  value={acceptFinancialRelation}
                  onChange={(e) => setAcceptFinancialRelation(e.target.value)}
                  placeholder="Ex.: Cônjuge, Titular pagador, Pai/Mãe"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setAcceptingBudget(null)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={acceptBusy || acceptSelectedItemIds.length === 0}
              >
                {acceptBusy ? 'Registrando...' : 'Confirmar aceite comercial'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

