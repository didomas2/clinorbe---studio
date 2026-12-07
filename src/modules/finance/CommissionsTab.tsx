import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { formatBasisPointsPct } from '@/src/domain/commissionRules';
import {
  centsToInputValue,
  formatCentsBRL,
  parseCurrencyInputToCents,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addDaysToIsoDate, formatIsoDatePtBr, getTodayIsoDate } from '@/src/lib/date';
import {
  COMMISSION_BASE_LABELS,
  COMMISSION_MODALITY_LABELS,
  COMMISSION_STATUS_LABELS,
  COMMISSION_TRIGGER_LABELS,
} from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import {
  CommissionBase,
  CommissionEntry,
  CommissionEntryStatus,
  CommissionModality,
  CommissionRule,
  CommissionTrigger,
} from '@/src/types/models';

type CommissionsSubView = 'entries' | 'rules' | 'payouts';

const ENTRY_STATUS_BADGE: Record<CommissionEntryStatus, string> = {
  calculated: 'bg-sky-50 text-[#24677D] border-sky-200',
  pending_approval: 'bg-amber-50 text-amber-900 border-amber-300',
  approved: 'bg-emerald-50 text-emerald-900 border-emerald-300',
  paid: 'bg-slate-100 text-[#142D40] border-slate-300',
  reversed: 'bg-red-50 text-red-800 border-red-200',
};

export function CommissionsTab() {
  const { snapshot, refresh } = useClinicData();
  const { session } = useSession();
  const { showToast } = useToast();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const [subView, setSubView] = useState<CommissionsSubView>('entries');
  const [profFilter, setProfFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | CommissionEntryStatus>('all');
  const [selectedEntryIds, setSelectedEntryIds] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);

  // Rule modal
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<CommissionRule | null>(null);
  const [ruleProfId, setRuleProfId] = useState('');
  const [ruleProcId, setRuleProcId] = useState('');
  const [ruleModality, setRuleModality] = useState<CommissionModality>('percentage_bp');
  const [rulePctInput, setRulePctInput] = useState('35,00');
  const [ruleFixedInput, setRuleFixedInput] = useState('0,00');
  const [ruleBase, setRuleBase] = useState<CommissionBase>('net_after_discount');
  const [ruleTrigger, setRuleTrigger] = useState<CommissionTrigger>('procedure_completed');
  const [ruleActive, setRuleActive] = useState(true);
  const [ruleNotes, setRuleNotes] = useState('');
  const [ruleSaving, setRuleSaving] = useState(false);

  // Manual entry modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualProfId, setManualProfId] = useState('');
  const [manualPatientId, setManualPatientId] = useState('');
  const [manualProcId, setManualProcId] = useState('');
  const [manualDesc, setManualDesc] = useState('');
  const [manualBaseInput, setManualBaseInput] = useState('0,00');
  const [manualCommissionInput, setManualCommissionInput] = useState('');
  const [manualDate, setManualDate] = useState(todayIso);
  const [manualNotes, setManualNotes] = useState('');
  const [manualSaving, setManualSaving] = useState(false);

  // Reversal modal
  const [reverseTarget, setReverseTarget] = useState<CommissionEntry | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseSaving, setReverseSaving] = useState(false);

  // Payout modal
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [payoutProfId, setPayoutProfId] = useState('');
  const [payoutPeriodStart, setPayoutPeriodStart] = useState(() => addDaysToIsoDate(todayIso, -30));
  const [payoutPeriodEnd, setPayoutPeriodEnd] = useState(() => todayIso);
  const [payoutPaidAt, setPayoutPaidAt] = useState(() => todayIso);
  const [payoutAccountId, setPayoutAccountId] = useState('');
  const [payoutMethodId, setPayoutMethodId] = useState('');
  const [payoutNotes, setPayoutNotes] = useState('');
  const [payoutSaving, setPayoutSaving] = useState(false);

  const professionals = snapshot?.professionals ?? [];
  const procedures = snapshot?.procedures ?? [];
  const patients = snapshot?.patients ?? [];
  const accounts = useMemo(
    () =>
      (snapshot?.financialAccounts ?? []).filter(
        (a) => a.active && a.type !== 'cartao_recebimento'
      ),
    [snapshot]
  );
  const paymentMethods = useMemo(
    () => (snapshot?.paymentMethods ?? []).filter((m) => m.active && !m.requiresCardSettlement),
    [snapshot]
  );

  const rules = snapshot?.commissionRules ?? [];
  const entries = snapshot?.commissionEntries ?? [];
  const payouts = snapshot?.professionalPayouts ?? [];

  const profMap = useMemo(() => new Map(professionals.map((p) => [p.id, p])), [professionals]);
  const procMap = useMemo(() => new Map(procedures.map((p) => [p.id, p])), [procedures]);
  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);
  const accountMap = useMemo(
    () => new Map((snapshot?.financialAccounts ?? []).map((a) => [a.id, a])),
    [snapshot]
  );
  const pmMap = useMemo(
    () => new Map((snapshot?.paymentMethods ?? []).map((m) => [m.id, m])),
    [snapshot]
  );

  const operatorName =
    professionals.find((p) => p.id === session?.professionalId)?.name ?? 'Operador Demo';

  const kpis = useMemo(() => {
    let pendingCents = 0;
    let approvedCents = 0;
    let paidCents = 0;
    for (const e of entries) {
      if (e.status === 'pending_approval' || e.status === 'calculated') {
        pendingCents += e.commissionAmountCents;
      } else if (e.status === 'approved') {
        approvedCents += e.commissionAmountCents;
      } else if (e.status === 'paid') {
        paidCents += e.commissionAmountCents;
      }
    }
    return {
      pendingCents,
      approvedCents,
      paidCents,
      activeRulesCount: rules.filter((r) => r.active).length,
    };
  }, [entries, rules]);

  const filteredEntries = useMemo(() => {
    return entries
      .filter((e) => {
        if (profFilter !== 'all' && e.professionalId !== profFilter) return false;
        if (statusFilter !== 'all' && e.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => b.referenceDate.localeCompare(a.referenceDate));
  }, [entries, profFilter, statusFilter]);

  const selectedEntries = useMemo(() => {
    const set = new Set(selectedEntryIds);
    return entries.filter((e) => set.has(e.id));
  }, [entries, selectedEntryIds]);

  const selectedPendingIds = useMemo(
    () =>
      selectedEntries
        .filter((e) => e.status === 'pending_approval' || e.status === 'calculated')
        .map((e) => e.id),
    [selectedEntries]
  );

  const selectedApprovedEntries = useMemo(
    () => selectedEntries.filter((e) => e.status === 'approved' && !e.payoutId),
    [selectedEntries]
  );

  const toggleSelectEntry = (id: string) => {
    setSelectedEntryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleGeneratePending = async () => {
    setGenerating(true);
    try {
      const res = await clinicService.generatePendingCommissionEntries();
      if (!res.ok) {
        showToast({ variant: 'error', title: res.error ?? 'Erro ao apurar comissões.' });
        return;
      }
      await refresh();
      const count = res.data?.length ?? 0;
      showToast({
        variant: count > 0 ? 'success' : 'info',
        title:
          count > 0
            ? `${count} nova(s) comissão(ões) apurada(s) conforme as regras ativas.`
            : 'Nenhuma nova comissão elegível pendente de apuração (duplicidades evitadas).',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleApproveIds = async (ids: string[]) => {
    const res = await clinicService.approveCommissionEntries(ids);
    if (!res.ok) {
      showToast({ variant: 'error', title: res.error ?? 'Falha ao aprovar comissões.' });
      return;
    }
    await refresh();
    setSelectedEntryIds((prev) => prev.filter((id) => !ids.includes(id)));
    showToast({
      variant: 'success',
      title: `${res.data?.length ?? ids.length} comissão(ões) aprovada(s) para repasse.`,
    });
  };

  const openNewRuleModal = () => {
    setEditingRule(null);
    setRuleProfId(professionals[0]?.id ?? '');
    setRuleProcId('');
    setRuleModality('percentage_bp');
    setRulePctInput('35,00');
    setRuleFixedInput('0,00');
    setRuleBase('net_after_discount');
    setRuleTrigger('procedure_completed');
    setRuleActive(true);
    setRuleNotes('');
    setRuleModalOpen(true);
  };

  const openEditRuleModal = (rule: CommissionRule) => {
    setEditingRule(rule);
    setRuleProfId(rule.professionalId);
    setRuleProcId(rule.procedureId ?? '');
    setRuleModality(rule.modality);
    setRulePctInput(
      rule.percentageBp !== undefined ? (rule.percentageBp / 100).toFixed(2).replace('.', ',') : '0,00'
    );
    setRuleFixedInput(centsToInputValue(rule.fixedAmountCents ?? 0));
    setRuleBase(rule.calculationBase);
    setRuleTrigger(rule.trigger);
    setRuleActive(rule.active);
    setRuleNotes(rule.notes ?? '');
    setRuleModalOpen(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedPct = Number(rulePctInput.replace(/\./g, '').replace(',', '.'));
    const percentageBp = Number.isFinite(normalizedPct) ? Math.round(normalizedPct * 100) : 0;
    const fixedAmountCents =
      ruleModality === 'fixed_cents'
        ? parseCurrencyInputToCents(ruleFixedInput, { allowZero: false })
        : 0;
    if (ruleModality === 'fixed_cents' && fixedAmountCents === null) {
      showToast({
        variant: 'error',
        title: 'Valor fixo inválido',
        description: 'Informe um valor fixo positivo no padrão pt-BR (ex.: 150,00).',
      });
      return;
    }

    setRuleSaving(true);
    try {
      const payload = {
        professionalId: ruleProfId,
        procedureId: ruleProcId || undefined,
        modality: ruleModality,
        percentageBp: ruleModality === 'percentage_bp' ? percentageBp : undefined,
        fixedAmountCents:
          ruleModality === 'fixed_cents' ? (fixedAmountCents ?? undefined) : undefined,
        calculationBase: ruleBase,
        trigger: ruleTrigger,
        active: ruleActive,
        notes: ruleNotes || undefined,
      };

      const res = editingRule
        ? await clinicService.updateCommissionRule(editingRule.id, payload)
        : await clinicService.createCommissionRule(payload);

      if (!res.ok) {
        showToast({ variant: 'error', title: res.error ?? 'Erro ao salvar regra.' });
        return;
      }

      await refresh();
      showToast({
        variant: 'success',
        title: editingRule
          ? 'Regra atualizada (lançamentos históricos permanecem preservados).'
          : 'Regra de comissão cadastrada.',
      });
      setRuleModalOpen(false);
    } finally {
      setRuleSaving(false);
    }
  };

  const handleToggleRule = async (rule: CommissionRule) => {
    const res = await clinicService.toggleCommissionRuleActive(rule.id, !rule.active);
    if (!res.ok) {
      showToast({ variant: 'error', title: res.error ?? 'Erro ao alterar status da regra.' });
      return;
    }
    await refresh();
    showToast({
      variant: 'success',
      title: rule.active ? 'Regra inativada.' : 'Regra reativada.',
    });
  };

  const openManualModal = () => {
    setManualProfId(professionals[0]?.id ?? '');
    setManualPatientId('');
    setManualProcId('');
    setManualDesc('');
    setManualBaseInput('0,00');
    setManualCommissionInput('');
    setManualDate(todayIso);
    setManualNotes('');
    setManualOpen(true);
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const baseAmountCents = parseOptionalCurrencyInputToCents(manualBaseInput);
    if (baseAmountCents === null) {
      showToast({
        variant: 'error',
        title: 'Valor base inválido',
        description: 'Informe um valor base válido no padrão pt-BR (ex.: 800,00).',
      });
      return;
    }
    let manualCommCents: number | undefined = undefined;
    if (manualCommissionInput.trim()) {
      const parsedOverride = parseCurrencyInputToCents(manualCommissionInput, { allowZero: false });
      if (parsedOverride === null) {
        showToast({
          variant: 'error',
          title: 'Valor de comissão inválido',
          description: 'Informe uma comissão válida no padrão pt-BR (ex.: 200,00) ou deixe em branco.',
        });
        return;
      }
      manualCommCents = parsedOverride;
    }

    setManualSaving(true);
    try {
      const res = await clinicService.createManualCommissionEntry({
        professionalId: manualProfId,
        patientId: manualPatientId || undefined,
        procedureId: manualProcId || undefined,
        procedureNameSnapshot: manualDesc,
        baseAmountCents,
        commissionAmountCents: manualCommCents,
        referenceDate: manualDate,
        notes: manualNotes || undefined,
      });

      if (!res.ok) {
        showToast({ variant: 'error', title: res.error ?? 'Erro ao criar comissão manual.' });
        return;
      }

      await refresh();
      showToast({ variant: 'success', title: 'Lançamento de comissão criado.' });
      setManualOpen(false);
    } finally {
      setManualSaving(false);
    }
  };

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setReverseSaving(true);
    try {
      const res = await clinicService.reverseCommissionEntry(reverseTarget.id, reverseReason);
      if (!res.ok) {
        showToast({ variant: 'error', title: res.error ?? 'Não foi possível estornar.' });
        return;
      }
      await refresh();
      showToast({ variant: 'success', title: 'Lançamento de comissão estornado.' });
      setReverseTarget(null);
      setReverseReason('');
    } finally {
      setReverseSaving(false);
    }
  };

  const openPayoutModal = () => {
    const distinctProfs = Array.from(new Set(selectedApprovedEntries.map((e) => e.professionalId)));
    if (distinctProfs.length !== 1) {
      showToast({
        variant: 'error',
        title: 'Selecione comissões aprovadas de um único profissional para fechar o repasse.',
      });
      return;
    }
    setPayoutProfId(distinctProfs[0]);
    setPayoutAccountId(accounts[0]?.id ?? '');
    setPayoutMethodId(paymentMethods[0]?.id ?? '');
    setPayoutPeriodStart(addDaysToIsoDate(todayIso, -30));
    setPayoutPeriodEnd(todayIso);
    setPayoutPaidAt(todayIso);
    setPayoutNotes('');
    setPayoutOpen(true);
  };

  const handleCreatePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayoutSaving(true);
    try {
      const ids = selectedApprovedEntries
        .filter((item) => item.professionalId === payoutProfId)
        .map((item) => item.id);

      const res = await clinicService.createProfessionalPayout(
        {
          professionalId: payoutProfId,
          periodStart: payoutPeriodStart,
          periodEnd: payoutPeriodEnd,
          paidAt: payoutPaidAt,
          financialAccountId: payoutAccountId,
          paymentMethodId: payoutMethodId,
          commissionEntryIds: ids,
          notes: payoutNotes || undefined,
        },
        { userId: session?.userId, name: operatorName }
      );

      if (!res.ok || !res.data) {
        showToast({ variant: 'error', title: res.error ?? 'Falha ao registrar repasse.' });
        return;
      }

      await refresh();
      setSelectedEntryIds([]);
      setPayoutOpen(false);
      showToast({
        variant: 'success',
        title: `Repasse de ${formatCentsBRL(res.data.payout.totalAmountCents)} registrado com débito em conta financeira.`,
      });
    } finally {
      setPayoutSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
            Pendente de aprovação
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-800">
            {formatCentsBRL(kpis.pendingCents)}
          </div>
          <p className="text-[11px] text-[#64748B]">Aguardando conferência gerencial</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
            Aprovado para repasse
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#24677D]">
            {formatCentsBRL(kpis.approvedCents)}
          </div>
          <p className="text-[11px] text-[#64748B]">Pronto para fechamento de pagamento</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
            Total já repassado
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#142D40]">
            {formatCentsBRL(kpis.paidCents)}
          </div>
          <p className="text-[11px] text-[#64748B]">{payouts.length} pagamento(s) concluído(s)</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
            Regras ativas
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-[#142D40]">
            {kpis.activeRulesCount}
          </div>
          <p className="text-[11px] text-[#64748B]">Precedência: específica &gt; geral</p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 inline-flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setSubView('entries')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            subView === 'entries'
              ? 'bg-[#142D40] text-white'
              : 'text-[#172B3A] hover:bg-slate-100'
          }`}
        >
          Apurações e Repasses ({entries.length})
        </button>
        <button
          type="button"
          onClick={() => setSubView('rules')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            subView === 'rules'
              ? 'bg-[#142D40] text-white'
              : 'text-[#172B3A] hover:bg-slate-100'
          }`}
        >
          Regras de Comissão ({rules.length})
        </button>
        <button
          type="button"
          onClick={() => setSubView('payouts')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
            subView === 'payouts'
              ? 'bg-[#142D40] text-white'
              : 'text-[#172B3A] hover:bg-slate-100'
          }`}
        >
          Histórico de Pagamentos ({payouts.length})
        </button>
      </div>

      {/* Sub-view: Entries */}
      {subView === 'entries' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 max-w-xl">
              <SelectField
                id="comm-filter-prof"
                label="Profissional"
                value={profFilter}
                onChange={(e) => setProfFilter(e.target.value)}
              >
                <option value="all">Todos os profissionais</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectField>

              <SelectField
                id="comm-filter-status"
                label="Situação"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | CommissionEntryStatus)}
              >
                <option value="all">Todas as situações</option>
                {(Object.keys(COMMISSION_STATUS_LABELS) as CommissionEntryStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {COMMISSION_STATUS_LABELS[st]}
                  </option>
                ))}
              </SelectField>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={generating}
                onClick={() => void handleGeneratePending()}
                icon={<RefreshCw className="w-3.5 h-3.5" />}
              >
                {generating ? 'Apurando...' : 'Apurar pendentes'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={openManualModal}
                icon={<Plus className="w-3.5 h-3.5" />}
              >
                Lançamento manual
              </Button>
              {selectedPendingIds.length > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void handleApproveIds(selectedPendingIds)}
                  icon={<ClipboardCheck className="w-3.5 h-3.5" />}
                >
                  Aprovar ({selectedPendingIds.length})
                </Button>
              )}
              {selectedApprovedEntries.length > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={openPayoutModal}
                  icon={<Landmark className="w-3.5 h-3.5" />}
                >
                  Pagar repasse ({selectedApprovedEntries.length})
                </Button>
              )}
            </div>
          </div>

          {filteredEntries.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-5 h-5" />}
              title="Nenhuma comissão localizada"
              description="Clique em 'Apurar pendentes' para verificar atendimentos concluídos e recebimentos elegíveis ou registre manualmente."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B]">
                      <th className="py-3 px-3 w-10 text-center">Sel.</th>
                      <th className="py-3 px-4 whitespace-nowrap">Data ref.</th>
                      <th className="py-3 px-4">Profissional & Procedimento</th>
                      <th className="py-3 px-4">Regra aplicada (snapshot)</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Base</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Comissão</th>
                      <th className="py-3 px-4 whitespace-nowrap">Situação</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredEntries.map((entry) => {
                      const prof = profMap.get(entry.professionalId);
                      const patient = entry.patientId ? patientMap.get(entry.patientId) : undefined;
                      const selectable =
                        entry.status === 'pending_approval' ||
                        entry.status === 'calculated' ||
                        (entry.status === 'approved' && !entry.payoutId);
                      const checked = selectedEntryIds.includes(entry.id);

                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-3 text-center">
                            {selectable && (
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleSelectEntry(entry.id)}
                                aria-label={`Selecionar comissão ${entry.procedureNameSnapshot}`}
                                className="rounded border-slate-300 text-[#24677D] focus:ring-[#24677D]"
                              />
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap text-[#172B3A]">
                            {formatIsoDatePtBr(entry.referenceDate)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-[#172B3A]">
                              {prof?.name ?? 'Profissional'}
                            </div>
                            <div className="text-[11px] text-[#64748B]">
                              {entry.procedureNameSnapshot}
                              {patient ? ` · ${patient.fullName}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[11px] text-[#64748B]">
                            {entry.ruleDescriptionSnapshot}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap text-[#64748B]">
                            {formatCentsBRL(entry.baseAmountCents)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap text-[#142D40]">
                            {formatCentsBRL(entry.commissionAmountCents)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${
                                ENTRY_STATUS_BADGE[entry.status]
                              }`}
                            >
                              {COMMISSION_STATUS_LABELS[entry.status] ?? entry.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {(entry.status === 'pending_approval' ||
                                entry.status === 'calculated') && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => void handleApproveIds([entry.id])}
                                  icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                                >
                                  Aprovar
                                </Button>
                              )}
                              {entry.status !== 'paid' && entry.status !== 'reversed' && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => {
                                    setReverseTarget(entry);
                                    setReverseReason('');
                                  }}
                                  icon={<RotateCcw className="w-3.5 h-3.5" />}
                                >
                                  Estornar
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
        </div>
      )}

      {/* Sub-view: Rules */}
      {subView === 'rules' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#172B3A]">
                Regras de Comissão por Profissional e Procedimento
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Precedência: regra específica (profissional + procedimento) prevalece sobre regra
                geral do profissional. Alterações não reescrevem apurações históricas.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={openNewRuleModal}
              icon={<Plus className="w-4 h-4" />}
            >
              Nova regra
            </Button>
          </div>

          {rules.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-5 h-5" />}
              title="Nenhuma regra cadastrada"
              description="Configure regras gerais ou específicas por procedimento para automatizar apurações."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B]">
                      <th className="py-3 px-4">Profissional</th>
                      <th className="py-3 px-4">Escopo</th>
                      <th className="py-3 px-4">Valor / Modalidade</th>
                      <th className="py-3 px-4">Base & Gatilho</th>
                      <th className="py-3 px-4">Situação</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rules.map((rule) => {
                      const prof = profMap.get(rule.professionalId);
                      const proc = rule.procedureId ? procMap.get(rule.procedureId) : undefined;
                      return (
                        <tr key={rule.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-semibold text-[#172B3A]">
                            {prof?.name ?? 'Profissional'}
                          </td>
                          <td className="py-3 px-4">
                            {proc ? (
                              <div>
                                <span className="inline-block px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[#24677D] text-[10px] font-semibold">
                                  Específica (precedência)
                                </span>
                                <div className="text-[#172B3A] mt-0.5">
                                  {proc.code ? `${proc.code} — ` : ''}
                                  {proc.name}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[#64748B]">Geral do profissional</span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#142D40]">
                            {rule.modality === 'percentage_bp'
                              ? formatBasisPointsPct(rule.percentageBp ?? 0)
                              : rule.modality === 'fixed_cents'
                                ? formatCentsBRL(rule.fixedAmountCents ?? 0)
                                : 'Sem repasse'}
                          </td>
                          <td className="py-3 px-4 text-[11px] text-[#64748B]">
                            <div>{COMMISSION_BASE_LABELS[rule.calculationBase]}</div>
                            <div>{COMMISSION_TRIGGER_LABELS[rule.trigger]}</div>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`text-[11px] font-medium ${
                                rule.active ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {rule.active ? 'Ativa' : 'Inativa'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => openEditRuleModal(rule)}
                                icon={<Pencil className="w-3.5 h-3.5" />}
                              >
                                Editar
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => void handleToggleRule(rule)}
                              >
                                {rule.active ? 'Inativar' : 'Reativar'}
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

      {/* Sub-view: Payout history */}
      {subView === 'payouts' && (
        <div className="space-y-4">
          {payouts.length === 0 ? (
            <EmptyState
              icon={<Landmark className="w-5 h-5" />}
              title="Nenhum repasse pago ainda"
              description="Selecione comissões aprovadas na aba 'Apurações e Repasses' e clique em 'Pagar repasse'."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B]">
                      <th className="py-3 px-4">Pagamento / Período</th>
                      <th className="py-3 px-4">Profissional</th>
                      <th className="py-3 px-4">Conta & Meio</th>
                      <th className="py-3 px-4 text-center">Itens</th>
                      <th className="py-3 px-4 text-right">Total pago</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payouts.map((po) => {
                      const prof = profMap.get(po.professionalId);
                      const acc = accountMap.get(po.financialAccountId);
                      const pm = pmMap.get(po.paymentMethodId);
                      return (
                        <tr key={po.id}>
                          <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-[#142D40]">
                              {formatIsoDatePtBr(po.paidAt)}
                            </div>
                            <div className="text-[11px] text-[#64748B]">
                              Ref.: {formatIsoDatePtBr(po.periodStart)} a{' '}
                              {formatIsoDatePtBr(po.periodEnd)}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-semibold text-[#172B3A]">
                            {prof?.name ?? 'Profissional'}
                            {po.notes && (
                              <div className="font-normal text-[11px] text-[#64748B]">{po.notes}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-[#64748B]">
                            <div>{acc?.name ?? 'Conta'}</div>
                            <div className="text-[11px]">{pm?.name ?? 'Meio'}</div>
                          </td>
                          <td className="py-3 px-4 text-center font-mono tabular-nums">
                            {po.commissionEntryIds.length}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#142D40] whitespace-nowrap">
                            {formatCentsBRL(po.totalAmountCents)}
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

      {/* Rule Form Modal */}
      <Modal
        open={ruleModalOpen}
        onClose={() => setRuleModalOpen(false)}
        title={editingRule ? 'Editar Regra de Comissão' : 'Nova Regra de Comissão'}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleSaveRule(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="rule-prof"
              label="Profissional"
              value={ruleProfId}
              onChange={(e) => setRuleProfId(e.target.value)}
              required
            >
              <option value="">Selecione</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>

            <SelectField
              id="rule-proc"
              label="Procedimento (opcional)"
              value={ruleProcId}
              onChange={(e) => setRuleProcId(e.target.value)}
            >
              <option value="">Regra geral do profissional</option>
              {procedures
                .filter((pr) => pr.active)
                .map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.code ? `${pr.code} — ` : ''}
                    {pr.name}
                  </option>
                ))}
            </SelectField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="rule-modality"
              label="Modalidade"
              value={ruleModality}
              onChange={(e) => setRuleModality(e.target.value as CommissionModality)}
            >
              {(Object.keys(COMMISSION_MODALITY_LABELS) as CommissionModality[]).map((mod) => (
                <option key={mod} value={mod}>
                  {COMMISSION_MODALITY_LABELS[mod]}
                </option>
              ))}
            </SelectField>

            {ruleModality === 'percentage_bp' && (
              <InputField
                id="rule-pct"
                label="Percentual (%)"
                value={rulePctInput}
                onChange={(e) => setRulePctInput(e.target.value)}
                placeholder="Ex.: 35,00"
                required
              />
            )}

            {ruleModality === 'fixed_cents' && (
              <InputField
                id="rule-fixed"
                label="Valor fixo (R$)"
                value={ruleFixedInput}
                onChange={(e) => setRuleFixedInput(e.target.value)}
                placeholder="Ex.: 250,00"
                required
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="rule-base"
              label="Base de cálculo"
              value={ruleBase}
              onChange={(e) => setRuleBase(e.target.value as CommissionBase)}
            >
              {(Object.keys(COMMISSION_BASE_LABELS) as CommissionBase[]).map((b) => (
                <option key={b} value={b}>
                  {COMMISSION_BASE_LABELS[b]}
                </option>
              ))}
            </SelectField>

            <SelectField
              id="rule-trigger"
              label="Gatilho de apuração"
              value={ruleTrigger}
              onChange={(e) => setRuleTrigger(e.target.value as CommissionTrigger)}
            >
              {(Object.keys(COMMISSION_TRIGGER_LABELS) as CommissionTrigger[]).map((tr) => (
                <option key={tr} value={tr}>
                  {COMMISSION_TRIGGER_LABELS[tr]}
                </option>
              ))}
            </SelectField>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#172B3A]">
            <input
              type="checkbox"
              checked={ruleActive}
              onChange={(e) => setRuleActive(e.target.checked)}
              className="rounded border-slate-300 text-[#24677D] focus:ring-[#24677D]"
            />
            <span>Regra ativa para novas apurações</span>
          </label>

          <TextareaField
            id="rule-notes"
            label="Observações (opcional)"
            rows={2}
            value={ruleNotes}
            onChange={(e) => setRuleNotes(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button type="button" variant="secondary" size="sm" onClick={() => setRuleModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={ruleSaving}>
              {ruleSaving ? 'Salvando...' : 'Salvar regra'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Manual Entry Modal */}
      <Modal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        title="Novo Lançamento Manual de Comissão"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleCreateManual(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="manual-prof"
              label="Profissional"
              value={manualProfId}
              onChange={(e) => setManualProfId(e.target.value)}
              required
            >
              <option value="">Selecione</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>

            <InputField
              id="manual-date"
              label="Data de referência"
              type="date"
              value={manualDate}
              onChange={(e) => setManualDate(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="manual-patient"
              label="Paciente (opcional)"
              value={manualPatientId}
              onChange={(e) => setManualPatientId(e.target.value)}
            >
              <option value="">Sem vínculo</option>
              {patients.map((pt) => (
                <option key={pt.id} value={pt.id}>
                  {pt.fullName}
                </option>
              ))}
            </SelectField>

            <SelectField
              id="manual-proc"
              label="Procedimento (opcional)"
              value={manualProcId}
              onChange={(e) => {
                const id = e.target.value;
                setManualProcId(id);
                const proc = procedures.find((p) => p.id === id);
                if (proc && !manualDesc) setManualDesc(proc.name);
              }}
            >
              <option value="">Outro / manual</option>
              {procedures.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.name}
                </option>
              ))}
            </SelectField>
          </div>

          <InputField
            id="manual-desc"
            label="Descrição do procedimento / serviço"
            value={manualDesc}
            onChange={(e) => setManualDesc(e.target.value)}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField
              id="manual-base"
              label="Valor base (R$)"
              value={manualBaseInput}
              onChange={(e) => setManualBaseInput(e.target.value)}
              required
            />
            <InputField
              id="manual-comm"
              label="Comissão (R$ — vazio calcula pela regra)"
              value={manualCommissionInput}
              onChange={(e) => setManualCommissionInput(e.target.value)}
              placeholder="Opcional se houver regra ativa"
            />
          </div>

          <TextareaField
            id="manual-notes"
            label="Observações (opcional)"
            rows={2}
            value={manualNotes}
            onChange={(e) => setManualNotes(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button type="button" variant="secondary" size="sm" onClick={() => setManualOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={manualSaving}>
              {manualSaving ? 'Registrando...' : 'Criar lançamento'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reverse Entry Modal */}
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title="Estornar Lançamento de Comissão"
        maxWidthClass="max-w-md"
      >
        {reverseTarget && (
          <form onSubmit={(e) => void handleConfirmReverse(e)} className="space-y-4">
            <p className="text-xs text-[#64748B]">
              Você está estornando a comissão de{' '}
              <strong className="text-[#142D40]">
                {formatCentsBRL(reverseTarget.commissionAmountCents)}
              </strong>{' '}
              referente a <strong className="text-[#172B3A]">{reverseTarget.procedureNameSnapshot}</strong>.
            </p>
            <TextareaField
              id="reverse-comm-reason"
              label="Justificativa do estorno"
              rows={3}
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setReverseTarget(null)}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="danger" size="sm" disabled={reverseSaving}>
                {reverseSaving ? 'Estornando...' : 'Confirmar estorno'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Payout Modal */}
      <Modal
        open={payoutOpen}
        onClose={() => setPayoutOpen(false)}
        title="Fechar e Pagar Repasse ao Profissional"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleCreatePayout(e)} className="space-y-4">
          <div className="bg-[#F4F7FA] border border-slate-200 rounded-xl p-3.5 space-y-1 text-xs">
            <div className="font-semibold text-[#142D40]">
              {profMap.get(payoutProfId)?.name ?? 'Profissional'}
            </div>
            <div className="flex items-center justify-between text-[#64748B]">
              <span>{selectedApprovedEntries.length} comissão(ões) aprovada(s)</span>
              <span className="font-mono tabular-nums text-sm font-bold text-[#142D40]">
                {formatCentsBRL(
                  selectedApprovedEntries.reduce((s, item) => s + item.commissionAmountCents, 0)
                )}
              </span>
            </div>
            <p className="text-[11px] text-[#64748B] pt-1">
              Será registrada uma única movimentação de saída na conta pagadora selecionada, sem
              duplicar título em Contas a pagar.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <InputField
              id="payout-start"
              label="Início do período"
              type="date"
              value={payoutPeriodStart}
              onChange={(e) => setPayoutPeriodStart(e.target.value)}
              required
            />
            <InputField
              id="payout-end"
              label="Fim do período"
              type="date"
              value={payoutPeriodEnd}
              onChange={(e) => setPayoutPeriodEnd(e.target.value)}
              required
            />
            <InputField
              id="payout-date"
              label="Data do pagamento"
              type="date"
              value={payoutPaidAt}
              onChange={(e) => setPayoutPaidAt(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="payout-account"
              label="Conta financeira pagadora"
              value={payoutAccountId}
              onChange={(e) => setPayoutAccountId(e.target.value)}
              required
            >
              <option value="">Selecione</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </SelectField>

            <SelectField
              id="payout-method"
              label="Meio de pagamento"
              value={payoutMethodId}
              onChange={(e) => setPayoutMethodId(e.target.value)}
              required
            >
              <option value="">Selecione</option>
              {paymentMethods.map((pm) => (
                <option key={pm.id} value={pm.id}>
                  {pm.name}
                </option>
              ))}
            </SelectField>
          </div>

          <TextareaField
            id="payout-notes"
            label="Observações do repasse (opcional)"
            rows={2}
            value={payoutNotes}
            onChange={(e) => setPayoutNotes(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button type="button" variant="secondary" size="sm" onClick={() => setPayoutOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={payoutSaving}>
              {payoutSaving ? 'Registrando...' : 'Confirmar pagamento de repasse'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
