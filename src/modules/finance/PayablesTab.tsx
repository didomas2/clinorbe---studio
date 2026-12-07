import React, { useMemo, useState } from 'react';
import {
  Building,
  CalendarClock,
  CheckCircle2,
  Eye,
  Plus,
  Receipt,
  Repeat,
  Search,
  Wallet,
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
  formatCentsBRL,
  parseCurrencyInputToCents,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import {
  computePaymentTotalOutflowCents,
  derivePayableTitleStatus,
  previewRecurringOccurrences,
} from '@/src/domain/payablesRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDatePtBr, getTodayIsoDate } from '@/src/lib/date';
import {
  EXPENSE_BEHAVIOR_LABELS,
  PAYABLE_STATUS_LABELS,
  RECURRENCE_FREQUENCY_LABELS,
} from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import {
  ExpenseBehavior,
  PayableTitle,
  PayableTitleStatus,
  RecurrenceFrequency,
  RecurringExpenseTemplate,
  Supplier,
} from '@/src/types/models';

type SubView = 'titles' | 'recurring' | 'suppliers';

export function PayablesTab() {
  const { snapshot, refresh } = useClinicData();
  const { session } = useSession();
  const { showToast } = useToast();

  const [subView, setSubView] = useState<SubView>('titles');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PayableTitleStatus>('all');
  const [behaviorFilter, setBehaviorFilter] = useState<'all' | ExpenseBehavior>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | string>('all');

  // Create Payable modal
  const [createPayableOpen, setCreatePayableOpen] = useState(false);
  const [paySupplierId, setPaySupplierId] = useState('');
  const [payCategoryId, setPayCategoryId] = useState('');
  const [payCostCenterId, setPayCostCenterId] = useState('');
  const [payBehavior, setPayBehavior] = useState<ExpenseBehavior>('variable');
  const [payDescription, setPayDescription] = useState('');
  const [payAmountInput, setPayAmountInput] = useState('0,00');
  const [payIssueDate, setPayIssueDate] = useState('');
  const [payCompetenceDate, setPayCompetenceDate] = useState('');
  const [payDueDate, setPayDueDate] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paySaving, setPaySaving] = useState(false);

  // Register Payment modal
  const [paymentTarget, setPaymentTarget] = useState<PayableTitle | null>(null);
  const [pmMethodId, setPmMethodId] = useState('');
  const [pmAccountId, setPmAccountId] = useState('');
  const [pmDate, setPmDate] = useState('');
  const [pmPrincipalInput, setPmPrincipalInput] = useState('0,00');
  const [pmInterestInput, setPmInterestInput] = useState('0,00');
  const [pmFineInput, setPmFineInput] = useState('0,00');
  const [pmDiscountInput, setPmDiscountInput] = useState('0,00');
  const [pmNotes, setPmNotes] = useState('');
  const [pmSaving, setPmSaving] = useState(false);

  // Detail & Cancel Payable modals
  const [detailTarget, setDetailTarget] = useState<PayableTitle | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PayableTitle | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelSaving, setCancelSaving] = useState(false);

  // Recurring Template modal
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<RecurringExpenseTemplate | null>(null);
  const [tplDesc, setTplDesc] = useState('');
  const [tplSupplierId, setTplSupplierId] = useState('');
  const [tplCategoryId, setTplCategoryId] = useState('');
  const [tplCostCenterId, setTplCostCenterId] = useState('');
  const [tplBehavior, setTplBehavior] = useState<ExpenseBehavior>('fixed');
  const [tplAmountInput, setTplAmountInput] = useState('0,00');
  const [tplFrequency, setTplFrequency] = useState<RecurrenceFrequency>('monthly');
  const [tplCustomDays, setTplCustomDays] = useState('30');
  const [tplStartDate, setTplStartDate] = useState('');
  const [tplEndDate, setTplEndDate] = useState('');
  const [tplMaxOcc, setTplMaxOcc] = useState('12');
  const [tplActive, setTplActive] = useState(true);
  const [tplNotes, setTplNotes] = useState('');
  const [tplSaving, setTplSaving] = useState(false);

  // Recurring Preview & Generate modal
  const [previewTpl, setPreviewTpl] = useState<RecurringExpenseTemplate | null>(null);
  const [selectedOccKeys, setSelectedOccKeys] = useState<Set<string>>(new Set());
  const [genSaving, setGenSaving] = useState(false);

  // Supplier modal
  const [supModalOpen, setSupModalOpen] = useState(false);
  const [editingSup, setEditingSup] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [supCatHint, setSupCatHint] = useState('');
  const [supDocDemo, setSupDocDemo] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supNotes, setSupNotes] = useState('');
  const [supActive, setSupActive] = useState(true);
  const [supSaving, setSupSaving] = useState(false);

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);
  const payableTitles = snapshot?.payableTitles ?? [];
  const paymentRecords = snapshot?.paymentRecords ?? [];
  const suppliers = snapshot?.suppliers ?? [];
  const recurringTemplates = snapshot?.recurringExpenseTemplates ?? [];

  const expenseCategories = useMemo(
    () => (snapshot?.financialCategories ?? []).filter((c) => c.kind === 'expense'),
    [snapshot]
  );
  const activeExpenseCategories = useMemo(
    () => expenseCategories.filter((c) => c.active),
    [expenseCategories]
  );
  const categoriesMap = useMemo(
    () => new Map((snapshot?.financialCategories ?? []).map((c) => [c.id, c])),
    [snapshot]
  );
  const costCenters = snapshot?.costCenters ?? [];
  const costCentersMap = useMemo(
    () => new Map(costCenters.map((cc) => [cc.id, cc])),
    [costCenters]
  );
  const suppliersMap = useMemo(
    () => new Map(suppliers.map((s) => [s.id, s])),
    [suppliers]
  );
  const accountsMap = useMemo(
    () => new Map((snapshot?.financialAccounts ?? []).map((a) => [a.id, a])),
    [snapshot]
  );
  const methodsMap = useMemo(
    () => new Map((snapshot?.paymentMethods ?? []).map((m) => [m.id, m])),
    [snapshot]
  );

  const activeOutflowAccounts = useMemo(
    () =>
      (snapshot?.financialAccounts ?? []).filter(
        (a) => a.active && a.type !== 'cartao_recebimento'
      ),
    [snapshot]
  );
  const activePaymentMethods = useMemo(
    () =>
      (snapshot?.paymentMethods ?? []).filter(
        (m) => m.active && m.kind !== 'convenio_futuro'
      ),
    [snapshot]
  );

  const kpis = useMemo(() => {
    let openCents = 0;
    let overdueCents = 0;
    let paidPrincipalCents = 0;
    let fixedCents = 0;
    let variableCents = 0;

    for (const t of payableTitles) {
      const derived = derivePayableTitleStatus(t, todayIso);
      if (derived === 'cancelada') continue;
      const pending = Math.max(0, t.amountCents - t.paidAmountCents);
      if (derived === 'vencida') {
        overdueCents += pending;
      }
      if (pending > 0) {
        openCents += pending;
      }
      paidPrincipalCents += t.paidAmountCents;
      if (t.expenseBehavior === 'fixed') fixedCents += t.amountCents;
      else if (t.expenseBehavior === 'variable') variableCents += t.amountCents;
    }

    return { openCents, overdueCents, paidPrincipalCents, fixedCents, variableCents };
  }, [payableTitles, todayIso]);

  const filteredTitles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payableTitles
      .filter((t) => {
        const derived = derivePayableTitleStatus(t, todayIso);
        if (statusFilter !== 'all' && derived !== statusFilter) return false;
        if (behaviorFilter !== 'all' && t.expenseBehavior !== behaviorFilter) return false;
        if (categoryFilter !== 'all' && t.categoryId !== categoryFilter) return false;
        if (!q) return true;
        const supName = t.supplierId ? (suppliersMap.get(t.supplierId)?.name ?? '') : '';
        const catName = categoriesMap.get(t.categoryId)?.name ?? '';
        return (
          t.description.toLowerCase().includes(q) ||
          (t.supplierNameSnapshot ?? supName).toLowerCase().includes(q) ||
          catName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [
    payableTitles,
    todayIso,
    statusFilter,
    behaviorFilter,
    categoryFilter,
    search,
    suppliersMap,
    categoriesMap,
  ]);

  const previewOccurrences = useMemo(() => {
    if (!previewTpl) return [];
    return previewRecurringOccurrences(previewTpl, payableTitles);
  }, [previewTpl, payableTitles]);

  const openCreatePayable = () => {
    const firstCat = activeExpenseCategories[0];
    setPaySupplierId('');
    setPayCategoryId(firstCat?.id ?? '');
    setPayCostCenterId('');
    setPayBehavior(firstCat?.expenseBehavior ?? 'variable');
    setPayDescription('');
    setPayAmountInput('0,00');
    setPayIssueDate(todayIso);
    setPayCompetenceDate(todayIso);
    setPayDueDate(todayIso);
    setPayNotes('');
    setCreatePayableOpen(true);
  };

  const handleCategoryChangeInModal = (catId: string) => {
    setPayCategoryId(catId);
    const cat = categoriesMap.get(catId);
    if (cat?.expenseBehavior) {
      setPayBehavior(cat.expenseBehavior);
    }
  };

  const handleCreatePayable = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseCurrencyInputToCents(payAmountInput);
    if (amountCents === null || amountCents <= 0) {
      showToast({ variant: 'error', title: 'Informe um valor válido maior que zero.' });
      return;
    }

    setPaySaving(true);
    const res = await clinicService.createPayableTitle({
      supplierId: paySupplierId || undefined,
      categoryId: payCategoryId,
      costCenterId: payCostCenterId || undefined,
      expenseBehavior: payBehavior,
      description: payDescription,
      amountCents,
      issueDate: payIssueDate,
      competenceDate: payCompetenceDate,
      dueDate: payDueDate,
      notes: payNotes,
    });
    setPaySaving(false);

    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao cadastrar conta a pagar', description: res.error });
      return;
    }
    await refresh();
    setCreatePayableOpen(false);
    showToast({ variant: 'success', title: 'Conta a pagar cadastrada.' });
  };

  const openPaymentModal = (title: PayableTitle) => {
    const pending = Math.max(0, title.amountCents - title.paidAmountCents);
    const defaultMethod =
      activePaymentMethods.find((m) => m.kind === 'pix') ?? activePaymentMethods[0];
    const defaultAccount =
      activeOutflowAccounts.find((a) => a.type === 'conta_bancaria') ?? activeOutflowAccounts[0];
    setPaymentTarget(title);
    setPmMethodId(defaultMethod?.id ?? '');
    setPmAccountId(defaultAccount?.id ?? '');
    setPmDate(todayIso);
    setPmPrincipalInput(centsToInputValue(pending));
    setPmInterestInput('0,00');
    setPmFineInput('0,00');
    setPmDiscountInput('0,00');
    setPmNotes('');
  };

  const computedLiveOutflowCents = useMemo(() => {
    const p = parseCurrencyInputToCents(pmPrincipalInput) ?? 0;
    const j = parseCurrencyInputToCents(pmInterestInput) ?? 0;
    const m = parseCurrencyInputToCents(pmFineInput) ?? 0;
    const d = parseCurrencyInputToCents(pmDiscountInput) ?? 0;
    return computePaymentTotalOutflowCents({
      principalPaidCents: p,
      interestCents: j,
      fineCents: m,
      discountCents: d,
    });
  }, [pmPrincipalInput, pmInterestInput, pmFineInput, pmDiscountInput]);

  const handleRegisterPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const principalPaidCents = parseCurrencyInputToCents(pmPrincipalInput, { allowZero: false });
    const interestCents = parseOptionalCurrencyInputToCents(pmInterestInput);
    const fineCents = parseOptionalCurrencyInputToCents(pmFineInput);
    const discountCents = parseOptionalCurrencyInputToCents(pmDiscountInput);

    if (principalPaidCents === null || principalPaidCents <= 0) {
      showToast({
        variant: 'error',
        title: 'Informe um valor principal válido maior que zero (ex.: 1.250,00).',
      });
      return;
    }
    if (interestCents === null || fineCents === null || discountCents === null) {
      showToast({
        variant: 'error',
        title: 'Valor monetário malformado',
        description: 'Verifique juros, multa e desconto no padrão pt-BR (ex.: 25,50).',
      });
      return;
    }

    const currentProf = snapshot?.professionals.find((p) => p.id === session?.professionalId);
    setPmSaving(true);
    const res = await clinicService.registerPayablePayment(
      {
        payableTitleId: paymentTarget.id,
        paymentMethodId: pmMethodId,
        financialAccountId: pmAccountId,
        paidAt: pmDate,
        principalPaidCents,
        interestCents,
        fineCents,
        discountCents,
        notes: pmNotes,
      },
      { userId: session?.userId, name: currentProf?.name ?? 'Operador Demo' }
    );
    setPmSaving(false);

    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao registrar pagamento', description: res.error });
      return;
    }
    await refresh();
    setPaymentTarget(null);
    showToast({
      variant: 'success',
      title: 'Pagamento registrado e debitado da conta selecionada.',
    });
  };

  const handleCancelPayable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelSaving(true);
    const res = await clinicService.cancelPayableTitle(cancelTarget.id, cancelReason);
    setCancelSaving(false);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao cancelar título', description: res.error });
      return;
    }
    await refresh();
    setCancelTarget(null);
    setCancelReason('');
    showToast({ variant: 'success', title: 'Título a pagar cancelado.' });
  };

  const openTplModal = (tpl?: RecurringExpenseTemplate) => {
    if (tpl) {
      setEditingTpl(tpl);
      setTplDesc(tpl.description);
      setTplSupplierId(tpl.supplierId ?? '');
      setTplCategoryId(tpl.categoryId);
      setTplCostCenterId(tpl.costCenterId ?? '');
      setTplBehavior(tpl.expenseBehavior);
      setTplAmountInput(centsToInputValue(tpl.amountCents));
      setTplFrequency(tpl.frequency);
      setTplCustomDays(String(tpl.customIntervalDays ?? 30));
      setTplStartDate(tpl.startDate);
      setTplEndDate(tpl.endDate ?? '');
      setTplMaxOcc(tpl.maxOccurrences ? String(tpl.maxOccurrences) : '');
      setTplActive(tpl.active);
      setTplNotes(tpl.notes ?? '');
    } else {
      const firstCat = activeExpenseCategories[0];
      setEditingTpl(null);
      setTplDesc('');
      setTplSupplierId('');
      setTplCategoryId(firstCat?.id ?? '');
      setTplCostCenterId('');
      setTplBehavior(firstCat?.expenseBehavior ?? 'fixed');
      setTplAmountInput('0,00');
      setTplFrequency('monthly');
      setTplCustomDays('30');
      setTplStartDate(todayIso);
      setTplEndDate('');
      setTplMaxOcc('12');
      setTplActive(true);
      setTplNotes('');
    }
    setTplModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseCurrencyInputToCents(tplAmountInput);
    if (amountCents === null || amountCents <= 0) {
      showToast({ variant: 'error', title: 'Informe um valor válido maior que zero.' });
      return;
    }
    const maxOccurrences = tplMaxOcc.trim() ? Number(tplMaxOcc) : undefined;
    const customIntervalDays = tplFrequency === 'custom_days' ? Number(tplCustomDays) : undefined;

    setTplSaving(true);
    const payload = {
      description: tplDesc,
      supplierId: tplSupplierId || undefined,
      categoryId: tplCategoryId,
      costCenterId: tplCostCenterId || undefined,
      expenseBehavior: tplBehavior,
      amountCents,
      frequency: tplFrequency,
      customIntervalDays,
      startDate: tplStartDate,
      endDate: tplEndDate || undefined,
      maxOccurrences,
      active: tplActive,
      notes: tplNotes,
    };
    const res = editingTpl
      ? await clinicService.updateRecurringExpenseTemplate(editingTpl.id, payload)
      : await clinicService.createRecurringExpenseTemplate(payload);
    setTplSaving(false);

    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao salvar modelo recorrente', description: res.error });
      return;
    }
    await refresh();
    setTplModalOpen(false);
    showToast({
      variant: 'success',
      title: editingTpl
        ? 'Modelo atualizado (títulos anteriores já gerados/pagos foram preservados).'
        : 'Modelo de despesa recorrente criado.',
    });
  };

  const openPreviewGenerate = (tpl: RecurringExpenseTemplate) => {
    const previews = previewRecurringOccurrences(tpl, payableTitles);
    const pendingKeys = previews.filter((o) => !o.alreadyExists).map((o) => o.occurrenceKey);
    setPreviewTpl(tpl);
    setSelectedOccKeys(new Set(pendingKeys));
  };

  const handleGenerateOccurrences = async () => {
    if (!previewTpl) return;
    setGenSaving(true);
    const res = await clinicService.generatePayablesFromRecurringTemplate(
      previewTpl.id,
      Array.from(selectedOccKeys)
    );
    setGenSaving(false);
    if (!res.ok || !res.data) {
      showToast({
        variant: 'error',
        title: 'Erro ao gerar lançamentos recorrentes',
        description: res.error,
      });
      return;
    }
    await refresh();
    setPreviewTpl(null);
    showToast({
      variant: 'success',
      title: `${res.data.created.length} conta(s) a pagar gerada(s)`,
      description:
        res.data.skippedCount > 0
          ? `${res.data.skippedCount} ocorrência(s) duplicada(s) ignorada(s).`
          : undefined,
    });
  };

  const openSupplierModal = (sup?: Supplier) => {
    if (sup) {
      setEditingSup(sup);
      setSupName(sup.name);
      setSupCatHint(sup.categoryHint ?? '');
      setSupDocDemo(sup.documentDemo ?? '');
      setSupPhone(sup.phone ?? '');
      setSupEmail(sup.email ?? '');
      setSupNotes(sup.notes ?? '');
      setSupActive(sup.active);
    } else {
      setEditingSup(null);
      setSupName('');
      setSupCatHint('');
      setSupDocDemo('');
      setSupPhone('');
      setSupEmail('');
      setSupNotes('');
      setSupActive(true);
    }
    setSupModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupSaving(true);
    const payload = {
      name: supName,
      categoryHint: supCatHint,
      documentDemo: supDocDemo,
      phone: supPhone,
      email: supEmail,
      notes: supNotes,
      active: supActive,
    };
    const res = editingSup
      ? await clinicService.updateSupplier(editingSup.id, payload)
      : await clinicService.createSupplier(payload);
    setSupSaving(false);
    if (!res.ok) {
      showToast({ variant: 'error', title: 'Erro ao salvar fornecedor', description: res.error });
      return;
    }
    await refresh();
    setSupModalOpen(false);
    showToast({
      variant: 'success',
      title: editingSup ? 'Fornecedor atualizado.' : 'Fornecedor cadastrado.',
    });
  };

  const statusBadgeClass = (status: PayableTitleStatus) => {
    switch (status) {
      case 'paga':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      case 'parcial':
        return 'bg-sky-50 text-[#24677D] border-sky-200';
      case 'vencida':
        return 'bg-red-50 text-red-800 border-red-200';
      case 'cancelada':
        return 'bg-slate-100 text-slate-500 border-slate-200';
      default:
        return 'bg-amber-50 text-amber-800 border-amber-200';
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-[#64748B]">Saldo em aberto a pagar</div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#142D40] mt-1">
            {formatCentsBRL(kpis.openCents)}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">Títulos não quitados</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-[#64748B]">Despesas vencidas</div>
          <div
            className={`text-xl font-bold font-mono tabular-nums mt-1 ${
              kpis.overdueCents > 0 ? 'text-red-700' : 'text-[#142D40]'
            }`}
          >
            {formatCentsBRL(kpis.overdueCents)}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">Vencimento anterior a hoje</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-[#64748B]">Principal liquidado</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {formatCentsBRL(kpis.paidPrincipalCents)}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">Baixas registradas</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-[#64748B]">Estrutura Fixas × Variáveis</div>
          <div className="text-sm font-semibold font-mono tabular-nums text-[#142D40] mt-1.5">
            {formatCentsBRL(kpis.fixedCents)} / {formatCentsBRL(kpis.variableCents)}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">Fixas / Variáveis (valor original)</div>
        </div>
      </div>

      {/* Sub-navigation + primary action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 gap-1 self-start">
          <button
            type="button"
            onClick={() => setSubView('titles')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              subView === 'titles'
                ? 'bg-[#24677D] text-white'
                : 'text-[#172B3A] hover:bg-slate-100'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            Títulos a pagar ({payableTitles.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('recurring')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              subView === 'recurring'
                ? 'bg-[#24677D] text-white'
                : 'text-[#172B3A] hover:bg-slate-100'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            Despesas recorrentes ({recurringTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('suppliers')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              subView === 'suppliers'
                ? 'bg-[#24677D] text-white'
                : 'text-[#172B3A] hover:bg-slate-100'
            }`}
          >
            <Building className="w-3.5 h-3.5" />
            Fornecedores ({suppliers.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subView === 'titles' && (
            <Button onClick={openCreatePayable}>
              <Plus className="w-4 h-4 mr-1.5" />
              Nova conta a pagar
            </Button>
          )}
          {subView === 'recurring' && (
            <Button onClick={() => openTplModal()}>
              <Plus className="w-4 h-4 mr-1.5" />
              Nova despesa recorrente
            </Button>
          )}
          {subView === 'suppliers' && (
            <Button onClick={() => openSupplierModal()}>
              <Plus className="w-4 h-4 mr-1.5" />
              Novo fornecedor
            </Button>
          )}
        </div>
      </div>

      {/* Sub-view: Titles */}
      {subView === 'titles' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar descrição, fornecedor ou categoria..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
              />
            </div>
            <select
              aria-label="Filtrar por situação"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | PayableTitleStatus)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">Todas as situações</option>
              {(Object.keys(PAYABLE_STATUS_LABELS) as PayableTitleStatus[]).map((st) => (
                <option key={st} value={st}>
                  {PAYABLE_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar por comportamento"
              value={behaviorFilter}
              onChange={(e) => setBehaviorFilter(e.target.value as 'all' | ExpenseBehavior)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">Fixas e variáveis</option>
              <option value="fixed">Somente custos fixos</option>
              <option value="variable">Somente custos variáveis</option>
              <option value="unclassified">Não classificadas</option>
            </select>
            <select
              aria-label="Filtrar por categoria"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">Todas as categorias</option>
              {expenseCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          {filteredTitles.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Receipt className="w-5 h-5" />}
                title="Nenhuma conta a pagar encontrada"
                description="Ajuste os filtros aplicados ou cadastre uma nova conta a pagar."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    <th className="py-2.5 px-4">Descrição / Fornecedor</th>
                    <th className="py-2.5 px-3">Categoria / Tipo</th>
                    <th className="py-2.5 px-3">Vencimento</th>
                    <th className="py-2.5 px-3 text-right">Valor</th>
                    <th className="py-2.5 px-3 text-right">Pago</th>
                    <th className="py-2.5 px-3 text-right">Pendente</th>
                    <th className="py-2.5 px-3">Situação</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredTitles.map((t) => {
                    const derived = derivePayableTitleStatus(t, todayIso);
                    const pending =
                      derived === 'cancelada'
                        ? 0
                        : Math.max(0, t.amountCents - t.paidAmountCents);
                    const cat = categoriesMap.get(t.categoryId);
                    const sup = t.supplierId ? suppliersMap.get(t.supplierId) : undefined;
                    return (
                      <tr key={t.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#142D40]">{t.description}</div>
                          <div className="text-[11px] text-[#64748B]">
                            {sup?.name ?? t.supplierNameSnapshot ?? 'Sem fornecedor vinculado'}
                            {t.recurringTemplateId ? ' · Recorrente' : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="text-[#172B3A]">{cat?.name ?? '—'}</div>
                          <div className="text-[11px] text-[#64748B]">
                            {EXPENSE_BEHAVIOR_LABELS[t.expenseBehavior]}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-[#172B3A]">
                          {formatIsoDatePtBr(t.dueDate)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#172B3A]">
                          {formatCentsBRL(t.amountCents)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">
                          {formatCentsBRL(t.paidAmountCents)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#142D40]">
                          {formatCentsBRL(pending)}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadgeClass(
                              derived
                            )}`}
                          >
                            {PAYABLE_STATUS_LABELS[derived]}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDetailTarget(t)}
                              title="Ver detalhes"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </Button>
                            {derived !== 'paga' && derived !== 'cancelada' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => openPaymentModal(t)}
                              >
                                <Wallet className="w-3.5 h-3.5 mr-1" />
                                Pagar
                              </Button>
                            )}
                            {derived !== 'cancelada' && t.paidAmountCents === 0 && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setCancelTarget(t);
                                  setCancelReason('');
                                }}
                                title="Cancelar título"
                              >
                                <XCircle className="w-3.5 h-3.5 text-red-600" />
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
        </div>
      )}

      {/* Sub-view: Recurring Expense Templates */}
      {subView === 'recurring' && (
        <div className="space-y-3">
          <div className="bg-[#F4F7FA] border border-slate-200 rounded-xl px-4 py-3 text-xs text-[#172B3A]">
            <strong>Recorrência finita e controlada:</strong> A geração de contas a pagar ocorre
            mediante pré-visualização e confirmação explícita, bloqueando duplicidades por
            ocorrência e preservando integralmente títulos passados caso o modelo seja editado.
          </div>

          {recurringTemplates.length === 0 ? (
            <EmptyState
              icon={<Repeat className="w-5 h-5" />}
              title="Nenhuma despesa recorrente configurada"
              description="Crie um modelo com período definido ou número máximo de ocorrências."
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {recurringTemplates.map((tpl) => {
                const cat = categoriesMap.get(tpl.categoryId);
                const sup = tpl.supplierId ? suppliersMap.get(tpl.supplierId) : undefined;
                const previews = previewRecurringOccurrences(tpl, payableTitles);
                const generatedCount = previews.filter((p) => p.alreadyExists).length;
                return (
                  <div
                    key={tpl.id}
                    className={`bg-white border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                      tpl.active ? 'border-slate-200' : 'border-slate-200 bg-slate-50/70 opacity-80'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-[#142D40]">{tpl.description}</h3>
                          <p className="text-xs text-[#64748B]">
                            {sup?.name ?? 'Sem fornecedor'} · {cat?.name ?? '—'} ·{' '}
                            {EXPENSE_BEHAVIOR_LABELS[tpl.expenseBehavior]}
                          </p>
                        </div>
                        <span className="text-sm font-bold font-mono tabular-nums text-[#142D40]">
                          {formatCentsBRL(tpl.amountCents)}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#64748B]">
                        <span>
                          Frequência:{' '}
                          <strong className="text-[#172B3A]">
                            {RECURRENCE_FREQUENCY_LABELS[tpl.frequency]}
                            {tpl.frequency === 'custom_days' && tpl.customIntervalDays
                              ? ` (${tpl.customIntervalDays}d)`
                              : ''}
                          </strong>
                        </span>
                        <span>Início: {formatIsoDatePtBr(tpl.startDate)}</span>
                        {tpl.endDate && <span>Fim: {formatIsoDatePtBr(tpl.endDate)}</span>}
                        {tpl.maxOccurrences && (
                          <span>Limite: {tpl.maxOccurrences} ocorrências</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#24677D] font-medium">
                        {generatedCount} de {previews.length} ocorrência(s) previstas já geradas
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openTplModal(tpl)}
                        >
                          Editar modelo
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            const r = await clinicService.toggleRecurringExpenseTemplateActive(
                              tpl.id,
                              !tpl.active
                            );
                            if (r.ok) {
                              await refresh();
                              showToast({
                                variant: 'success',
                                title: tpl.active ? 'Modelo inativado.' : 'Modelo reativado.',
                              });
                            }
                          }}
                        >
                          {tpl.active ? 'Inativar' : 'Reativar'}
                        </Button>
                      </div>
                      <Button
                        size="sm"
                        disabled={!tpl.active}
                        onClick={() => openPreviewGenerate(tpl)}
                      >
                        <CalendarClock className="w-3.5 h-3.5 mr-1.5" />
                        Pré-visualizar e gerar
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Sub-view: Suppliers */}
      {subView === 'suppliers' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {suppliers.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Building className="w-5 h-5" />}
                title="Nenhum fornecedor cadastrado"
                description="Cadastre fornecedores fictícios para vincular às despesas da clínica."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    <th className="py-2.5 px-4">Fornecedor</th>
                    <th className="py-2.5 px-3">Ramo / Categoria sugerida</th>
                    <th className="py-2.5 px-3">Contato</th>
                    <th className="py-2.5 px-3">Situação</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {suppliers.map((sup) => (
                    <tr key={sup.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#142D40]">{sup.name}</div>
                        {sup.documentDemo && (
                          <div className="text-[11px] font-mono text-[#64748B]">
                            {sup.documentDemo}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[#172B3A]">{sup.categoryHint ?? '—'}</td>
                      <td className="py-3 px-3 text-[#64748B]">
                        <div>{sup.phone ?? '—'}</div>
                        <div>{sup.email ?? ''}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                            sup.active
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {sup.active ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => openSupplierModal(sup)}
                          >
                            Editar
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              const res = await clinicService.toggleSupplierActive(
                                sup.id,
                                !sup.active
                              );
                              if (res.ok) {
                                await refresh();
                                showToast({
                                  variant: 'success',
                                  title: sup.active
                                    ? 'Fornecedor inativado.'
                                    : 'Fornecedor reativado.',
                                });
                              }
                            }}
                          >
                            {sup.active ? 'Inativar' : 'Reativar'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Create Payable */}
      <Modal
        open={createPayableOpen}
        onClose={() => setCreatePayableOpen(false)}
        title="Nova conta a pagar"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreatePayable} className="space-y-4">
          <InputField
            id="payable-desc"
            label="Descrição da despesa"
            required
            value={payDescription}
            onChange={(e) => setPayDescription(e.target.value)}
            placeholder="Ex.: Compra de materiais descartáveis"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="payable-supplier"
              label="Fornecedor (opcional)"
              value={paySupplierId}
              onChange={(e) => setPaySupplierId(e.target.value)}
            >
              <option value="">Sem fornecedor vinculado</option>
              {suppliers
                .filter((s) => s.active)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </SelectField>

            <SelectField
              id="payable-category"
              label="Categoria de despesa"
              required
              value={payCategoryId}
              onChange={(e) => handleCategoryChangeInModal(e.target.value)}
            >
              {activeExpenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <SelectField
              id="payable-behavior"
              label="Comportamento do custo"
              value={payBehavior}
              onChange={(e) => setPayBehavior(e.target.value as ExpenseBehavior)}
            >
              <option value="fixed">Custo fixo</option>
              <option value="variable">Custo variável</option>
              <option value="unclassified">Não classificado</option>
            </SelectField>

            <SelectField
              id="payable-cc"
              label="Centro de custo (opcional)"
              value={payCostCenterId}
              onChange={(e) => setPayCostCenterId(e.target.value)}
            >
              <option value="">Sem centro específico</option>
              {costCenters
                .filter((cc) => cc.active)
                .map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code ? `${cc.code} — ` : ''}
                    {cc.name}
                  </option>
                ))}
            </SelectField>

            <InputField
              id="payable-amount"
              label="Valor (R$)"
              required
              value={payAmountInput}
              onChange={(e) => setPayAmountInput(e.target.value)}
              placeholder="0,00"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <InputField
              id="payable-issue"
              label="Data de emissão"
              type="date"
              required
              value={payIssueDate}
              onChange={(e) => setPayIssueDate(e.target.value)}
            />
            <InputField
              id="payable-competence"
              label="Competência"
              type="date"
              required
              value={payCompetenceDate}
              onChange={(e) => setPayCompetenceDate(e.target.value)}
            />
            <InputField
              id="payable-due"
              label="Vencimento"
              type="date"
              required
              value={payDueDate}
              onChange={(e) => setPayDueDate(e.target.value)}
            />
          </div>

          <TextareaField
            id="payable-notes"
            label="Observações (opcional)"
            rows={2}
            value={payNotes}
            onChange={(e) => setPayNotes(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setCreatePayableOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={paySaving}>
              {paySaving ? 'Salvando...' : 'Cadastrar conta a pagar'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Register Payment */}
      <Modal
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        title="Registrar pagamento (baixa)"
        maxWidthClass="max-w-2xl"
      >
        {paymentTarget && (
          <form onSubmit={handleRegisterPayment} className="space-y-4">
            <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-3 text-xs space-y-1">
              <div className="font-semibold text-[#142D40]">{paymentTarget.description}</div>
              <div className="text-[#64748B] flex flex-wrap gap-4">
                <span>Original: {formatCentsBRL(paymentTarget.amountCents)}</span>
                <span>Já pago: {formatCentsBRL(paymentTarget.paidAmountCents)}</span>
                <span className="font-semibold text-[#142D40]">
                  Saldo pendente:{' '}
                  {formatCentsBRL(
                    Math.max(0, paymentTarget.amountCents - paymentTarget.paidAmountCents)
                  )}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <InputField
                id="pm-date"
                label="Data do pagamento"
                type="date"
                required
                value={pmDate}
                onChange={(e) => setPmDate(e.target.value)}
              />
              <SelectField
                id="pm-account"
                label="Conta de origem"
                required
                value={pmAccountId}
                onChange={(e) => setPmAccountId(e.target.value)}
              >
                {activeOutflowAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </SelectField>
              <SelectField
                id="pm-method"
                label="Meio de pagamento"
                required
                value={pmMethodId}
                onChange={(e) => setPmMethodId(e.target.value)}
              >
                {activePaymentMethods.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.name}
                  </option>
                ))}
              </SelectField>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <InputField
                id="pm-principal"
                label="Principal pago (R$)"
                required
                value={pmPrincipalInput}
                onChange={(e) => setPmPrincipalInput(e.target.value)}
              />
              <InputField
                id="pm-interest"
                label="Juros (R$)"
                value={pmInterestInput}
                onChange={(e) => setPmInterestInput(e.target.value)}
              />
              <InputField
                id="pm-fine"
                label="Multa (R$)"
                value={pmFineInput}
                onChange={(e) => setPmFineInput(e.target.value)}
              />
              <InputField
                id="pm-discount"
                label="Desconto (R$)"
                value={pmDiscountInput}
                onChange={(e) => setPmDiscountInput(e.target.value)}
              />
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-900">
                Total desembolsado da conta (Principal + Juros + Multa - Desconto):
              </span>
              <span className="text-sm font-bold font-mono tabular-nums text-emerald-900">
                {formatCentsBRL(computedLiveOutflowCents)}
              </span>
            </div>

            <TextareaField
              id="pm-notes"
              label="Observações (opcional)"
              rows={2}
              value={pmNotes}
              onChange={(e) => setPmNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="ghost" onClick={() => setPaymentTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pmSaving}>
                {pmSaving ? 'Registrando...' : 'Confirmar pagamento'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Payable Detail */}
      <Modal
        open={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        title="Detalhes da conta a pagar"
        maxWidthClass="max-w-2xl"
      >
        {detailTarget && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#F4F7FA] border border-slate-200 rounded-lg p-3.5">
              <div>
                <span className="text-[#64748B]">Descrição:</span>{' '}
                <strong className="text-[#142D40]">{detailTarget.description}</strong>
              </div>
              <div>
                <span className="text-[#64748B]">Fornecedor:</span>{' '}
                <strong className="text-[#142D40]">
                  {detailTarget.supplierId
                    ? suppliersMap.get(detailTarget.supplierId)?.name ??
                      detailTarget.supplierNameSnapshot
                    : detailTarget.supplierNameSnapshot ?? 'Não informado'}
                </strong>
              </div>
              <div>
                <span className="text-[#64748B]">Categoria:</span>{' '}
                <strong className="text-[#142D40]">
                  {categoriesMap.get(detailTarget.categoryId)?.name ?? '—'}
                </strong>
              </div>
              <div>
                <span className="text-[#64748B]">Centro de custo:</span>{' '}
                <strong className="text-[#142D40]">
                  {detailTarget.costCenterId
                    ? costCentersMap.get(detailTarget.costCenterId)?.name ?? '—'
                    : '—'}
                </strong>
              </div>
              <div>
                <span className="text-[#64748B]">Vencimento:</span>{' '}
                <strong className="font-mono">{formatIsoDatePtBr(detailTarget.dueDate)}</strong>
              </div>
              <div>
                <span className="text-[#64748B]">Competência:</span>{' '}
                <strong className="font-mono">
                  {formatIsoDatePtBr(detailTarget.competenceDate)}
                </strong>
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-[#142D40] mb-2">Pagamentos vinculados</h4>
              {paymentRecords.filter((p) => p.payableTitleId === detailTarget.id).length === 0 ? (
                <p className="text-[#64748B]">Nenhum pagamento registrado até o momento.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-[#64748B]">
                        <th className="py-2 px-3">Data</th>
                        <th className="py-2 px-3">Conta / Meio</th>
                        <th className="py-2 px-3 text-right">Principal</th>
                        <th className="py-2 px-3 text-right">Juros/Multa</th>
                        <th className="py-2 px-3 text-right">Desconto</th>
                        <th className="py-2 px-3 text-right">Total pago</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paymentRecords
                        .filter((p) => p.payableTitleId === detailTarget.id)
                        .map((p) => (
                          <tr key={p.id}>
                            <td className="py-2 px-3 font-mono">{formatIsoDatePtBr(p.paidAt)}</td>
                            <td className="py-2 px-3">
                              {accountsMap.get(p.financialAccountId)?.name ?? '—'} ·{' '}
                              {methodsMap.get(p.paymentMethodId)?.name ?? '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">
                              {formatCentsBRL(p.principalPaidCents)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">
                              {formatCentsBRL(p.interestCents + p.fineCents)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">
                              {formatCentsBRL(p.discountCents)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-semibold text-[#142D40]">
                              {formatCentsBRL(p.totalOutflowCents)}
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
      </Modal>

      {/* Modal: Cancel Payable */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancelar conta a pagar"
        maxWidthClass="max-w-lg"
      >
        {cancelTarget && (
          <form onSubmit={handleCancelPayable} className="space-y-4">
            <p className="text-xs text-[#64748B]">
              Você está prestes a cancelar o título{' '}
              <strong className="text-[#142D40]">{cancelTarget.description}</strong> no valor de{' '}
              <strong className="font-mono">{formatCentsBRL(cancelTarget.amountCents)}</strong>.
            </p>
            <TextareaField
              id="payable-cancel-reason"
              label="Motivo do cancelamento"
              required
              rows={2}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="ghost" onClick={() => setCancelTarget(null)}>
                Voltar
              </Button>
              <Button type="submit" variant="danger" disabled={cancelSaving}>
                {cancelSaving ? 'Cancelando...' : 'Confirmar cancelamento'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Recurring Template */}
      <Modal
        open={tplModalOpen}
        onClose={() => setTplModalOpen(false)}
        title={editingTpl ? 'Editar despesa recorrente' : 'Nova despesa recorrente'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveTemplate} className="space-y-4">
          <InputField
            id="tpl-desc"
            label="Descrição do modelo recorrente"
            required
            value={tplDesc}
            onChange={(e) => setTplDesc(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="tpl-supplier"
              label="Fornecedor (opcional)"
              value={tplSupplierId}
              onChange={(e) => setTplSupplierId(e.target.value)}
            >
              <option value="">Sem fornecedor</option>
              {suppliers
                .filter((s) => s.active)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </SelectField>
            <SelectField
              id="tpl-category"
              label="Categoria de despesa"
              required
              value={tplCategoryId}
              onChange={(e) => setTplCategoryId(e.target.value)}
            >
              {activeExpenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <SelectField
              id="tpl-behavior"
              label="Comportamento"
              value={tplBehavior}
              onChange={(e) => setTplBehavior(e.target.value as ExpenseBehavior)}
            >
              <option value="fixed">Custo fixo</option>
              <option value="variable">Custo variável</option>
              <option value="unclassified">Não classificado</option>
            </SelectField>
            <SelectField
              id="tpl-cc"
              label="Centro de custo"
              value={tplCostCenterId}
              onChange={(e) => setTplCostCenterId(e.target.value)}
            >
              <option value="">Sem centro específico</option>
              {costCenters
                .filter((cc) => cc.active)
                .map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.name}
                  </option>
                ))}
            </SelectField>
            <InputField
              id="tpl-amount"
              label="Valor padrão (R$)"
              required
              value={tplAmountInput}
              onChange={(e) => setTplAmountInput(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <SelectField
              id="tpl-freq"
              label="Frequência"
              value={tplFrequency}
              onChange={(e) => setTplFrequency(e.target.value as RecurrenceFrequency)}
            >
              <option value="monthly">Mensal</option>
              <option value="weekly">Semanal</option>
              <option value="annual">Anual</option>
              <option value="custom_days">Intervalo em dias</option>
            </SelectField>
            {tplFrequency === 'custom_days' && (
              <InputField
                id="tpl-custom-days"
                label="Intervalo (dias)"
                type="number"
                min={1}
                max={365}
                required
                value={tplCustomDays}
                onChange={(e) => setTplCustomDays(e.target.value)}
              />
            )}
            <InputField
              id="tpl-start"
              label="Data inicial"
              type="date"
              required
              value={tplStartDate}
              onChange={(e) => setTplStartDate(e.target.value)}
            />
            <InputField
              id="tpl-end"
              label="Data final (ou nº de ocorrências)"
              type="date"
              value={tplEndDate}
              onChange={(e) => setTplEndDate(e.target.value)}
            />
            <InputField
              id="tpl-max-occ"
              label="Máx. ocorrências (1-60)"
              type="number"
              min={1}
              max={60}
              value={tplMaxOcc}
              onChange={(e) => setTplMaxOcc(e.target.value)}
            />
          </div>
          <TextareaField
            id="tpl-notes"
            label="Observações"
            rows={2}
            value={tplNotes}
            onChange={(e) => setTplNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setTplModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={tplSaving}>
              {tplSaving ? 'Salvando...' : 'Salvar modelo'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Preview & Generate Recurring Occurrences */}
      <Modal
        open={Boolean(previewTpl)}
        onClose={() => setPreviewTpl(null)}
        title="Pré-visualizar e gerar lançamentos recorrentes"
        maxWidthClass="max-w-2xl"
      >
        {previewTpl && (
          <div className="space-y-4">
            <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-3 text-xs">
              <div className="font-semibold text-[#142D40]">{previewTpl.description}</div>
              <div className="text-[#64748B] mt-0.5">
                Valor por ocorrência: {formatCentsBRL(previewTpl.amountCents)} · Selecione as
                ocorrências desejadas para gerar títulos em aberto.
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
              {previewOccurrences.map((occ) => {
                const checked = selectedOccKeys.has(occ.occurrenceKey);
                return (
                  <label
                    key={occ.occurrenceKey}
                    className={`flex items-center justify-between px-3 py-2.5 text-xs ${
                      occ.alreadyExists
                        ? 'bg-slate-50 text-slate-400 cursor-not-allowed'
                        : 'hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        disabled={occ.alreadyExists}
                        checked={occ.alreadyExists ? false : checked}
                        onChange={(e) => {
                          const next = new Set(selectedOccKeys);
                          if (e.target.checked) next.add(occ.occurrenceKey);
                          else next.delete(occ.occurrenceKey);
                          setSelectedOccKeys(next);
                        }}
                      />
                      <span>
                        Ocorrência #{occ.occurrenceIndex} — Vencimento:{' '}
                        <strong className="font-mono">{formatIsoDatePtBr(occ.dueDate)}</strong>
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-mono font-medium">
                        {formatCentsBRL(occ.amountCents)}
                      </span>
                      {occ.alreadyExists && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Já gerada
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="ghost" onClick={() => setPreviewTpl(null)}>
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={genSaving || selectedOccKeys.size === 0}
                onClick={handleGenerateOccurrences}
              >
                {genSaving
                  ? 'Gerando...'
                  : `Gerar ${selectedOccKeys.size} lançamento(s)`}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Supplier */}
      <Modal
        open={supModalOpen}
        onClose={() => setSupModalOpen(false)}
        title={editingSup ? 'Editar fornecedor' : 'Novo fornecedor'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveSupplier} className="space-y-3">
          <InputField
            id="sup-name"
            label="Nome / Razão social (demo)"
            required
            value={supName}
            onChange={(e) => setSupName(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField
              id="sup-cat"
              label="Ramo / Categoria sugerida"
              value={supCatHint}
              onChange={(e) => setSupCatHint(e.target.value)}
            />
            <InputField
              id="sup-doc"
              label="Documento fictício (opcional)"
              value={supDocDemo}
              onChange={(e) => setSupDocDemo(e.target.value)}
            />
            <InputField
              id="sup-phone"
              label="Telefone"
              value={supPhone}
              onChange={(e) => setSupPhone(e.target.value)}
            />
            <InputField
              id="sup-email"
              label="E-mail (example.com)"
              type="email"
              value={supEmail}
              onChange={(e) => setSupEmail(e.target.value)}
            />
          </div>
          <TextareaField
            id="sup-notes"
            label="Observações"
            rows={2}
            value={supNotes}
            onChange={(e) => setSupNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="ghost" onClick={() => setSupModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={supSaving}>
              {supSaving ? 'Salvando...' : 'Salvar fornecedor'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
