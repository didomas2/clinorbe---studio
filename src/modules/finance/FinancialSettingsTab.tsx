import React, { useState } from 'react';
import { Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  isCostCenterReferenced,
  isFinancialCategoryReferenced,
} from '@/src/domain/financialFoundationRules';
import {
  formatBasisPointsPct,
  parsePctInputToBasisPoints,
} from '@/src/domain/financialMath';
import { useClinicData } from '@/src/hooks/useClinicData';
import {
  EXPENSE_BEHAVIOR_LABELS,
  FINANCIAL_CATEGORY_KIND_LABELS,
  PAYMENT_METHOD_KIND_LABELS,
} from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import {
  CostCenter,
  ExpenseBehavior,
  FinancialCategory,
  FinancialCategoryKind,
  PaymentMethodConfig,
  PaymentMethodKind,
} from '@/src/types/models';

type SettingsSubSection = 'categories' | 'cost_centers' | 'payment_methods';

export function FinancialSettingsTab() {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const [subSection, setSubSection] = useState<SettingsSubSection>('categories');
  const [catKindFilter, setCatKindFilter] = useState<'all' | FinancialCategoryKind>('all');

  // Category modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<FinancialCategory | null>(null);
  const [catName, setCatName] = useState('');
  const [catKind, setCatKind] = useState<FinancialCategoryKind>('expense');
  const [catBehavior, setCatBehavior] = useState<ExpenseBehavior>('variable');
  const [catDesc, setCatDesc] = useState('');
  const [catActive, setCatActive] = useState(true);
  const [deletingCat, setDeletingCat] = useState<FinancialCategory | null>(null);

  // Cost center modal state
  const [ccModalOpen, setCcModalOpen] = useState(false);
  const [editingCc, setEditingCc] = useState<CostCenter | null>(null);
  const [ccCode, setCcCode] = useState('');
  const [ccName, setCcName] = useState('');
  const [ccDesc, setCcDesc] = useState('');
  const [ccActive, setCcActive] = useState(true);
  const [deletingCc, setDeletingCc] = useState<CostCenter | null>(null);

  // Payment method modal state
  const [pmModalOpen, setPmModalOpen] = useState(false);
  const [editingPm, setEditingPm] = useState<PaymentMethodConfig | null>(null);
  const [pmName, setPmName] = useState('');
  const [pmKind, setPmKind] = useState<PaymentMethodKind>('pix');
  const [pmInstallments, setPmInstallments] = useState(false);
  const [pmCardSettlement, setPmCardSettlement] = useState(false);
  const [pmSettlementDays, setPmSettlementDays] = useState('0');
  const [pmFeePct, setPmFeePct] = useState('0,00');
  const [pmAccountId, setPmAccountId] = useState('');
  const [pmActive, setPmActive] = useState(true);

  const [busy, setBusy] = useState(false);

  if (!snapshot) return null;

  const categories = snapshot.financialCategories.filter((c) =>
    catKindFilter === 'all' ? true : c.kind === catKindFilter
  );
  const costCenters = snapshot.costCenters;
  const paymentMethods = snapshot.paymentMethods;
  const accounts = snapshot.financialAccounts;
  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  // Minimal pseudo-store for synchronous reference checks in UI button states
  const checkCategoryUsed = (id: string) =>
    isFinancialCategoryReferenced(
      {
        ...(snapshot as unknown as Parameters<typeof isFinancialCategoryReferenced>[0]),
      },
      id
    );
  const checkCcUsed = (id: string) =>
    isCostCenterReferenced(
      {
        ...(snapshot as unknown as Parameters<typeof isCostCenterReferenced>[0]),
      },
      id
    );

  // --- Category handlers ---
  const openCatModal = (cat?: FinancialCategory) => {
    if (cat) {
      setEditingCat(cat);
      setCatName(cat.name);
      setCatKind(cat.kind);
      setCatBehavior(cat.expenseBehavior ?? 'unclassified');
      setCatDesc(cat.description ?? '');
      setCatActive(cat.active);
    } else {
      setEditingCat(null);
      setCatName('');
      setCatKind('expense');
      setCatBehavior('variable');
      setCatDesc('');
      setCatActive(true);
    }
    setCatModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const payload = {
      name: catName,
      kind: catKind,
      expenseBehavior: catKind === 'expense' ? catBehavior : undefined,
      description: catDesc,
      active: catActive,
    };
    const res = editingCat
      ? await clinicService.updateFinancialCategory(editingCat.id, payload)
      : await clinicService.createFinancialCategory(payload);
    setBusy(false);

    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao salvar categoria', description: res.error });
      return;
    }
    await refresh();
    setCatModalOpen(false);
    showToast({
      variant: 'success',
      title: editingCat ? 'Categoria atualizada' : 'Categoria cadastrada',
    });
  };

  const handleToggleCat = async (cat: FinancialCategory) => {
    const res = await clinicService.toggleFinancialCategoryActive(cat.id, !cat.active);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro', description: res.error });
      return;
    }
    await refresh();
  };

  const handleDeleteCat = async () => {
    if (!deletingCat) return;
    setBusy(true);
    const res = await clinicService.deleteFinancialCategory(deletingCat.id);
    setBusy(false);
    setDeletingCat(null);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Exclusão bloqueada', description: res.error });
      return;
    }
    await refresh();
    showToast({ variant: 'info', title: 'Categoria removida' });
  };

  // --- Cost center handlers ---
  const openCcModal = (cc?: CostCenter) => {
    if (cc) {
      setEditingCc(cc);
      setCcCode(cc.code ?? '');
      setCcName(cc.name);
      setCcDesc(cc.description ?? '');
      setCcActive(cc.active);
    } else {
      setEditingCc(null);
      setCcCode('');
      setCcName('');
      setCcDesc('');
      setCcActive(true);
    }
    setCcModalOpen(true);
  };

  const handleSaveCc = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const payload = { code: ccCode, name: ccName, description: ccDesc, active: ccActive };
    const res = editingCc
      ? await clinicService.updateCostCenter(editingCc.id, payload)
      : await clinicService.createCostCenter(payload);
    setBusy(false);
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao salvar centro de custo',
        description: res.error,
      });
      return;
    }
    await refresh();
    setCcModalOpen(false);
    showToast({
      variant: 'success',
      title: editingCc ? 'Centro de custo atualizado' : 'Centro de custo cadastrado',
    });
  };

  const handleToggleCc = async (cc: CostCenter) => {
    const res = await clinicService.toggleCostCenterActive(cc.id, !cc.active);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro', description: res.error });
      return;
    }
    await refresh();
  };

  const handleDeleteCc = async () => {
    if (!deletingCc) return;
    setBusy(true);
    const res = await clinicService.deleteCostCenter(deletingCc.id);
    setBusy(false);
    setDeletingCc(null);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Exclusão bloqueada', description: res.error });
      return;
    }
    await refresh();
    showToast({ variant: 'info', title: 'Centro de custo removido' });
  };

  // --- Payment method handlers ---
  const openPmModal = (pm?: PaymentMethodConfig) => {
    if (pm) {
      setEditingPm(pm);
      setPmName(pm.name);
      setPmKind(pm.kind);
      setPmInstallments(pm.supportsInstallments);
      setPmCardSettlement(pm.requiresCardSettlement);
      setPmSettlementDays(String(pm.defaultSettlementDays));
      setPmFeePct((pm.defaultFeeBp / 100).toFixed(2).replace('.', ','));
      setPmAccountId(pm.defaultAccountId ?? '');
      setPmActive(pm.active);
    } else {
      setEditingPm(null);
      setPmName('');
      setPmKind('pix');
      setPmInstallments(false);
      setPmCardSettlement(false);
      setPmSettlementDays('0');
      setPmFeePct('0,00');
      setPmAccountId(accounts[0]?.id ?? '');
      setPmActive(true);
    }
    setPmModalOpen(true);
  };

  const handleSavePm = async (e: React.FormEvent) => {
    e.preventDefault();
    const days = Number(pmSettlementDays);
    const feeBp = parsePctInputToBasisPoints(pmFeePct);
    if (!Number.isInteger(days) || days < 0) {
      showToast({
        variant: 'error',
        title: 'Prazo inválido',
        description: 'Informe o prazo padrão de liquidação em dias inteiros.',
      });
      return;
    }
    if (feeBp === null) {
      showToast({
        variant: 'error',
        title: 'Taxa inválida',
        description: 'Informe uma taxa percentual válida (ex.: 2,50).',
      });
      return;
    }

    setBusy(true);
    const payload = {
      name: pmName,
      kind: pmKind,
      supportsInstallments: pmInstallments,
      requiresCardSettlement: pmCardSettlement,
      defaultSettlementDays: days,
      defaultFeeBp: feeBp,
      defaultAccountId: pmAccountId || undefined,
      active: pmActive,
    };
    const res = editingPm
      ? await clinicService.updatePaymentMethod(editingPm.id, payload)
      : await clinicService.createPaymentMethod(payload);
    setBusy(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao salvar meio de pagamento',
        description: res.error,
      });
      return;
    }
    await refresh();
    setPmModalOpen(false);
    showToast({
      variant: 'success',
      title: editingPm ? 'Meio de pagamento atualizado' : 'Meio de pagamento cadastrado',
    });
  };

  const handleTogglePm = async (pm: PaymentMethodConfig) => {
    const res = await clinicService.togglePaymentMethodActive(pm.id, !pm.active);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro', description: res.error });
      return;
    }
    await refresh();
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {(
          [
            { id: 'categories', label: `Categorias (${snapshot.financialCategories.length})` },
            { id: 'cost_centers', label: `Centros de custo (${costCenters.length})` },
            { id: 'payment_methods', label: `Meios de pagamento (${paymentMethods.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubSection(item.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              subSection === item.id
                ? 'bg-[#142D40] text-white'
                : 'bg-white border border-slate-200 text-[#64748B] hover:text-[#172B3A]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Categories */}
      {subSection === 'categories' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {(['all', 'income', 'expense'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setCatKindFilter(kind)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                    catKindFilter === kind
                      ? 'bg-[#24677D] text-white'
                      : 'bg-slate-100 text-[#64748B] hover:text-[#172B3A]'
                  }`}
                >
                  {kind === 'all'
                    ? 'Todas'
                    : FINANCIAL_CATEGORY_KIND_LABELS[kind]}
                </button>
              ))}
            </div>

            <Button
              variant="primary"
              size="sm"
              onClick={() => openCatModal()}
              icon={<Plus className="w-4 h-4" />}
            >
              Nova categoria
            </Button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[#64748B] font-semibold">
                    <th className="py-3 px-4">Categoria</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4">Classificação de custo</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categories.map((cat) => {
                    const referenced = checkCategoryUsed(cat.id);
                    return (
                      <tr key={cat.id} className={cat.active ? '' : 'bg-slate-50 opacity-75'}>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-[#172B3A]">{cat.name}</div>
                          {cat.description && (
                            <div className="text-[11px] text-[#64748B]">{cat.description}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`font-medium ${
                              cat.kind === 'income' ? 'text-emerald-700' : 'text-[#142D40]'
                            }`}
                          >
                            {FINANCIAL_CATEGORY_KIND_LABELS[cat.kind]}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-[#64748B]">
                          {cat.kind === 'expense'
                            ? EXPENSE_BEHAVIOR_LABELS[cat.expenseBehavior ?? 'unclassified']
                            : '—'}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className={cat.active ? 'text-emerald-700' : 'text-slate-500'}>
                            {cat.active ? 'Ativa' : 'Inativa'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openCatModal(cat)}
                              icon={<Pencil className="w-3.5 h-3.5" />}
                            >
                              Editar
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleToggleCat(cat)}
                              icon={<Power className="w-3.5 h-3.5" />}
                            >
                              {cat.active ? 'Inativar' : 'Ativar'}
                            </Button>
                            {!referenced && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeletingCat(cat)}
                                icon={<Trash2 className="w-3.5 h-3.5 text-red-600" />}
                              >
                                Excluir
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
          <p className="text-[11px] text-[#64748B]">
            Categorias já referenciadas em lançamentos ou movimentações não podem ser excluídas,
            podendo ser inativadas para preservar o histórico.
          </p>
        </div>
      )}

      {/* Cost Centers */}
      {subSection === 'cost_centers' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#64748B]">
              Centros de custo distinguem a área ou especialidade clínica das categorias contábeis
              (estrutura preparada para rateio futuro de despesas compartilhadas).
            </p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => openCcModal()}
              icon={<Plus className="w-4 h-4" />}
            >
              Novo centro de custo
            </Button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[#64748B] font-semibold">
                    <th className="py-3 px-4">Código</th>
                    <th className="py-3 px-4">Centro de custo</th>
                    <th className="py-3 px-4">Descrição</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {costCenters.map((cc) => {
                    const referenced = checkCcUsed(cc.id);
                    return (
                      <tr key={cc.id} className={cc.active ? '' : 'bg-slate-50 opacity-75'}>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-[#24677D] font-semibold">
                          {cc.code || '—'}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-[#172B3A]">{cc.name}</td>
                        <td className="py-2.5 px-4 text-[#64748B]">{cc.description || '—'}</td>
                        <td className="py-2.5 px-4">
                          <span className={cc.active ? 'text-emerald-700' : 'text-slate-500'}>
                            {cc.active ? 'Ativo' : 'Inativo'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openCcModal(cc)}
                              icon={<Pencil className="w-3.5 h-3.5" />}
                            >
                              Editar
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleToggleCc(cc)}
                              icon={<Power className="w-3.5 h-3.5" />}
                            >
                              {cc.active ? 'Inativar' : 'Ativar'}
                            </Button>
                            {!referenced && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeletingCc(cc)}
                                icon={<Trash2 className="w-3.5 h-3.5 text-red-600" />}
                              >
                                Excluir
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
        </div>
      )}

      {/* Payment Methods */}
      {subSection === 'payment_methods' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#64748B]">
              Meios de pagamento configuráveis com prazo padrão de liquidação e taxa referencial.
            </p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => openPmModal()}
              icon={<Plus className="w-4 h-4" />}
            >
              Novo meio de pagamento
            </Button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[#64748B] font-semibold">
                    <th className="py-3 px-4">Meio de pagamento</th>
                    <th className="py-3 px-4">Modalidade</th>
                    <th className="py-3 px-4">Compensação</th>
                    <th className="py-3 px-4 text-right">Taxa padrão</th>
                    <th className="py-3 px-4">Conta padrão</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paymentMethods.map((pm) => {
                    const defaultAcc = pm.defaultAccountId
                      ? accountMap.get(pm.defaultAccountId)
                      : undefined;
                    return (
                      <tr key={pm.id} className={pm.active ? '' : 'bg-slate-50 opacity-75'}>
                        <td className="py-2.5 px-4 font-semibold text-[#172B3A]">{pm.name}</td>
                        <td className="py-2.5 px-4 text-[#64748B]">
                          {PAYMENT_METHOD_KIND_LABELS[pm.kind] ?? pm.kind}
                        </td>
                        <td className="py-2.5 px-4 text-[#172B3A]">
                          {pm.requiresCardSettlement ? 'Liquidação de cartão' : 'Direta'} ·{' '}
                          <span className="font-mono tabular-nums">D+{pm.defaultSettlementDays}</span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#172B3A]">
                          {formatBasisPointsPct(pm.defaultFeeBp)}
                        </td>
                        <td className="py-2.5 px-4 text-[#64748B]">{defaultAcc?.name ?? '—'}</td>
                        <td className="py-2.5 px-4">
                          <span className={pm.active ? 'text-emerald-700' : 'text-slate-500'}>
                            {pm.active ? 'Ativo' : 'Inativo'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openPmModal(pm)}
                              icon={<Pencil className="w-3.5 h-3.5" />}
                            >
                              Editar
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleTogglePm(pm)}
                              icon={<Power className="w-3.5 h-3.5" />}
                            >
                              {pm.active ? 'Inativar' : 'Ativar'}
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
        </div>
      )}

      {/* Category Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title={editingCat ? 'Editar categoria financeira' : 'Nova categoria financeira'}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSaveCategory(e)} className="space-y-4">
          <InputField
            id="cat-name"
            label="Nome da categoria"
            required
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
          />
          <SelectField
            id="cat-kind"
            label="Tipo"
            required
            value={catKind}
            onChange={(e) => setCatKind(e.target.value as FinancialCategoryKind)}
          >
            <option value="income">Receita</option>
            <option value="expense">Despesa</option>
          </SelectField>
          {catKind === 'expense' && (
            <SelectField
              id="cat-behavior"
              label="Comportamento do custo"
              value={catBehavior}
              onChange={(e) => setCatBehavior(e.target.value as ExpenseBehavior)}
            >
              <option value="fixed">Custo fixo</option>
              <option value="variable">Custo variável</option>
              <option value="unclassified">Não classificado</option>
            </SelectField>
          )}
          <TextareaField
            id="cat-desc"
            label="Descrição"
            rows={2}
            value={catDesc}
            onChange={(e) => setCatDesc(e.target.value)}
          />
          <label className="flex items-center gap-2 text-xs text-[#172B3A]">
            <input
              type="checkbox"
              checked={catActive}
              onChange={(e) => setCatActive(e.target.checked)}
            />
            <span>Categoria ativa</span>
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button variant="secondary" type="button" onClick={() => setCatModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={busy}>
              Salvar
            </Button>
          </div>
        </form>
      </Modal>

      {/* Cost Center Modal */}
      <Modal
        open={ccModalOpen}
        onClose={() => setCcModalOpen(false)}
        title={editingCc ? 'Editar centro de custo' : 'Novo centro de custo'}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSaveCc(e)} className="space-y-4">
          <InputField
            id="cc-code"
            label="Código interno"
            value={ccCode}
            onChange={(e) => setCcCode(e.target.value)}
            placeholder="Ex.: CC-ORT"
          />
          <InputField
            id="cc-name"
            label="Nome do centro de custo"
            required
            value={ccName}
            onChange={(e) => setCcName(e.target.value)}
          />
          <TextareaField
            id="cc-desc"
            label="Descrição"
            rows={2}
            value={ccDesc}
            onChange={(e) => setCcDesc(e.target.value)}
          />
          <label className="flex items-center gap-2 text-xs text-[#172B3A]">
            <input
              type="checkbox"
              checked={ccActive}
              onChange={(e) => setCcActive(e.target.checked)}
            />
            <span>Centro de custo ativo</span>
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button variant="secondary" type="button" onClick={() => setCcModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={busy}>
              Salvar
            </Button>
          </div>
        </form>
      </Modal>

      {/* Payment Method Modal */}
      <Modal
        open={pmModalOpen}
        onClose={() => setPmModalOpen(false)}
        title={editingPm ? 'Editar meio de pagamento' : 'Novo meio de pagamento'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleSavePm(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField
              id="pm-name"
              label="Nome"
              required
              value={pmName}
              onChange={(e) => setPmName(e.target.value)}
            />
            <SelectField
              id="pm-kind"
              label="Modalidade"
              required
              value={pmKind}
              onChange={(e) => setPmKind(e.target.value as PaymentMethodKind)}
            >
              {Object.entries(PAYMENT_METHOD_KIND_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField
              id="pm-days"
              label="Prazo padrão (dias)"
              type="number"
              min={0}
              max={365}
              required
              value={pmSettlementDays}
              onChange={(e) => setPmSettlementDays(e.target.value)}
            />
            <InputField
              id="pm-fee"
              label="Taxa padrão (%)"
              required
              value={pmFeePct}
              onChange={(e) => setPmFeePct(e.target.value)}
              placeholder="0,00"
            />
          </div>

          <SelectField
            id="pm-acc"
            label="Conta financeira padrão"
            value={pmAccountId}
            onChange={(e) => setPmAccountId(e.target.value)}
          >
            <option value="">Sem conta padrão</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
              </option>
            ))}
          </SelectField>

          <div className="space-y-2 text-xs text-[#172B3A]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={pmInstallments}
                onChange={(e) => setPmInstallments(e.target.checked)}
              />
              <span>Permite parcelamento</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={pmCardSettlement}
                onChange={(e) => setPmCardSettlement(e.target.checked)}
              />
              <span>Exige liquidação posterior de cartão (não entra no banco imediatamente)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={pmActive}
                onChange={(e) => setPmActive(e.target.checked)}
              />
              <span>Meio de pagamento ativo</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button variant="secondary" type="button" onClick={() => setPmModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={busy}>
              Salvar
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingCat)}
        onClose={() => setDeletingCat(null)}
        onConfirm={() => void handleDeleteCat()}
        title="Excluir categoria não utilizada?"
        description={`A categoria "${deletingCat?.name}" não possui lançamentos vinculados e será removida.`}
        confirmLabel="Excluir"
        variant="danger"
        loading={busy}
      />

      <ConfirmDialog
        open={Boolean(deletingCc)}
        onClose={() => setDeletingCc(null)}
        onConfirm={() => void handleDeleteCc()}
        title="Excluir centro de custo não utilizado?"
        description={`O centro de custo "${deletingCc?.name}" não possui lançamentos vinculados e será removido.`}
        confirmLabel="Excluir"
        variant="danger"
        loading={busy}
      />
    </div>
  );
}
