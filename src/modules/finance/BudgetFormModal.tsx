import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Tags, Trash2 } from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  BudgetItemInput,
  computeBudgetTotals,
} from '@/src/domain/budgetRules';
import {
  centsToInputValue,
  formatCentsBRL,
  parseCurrencyInputToCents,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addDaysToIsoDate, getTodayIsoDate } from '@/src/lib/date';
import { BUDGET_STATUS_LABELS } from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import {
  Budget,
  BudgetStatus,
  EntityId,
  PricingCalculationSnapshot,
} from '@/src/types/models';

export interface BudgetFormPrefill {
  patientId?: EntityId;
  professionalId?: EntityId;
  treatmentPlanId?: EntityId;
  title?: string;
  items?: BudgetItemInput[];
  notes?: string;
}

interface BudgetDraftRow {
  localId: string;
  procedureId: string;
  procedureCodeSnapshot: string;
  nameSnapshot: string;
  specialtySnapshot: string;
  quantity: string;
  unitPriceInput: string;
  discountInput: string;
  notes: string;
  treatmentPlanStageId?: EntityId;
  alternativeId?: EntityId;
  phaseName?: string;
  phaseOrder?: number;
  teeth?: string[];
  anatomicalRegion?: string;
  pricingSnapshotId?: EntityId;
  pricingUnitSnapshotCents?: number;
  pricingSnapshotCapturedAt?: string;
  internalCostSnapshotCents?: number;
  internalMarginBpSnapshot?: number;
}

interface BudgetFormModalProps {
  open: boolean;
  onClose: () => void;
  editingBudget?: Budget | null;
  prefill?: BudgetFormPrefill;
  onSaved?: (budget: Budget) => void;
}

function createEmptyRow(idx: number): BudgetDraftRow {
  return {
    localId: `row-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    procedureId: '',
    procedureCodeSnapshot: '',
    nameSnapshot: '',
    specialtySnapshot: '',
    quantity: '1',
    unitPriceInput: '0,00',
    discountInput: '0,00',
    notes: '',
  };
}

export function BudgetFormModal({
  open,
  onClose,
  editingBudget,
  prefill,
  onSaved,
}: BudgetFormModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { effectivePermissions } = useSession();
  const { showToast } = useToast();
  const submittingRef = useRef(false);

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const [patientId, setPatientId] = useState('');
  const [professionalId, setProfessionalId] = useState('');
  const [treatmentPlanId, setTreatmentPlanId] = useState('');
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<BudgetStatus>('rascunho');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [validUntil, setValidUntil] = useState(addDaysToIsoDate(todayIso, 30));
  const [globalDiscountInput, setGlobalDiscountInput] = useState('0,00');
  const [suggestedPaymentSummary, setSuggestedPaymentSummary] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<BudgetDraftRow[]>([createEmptyRow(0)]);
  const [saving, setSaving] = useState(false);

  const activePatients = useMemo(
    () => (snapshot?.patients ?? []).filter((p) => p.status === 'active'),
    [snapshot]
  );
  const activeProfessionals = useMemo(
    () => (snapshot?.professionals ?? []).filter((p) => p.active),
    [snapshot]
  );
  const activeProcedures = useMemo(
    () => (snapshot?.procedures ?? []).filter((p) => p.active),
    [snapshot]
  );
  const patientPlans = useMemo(
    () => (snapshot?.treatmentPlans ?? []).filter((tp) => tp.patientId === patientId),
    [snapshot, patientId]
  );
  const approvedSnapshotsByProcedure = useMemo(() => {
    const map = new Map<string, PricingCalculationSnapshot>();
    const approved = (snapshot?.pricingSnapshots ?? [])
      .filter((s) => s.status === 'aprovada')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const snap of approved) {
      if (!map.has(snap.procedureId)) {
        map.set(snap.procedureId, snap);
      }
    }
    return map;
  }, [snapshot]);
  const [appliedSnapshotRowIds, setAppliedSnapshotRowIds] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    if (editingBudget) {
      setPatientId(editingBudget.patientId);
      setProfessionalId(editingBudget.professionalId);
      setTreatmentPlanId(editingBudget.treatmentPlanId ?? '');
      setTitle(editingBudget.title);
      setStatus(editingBudget.status);
      setIssueDate(editingBudget.issueDate);
      setValidUntil(editingBudget.validUntil ?? '');
      setGlobalDiscountInput(centsToInputValue(editingBudget.globalDiscountCents));
      setSuggestedPaymentSummary(editingBudget.suggestedPaymentSummary ?? '');
      setNotes(editingBudget.notes ?? '');
      setRows(
        editingBudget.items.map((item, idx) => ({
          localId: item.id || `edit-${idx}`,
          procedureId: item.procedureId ?? '',
          procedureCodeSnapshot: item.procedureCodeSnapshot ?? '',
          nameSnapshot: item.nameSnapshot,
          specialtySnapshot: item.specialtySnapshot ?? '',
          quantity: String(item.quantity),
          unitPriceInput: centsToInputValue(item.unitPriceCents),
          discountInput: centsToInputValue(item.discountCents),
          notes: item.notes ?? '',
          treatmentPlanStageId: item.treatmentPlanStageId,
          alternativeId: item.alternativeId,
          phaseName: item.phaseName,
          phaseOrder: item.phaseOrder,
          teeth: item.teeth ? [...item.teeth] : undefined,
          anatomicalRegion: item.anatomicalRegion,
          pricingSnapshotId: item.pricingSnapshotId,
          pricingUnitSnapshotCents: item.pricingUnitSnapshotCents,
          pricingSnapshotCapturedAt: item.pricingSnapshotCapturedAt,
          internalCostSnapshotCents: item.internalCostSnapshotCents,
          internalMarginBpSnapshot: item.internalMarginBpSnapshot,
        }))
      );
      return;
    }

    setPatientId(prefill?.patientId ?? activePatients[0]?.id ?? '');
    setProfessionalId(prefill?.professionalId ?? activeProfessionals[0]?.id ?? '');
    setTreatmentPlanId(prefill?.treatmentPlanId ?? '');
    setTitle(prefill?.title ?? '');
    setStatus('rascunho');
    setIssueDate(todayIso);
    setValidUntil(addDaysToIsoDate(todayIso, 30));
    setGlobalDiscountInput('0,00');
    setSuggestedPaymentSummary('');
    setNotes(prefill?.notes ?? '');
    if (prefill?.items && prefill.items.length > 0) {
      setRows(
        prefill.items.map((item, idx) => ({
          localId: `prefill-${idx}`,
          procedureId: item.procedureId ?? '',
          procedureCodeSnapshot: item.procedureCodeSnapshot ?? '',
          nameSnapshot: item.nameSnapshot,
          specialtySnapshot: item.specialtySnapshot ?? '',
          quantity: String(item.quantity || 1),
          unitPriceInput: centsToInputValue(item.unitPriceCents),
          discountInput: centsToInputValue(item.discountCents),
          notes: item.notes ?? '',
          treatmentPlanStageId: item.treatmentPlanStageId,
          alternativeId: item.alternativeId,
          phaseName: item.phaseName,
          phaseOrder: item.phaseOrder,
          teeth: item.teeth ? [...item.teeth] : undefined,
          anatomicalRegion: item.anatomicalRegion,
          pricingSnapshotId: item.pricingSnapshotId,
          pricingUnitSnapshotCents: item.pricingUnitSnapshotCents,
          pricingSnapshotCapturedAt: item.pricingSnapshotCapturedAt,
          internalCostSnapshotCents: item.internalCostSnapshotCents,
          internalMarginBpSnapshot: item.internalMarginBpSnapshot,
        }))
      );
    } else {
      setRows([createEmptyRow(0)]);
    }
  }, [open, editingBudget, prefill, todayIso, activePatients, activeProfessionals]);

  const parsedItems: BudgetItemInput[] = useMemo(
    () =>
      rows.map((r) => ({
        procedureId: r.procedureId || undefined,
        procedureCodeSnapshot: r.procedureCodeSnapshot || undefined,
        nameSnapshot: r.nameSnapshot,
        specialtySnapshot: r.specialtySnapshot || undefined,
        quantity: Number(r.quantity) || 0,
        unitPriceCents: parseCurrencyInputToCents(r.unitPriceInput) ?? 0,
        discountCents: parseCurrencyInputToCents(r.discountInput) ?? 0,
        notes: r.notes || undefined,
        treatmentPlanStageId: r.treatmentPlanStageId,
        alternativeId: r.alternativeId,
        phaseName: r.phaseName,
        phaseOrder: r.phaseOrder,
        teeth: r.teeth,
        anatomicalRegion: r.anatomicalRegion,
        pricingSnapshotId: r.pricingSnapshotId,
        pricingUnitSnapshotCents: r.pricingUnitSnapshotCents,
        pricingSnapshotCapturedAt: r.pricingSnapshotCapturedAt,
        internalCostSnapshotCents: r.internalCostSnapshotCents,
        internalMarginBpSnapshot: r.internalMarginBpSnapshot,
      })),
    [rows]
  );

  const globalDiscountCents = parseCurrencyInputToCents(globalDiscountInput) ?? 0;
  const totals = useMemo(
    () => computeBudgetTotals(parsedItems, globalDiscountCents),
    [parsedItems, globalDiscountCents]
  );

  const handleSelectProcedure = (localId: string, procId: string) => {
    const proc = activeProcedures.find((p) => p.id === procId);
    setRows((prev) =>
      prev.map((row) => {
        if (row.localId !== localId) return row;
        if (!proc) {
          return { ...row, procedureId: '', procedureCodeSnapshot: '' };
        }
        const refPrice = proc.financialPrep?.referenceFeeCents;
        return {
          ...row,
          procedureId: proc.id,
          procedureCodeSnapshot: proc.code ?? '',
          nameSnapshot: proc.name,
          specialtySnapshot: proc.specialty,
          unitPriceInput:
            refPrice && refPrice > 0 ? centsToInputValue(refPrice) : row.unitPriceInput,
        };
      })
    );
  };

  const handleApplyApprovedPricingSnapshot = (localId: string, procedureId: string) => {
    const approvedSnap = approvedSnapshotsByProcedure.get(procedureId);
    if (!approvedSnap) return;
    setRows((prev) =>
      prev.map((row) =>
        row.localId === localId
          ? {
              ...row,
              unitPriceInput: centsToInputValue(approvedSnap.approvedPriceCents),
              pricingSnapshotId: approvedSnap.id,
              pricingUnitSnapshotCents: approvedSnap.approvedPriceCents,
              pricingSnapshotCapturedAt: approvedSnap.approvedAt ?? approvedSnap.updatedAt,
              internalCostSnapshotCents: approvedSnap.memory?.totalEstimatedCostCents,
              internalMarginBpSnapshot: approvedSnap.memory?.operatingMarginOnGrossBp,
            }
          : row
      )
    );
    setAppliedSnapshotRowIds((prev) => ({ ...prev, [localId]: approvedSnap.id }));
    showToast({
      variant: 'success',
      title: 'Preço sugerido da Precificação aplicado',
      description: `${formatCentsBRL(approvedSnap.approvedPriceCents)} (${approvedSnap.profileNameSnapshot}). Orçamentos anteriores permanecem inalterados.`,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    const parsedGlobalDiscount = parseOptionalCurrencyInputToCents(globalDiscountInput);
    if (parsedGlobalDiscount === null) {
      showToast({
        variant: 'error',
        title: 'Desconto global inválido',
        description: 'Utilize o formato monetário pt-BR (ex.: 150,00).',
      });
      return;
    }

    const validatedItems: BudgetItemInput[] = [];
    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const unitPrice = parseCurrencyInputToCents(r.unitPriceInput, { allowZero: false });
      const itemDisc = parseOptionalCurrencyInputToCents(r.discountInput);
      if (unitPrice === null) {
        showToast({
          variant: 'error',
          title: `Valor unitário inválido no item ${idx + 1}`,
          description: 'Informe um valor positivo no padrão pt-BR (ex.: 1.250,00).',
        });
        return;
      }
      if (itemDisc === null) {
        showToast({
          variant: 'error',
          title: `Desconto inválido no item ${idx + 1}`,
          description: 'Informe um desconto válido no padrão pt-BR ou deixe em branco.',
        });
        return;
      }
      validatedItems.push({
        procedureId: r.procedureId || undefined,
        procedureCodeSnapshot: r.procedureCodeSnapshot || undefined,
        nameSnapshot: r.nameSnapshot,
        specialtySnapshot: r.specialtySnapshot || undefined,
        quantity: Number(r.quantity) || 0,
        unitPriceCents: unitPrice,
        discountCents: itemDisc,
        notes: r.notes || undefined,
        treatmentPlanStageId: r.treatmentPlanStageId,
        alternativeId: r.alternativeId,
        phaseName: r.phaseName,
        phaseOrder: r.phaseOrder,
        teeth: r.teeth,
        anatomicalRegion: r.anatomicalRegion,
        pricingSnapshotId: r.pricingSnapshotId,
        pricingUnitSnapshotCents: r.pricingUnitSnapshotCents ?? unitPrice,
        pricingSnapshotCapturedAt: r.pricingSnapshotCapturedAt,
        internalCostSnapshotCents: r.internalCostSnapshotCents,
        internalMarginBpSnapshot: r.internalMarginBpSnapshot,
      });
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const payload = {
        patientId,
        professionalId,
        treatmentPlanId: treatmentPlanId || undefined,
        title,
        status,
        issueDate,
        validUntil: validUntil || undefined,
        items: validatedItems,
        globalDiscountCents: parsedGlobalDiscount,
        suggestedPaymentSummary: suggestedPaymentSummary || undefined,
        notes: notes || undefined,
      };

      const res = editingBudget
        ? await clinicService.updateBudget(editingBudget.id, payload, { effectivePermissions })
        : await clinicService.createBudget(payload, { effectivePermissions });

      if (!res.ok || !res.data) {
        showToast({ variant: 'error', title: res.error ?? 'Falha ao salvar orçamento.' });
        return;
      }

      await refresh();
      showToast({
        variant: 'success',
        title: editingBudget
          ? `Orçamento ${res.data.code} atualizado.`
          : `Orçamento ${res.data.code} criado.`,
      });
      onSaved?.(res.data);
      onClose();
    } finally {
      setSaving(false);
      submittingRef.current = false;
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingBudget ? `Editar Orçamento ${editingBudget.code}` : 'Novo Orçamento Comercial (Demo)'}
      maxWidthClass="max-w-4xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <SelectField
            id="budget-patient"
            label="Paciente"
            value={patientId}
            onChange={(e) => {
              setPatientId(e.target.value);
              setTreatmentPlanId('');
            }}
            required
          >
            <option value="">Selecione o paciente</option>
            {(snapshot?.patients ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName} ({p.internalCode})
              </option>
            ))}
          </SelectField>

          <SelectField
            id="budget-professional"
            label="Profissional responsável"
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
            required
          >
            <option value="">Selecione o profissional</option>
            {(snapshot?.professionals ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.specialty})
              </option>
            ))}
          </SelectField>

          <SelectField
            id="budget-plan"
            label="Plano de tratamento (opcional)"
            value={treatmentPlanId}
            onChange={(e) => setTreatmentPlanId(e.target.value)}
          >
            <option value="">Sem vínculo direto</option>
            {patientPlans.map((tp) => (
              <option key={tp.id} value={tp.id}>
                {tp.title}
              </option>
            ))}
          </SelectField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <InputField
              id="budget-title"
              label="Título do orçamento"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Reabilitação estética ou Acompanhamento pediátrico"
              required
            />
          </div>
          <SelectField
            id="budget-status"
            label="Situação comercial"
            value={status}
            onChange={(e) => setStatus(e.target.value as BudgetStatus)}
          >
            {(Object.keys(BUDGET_STATUS_LABELS) as BudgetStatus[])
              .filter((st) => st !== 'aceito' || editingBudget?.status === 'aceito')
              .map((st) => (
                <option key={st} value={st}>
                  {BUDGET_STATUS_LABELS[st]}
                </option>
              ))}
          </SelectField>
          <div className="grid grid-cols-2 gap-2">
            <InputField
              id="budget-issue"
              label="Emissão"
              type="date"
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              required
            />
            <InputField
              id="budget-valid"
              label="Validade"
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
            />
          </div>
        </div>

        {/* Items section */}
        <div className="border border-slate-200 rounded-xl p-3.5 space-y-3 bg-[#F4F7FA]/60">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#142D40]">Itens e procedimentos propostos</h3>
              <p className="text-[11px] text-[#64748B]">
                Selecione procedimentos do catálogo (com snapshot automático) ou preencha itens livres.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setRows((prev) => [...prev, createEmptyRow(prev.length)])}
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              Adicionar item
            </Button>
          </div>

          <div className="space-y-3">
            {rows.map((row, idx) => {
              const lineTotal = totals.normalizedItems[idx]?.totalCents ?? 0;
              return (
                <div
                  key={row.localId}
                  className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                    <div className="sm:col-span-4">
                      <SelectField
                        id={`budget-item-proc-${row.localId}`}
                        label={`Catálogo (item ${idx + 1})`}
                        value={row.procedureId}
                        onChange={(e) => handleSelectProcedure(row.localId, e.target.value)}
                      >
                        <option value="">Item manual / livre</option>
                        {activeProcedures.map((proc) => (
                          <option key={proc.id} value={proc.id}>
                            {proc.code ? `${proc.code} — ` : ''}
                            {proc.name}
                          </option>
                        ))}
                      </SelectField>
                    </div>
                    <div className="sm:col-span-4">
                      <InputField
                        id={`budget-item-name-${row.localId}`}
                        label="Descrição do item"
                        value={row.nameSnapshot}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.localId === row.localId ? { ...r, nameSnapshot: e.target.value } : r
                            )
                          )
                        }
                        placeholder="Nome do procedimento"
                        required
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <InputField
                        id={`budget-item-qty-${row.localId}`}
                        label="Qtd."
                        type="number"
                        min={1}
                        step={1}
                        value={row.quantity}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.localId === row.localId ? { ...r, quantity: e.target.value } : r
                            )
                          )
                        }
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <InputField
                        id={`budget-item-unit-${row.localId}`}
                        label="Valor unit. (R$)"
                        value={row.unitPriceInput}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.localId === row.localId
                                ? { ...r, unitPriceInput: e.target.value }
                                : r
                            )
                          )
                        }
                        required
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={rows.length === 1}
                        onClick={() =>
                          setRows((prev) => prev.filter((r) => r.localId !== row.localId))
                        }
                        className="p-2 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                        title="Remover item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                    <div className="sm:col-span-3">
                      <InputField
                        id={`budget-item-disc-${row.localId}`}
                        label="Desconto do item (R$)"
                        value={row.discountInput}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.localId === row.localId ? { ...r, discountInput: e.target.value } : r
                            )
                          )
                        }
                      />
                    </div>
                    <div className="sm:col-span-6">
                      <InputField
                        id={`budget-item-notes-${row.localId}`}
                        label="Observação do item (opcional)"
                        value={row.notes}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.localId === row.localId ? { ...r, notes: e.target.value } : r
                            )
                          )
                        }
                        placeholder="Ex.: dente, arcada ou detalhe demonstrativo"
                      />
                    </div>
                    <div className="sm:col-span-3 text-right pb-1">
                      <div className="text-[11px] text-[#64748B]">Total do item</div>
                      <div className="text-sm font-semibold font-mono tabular-nums text-[#142D40]">
                        {formatCentsBRL(lineTotal)}
                      </div>
                    </div>
                  </div>
                  {row.procedureId &&
                    approvedSnapshotsByProcedure.has(row.procedureId) &&
                    (!editingBudget || editingBudget.status === 'rascunho') && (() => {
                      const approvedSnap = approvedSnapshotsByProcedure.get(row.procedureId)!;
                      const isApplied = appliedSnapshotRowIds[row.localId] === approvedSnap.id;
                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 text-[#24677D]">
                            <Tags className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Precificação aprovada ({approvedSnap.profileNameSnapshot}):{' '}
                              <strong className="font-mono tabular-nums text-[#142D40]">
                                {formatCentsBRL(approvedSnap.approvedPriceCents)}
                              </strong>{' '}
                              (margem {(approvedSnap.memory.operatingMarginOnGrossBp / 100).toFixed(1)}%)
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleApplyApprovedPricingSnapshot(row.localId, row.procedureId)
                            }
                            className="px-2.5 py-1 rounded-md border border-[#24677D]/40 bg-[#F4F7FA] text-[#142D40] font-medium hover:bg-[#24677D] hover:text-white transition-colors cursor-pointer"
                          >
                            {isApplied
                              ? 'Reaplicar preço aprovado'
                              : 'Confirmar e aplicar preço sugerido'}
                          </button>
                        </div>
                      );
                    })()}
                </div>
              );
            })}
          </div>
        </div>

        {/* Discounts, payment suggestion & totals */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField
              id="budget-global-discount"
              label="Desconto global adicional (R$)"
              value={globalDiscountInput}
              onChange={(e) => setGlobalDiscountInput(e.target.value)}
            />
            <InputField
              id="budget-payment-summary"
              label="Condição de pagamento sugerida"
              value={suggestedPaymentSummary}
              onChange={(e) => setSuggestedPaymentSummary(e.target.value)}
              placeholder="Ex.: Entrada + 3x no cartão ou PIX"
            />
            <div className="sm:col-span-2">
              <TextareaField
                id="budget-notes"
                label="Observações comerciais"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Condições de validade e esclarecimentos demonstrativos."
              />
            </div>
          </div>

          <div className="bg-[#F4F7FA] border border-slate-200 rounded-xl p-4 space-y-1.5 text-xs">
            <div className="flex justify-between text-[#64748B]">
              <span>Subtotal bruto</span>
              <span className="font-mono tabular-nums">{formatCentsBRL(totals.subtotalCents)}</span>
            </div>
            <div className="flex justify-between text-[#64748B]">
              <span>Descontos nos itens</span>
              <span className="font-mono tabular-nums">
                -{formatCentsBRL(totals.itemDiscountsTotalCents)}
              </span>
            </div>
            <div className="flex justify-between text-[#64748B]">
              <span>Desconto global</span>
              <span className="font-mono tabular-nums">
                -{formatCentsBRL(totals.globalDiscountCents)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-bold text-[#142D40]">
              <span>Líquido proposto</span>
              <span className="font-mono tabular-nums">{formatCentsBRL(totals.netTotalCents)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={saving}>
            {saving
              ? 'Salvando...'
              : editingBudget
                ? 'Salvar alterações'
                : 'Criar orçamento'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
