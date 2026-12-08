import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { buildBudgetReceivableInput } from '@/src/domain/budgetRules';
import {
  formatCentsBRL,
  parseCurrencyInputToCents,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { buildInstallmentsForReceivable } from '@/src/domain/receivablesRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDatePtBr, getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';
import { clinicService } from '@/src/services/clinicService';
import { Budget } from '@/src/types/models';

interface BudgetConvertModalProps {
  budget: Budget | null;
  onClose: () => void;
  onConverted?: () => void;
}

export function BudgetConvertModal({ budget, onClose, onConverted }: BudgetConvertModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { effectivePermissions } = useSession();
  const { showToast } = useToast();
  const submittingRef = useRef(false);

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const incomeCategories = useMemo(
    () => (snapshot?.financialCategories ?? []).filter((c) => c.kind === 'income' && c.active),
    [snapshot]
  );
  const costCenters = useMemo(
    () => (snapshot?.costCenters ?? []).filter((c) => c.active),
    [snapshot]
  );
  const paymentMethods = useMemo(
    () => (snapshot?.paymentMethods ?? []).filter((m) => m.active),
    [snapshot]
  );

  const [categoryId, setCategoryId] = useState('');
  const [costCenterId, setCostCenterId] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [competenceDate, setCompetenceDate] = useState(todayIso);
  const [firstDueDate, setFirstDueDate] = useState(todayIso);
  const [installmentCount, setInstallmentCount] = useState('1');
  const [downPaymentInput, setDownPaymentInput] = useState('0,00');
  const [intervalDays, setIntervalDays] = useState('30');
  const [financialResponsibleName, setFinancialResponsibleName] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!budget) return;
    setCategoryId(incomeCategories[0]?.id ?? '');
    setCostCenterId(costCenters[0]?.id ?? '');
    setPaymentMethodId('');
    setIssueDate(todayIso);
    setCompetenceDate(todayIso);
    setFirstDueDate(todayIso);
    setInstallmentCount(String(budget.suggestedInstallmentCount ?? 1));
    setDownPaymentInput('0,00');
    setIntervalDays(String(budget.suggestedIntervalDays ?? 30));
    setFinancialResponsibleName(budget.financialResponsibleName ?? '');
    setNotes('');
  }, [budget, todayIso, incomeCategories, costCenters]);

  const effectiveNetCents =
    budget?.partialAcceptance && budget.acceptedTotalCents !== undefined
      ? budget.acceptedTotalCents
      : (budget?.netTotalCents ?? 0);
  const effectiveGrossCents =
    budget?.partialAcceptance && budget.acceptedSubtotalCents !== undefined
      ? budget.acceptedSubtotalCents
      : (budget?.subtotalCents ?? 0);
  const effectiveDiscountCents =
    budget?.partialAcceptance && budget.acceptedDiscountCents !== undefined
      ? budget.acceptedDiscountCents
      : (budget ? budget.itemDiscountsTotalCents + budget.globalDiscountCents : 0);

  const previewInstallments = useMemo(() => {
    if (!budget || !isValidCivilDate(firstDueDate)) return [];
    const count = Math.max(1, Math.min(48, Number(installmentCount) || 1));
    const down = parseCurrencyInputToCents(downPaymentInput) ?? 0;
    const interval = Math.max(1, Number(intervalDays) || 30);
    const recInput = buildBudgetReceivableInput(budget, {
      categoryId,
      costCenterId: costCenterId || undefined,
      issueDate,
      competenceDate,
      firstDueDate,
      installmentCount: count,
      downPaymentCents: down > 0 && down < effectiveNetCents ? down : 0,
      intervalDays: interval,
      paymentMethodId: paymentMethodId || undefined,
    });
    return buildInstallmentsForReceivable(recInput, todayIso);
  }, [
    budget,
    categoryId,
    costCenterId,
    issueDate,
    competenceDate,
    firstDueDate,
    installmentCount,
    downPaymentInput,
    intervalDays,
    paymentMethodId,
    todayIso,
  ]);

  if (!budget) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    const down = parseOptionalCurrencyInputToCents(downPaymentInput);
    if (down === null) {
      showToast({
        variant: 'error',
        title: 'Valor de entrada inválido',
        description: 'Informe a entrada no formato pt-BR (ex.: 500,00) ou deixe em branco.',
      });
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const count = Number(installmentCount) || 1;
      const interval = Number(intervalDays) || 30;

      const res = await clinicService.convertBudgetToReceivables(
        budget.id,
        {
          categoryId,
          costCenterId: costCenterId || undefined,
          issueDate,
          competenceDate,
          firstDueDate,
          installmentCount: count,
          downPaymentCents: down,
          intervalDays: interval,
          paymentMethodId: paymentMethodId || undefined,
          financialResponsibleName: financialResponsibleName || undefined,
          notes: notes || undefined,
        },
        { effectivePermissions }
      );

      if (!res.ok || !res.data) {
        showToast({
          variant: 'error',
          title: res.error ?? 'Não foi possível converter o orçamento.',
        });
        return;
      }

      await refresh();
      showToast({
        variant: 'success',
        title: `Orçamento ${budget.code} convertido em título a receber (${res.data.receivableTitle.installments.length} parcela(s)).`,
      });
      onConverted?.();
      onClose();
    } finally {
      setSaving(false);
      submittingRef.current = false;
    }
  };

  return (
    <Modal
      open={Boolean(budget)}
      onClose={onClose}
      title={`Converter Orçamento ${budget.code} em Contas a Receber`}
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="bg-[#F4F7FA] border border-slate-200 rounded-xl p-3.5 space-y-1 text-xs">
          <div className="font-semibold text-[#142D40]">
            {budget.title}
            {budget.partialAcceptance && (
              <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800">
                Aceite parcial ({budget.acceptedItemIds?.length ?? 0}/{budget.items.length} itens)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[#64748B]">
            <span>
              Valor bruto{budget.partialAcceptance ? ' aceito' : ''}:{' '}
              <strong className="font-mono tabular-nums text-[#172B3A]">
                {formatCentsBRL(effectiveGrossCents)}
              </strong>
            </span>
            <span>
              Descontos:{' '}
              <strong className="font-mono tabular-nums text-[#172B3A]">
                -{formatCentsBRL(effectiveDiscountCents)}
              </strong>
            </span>
            <span>
              {budget.partialAcceptance ? 'Líquido aceito a gerar' : 'Líquido a gerar'}:{' '}
              <strong className="font-mono tabular-nums text-[#142D40]">
                {formatCentsBRL(effectiveNetCents)}
              </strong>
            </span>
          </div>
          <p className="text-[11px] text-[#64748B] pt-1">
            Esta conversão gera apenas o título em Contas a receber a partir do orçamento já aceito
            (comercial demo) — não registra recebimento em caixa nem conclui etapas clínicas.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField
            id="convert-category"
            label="Categoria de receita"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            required
          >
            <option value="">Selecione</option>
            {incomeCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </SelectField>

          <SelectField
            id="convert-cost-center"
            label="Centro de custo (opcional)"
            value={costCenterId}
            onChange={(e) => setCostCenterId(e.target.value)}
          >
            <option value="">Nenhum</option>
            {costCenters.map((cc) => (
              <option key={cc.id} value={cc.id}>
                {cc.code ? `${cc.code} — ` : ''}
                {cc.name}
              </option>
            ))}
          </SelectField>

          <SelectField
            id="convert-payment-method"
            label="Meio de pagamento previsto (opcional)"
            value={paymentMethodId}
            onChange={(e) => setPaymentMethodId(e.target.value)}
          >
            <option value="">A definir no recebimento</option>
            {paymentMethods.map((pm) => (
              <option key={pm.id} value={pm.id}>
                {pm.name}
              </option>
            ))}
          </SelectField>

          <InputField
            id="convert-responsible"
            label="Responsável financeiro (opcional)"
            value={financialResponsibleName}
            onChange={(e) => setFinancialResponsibleName(e.target.value)}
            placeholder="Nome do responsável pela quitação"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <InputField
            id="convert-issue"
            label="Emissão"
            type="date"
            value={issueDate}
            onChange={(e) => setIssueDate(e.target.value)}
            required
          />
          <InputField
            id="convert-competence"
            label="Competência"
            type="date"
            value={competenceDate}
            onChange={(e) => setCompetenceDate(e.target.value)}
            required
          />
          <InputField
            id="convert-first-due"
            label="1º vencimento"
            type="date"
            value={firstDueDate}
            onChange={(e) => setFirstDueDate(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <InputField
            id="convert-installments"
            label="Nº de parcelas"
            type="number"
            min={1}
            max={48}
            value={installmentCount}
            onChange={(e) => setInstallmentCount(e.target.value)}
            required
          />
          <InputField
            id="convert-down-payment"
            label="Entrada (R$)"
            value={downPaymentInput}
            onChange={(e) => setDownPaymentInput(e.target.value)}
          />
          <InputField
            id="convert-interval"
            label="Intervalo (dias)"
            type="number"
            min={1}
            max={365}
            value={intervalDays}
            onChange={(e) => setIntervalDays(e.target.value)}
          />
        </div>

        {/* Installments preview */}
        {previewInstallments.length > 0 && (
          <div className="border border-slate-200 rounded-xl p-3 space-y-2">
            <div className="text-xs font-semibold text-[#142D40]">
              Prévia das parcelas ({previewInstallments.length}x)
            </div>
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 text-xs">
              {previewInstallments.map((inst) => (
                <div
                  key={inst.id}
                  className="py-1.5 flex items-center justify-between font-mono tabular-nums"
                >
                  <span className="text-[#64748B]">
                    Parcela {inst.installmentNumber}/{inst.totalInstallments} · Venc.{' '}
                    {formatIsoDatePtBr(inst.dueDate)}
                  </span>
                  <span className="font-semibold text-[#172B3A]">
                    {formatCentsBRL(inst.amountCents)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <TextareaField
          id="convert-notes"
          label="Observações do título (opcional)"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={saving}>
            {saving ? 'Convertendo...' : 'Confirmar conversão em Contas a receber'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
