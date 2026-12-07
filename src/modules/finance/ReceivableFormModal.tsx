import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { useToast } from '@/src/app/ToastContext';
import {
  centsToInputValue,
  computeNetAmountCents,
  formatCentsBRL,
  parseCurrencyInputToCents,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { buildInstallmentsForReceivable } from '@/src/domain/receivablesRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatIsoDatePtBr, getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';
import { RECEIVABLE_ORIGIN_LABELS } from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import { EntityId, ReceivableOrigin } from '@/src/types/models';

export interface ReceivableFormPrefill {
  patientId?: EntityId;
  professionalId?: EntityId;
  appointmentId?: EntityId;
  treatmentPlanId?: EntityId;
  procedureId?: EntityId;
  procedureNameSnapshot?: string;
  origin?: ReceivableOrigin;
  description?: string;
  grossAmountCents?: number;
}

interface ReceivableFormModalProps {
  open: boolean;
  onClose: () => void;
  prefill?: ReceivableFormPrefill;
  onCreated?: () => void;
}

export function ReceivableFormModal({
  open,
  onClose,
  prefill,
  onCreated,
}: ReceivableFormModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);
  const incomeCategories = useMemo(
    () => (snapshot?.financialCategories ?? []).filter((c) => c.kind === 'income' && c.active),
    [snapshot]
  );

  const [origin, setOrigin] = useState<ReceivableOrigin>('manual');
  const [patientId, setPatientId] = useState('');
  const [professionalId, setProfessionalId] = useState('');
  const [procedureId, setProcedureId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [costCenterId, setCostCenterId] = useState('');
  const [description, setDescription] = useState('');
  const [grossInput, setGrossInput] = useState('');
  const [discountInput, setDiscountInput] = useState('0,00');
  const [additionInput, setAdditionInput] = useState('0,00');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [competenceDate, setCompetenceDate] = useState(todayIso);
  const [firstDueDate, setFirstDueDate] = useState(todayIso);
  const [installmentCount, setInstallmentCount] = useState('1');
  const [downPaymentInput, setDownPaymentInput] = useState('0,00');
  const [intervalDays, setIntervalDays] = useState('30');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [financialResponsibleName, setFinancialResponsibleName] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setOrigin(prefill?.origin ?? 'manual');
    setPatientId(prefill?.patientId ?? '');
    setProfessionalId(prefill?.professionalId ?? '');
    setProcedureId(prefill?.procedureId ?? '');
    setCategoryId(incomeCategories[0]?.id ?? '');
    setCostCenterId(snapshot?.costCenters.find((cc) => cc.active)?.id ?? '');
    setDescription(prefill?.description ?? '');
    setGrossInput(
      prefill?.grossAmountCents ? centsToInputValue(prefill.grossAmountCents) : ''
    );
    setDiscountInput('0,00');
    setAdditionInput('0,00');
    setIssueDate(todayIso);
    setCompetenceDate(todayIso);
    setFirstDueDate(todayIso);
    setInstallmentCount('1');
    setDownPaymentInput('0,00');
    setIntervalDays('30');
    setPaymentMethodId(snapshot?.paymentMethods.find((m) => m.active)?.id ?? '');
    setFinancialResponsibleName('');
    setNotes('');
  }, [open, prefill, incomeCategories, snapshot, todayIso]);

  const grossCents = parseCurrencyInputToCents(grossInput) ?? 0;
  const discountCents = parseCurrencyInputToCents(discountInput) ?? 0;
  const additionCents = parseCurrencyInputToCents(additionInput) ?? 0;
  const downCents = parseCurrencyInputToCents(downPaymentInput) ?? 0;
  const countNum = Math.max(1, Math.min(48, Number(installmentCount) || 1));
  const intervalNum = Math.max(1, Number(intervalDays) || 30);
  const netCents = computeNetAmountCents(grossCents, discountCents, additionCents);

  const previewInstallments = useMemo(() => {
    if (netCents <= 0 || !isValidCivilDate(firstDueDate)) return [];
    if (downCents >= netCents && countNum > 1) return [];
    return buildInstallmentsForReceivable(
      {
        categoryId: categoryId || 'preview',
        origin,
        description: description || 'Preview',
        grossAmountCents: grossCents,
        discountCents,
        additionCents,
        issueDate,
        competenceDate,
        firstDueDate,
        installmentCount: countNum,
        downPaymentCents: downCents,
        intervalDays: intervalNum,
      },
      todayIso
    );
  }, [
    netCents,
    firstDueDate,
    downCents,
    countNum,
    categoryId,
    origin,
    description,
    grossCents,
    discountCents,
    additionCents,
    issueDate,
    competenceDate,
    intervalNum,
    todayIso,
  ]);

  if (!snapshot) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedGross = parseCurrencyInputToCents(grossInput, { allowZero: false });
    const parsedDisc = parseOptionalCurrencyInputToCents(discountInput);
    const parsedAdd = parseOptionalCurrencyInputToCents(additionInput);
    const parsedDown = parseOptionalCurrencyInputToCents(downPaymentInput);

    if (parsedGross === null || parsedGross <= 0) {
      showToast({
        variant: 'error',
        title: 'Valor bruto inválido',
        description: 'Informe um valor bruto positivo no padrão pt-BR (ex.: 1.250,00).',
      });
      return;
    }
    if (parsedDisc === null || parsedAdd === null || parsedDown === null) {
      showToast({
        variant: 'error',
        title: 'Valor monetário malformado',
        description:
          'Verifique desconto, acréscimo e entrada. Utilize o formato pt-BR (ex.: 1.250,50).',
      });
      return;
    }

    setSaving(true);
    const res = await clinicService.createReceivableTitle({
      patientId: patientId || undefined,
      professionalId: professionalId || undefined,
      appointmentId: prefill?.appointmentId,
      treatmentPlanId: prefill?.treatmentPlanId,
      procedureId: procedureId || prefill?.procedureId,
      procedureNameSnapshot: prefill?.procedureNameSnapshot,
      categoryId,
      costCenterId: costCenterId || undefined,
      origin,
      description,
      grossAmountCents: parsedGross,
      discountCents: parsedDisc,
      additionCents: parsedAdd,
      issueDate,
      competenceDate,
      firstDueDate,
      installmentCount: countNum,
      downPaymentCents: countNum > 1 ? parsedDown : 0,
      intervalDays: intervalNum,
      paymentMethodId: paymentMethodId || undefined,
      financialResponsibleName: financialResponsibleName || undefined,
      notes,
    });
    setSaving(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Não foi possível criar conta a receber',
        description: res.error,
      });
      return;
    }

    await refresh();
    showToast({
      variant: 'success',
      title: 'Conta a receber cadastrada',
      description: `${res.data?.description} (${res.data?.installments.length} parcela(s)).`,
    });
    onCreated?.();
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nova conta a receber"
      subtitle="Geração explícita de título e parcelas — nenhum recebimento financeiro é baixado automaticamente."
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField
            id="rec-origin"
            label="Origem"
            value={origin}
            onChange={(e) => setOrigin(e.target.value as ReceivableOrigin)}
          >
            {Object.entries(RECEIVABLE_ORIGIN_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </SelectField>

          <SelectField
            id="rec-patient"
            label="Paciente (opcional)"
            value={patientId}
            onChange={(e) => setPatientId(e.target.value)}
          >
            <option value="">Sem paciente vinculado</option>
            {snapshot.patients
              .filter((p) => p.status === 'active')
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} ({p.internalCode})
                </option>
              ))}
          </SelectField>
        </div>

        <InputField
          id="rec-desc"
          label="Descrição do lançamento"
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Ex.: Instalação de implante ou consulta clínica"
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <SelectField
            id="rec-cat"
            label="Categoria de receita"
            required
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            {incomeCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>

          <SelectField
            id="rec-cc"
            label="Centro de custo"
            value={costCenterId}
            onChange={(e) => setCostCenterId(e.target.value)}
          >
            <option value="">Sem centro de custo</option>
            {snapshot.costCenters
              .filter((cc) => cc.active)
              .map((cc) => (
                <option key={cc.id} value={cc.id}>
                  {cc.name}
                </option>
              ))}
          </SelectField>

          <SelectField
            id="rec-prof"
            label="Profissional relacionado"
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
          >
            <option value="">Sem profissional</option>
            {snapshot.professionals
              .filter((p) => p.active)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </SelectField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField
            id="rec-proc"
            label="Procedimento do catálogo (opcional)"
            value={procedureId}
            onChange={(e) => setProcedureId(e.target.value)}
          >
            <option value="">Nenhum</option>
            {snapshot.procedures
              .filter((p) => p.active)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code ? `${p.code} — ` : ''}
                  {p.name}
                </option>
              ))}
          </SelectField>

          <InputField
            id="rec-resp"
            label="Responsável financeiro (opcional)"
            value={financialResponsibleName}
            onChange={(e) => setFinancialResponsibleName(e.target.value)}
            placeholder="Quando distinto do paciente"
          />
        </div>

        {/* Values */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <InputField
            id="rec-gross"
            label="Valor bruto (R$)"
            required
            value={grossInput}
            onChange={(e) => setGrossInput(e.target.value)}
            placeholder="0,00"
          />
          <InputField
            id="rec-disc"
            label="Desconto (R$)"
            value={discountInput}
            onChange={(e) => setDiscountInput(e.target.value)}
            placeholder="0,00"
          />
          <InputField
            id="rec-add"
            label="Acréscimo (R$)"
            value={additionInput}
            onChange={(e) => setAdditionInput(e.target.value)}
            placeholder="0,00"
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[#172B3A]">Valor líquido</span>
            <div className="h-10 rounded-lg border border-slate-200 bg-[#F4F7FA] px-3 flex items-center font-mono tabular-nums text-sm font-semibold text-[#142D40]">
              {formatCentsBRL(Math.max(0, netCents))}
            </div>
          </div>
        </div>

        {/* Dates & Installments */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <InputField
            id="rec-issue"
            label="Data de emissão"
            type="date"
            required
            value={issueDate}
            onChange={(e) => setIssueDate(e.target.value)}
          />
          <InputField
            id="rec-comp"
            label="Competência"
            type="date"
            required
            value={competenceDate}
            onChange={(e) => setCompetenceDate(e.target.value)}
          />
          <InputField
            id="rec-due"
            label="1º vencimento"
            type="date"
            required
            value={firstDueDate}
            onChange={(e) => setFirstDueDate(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <InputField
            id="rec-count"
            label="Nº de parcelas"
            type="number"
            min={1}
            max={48}
            required
            value={installmentCount}
            onChange={(e) => setInstallmentCount(e.target.value)}
          />
          <InputField
            id="rec-down"
            label="Entrada (R$, opcional)"
            value={downPaymentInput}
            onChange={(e) => setDownPaymentInput(e.target.value)}
            disabled={countNum <= 1}
          />
          <InputField
            id="rec-int"
            label="Intervalo (dias)"
            type="number"
            min={1}
            max={365}
            value={intervalDays}
            onChange={(e) => setIntervalDays(e.target.value)}
            disabled={countNum <= 1}
          />
          <SelectField
            id="rec-pm"
            label="Meio sugerido"
            value={paymentMethodId}
            onChange={(e) => setPaymentMethodId(e.target.value)}
          >
            <option value="">A definir no recebimento</option>
            {snapshot.paymentMethods
              .filter((m) => m.active)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </SelectField>
        </div>

        {previewInstallments.length > 0 && (
          <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 space-y-1.5 text-xs">
            <div className="font-semibold text-[#142D40]">
              Prévia do parcelamento ({previewInstallments.length}x · soma exata{' '}
              <span className="font-mono tabular-nums">{formatCentsBRL(netCents)}</span>)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-28 overflow-y-auto">
              {previewInstallments.map((inst) => (
                <div
                  key={inst.installmentNumber}
                  className="bg-white border border-slate-200 rounded px-2 py-1 flex items-center justify-between font-mono tabular-nums text-[11px]"
                >
                  <span>
                    {inst.installmentNumber}/{inst.totalInstallments} ·{' '}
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
          id="rec-notes"
          label="Observações"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" disabled={saving}>
            {saving ? 'Gerando...' : 'Confirmar conta a receber'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
