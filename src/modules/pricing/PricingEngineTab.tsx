import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileCheck2, Info, Save } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import {
  centsToInputValue,
  formatBasisPointsPercent,
  formatCentsBRL,
  parseCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { PROPORTIONAL_BASE_LABELS } from '@/src/domain/pricing/careStructureRules';
import {
  evaluateCapacityConfig,
  OCCUPANCY_SCENARIO_LABELS,
} from '@/src/domain/pricing/capacityRules';
import { computeProfileAllocatedFixedCosts } from '@/src/domain/pricing/costManagementRules';
import {
  buildDeductionRulesFromDefaults,
  calculateProcedurePricing,
} from '@/src/domain/pricing/pricingEngine';
import { summarizeTechnicalSheetCosts } from '@/src/domain/pricing/technicalSheetRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { pricingService } from '@/src/services/pricingService';
import {
  OccupancyScenarioKind,
  PricingCalculationSnapshot,
  ProportionalDeductionBase,
  ProportionalDeductionRule,
} from '@/src/types/models';

export function PricingEngineTab() {
  const { snapshot, refresh } = useClinicData();
  const { showToast } = useToast();

  const profiles = useMemo(
    () => (snapshot?.careStructureProfiles ?? []).filter((p) => p.active),
    [snapshot]
  );
  const sheets = useMemo(
    () => (snapshot?.procedureTechnicalSheets ?? []).filter((s) => s.active && s.isCurrentVersion),
    [snapshot]
  );
  const procedures = snapshot?.procedures ?? [];
  const costItems = snapshot?.pricingCostItems ?? [];
  const capacityConfigs = snapshot?.productiveCapacityConfigs ?? [];
  const savedSnapshots = snapshot?.pricingSnapshots ?? [];

  const [selectedSheetId, setSelectedSheetId] = useState<string>(sheets[0]?.id ?? '');
  const [occupancyScenario, setOccupancyScenario] = useState<OccupancyScenarioKind>('esperado');
  const [targetMarginPct, setTargetMarginPct] = useState('20');
  const [deductions, setDeductions] = useState<ProportionalDeductionRule[]>([]);
  const [workingPriceInput, setWorkingPriceInput] = useState('');
  const [approvedPriceInput, setApprovedPriceInput] = useState('');
  const [saving, setSaving] = useState(false);

  // Explicit confirmation to update procedure catalog reference price
  const [confirmCatalogSnap, setConfirmCatalogSnap] =
    useState<PricingCalculationSnapshot | null>(null);

  const selectedSheet = useMemo(
    () => sheets.find((s) => s.id === selectedSheetId) ?? sheets[0],
    [sheets, selectedSheetId]
  );
  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedSheet?.profileId),
    [profiles, selectedSheet]
  );
  const selectedProcedure = useMemo(
    () => procedures.find((p) => p.id === selectedSheet?.procedureId),
    [procedures, selectedSheet]
  );

  useEffect(() => {
    if (!selectedProfile) return;
    setTargetMarginPct(String(selectedProfile.defaultDeductions.targetMarginBp / 100));
    setDeductions(buildDeductionRulesFromDefaults(selectedProfile.defaultDeductions));
  }, [selectedProfile]);

  const fixedPool = useMemo(
    () => (selectedProfile ? computeProfileAllocatedFixedCosts(selectedProfile, costItems) : null),
    [selectedProfile, costItems]
  );

  const capacityEval = useMemo(() => {
    if (!selectedProfile || !fixedPool) return null;
    const cfg = capacityConfigs.find((c) => c.profileId === selectedProfile.id);
    return evaluateCapacityConfig(cfg, fixedPool.totalAllocatedFixedMonthlyCents, occupancyScenario);
  }, [selectedProfile, fixedPool, capacityConfigs, occupancyScenario]);

  const sheetSummary = useMemo(
    () => (selectedSheet ? summarizeTechnicalSheetCosts(selectedSheet, selectedProfile) : null),
    [selectedSheet, selectedProfile]
  );

  useEffect(() => {
    if (!selectedProcedure) return;
    const refCents = selectedProcedure.financialPrep?.referenceFeeCents ?? 0;
    if (refCents > 0) {
      setWorkingPriceInput(centsToInputValue(refCents));
    } else {
      setWorkingPriceInput('');
    }
  }, [selectedProcedure]);

  const parsedWorkingPriceCents = useMemo(() => {
    if (!workingPriceInput.trim()) return undefined;
    const parsed = parseCurrencyInputToCents(workingPriceInput);
    return parsed !== null && parsed > 0 ? parsed : undefined;
  }, [workingPriceInput]);

  const pricingResult = useMemo(() => {
    if (!selectedSheet || !selectedProfile || !capacityEval || !sheetSummary || !fixedPool) {
      return null;
    }
    const targetMarginBp = Math.round((Number(targetMarginPct.replace(',', '.')) || 0) * 100);
    return calculateProcedurePricing({
      hourlyFixedCostCents: capacityEval.hourlyFixedCostCents,
      durationMinutes: selectedSheet.estimatedDurationMinutes,
      directVariableCostCents: sheetSummary.profileDirectVariableCostCents,
      directStructureRentalCents: sheetSummary.directStructureRentalCents,
      additionalProfessionalRemunerationCents:
        sheetSummary.additionalProfessionalRemunerationCents,
      remunerationAlreadyInFixedPool: fixedPool.professionalFixedRemunerationMonthlyCents > 0,
      thirdPartyPatientCostCents: sheetSummary.paidDirectlyByPatientToThirdPartyCents,
      deductionRules: deductions,
      targetMarginBp,
      workingPriceCents: parsedWorkingPriceCents,
      capacityValid: capacityEval.valid,
      capacityErrorMessage: capacityEval.incompleteReason,
    });
  }, [
    selectedSheet,
    selectedProfile,
    capacityEval,
    sheetSummary,
    fixedPool,
    deductions,
    targetMarginPct,
    parsedWorkingPriceCents,
  ]);

  useEffect(() => {
    if (pricingResult?.ok && pricingResult.memory) {
      setApprovedPriceInput(centsToInputValue(pricingResult.memory.targetPriceCents));
    }
  }, [pricingResult?.memory?.targetPriceCents]);

  const handleSaveSnapshot = async () => {
    if (!selectedSheet || !selectedProfile || !pricingResult?.ok || !pricingResult.memory || !capacityEval) {
      return;
    }
    const parsedApproved = parseCurrencyInputToCents(approvedPriceInput);
    if (parsedApproved === null || parsedApproved <= 0) {
      showToast('error', 'Informe um preço aprovado válido no formato pt-BR.');
      return;
    }
    setSaving(true);
    const res = await pricingService.savePricingSnapshot({
      procedureId: selectedSheet.procedureId,
      profileId: selectedProfile.id,
      technicalSheetId: selectedSheet.id,
      professionalId: selectedSheet.professionalId,
      status: 'aprovada',
      approvedPriceCents: parsedApproved,
      occupancyScenario,
      occupancyBpSnapshot: capacityEval.occupancyBp,
      deductionsSnapshot: deductions,
      memory: pricingResult.memory,
    });
    setSaving(false);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao salvar precificação.');
      return;
    }
    await refresh();
    showToast(
      'success',
      'Snapshot de precificação aprovado salvo com fotografia imutável dos custos.'
    );
  };

  const handleApplyToCatalog = async () => {
    if (!confirmCatalogSnap) return;
    const res = await pricingService.applySnapshotPriceToProcedureCatalog(confirmCatalogSnap.id);
    setConfirmCatalogSnap(null);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao atualizar catálogo.');
      return;
    }
    await refresh();
    showToast(
      'success',
      'Preço de referência futuro atualizado no catálogo. Orçamentos históricos foram preservados.'
    );
  };

  if (!selectedSheet || !selectedProfile) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-[#64748B]">
        Cadastre ao menos uma ficha técnica de procedimento para utilizar o motor de precificação.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Configuration Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <SelectField
            id="pe-sheet"
            label="Procedimento + Estrutura (Ficha técnica vigente)"
            value={selectedSheet.id}
            onChange={(e) => setSelectedSheetId(e.target.value)}
          >
            {sheets.map((s) => {
              const pr = procedures.find((p) => p.id === s.procedureId);
              const pf = profiles.find((p) => p.id === s.profileId);
              return (
                <option key={s.id} value={s.id}>
                  {pr?.code} · {pr?.name} — {pf?.name} (v{s.versionNumber})
                </option>
              );
            })}
          </SelectField>
          <SelectField
            id="pe-occ"
            label="Cenário de ocupação (Hora clínica)"
            value={occupancyScenario}
            onChange={(e) => setOccupancyScenario(e.target.value as OccupancyScenarioKind)}
          >
            {(Object.keys(OCCUPANCY_SCENARIO_LABELS) as OccupancyScenarioKind[]).map((k) => (
              <option key={k} value={k}>
                {OCCUPANCY_SCENARIO_LABELS[k]}
              </option>
            ))}
          </SelectField>
          <InputField
            id="pe-margin"
            label="Margem desejada sobre a receita (%)"
            type="number"
            step="0.5"
            value={targetMarginPct}
            onChange={(e) => setTargetMarginPct(e.target.value)}
            hint="Expressa sobre a receita (não é acréscimo sobre custo)."
          />
          <InputField
            id="pe-working-price"
            label="Preço de trabalho / referência (R$)"
            value={workingPriceInput}
            onChange={(e) => setWorkingPriceInput(e.target.value)}
            placeholder="Ex.: 450,00"
            hint="Compara o preço praticado com equilíbrio e preço-alvo."
          />
        </div>

        {/* Editable Proportional Deductions with Explicit Base */}
        <div className="border-t border-slate-100 pt-3 space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs font-semibold text-[#142D40]">
              Deduções proporcionais à receita e bases de cálculo (parâmetros gerenciais)
            </span>
            <div className="flex items-center gap-2">
              {!deductions.some((d) => d.kind === 'inadimplencia') && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setDeductions((prev) => [
                      ...prev,
                      {
                        id: 'ded-default-risk',
                        label: 'Risco de inadimplência (provisão gerencial)',
                        kind: 'inadimplencia',
                        rateBp: 300,
                        base: 'gross_revenue',
                        active: true,
                      },
                    ])
                  }
                >
                  + Risco de inadimplência
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setDeductions((prev) => [
                    ...prev,
                    {
                      id: `ded-custom-${Date.now()}`,
                      label: 'Outra despesa proporcional',
                      kind: 'outro',
                      rateBp: 200,
                      base: 'gross_revenue',
                      active: true,
                    },
                  ])
                }
              >
                + Adicionar dedução
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {deductions.map((d) => (
              <div
                key={d.id}
                className="flex items-center gap-2 bg-[#F4F7FA] border border-slate-200 rounded-lg p-2 text-xs"
              >
                <input
                  type="checkbox"
                  checked={d.active}
                  onChange={(e) =>
                    setDeductions((prev) =>
                      prev.map((x) => (x.id === d.id ? { ...x, active: e.target.checked } : x))
                    )
                  }
                  className="rounded border-slate-300"
                />
                <span className="flex-1 truncate font-medium text-[#172B3A]" title={d.label}>
                  {d.label}
                </span>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={99}
                  value={d.rateBp / 100}
                  onChange={(e) => {
                    const bp = Math.round((Number(e.target.value) || 0) * 100);
                    setDeductions((prev) =>
                      prev.map((x) => (x.id === d.id ? { ...x, rateBp: bp } : x))
                    );
                  }}
                  className="w-16 h-7 rounded border border-slate-300 bg-white px-1.5 text-right text-xs"
                />
                <span className="text-[#64748B]">%</span>
                <select
                  value={d.base}
                  onChange={(e) =>
                    setDeductions((prev) =>
                      prev.map((x) =>
                        x.id === d.id
                          ? { ...x, base: e.target.value as ProportionalDeductionBase }
                          : x
                      )
                    )
                  }
                  className="h-7 rounded border border-slate-300 bg-white px-1.5 text-[11px] max-w-[155px]"
                >
                  {(Object.keys(PROPORTIONAL_BASE_LABELS) as ProportionalDeductionBase[]).map(
                    (b) => (
                      <option key={b} value={b}>
                        {PROPORTIONAL_BASE_LABELS[b]}
                      </option>
                    )
                  )}
                </select>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Pricing Error Guard (e.g., sum >= 100% or productive hours = 0) */}
      {pricingResult && !pricingResult.ok && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-red-800">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Cálculo rejeitado por segurança matemática:</strong> {pricingResult.error}
          </div>
        </div>
      )}

      {/* Calculation Memory & Results */}
      {pricingResult?.ok && pricingResult.memory && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          {/* Primary Results + Approval */}
          <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-3.5">
                <div className="text-[11px] text-[#64748B]">Custo total estimado</div>
                <div className="text-lg font-semibold text-[#142D40] mt-1 tabular-nums">
                  {formatCentsBRL(pricingResult.memory.totalEstimatedCostCents)}
                </div>
                <div className="text-[11px] text-[#64748B] mt-0.5">
                  Fixo {formatCentsBRL(pricingResult.memory.fixedCostComponentCents ?? pricingResult.memory.allocatedFixedCostCents)} · Var.{' '}
                  {formatCentsBRL(pricingResult.memory.variableCostComponentCents ?? pricingResult.memory.directVariableCostCents)}
                </div>
              </div>
              <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-3.5">
                <div className="text-[11px] text-[#64748B]">
                  Preço de equilíbrio (cobertura)
                </div>
                <div className="text-lg font-semibold text-[#172B3A] mt-1 tabular-nums">
                  {formatCentsBRL(pricingResult.memory.coveragePriceCents)}
                </div>
                <div className="text-[11px] text-[#64748B] mt-0.5">
                  Margem 0% (arred. p/ cima)
                </div>
              </div>
              <div className="bg-[#142D40] text-white rounded-lg p-3.5">
                <div className="text-[11px] text-slate-300">
                  Preço-alvo ({formatBasisPointsPercent(pricingResult.memory.targetMarginBp)} margem)
                </div>
                <div className="text-lg font-semibold mt-1 tabular-nums">
                  {formatCentsBRL(pricingResult.memory.targetPriceCents)}
                </div>
                <div className="text-[11px] text-slate-300 mt-0.5">
                  Markup {pricingResult.memory.markupMultiplier.toFixed(2)}x (+
                  {formatBasisPointsPercent(pricingResult.memory.costMarkupPercentBp)})
                </div>
              </div>
              <div className="bg-white border border-[#24677D]/40 rounded-lg p-3.5">
                <div className="text-[11px] text-[#24677D] font-medium">
                  Preço de trabalho (praticado)
                </div>
                <div className="text-lg font-semibold text-[#142D40] mt-1 tabular-nums">
                  {pricingResult.memory.workingPriceCents !== undefined
                    ? formatCentsBRL(pricingResult.memory.workingPriceCents)
                    : 'Não informado'}
                </div>
                <div className="text-[11px] text-[#64748B] mt-0.5">
                  {pricingResult.memory.workingPriceOperatingResultCents !== undefined
                    ? `Lucro est.: ${formatCentsBRL(pricingResult.memory.workingPriceOperatingResultCents)} (${formatBasisPointsPercent(pricingResult.memory.workingPriceOperatingMarginBp ?? 0)})`
                    : 'Informe acima para simular'}
                </div>
              </div>
            </div>

            {/* Explicit separation: Fixed Costs × Variable Costs × Professional Income × Business Profit */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <span className="text-[10px] text-[#64748B] block">Custos fixos alocados</span>
                <strong className="text-[#142D40] tabular-nums">
                  {formatCentsBRL(pricingResult.memory.fixedCostComponentCents ?? pricingResult.memory.allocatedFixedCostCents)}
                </strong>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <span className="text-[10px] text-[#64748B] block">Custos variáveis diretos</span>
                <strong className="text-[#142D40] tabular-nums">
                  {formatCentsBRL(pricingResult.memory.variableCostComponentCents ?? pricingResult.memory.directVariableCostCents)}
                </strong>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <span className="text-[10px] text-[#64748B] block">Renda profissional (est.)</span>
                <strong className="text-[#24677D] tabular-nums">
                  {formatCentsBRL(
                    pricingResult.memory.workingPriceCents !== undefined
                      ? (pricingResult.memory.professionalIncomeAtWorkingCents ?? 0)
                      : (pricingResult.memory.professionalIncomeAtTargetCents ?? 0)
                  )}
                </strong>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2">
                <span className="text-[10px] text-emerald-900 block">Lucro do negócio (est.)</span>
                <strong
                  className={
                    (pricingResult.memory.workingPriceCents !== undefined
                      ? (pricingResult.memory.businessProfitAtWorkingCents ?? 0)
                      : (pricingResult.memory.businessProfitAtTargetCents ?? pricingResult.memory.operatingResultAtTargetCents)) < 0
                      ? 'text-red-700 tabular-nums'
                      : 'text-emerald-800 tabular-nums'
                  }
                >
                  {formatCentsBRL(
                    pricingResult.memory.workingPriceCents !== undefined
                      ? (pricingResult.memory.businessProfitAtWorkingCents ?? 0)
                      : (pricingResult.memory.businessProfitAtTargetCents ?? pricingResult.memory.operatingResultAtTargetCents)
                  )}
                </strong>
              </div>
            </div>

            {pricingResult.memory.warnings.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900 space-y-1">
                {pricingResult.memory.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Full Transparent Calculation Memory */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-[#142D40] uppercase tracking-wider">
                Memória de cálculo completa ({selectedProcedure?.name})
              </h3>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-[#64748B]">
                    Custo fixo alocado ({formatCentsBRL(pricingResult.memory.hourlyFixedCostCents)}/h ×{' '}
                    {pricingResult.memory.durationMinutes} min)
                  </span>
                  <span className="tabular-nums font-medium">
                    {formatCentsBRL(pricingResult.memory.allocatedFixedCostCents)}
                  </span>
                </div>
                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-[#64748B]">Custos diretos variáveis (materiais/insumos)</span>
                  <span className="tabular-nums font-medium">
                    {formatCentsBRL(pricingResult.memory.directVariableCostCents)}
                  </span>
                </div>
                {pricingResult.memory.directStructureRentalCents > 0 && (
                  <div className="px-3.5 py-2 flex justify-between">
                    <span className="text-[#64748B]">Aluguel direto atribuível</span>
                    <span className="tabular-nums font-medium">
                      {formatCentsBRL(pricingResult.memory.directStructureRentalCents)}
                    </span>
                  </div>
                )}
                {pricingResult.memory.additionalRemunerationCents > 0 && (
                  <div className="px-3.5 py-2 flex justify-between">
                    <span className="text-[#64748B]">Remuneração profissional adicional</span>
                    <span className="tabular-nums font-medium">
                      {formatCentsBRL(pricingResult.memory.additionalRemunerationCents)}
                    </span>
                  </div>
                )}
                <div className="px-3.5 py-2 flex justify-between bg-[#F4F7FA] font-semibold">
                  <span className="text-[#142D40]">Custo total estimado</span>
                  <span className="tabular-nums text-[#142D40]">
                    {formatCentsBRL(pricingResult.memory.totalEstimatedCostCents)}
                  </span>
                </div>

                {pricingResult.memory.deductionsAtTargetCents.map((ded) => (
                  <div key={ded.id} className="px-3.5 py-2 flex justify-between">
                    <span className="text-[#64748B]">
                      {ded.label} ({formatBasisPointsPercent(ded.rateBp)} sobre{' '}
                      {formatCentsBRL(ded.baseAmountCents)})
                    </span>
                    <span className="tabular-nums text-red-700">
                      − {formatCentsBRL(ded.amountCents)}
                    </span>
                  </div>
                ))}

                <div className="px-3.5 py-2 flex justify-between">
                  <span className="text-[#172B3A] font-medium">
                    Margem de contribuição no preço-alvo (antes dos custos fixos)
                  </span>
                  <span className="tabular-nums font-semibold text-[#24677D]">
                    {formatCentsBRL(pricingResult.memory.contributionMarginAtTargetCents)} (
                    {formatBasisPointsPercent(pricingResult.memory.contributionMarginOnGrossBp)})
                  </span>
                </div>
                <div className="px-3.5 py-2 flex justify-between bg-emerald-50/70">
                  <span className="text-emerald-900 font-semibold">
                    Resultado estimado após custos fixos alocados
                  </span>
                  <span className="tabular-nums font-semibold text-emerald-800">
                    {formatCentsBRL(pricingResult.memory.operatingResultAtTargetCents)} (
                    {formatBasisPointsPercent(pricingResult.memory.operatingMarginOnGrossBp)})
                  </span>
                </div>

                {pricingResult.memory.thirdPartyPatientCostCents > 0 && (
                  <div className="px-3.5 py-2 flex justify-between bg-slate-50">
                    <span className="text-[#64748B]">
                      Itens pagos diretamente pelo paciente a terceiros (não integra receita própria)
                    </span>
                    <span className="tabular-nums font-medium text-[#172B3A]">
                      + {formatCentsBRL(pricingResult.memory.thirdPartyPatientCostCents)} (Total ao
                      paciente:{' '}
                      {formatCentsBRL(
                        pricingResult.memory.targetPriceCents +
                          pricingResult.memory.thirdPartyPatientCostCents
                      )}
                      )
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Approve & Freeze Snapshot */}
            <div className="bg-[#F4F7FA] border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="sm:w-56">
                <InputField
                  id="pe-approved"
                  label="Preço a aprovar (R$)"
                  value={approvedPriceInput}
                  onChange={(e) => setApprovedPriceInput(e.target.value)}
                />
              </div>
              <Button onClick={handleSaveSnapshot} disabled={saving}>
                <Save className="w-4 h-4" />
                {saving ? 'Salvando...' : 'Aprovar e congelar snapshot'}
              </Button>
            </div>
          </div>

          {/* Side Column: Markup vs Margin Education + Approved Snapshots */}
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-[#142D40]">
                <Info className="w-4 h-4 text-[#24677D]" />
                <span>Diferença entre Markup e Margem</span>
              </div>
              <div className="space-y-1 text-[#64748B]">
                <p>
                  <strong className="text-[#172B3A]">Markup multiplicador:</strong>{' '}
                  {pricingResult.memory.markupMultiplier.toFixed(2)}x (Preço ÷ Custo)
                </p>
                <p>
                  <strong className="text-[#172B3A]">Acréscimo sobre custo:</strong>{' '}
                  {formatBasisPointsPercent(pricingResult.memory.costMarkupPercentBp)}
                </p>
                <p>
                  <strong className="text-[#172B3A]">Margem de contribuição s/ receita:</strong>{' '}
                  {formatBasisPointsPercent(pricingResult.memory.contributionMarginOnGrossBp)}
                </p>
                <p>
                  <strong className="text-[#172B3A]">Margem de resultado s/ receita:</strong>{' '}
                  {formatBasisPointsPercent(pricingResult.memory.operatingMarginOnGrossBp)}
                </p>
              </div>
              <div className="pt-2 border-t border-slate-100 text-[11px] text-[#64748B] space-y-1">
                {pricingResult.memory.assumptions.map((a, idx) => (
                  <p key={idx}>• {a}</p>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#142D40]">
                <FileCheck2 className="w-4 h-4 text-[#24677D]" />
                <span>Precificações aprovadas ({savedSnapshots.length})</span>
              </div>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {savedSnapshots.map((sn) => (
                  <div
                    key={sn.id}
                    className="border border-slate-200 rounded-lg p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#142D40] truncate">
                        {sn.procedureNameSnapshot}
                      </span>
                      <span className="font-semibold text-[#24677D] tabular-nums shrink-0">
                        {formatCentsBRL(sn.approvedPriceCents)}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      {sn.profileNameSnapshot} · Ficha v{sn.technicalSheetVersionSnapshot} ·
                      Cobertura: {formatCentsBRL(sn.memory.coveragePriceCents)}
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-full"
                      onClick={() => setConfirmCatalogSnap(sn)}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Atualizar referência futura no catálogo
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmCatalogSnap)}
        onClose={() => setConfirmCatalogSnap(null)}
        onConfirm={handleApplyToCatalog}
        title="Atualizar preço de referência futuro no catálogo?"
        description={
          confirmCatalogSnap
            ? `O valor de referência futuro de "${confirmCatalogSnap.procedureNameSnapshot}" será atualizado para ${formatCentsBRL(confirmCatalogSnap.approvedPriceCents)}. Orçamentos já emitidos, aceitos e contas a receber existentes NÃO serão modificados.`
            : ''
        }
        confirmLabel="Confirmar atualização futura"
      />
    </div>
  );
}
