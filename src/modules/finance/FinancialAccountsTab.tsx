import React, { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Landmark,
  Pencil,
  Plus,
  Power,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  centsToInputValue,
  deriveFinancialAccountBalanceCents,
  formatCentsBRL,
  parseCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { useClinicData } from '@/src/hooks/useClinicData';
import {
  formatDateTimePtBr,
  formatIsoDatePtBr,
  getTodayIsoDate,
  isValidCivilDate,
} from '@/src/lib/date';
import {
  FINANCIAL_ACCOUNT_TYPE_LABELS,
  FINANCIAL_MOVEMENT_ORIGIN_LABELS,
} from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import { FinancialAccount, FinancialAccountType } from '@/src/types/models';

export function FinancialAccountsTab() {
  const { snapshot, refresh } = useClinicData();
  const { session } = useSession();
  const { showToast } = useToast();

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FinancialAccount | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<FinancialAccountType>('conta_bancaria');
  const [institutionDemo, setInstitutionDemo] = useState('');
  const [initialBalanceInput, setInitialBalanceInput] = useState('0,00');
  const [initialBalanceDate, setInitialBalanceDate] = useState(() =>
    getTodayIsoDate(snapshot?.clinic.timezone ?? 'America/Maceio')
  );
  const [active, setActive] = useState(true);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [adjustModalAccount, setAdjustModalAccount] = useState<FinancialAccount | null>(null);
  const [adjustDirection, setAdjustDirection] = useState<'in' | 'out'>('in');
  const [adjustAmountInput, setAdjustAmountInput] = useState('');
  const [adjustDate, setAdjustDate] = useState(() =>
    getTodayIsoDate(snapshot?.clinic.timezone ?? 'America/Maceio')
  );
  const [adjustJustification, setAdjustJustification] = useState('');
  const [adjustSaving, setAdjustSaving] = useState(false);

  const accounts = snapshot?.financialAccounts ?? [];
  const movements = snapshot?.financialMovements ?? [];
  const cardSettlements = snapshot?.cardSettlements ?? [];
  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';

  const accountBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const acc of accounts) {
      map.set(acc.id, deriveFinancialAccountBalanceCents(acc, movements));
    }
    return map;
  }, [accounts, movements]);

  const totalActiveAvailableBalanceCents = useMemo(() => {
    return accounts
      .filter((a) => a.active && a.type !== 'cartao_recebimento')
      .reduce((acc, item) => acc + (accountBalances.get(item.id) ?? item.initialBalanceCents), 0);
  }, [accounts, accountBalances]);

  const pendingCardSettlementsCents = useMemo(() => {
    return cardSettlements
      .filter((s) => s.status === 'pendente')
      .reduce((sum, s) => sum + s.expectedNetAmountCents, 0);
  }, [cardSettlements]);

  const unreviewedAccountsCount = useMemo(
    () => accounts.filter((a) => a.initialBalanceDateSource === 'migrated_unreviewed').length,
    [accounts]
  );

  const manualAdjustments = useMemo(() => {
    return movements
      .filter((m) => m.origin === 'ajuste_manual')
      .slice(0, 15);
  }, [movements]);

  if (!snapshot) return null;

  const openCreateModal = () => {
    setEditingAccount(null);
    setName('');
    setType('conta_bancaria');
    setInstitutionDemo('');
    setInitialBalanceInput('0,00');
    setInitialBalanceDate(getTodayIsoDate(timezone));
    setActive(true);
    setNotes('');
    setAccountModalOpen(true);
  };

  const openEditModal = (account: FinancialAccount) => {
    setEditingAccount(account);
    setName(account.name);
    setType(account.type);
    setInstitutionDemo(account.institutionDemo ?? '');
    setInitialBalanceInput(centsToInputValue(account.initialBalanceCents));
    setInitialBalanceDate(account.initialBalanceDate ?? getTodayIsoDate(timezone));
    setActive(account.active);
    setNotes(account.notes ?? '');
    setAccountModalOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const initialCents = parseCurrencyInputToCents(initialBalanceInput, {
      allowNegative: true,
      allowZero: true,
    });
    if (initialCents === null) {
      showToast({
        variant: 'error',
        title: 'Valor inválido',
        description: 'Informe um saldo inicial válido em reais no padrão pt-BR (ex.: 1.500,00).',
      });
      return;
    }
    if (!isValidCivilDate(initialBalanceDate)) {
      showToast({
        variant: 'error',
        title: 'Data de referência inválida',
        description: 'Informe uma data civil válida para referência do saldo inicial.',
      });
      return;
    }

    setSaving(true);
    const payload = {
      name,
      type,
      institutionDemo,
      initialBalanceCents: initialCents,
      initialBalanceDate,
      active,
      notes,
    };

    const res = editingAccount
      ? await clinicService.updateFinancialAccount(editingAccount.id, payload)
      : await clinicService.createFinancialAccount(payload);
    setSaving(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Não foi possível salvar a conta',
        description: res.error,
      });
      return;
    }

    await refresh();
    setAccountModalOpen(false);
    showToast({
      variant: 'success',
      title: editingAccount ? 'Conta atualizada' : 'Conta financeira cadastrada',
      description: `${res.data?.name} salva no armazenamento demonstrativo.`,
    });
  };

  const handleToggleActive = async (account: FinancialAccount) => {
    const res = await clinicService.toggleFinancialAccountActive(account.id, !account.active);
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao alterar situação',
        description: res.error,
      });
      return;
    }
    await refresh();
    showToast({
      variant: 'info',
      title: !account.active ? 'Conta reativada' : 'Conta inativada',
      description: `${account.name} agora está ${!account.active ? 'ativa' : 'inativa'}.`,
    });
  };

  const openAdjustModal = (account: FinancialAccount) => {
    setAdjustModalAccount(account);
    setAdjustDirection('in');
    setAdjustAmountInput('');
    setAdjustDate(getTodayIsoDate(timezone));
    setAdjustJustification('');
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModalAccount) return;

    const amountCents = parseCurrencyInputToCents(adjustAmountInput, {
      allowNegative: false,
      allowZero: false,
    });
    if (amountCents === null) {
      showToast({
        variant: 'error',
        title: 'Valor de ajuste inválido',
        description: 'Informe um valor positivo maior que zero (ex.: 120,50).',
      });
      return;
    }

    const currentProf = snapshot.professionals.find((p) => p.id === session?.professionalId);
    setAdjustSaving(true);
    const res = await clinicService.adjustFinancialAccountBalance(
      {
        accountId: adjustModalAccount.id,
        direction: adjustDirection,
        amountCents,
        occurredAt: adjustDate,
        justification: adjustJustification,
      },
      {
        userId: session?.userId,
        name: currentProf?.name ?? 'Operador Demo',
      }
    );
    setAdjustSaving(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Ajuste não registrado',
        description: res.error,
      });
      return;
    }

    await refresh();
    setAdjustModalAccount(null);
    showToast({
      variant: 'success',
      title: 'Ajuste de saldo registrado',
      description: 'Movimentação de ajuste manual lançada com justificativa.',
    });
  };

  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#142D40]">
            Contas financeiras e caixas
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Saldo atual calculado dinamicamente a partir do saldo inicial mais movimentações
            registradas.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={openCreateModal}
          icon={<Plus className="w-4 h-4" />}
        >
          Nova conta financeira
        </Button>
      </div>

      {/* Consolidated Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Saldo disponível consolidado (ativas)
          </div>
          <div className="mt-1 text-xl font-semibold text-[#142D40] font-mono tabular-nums">
            {formatCentsBRL(totalActiveAvailableBalanceCents)}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">
            {accounts.filter((a) => a.active && a.type !== 'cartao_recebimento').length} conta(s)
            disponível(is) · exclui recebíveis de cartão
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            A liquidar cartão (previsto)
          </div>
          <div className="mt-1 text-xl font-semibold text-[#24677D] font-mono tabular-nums">
            {formatCentsBRL(pendingCardSettlementsCents)}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">
            Separado do saldo disponível até a liquidação efetiva
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Contas e movimentações
          </div>
          <div className="mt-1 text-xl font-semibold text-[#172B3A] font-mono tabular-nums">
            {accounts.length} conta(s) · {movements.length} mov.
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">
            {accounts.filter((a) => !a.active).length} inativa(s)
            {unreviewedAccountsCount > 0
              ? ` · ${unreviewedAccountsCount} com data inicial migrada`
              : ''}
          </div>
        </div>
      </div>

      {unreviewedAccountsCount > 0 && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          <strong>Revisão administrativa recomendada:</strong> {unreviewedAccountsCount} conta(s)
          foram migradas de uma versão anterior e receberam uma data de referência estimada para o
          saldo inicial, preservando o saldo atual. Clique em <strong>Editar</strong> na conta para
          confirmar ou ajustar a data de referência.
        </div>
      )}

      {/* Accounts Table */}
      {accounts.length === 0 ? (
        <EmptyState
          icon={<Landmark className="w-5 h-5" />}
          title="Nenhuma conta financeira cadastrada"
          description="Cadastre caixas físicos, contas bancárias fictícias ou contas digitais demonstrativas."
          action={
            <Button variant="primary" size="sm" onClick={openCreateModal}>
              Cadastrar primeira conta
            </Button>
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[#64748B] font-semibold">
                  <th className="py-3 px-4">Conta / Instituição (demo)</th>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4 text-right">Saldo inicial</th>
                  <th className="py-3 px-4 text-right">Saldo atual derivado</th>
                  <th className="py-3 px-4">Situação</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accounts.map((acc) => {
                  const derived = accountBalances.get(acc.id) ?? acc.initialBalanceCents;
                  return (
                    <tr
                      key={acc.id}
                      className={acc.active ? 'hover:bg-slate-50/70' : 'bg-slate-50/60 opacity-75'}
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#172B3A]">{acc.name}</div>
                        {acc.institutionDemo && (
                          <div className="text-[11px] text-[#64748B]">{acc.institutionDemo}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#172B3A]">
                        {FINANCIAL_ACCOUNT_TYPE_LABELS[acc.type] ?? acc.type}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#64748B]">
                        <div>{formatCentsBRL(acc.initialBalanceCents)}</div>
                        <div className="text-[10px] font-sans text-[#64748B] mt-0.5">
                          {acc.initialBalanceDate
                            ? `Ref.: ${formatIsoDatePtBr(acc.initialBalanceDate)}`
                            : 'Sem data ref.'}
                          {acc.initialBalanceDateSource === 'migrated_unreviewed' && (
                            <span className="ml-1 text-amber-700 font-medium">(revisar)</span>
                          )}
                        </div>
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                          derived < 0 ? 'text-red-700' : 'text-[#142D40]'
                        }`}
                      >
                        {formatCentsBRL(derived)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={
                            acc.active
                              ? 'text-emerald-700 font-medium'
                              : 'text-slate-500 font-medium'
                          }
                        >
                          {acc.active ? 'Ativa' : 'Inativa'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openAdjustModal(acc)}
                            icon={<ArrowDownUp className="w-3.5 h-3.5" />}
                          >
                            Ajustar saldo
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(acc)}
                            icon={<Pencil className="w-3.5 h-3.5" />}
                          >
                            Editar
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleToggleActive(acc)}
                            icon={<Power className="w-3.5 h-3.5" />}
                          >
                            {acc.active ? 'Inativar' : 'Ativar'}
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

      {/* Manual Adjustments Traceability */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[#142D40]">
            Histórico recente de ajustes manuais de saldo
          </h3>
          <p className="text-xs text-[#64748B]">
            Todo ajuste manual cria uma movimentação rastreável com justificativa e não altera o
            resultado operacional de receitas/despesas.
          </p>
        </div>

        {manualAdjustments.length === 0 ? (
          <p className="text-xs text-[#64748B]">Nenhum ajuste manual registrado até o momento.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {manualAdjustments.map((mov) => {
              const acc = accountMap.get(mov.accountId);
              return (
                <div
                  key={mov.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="font-medium text-[#172B3A]">
                      {acc?.name ?? 'Conta'} ·{' '}
                      <span className="text-[#64748B]">
                        {FINANCIAL_MOVEMENT_ORIGIN_LABELS[mov.origin] ?? mov.origin}
                      </span>
                    </div>
                    <div className="text-[#64748B]">
                      Justificativa: <span className="text-[#172B3A]">{mov.justification}</span>
                    </div>
                    <div className="text-[11px] text-[#64748B] font-mono tabular-nums">
                      Data: {formatIsoDatePtBr(mov.occurredAt)} · Registrado por{' '}
                      {mov.recordedByName ?? 'Operador Demo'} em{' '}
                      {formatDateTimePtBr(mov.createdAt, timezone)}
                    </div>
                  </div>
                  <div
                    className={`font-mono tabular-nums font-semibold shrink-0 ${
                      mov.direction === 'in' ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {mov.direction === 'in' ? '+' : '-'} {formatCentsBRL(mov.amountCents)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Account Modal */}
      <Modal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        title={editingAccount ? 'Editar conta financeira' : 'Nova conta financeira'}
        subtitle="Contas fictícias de demonstração. Não informe dados bancários reais."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleSaveAccount(e)} className="space-y-4">
          <InputField
            id="fin-acc-name"
            label="Nome da conta"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: Conta Bancária Demo 02"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="fin-acc-type"
              label="Tipo de conta"
              required
              value={type}
              onChange={(e) => setType(e.target.value as FinancialAccountType)}
            >
              {Object.entries(FINANCIAL_ACCOUNT_TYPE_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </SelectField>

            <InputField
              id="fin-acc-initial"
              label="Saldo inicial (R$)"
              required
              value={initialBalanceInput}
              onChange={(e) => setInitialBalanceInput(e.target.value)}
              placeholder="0,00"
              hint="Padrão pt-BR: ex. 1.500,00 ou -250,00."
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField
              id="fin-acc-initial-date"
              label="Data de referência do saldo inicial"
              type="date"
              required
              value={initialBalanceDate}
              onChange={(e) => setInitialBalanceDate(e.target.value)}
              hint="Movimentações anteriores a esta data não são somadas ao saldo inicial."
            />

            <InputField
              id="fin-acc-inst"
              label="Instituição / Banco (fictício)"
              value={institutionDemo}
              onChange={(e) => setInstitutionDemo(e.target.value)}
              placeholder="Ex.: Banco Demo S.A."
            />
          </div>

          <TextareaField
            id="fin-acc-notes"
            label="Observações"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <label className="flex items-center gap-2 text-xs text-[#172B3A]">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Conta ativa para novos lançamentos</span>
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button variant="secondary" type="button" onClick={() => setAccountModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar conta'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Manual Balance Adjustment Modal */}
      <Modal
        open={Boolean(adjustModalAccount)}
        onClose={() => setAdjustModalAccount(null)}
        title="Ajuste manual de saldo"
        subtitle={adjustModalAccount ? `Conta: ${adjustModalAccount.name}` : undefined}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSaveAdjustment(e)} className="space-y-4">
          <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs flex items-center justify-between">
            <span className="text-[#64748B]">Saldo atual derivado:</span>
            <span className="font-mono tabular-nums font-semibold text-[#142D40]">
              {adjustModalAccount
                ? formatCentsBRL(
                    accountBalances.get(adjustModalAccount.id) ??
                      adjustModalAccount.initialBalanceCents
                  )
                : 'R$ 0,00'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="fin-adj-dir"
              label="Tipo de ajuste"
              required
              value={adjustDirection}
              onChange={(e) => setAdjustDirection(e.target.value as 'in' | 'out')}
            >
              <option value="in">Entrada (+) / Acréscimo</option>
              <option value="out">Saída (-) / Dedução</option>
            </SelectField>

            <InputField
              id="fin-adj-amount"
              label="Valor do ajuste (R$)"
              required
              value={adjustAmountInput}
              onChange={(e) => setAdjustAmountInput(e.target.value)}
              placeholder="0,00"
            />
          </div>

          <InputField
            id="fin-adj-date"
            label="Data do ajuste"
            type="date"
            required
            value={adjustDate}
            onChange={(e) => setAdjustDate(e.target.value)}
          />

          <TextareaField
            id="fin-adj-just"
            label="Justificativa obrigatória"
            required
            rows={3}
            value={adjustJustification}
            onChange={(e) => setAdjustJustification(e.target.value)}
            placeholder="Descreva o motivo do ajuste manual de conferência de caixa/saldo..."
          />

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button
              variant="secondary"
              type="button"
              onClick={() => setAdjustModalAccount(null)}
            >
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={adjustSaving}>
              {adjustSaving ? 'Registrando...' : 'Registrar ajuste'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
