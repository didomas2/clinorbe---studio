import React, { useState } from 'react';
import {
  DollarSign,
  ExternalLink,
  History,
  Info,
  Plus,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import {
  formatBasisPointsPercent,
  formatCentsBRL,
  parseCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { formatDurationMinutesLabel } from '@/src/domain/surgery/operativeRecordRules';
import { SURGICAL_STATUS_LABELS } from '@/src/domain/surgery/surgicalCaseRules';
import { computeSurgicalCaseFinancialSummary } from '@/src/domain/surgery/surgicalCostAndIndicatorsRules';
import { formatIsoDateBR } from '@/src/lib/date';
import { surgeryService } from '@/src/services/surgeryService';
import type {
  Appointment,
  ClinicDataSnapshot,
  SurgicalCase,
  SurgicalCaseExtraCost,
  SurgicalMaterialItem,
  SurgicalOperativeRecord,
} from '@/src/types/models';

const EXTRA_COST_CATEGORY_LABELS: Record<SurgicalCaseExtraCost['category'], string> = {
  taxa_sala: 'Taxa / aluguel de sala',
  custo_hospitalar: 'Custo hospitalar',
  laboratorio: 'Laboratório / prototipagem',
  honorario_equipe: 'Honorário de equipe',
  outro: 'Outro custo cirúrgico',
};

export function CaseFinanceTab({
  surgicalCase,
  materials,
  operativeRecords,
  linkedAppointment,
  snapshot,
  onRefresh,
}: {
  surgicalCase: SurgicalCase;
  materials: SurgicalMaterialItem[];
  operativeRecords: SurgicalOperativeRecord[];
  linkedAppointment?: Appointment;
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const [category, setCategory] = useState<SurgicalCaseExtraCost['category']>('taxa_sala');
  const [description, setDescription] = useState('');
  const [estimatedStr, setEstimatedStr] = useState('');
  const [recordedStr, setRecordedStr] = useState('');
  const [paidByPatient, setPaidByPatient] = useState(false);
  const [linkedPayableId, setLinkedPayableId] = useState('');
  const [saving, setSaving] = useState(false);

  const careProfile = surgicalCase.careStructureProfileId
    ? (snapshot.careStructureProfiles ?? []).find(
        (c) => c.id === surgicalCase.careStructureProfileId
      )
    : undefined;
  const capacityConfig = careProfile
    ? (snapshot.productiveCapacityConfigs ?? []).find((c) => c.profileId === careProfile.id)
    : undefined;

  const summary = computeSurgicalCaseFinancialSummary({
    surgicalCase,
    materials,
    operativeRecords,
    linkedAppointment,
    careProfile,
    capacityConfig,
    pricingCostItems: snapshot.pricingCostItems ?? [],
    budgets: snapshot.budgets ?? [],
    receivables: snapshot.receivableTitles ?? [],
    receipts: snapshot.receiptRecords ?? [],
    payables: snapshot.payableTitles ?? [],
  });

  const handleAddExtraCost = async (e: React.FormEvent) => {
    e.preventDefault();
    const est = parseCurrencyInputToCents(estimatedStr);
    if (est === null || est < 0) {
      showToast('error', 'Informe um valor estimado válido em pt-BR (ex.: 350,00).');
      return;
    }
    let rec: number | undefined;
    if (recordedStr.trim()) {
      const parsedRec = parseCurrencyInputToCents(recordedStr);
      if (parsedRec === null || parsedRec < 0) {
        showToast('error', 'Valor registrado inválido em pt-BR.');
        return;
      }
      rec = parsedRec;
    }

    setSaving(true);
    try {
      const res = await surgeryService.saveSurgicalExtraCost(surgicalCase.id, {
        category,
        description,
        estimatedCents: est,
        recordedCents: rec,
        paidDirectlyByPatientToThirdParty: paidByPatient,
        linkedPayableId: linkedPayableId || undefined,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao salvar custo cirúrgico.');
        return;
      }
      setDescription('');
      setEstimatedStr('');
      setRecordedStr('');
      setPaidByPatient(false);
      setLinkedPayableId('');
      await onRefresh();
      showToast('success', 'Custo cirúrgico adicionado.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveCost = async (costId: string) => {
    const res = await surgeryService.removeSurgicalExtraCost(surgicalCase.id, costId);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao remover custo.');
      return;
    }
    await onRefresh();
    showToast('success', 'Custo removido.');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] p-3 text-xs text-[#172B3A] space-y-1">
        <p className="font-semibold text-[#142D40] flex items-center gap-1.5">
          <Info className="w-4 h-4 text-[#24677D]" />
          Integração financeira e de precificação (reutilizando o motor oficial da V0.4.6)
        </p>
        <p className="text-[#64748B]">
          Base do cálculo: <strong className="text-[#172B3A]">{summary.basisLabel}</strong>. Alterar o status da cirurgia para "Realizada" <strong>não gera lançamentos financeiros automáticos</strong> — movimentações oficiais são registradas explicitamente no módulo Financeiro.
        </p>
        {summary.antiDoubleCountingNotes.map((note, idx) => (
          <p key={idx} className="text-[11px] text-[#24677D]">
            • {note}
          </p>
        ))}
      </div>

      {/* KPIs financeiros do caso */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] text-[#64748B]">Orçado / Contratado</p>
          <p className="text-base font-bold text-[#142D40]">
            {formatCentsBRL(summary.budgetTotalCents)} /{' '}
            {formatCentsBRL(summary.contractedReceivablesCents)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Recebido: {formatCentsBRL(summary.receivedCents)} · Pendente:{' '}
            {formatCentsBRL(summary.pendingReceivablesCents)}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] text-[#64748B]">Custos diretos próprios (Est. vs Reg.)</p>
          <p className="text-base font-bold text-[#142D40]">
            {formatCentsBRL(summary.totalEstimatedVariableCostCents)} →{' '}
            {formatCentsBRL(summary.totalRecordedVariableCostCents)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Materiais usados: {formatCentsBRL(summary.usedMaterialsOwnCostCents)}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] text-[#64748B]">Hora clínica alocada (010)</p>
          <p className="text-base font-bold text-[#142D40]">
            {formatCentsBRL(
              summary.actualAllocatedFixedCostCents ?? summary.plannedAllocatedFixedCostCents
            )}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            {formatCentsBRL(summary.hourlyFixedCostCents)}/h ·{' '}
            {formatDurationMinutesLabel(
              summary.actualDurationMinutes ?? summary.plannedDurationMinutes
            )}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] text-[#64748B]">Margem de contribuição / Resultado est.</p>
          <p className="text-base font-bold text-[#142D40]">
            {summary.referenceGrossRevenueCents > 0
              ? `${formatCentsBRL(summary.contributionMarginCents)} (${formatBasisPointsPercent(
                  summary.contributionMarginBp
                )})`
              : 'Sem receita vinculada'}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            {summary.referenceGrossRevenueCents > 0
              ? `Resultado est.: ${formatCentsBRL(summary.estimatedOperatingResultCents)}`
              : 'Vincule um orçamento ou plano para apurar margem'}
          </p>
        </div>
      </div>

      {/* Valores pagos diretamente pelo paciente a terceiros */}
      {(summary.thirdPartyPatientPaidMaterialsCents > 0 ||
        summary.thirdPartyPatientPaidExtraCostsCents > 0) && (
        <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3 text-xs text-[#142D40] flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Valores pagos diretamente pelo paciente a hospitais/terceiros (separados):</strong>{' '}
            OPME/Materiais: {formatCentsBRL(summary.thirdPartyPatientPaidMaterialsCents)} · Taxas/Hospital:{' '}
            {formatCentsBRL(summary.thirdPartyPatientPaidExtraCostsCents)}
          </span>
          <span className="text-[11px] text-[#64748B]">Não somados às despesas próprias</span>
        </div>
      )}

      {/* Custos adicionais do caso */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-[#24677D]" />
            Custos cirúrgicos adicionais (sala, hospital, laboratório, honorários)
          </h3>
          <div className="flex items-center gap-2 text-xs">
            <Link
              to="/financeiro"
              className="text-[#24677D] font-medium hover:underline inline-flex items-center gap-1"
            >
              Abrir Financeiro <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <Link
              to="/precificacao"
              className="text-[#24677D] font-medium hover:underline inline-flex items-center gap-1"
            >
              Abrir Precificação <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {surgicalCase.extraCosts.length > 0 && (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {surgicalCase.extraCosts.map((c) => (
              <div
                key={c.id}
                className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-medium text-[#172B3A]">
                    {EXTRA_COST_CATEGORY_LABELS[c.category]} — {c.description}
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Estimado: {formatCentsBRL(c.estimatedCents)}
                    {c.recordedCents !== undefined
                      ? ` · Registrado: ${formatCentsBRL(c.recordedCents)}`
                      : ''}
                    {c.paidDirectlyByPatientToThirdParty
                      ? ' · Pago diretamente pelo paciente a terceiros'
                      : ''}
                    {c.linkedPayableId
                      ? ' · Vinculado a Contas a Pagar (sem dupla contagem)'
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveCost(c.id)}
                  className="text-rose-700 hover:text-rose-900 p-1 self-end sm:self-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAddExtraCost} className="space-y-2.5 pt-2 border-t border-slate-100">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <select
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as SurgicalCaseExtraCost['category'])
              }
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {(
                Object.keys(EXTRA_COST_CATEGORY_LABELS) as Array<
                  SurgicalCaseExtraCost['category']
                >
              ).map((k) => (
                <option key={k} value={k}>
                  {EXTRA_COST_CATEGORY_LABELS[k]}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descrição (ex.: Guia cirúrgico, taxa de sala)"
              className="sm:col-span-3 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              value={estimatedStr}
              onChange={(e) => setEstimatedStr(e.target.value)}
              placeholder="Estimado R$ (ex.: 350,00)"
              className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              value={recordedStr}
              onChange={(e) => setRecordedStr(e.target.value)}
              placeholder="Realizado R$ (opcional)"
              className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <select
              value={linkedPayableId}
              onChange={(e) => setLinkedPayableId(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Sem vínculo com Contas a Pagar</option>
              {(snapshot.payableTitles ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.description} ({formatCentsBRL(p.amountCents)})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
              <input
                type="checkbox"
                checked={paidByPatient}
                onChange={(e) => setPaidByPatient(e.target.checked)}
              />
              Pago diretamente pelo paciente a terceiros/hospital
            </label>
            <Button type="submit" size="sm" disabled={saving}>
              <Plus className="w-3.5 h-3.5" />
              Registrar custo
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CaseHistoryTab({ surgicalCase }: { surgicalCase: SurgicalCase }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
      <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
        <History className="w-4 h-4 text-[#24677D]" />
        Histórico de transições do caso {surgicalCase.code}
      </h3>
      <div className="space-y-2">
        {surgicalCase.statusHistory
          .slice()
          .reverse()
          .map((entry) => (
            <div
              key={entry.id}
              className="rounded-md border border-slate-200 bg-[#F4F7FA] p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-[#142D40]">
                  {entry.fromStatus
                    ? `${SURGICAL_STATUS_LABELS[entry.fromStatus]} → ${
                        SURGICAL_STATUS_LABELS[entry.toStatus]
                      }`
                    : `Criado como ${SURGICAL_STATUS_LABELS[entry.toStatus]}`}
                </p>
                <span className="text-[11px] text-[#64748B]">
                  {formatIsoDateBR(entry.changedAt.slice(0, 10))} · {entry.changedAt.slice(11, 16)}
                </span>
              </div>
              {entry.changedByName && (
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  Responsável: {entry.changedByName}
                </p>
              )}
              {entry.note && <p className="text-[#172B3A] mt-1">{entry.note}</p>}
            </div>
          ))}
      </div>
    </div>
  );
}
