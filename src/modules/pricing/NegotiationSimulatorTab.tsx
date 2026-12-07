import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BookmarkPlus, CheckCircle2, Trash2 } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import {
  centsToInputValue,
  formatBasisPointsPercent,
  formatCentsBRL,
  parseCurrencyInputToCents,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { evaluateCapacityConfig } from '@/src/domain/pricing/capacityRules';
import { computeProfileAllocatedFixedCosts } from '@/src/domain/pricing/costManagementRules';
import {
  NEGOTIATION_ZONE_LABELS,
  simulateNegotiation,
} from '@/src/domain/pricing/negotiationSimulatorRules';
import { summarizeTechnicalSheetCosts } from '@/src/domain/pricing/technicalSheetRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { pricingService } from '@/src/services/pricingService';
import { NegotiationDiscountMode, NegotiationMarginZone } from '@/src/types/models';

const ZONE_STYLE: Record<NegotiationMarginZone, string> = {
  acima_alvo: 'bg-emerald-50 border-emerald-200 text-emerald-900',
  abaixo_alvo: 'bg-amber-50 border-amber-200 text-amber-900',
  abaixo_cobertura: 'bg-orange-50 border-orange-200 text-orange-900',
  abaixo_variavel: 'bg-red-50 border-red-200 text-red-900',
};

export function NegotiationSimulatorTab() {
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
  const paymentMethods = snapshot?.paymentMethods ?? [];
  const costItems = snapshot?.pricingCostItems ?? [];
  const capacityConfigs = snapshot?.productiveCapacityConfigs ?? [];
  const savedScenarios = snapshot?.pricingSimulationScenarios ?? [];

  const [selectedSheetId, setSelectedSheetId] = useState(sheets[0]?.id ?? '');
  const [durationOverride, setDurationOverride] = useState('90');
  const [directCostOverride, setDirectCostOverride] = useState('0,00');
  const [listPriceInput, setListPriceInput] = useState('1.500,00');
  const [discountMode, setDiscountMode] = useState<NegotiationDiscountMode>('percent');
  const [discountPercentInput, setDiscountPercentInput] = useState('0');
  const [discountValueInput, setDiscountValueInput] = useState('0,00');
  const [paymentMethodId, setPaymentMethodId] = useState(paymentMethods[0]?.id ?? '');
  const [installmentsCount, setInstallmentsCount] = useState('1');
  const [processingFeePct, setProcessingFeePct] = useState('0');
  const [anticipationFeePct, setAnticipationFeePct] = useState('0');
  const [taxPct, setTaxPct] = useState('6');
  const [clinicSharePct, setClinicSharePct] = useState('0');
  const [commissionPct, setCommissionPct] = useState('0');
  const [targetMarginPct, setTargetMarginPct] = useState('20');
  const [scenarioName, setScenarioName] = useState('');
  const [saving, setSaving] = useState(false);

  const selectedSheet = useMemo(
    () => sheets.find((s) => s.id === selectedSheetId) ?? sheets[0],
    [sheets, selectedSheetId]
  );
  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedSheet?.profileId) ?? profiles[0],
    [profiles, selectedSheet]
  );
  const selectedProcedure = useMemo(
    () => procedures.find((p) => p.id === selectedSheet?.procedureId),
    [procedures, selectedSheet]
  );

  // Sync defaults when changing technical sheet
  useEffect(() => {
    if (!selectedSheet || !selectedProfile) return;
    const sum = summarizeTechnicalSheetCosts(selectedSheet, selectedProfile);
    setDurationOverride(String(selectedSheet.estimatedDurationMinutes));
    setDirectCostOverride(centsToInputValue(sum.profileDirectVariableCostCents));
    setTaxPct(String(selectedProfile.defaultDeductions.taxRateBp / 100));
    setClinicSharePct(String(selectedProfile.defaultDeductions.clinicRepasseRateBp / 100));
    setCommissionPct(String(selectedProfile.defaultDeductions.commissionRateBp / 100));
    setTargetMarginPct(String(selectedProfile.defaultDeductions.targetMarginBp / 100));

    const snap = (snapshot?.pricingSnapshots ?? []).find(
      (s) =>
        s.procedureId === selectedSheet.procedureId &&
        s.profileId === selectedProfile.id &&
        s.status === 'aprovada'
    );
    const refPrice =
      snap?.approvedPriceCents ?? selectedProcedure?.financialPrep?.referenceFeeCents ?? 150000;
    setListPriceInput(centsToInputValue(refPrice));
  }, [selectedSheet?.id, selectedProfile?.id]);

  // Sync processing fee when changing payment method (keeping anticipation separate!)
  const handlePaymentMethodChange = (nextId: string) => {
    setPaymentMethodId(nextId);
    const pm = paymentMethods.find((m) => m.id === nextId);
    if (pm) {
      setProcessingFeePct(String(pm.defaultFeeBp / 100));
      setAnticipationFeePct('0');
      if (!pm.supportsInstallments) setInstallmentsCount('1');
    }
  };

  const fixedPool = useMemo(
    () => (selectedProfile ? computeProfileAllocatedFixedCosts(selectedProfile, costItems) : null),
    [selectedProfile, costItems]
  );

  const capacityEval = useMemo(() => {
    if (!selectedProfile || !fixedPool) return null;
    const cfg = capacityConfigs.find((c) => c.profileId === selectedProfile.id);
    return evaluateCapacityConfig(cfg, fixedPool.totalAllocatedFixedMonthlyCents);
  }, [selectedProfile, fixedPool, capacityConfigs]);

  const simResult = useMemo(() => {
    if (!selectedSheet || !selectedProfile || !capacityEval || !fixedPool) return null;
    const listPrice = parseCurrencyInputToCents(listPriceInput) ?? 0;
    const directVar = parseCurrencyInputToCents(directCostOverride) ?? 0;
    const discVal = parseOptionalCurrencyInputToCents(discountValueInput) ?? 0;

    return simulateNegotiation({
      hourlyFixedCostCents: capacityEval.hourlyFixedCostCents,
      durationMinutes: Number(durationOverride) || selectedSheet.estimatedDurationMinutes,
      directVariableCostCents: directVar,
      directStructureRentalCents: selectedSheet.directStructureRentalCents,
      additionalProfessionalRemunerationCents:
        selectedSheet.additionalProfessionalRemunerationCents,
      remunerationAlreadyInFixedPool: fixedPool.professionalFixedRemunerationMonthlyCents > 0,
      listPriceCents: listPrice,
      discountMode,
      discountValueCents: discVal,
      discountBp: Math.round((Number(discountPercentInput.replace(',', '.')) || 0) * 100),
      taxRateBp: Math.round((Number(taxPct.replace(',', '.')) || 0) * 100),
      taxBase: selectedProfile.defaultDeductions.taxBase,
      processingFeeBp: Math.round((Number(processingFeePct.replace(',', '.')) || 0) * 100),
      anticipationFeeBp: Math.round((Number(anticipationFeePct.replace(',', '.')) || 0) * 100),
      clinicShareBp: Math.round((Number(clinicSharePct.replace(',', '.')) || 0) * 100),
      clinicShareBase: selectedProfile.defaultDeductions.clinicRepasseBase,
      commissionBp: Math.round((Number(commissionPct.replace(',', '.')) || 0) * 100),
      commissionBase: selectedProfile.defaultDeductions.commissionBase,
      targetMarginBp: Math.round((Number(targetMarginPct.replace(',', '.')) || 0) * 100),
      installmentsCount: Number(installmentsCount) || 1,
      capacityValid: capacityEval.valid,
    });
  }, [
    selectedSheet,
    selectedProfile,
    capacityEval,
    fixedPool,
    listPriceInput,
    directCostOverride,
    durationOverride,
    discountMode,
    discountPercentInput,
    discountValueInput,
    taxPct,
    processingFeePct,
    anticipationFeePct,
    clinicSharePct,
    commissionPct,
    targetMarginPct,
    installmentsCount,
  ]);

  const handleSaveScenario = async () => {
    if (!simResult?.ok || !selectedSheet || !selectedProfile || !capacityEval) return;
    const pm = paymentMethods.find((m) => m.id === paymentMethodId);
    const label =
      scenarioName.trim() ||
      `${selectedProcedure?.name ?? 'Simulação'} — ${pm?.name ?? 'Personalizado'} (${installmentsCount}x)`;

    setSaving(true);
    const res = await pricingService.saveSimulationScenario({
      name: label,
      procedureId: selectedSheet.procedureId,
      profileId: selectedProfile.id,
      technicalSheetId: selectedSheet.id,
      durationMinutes: Number(durationOverride) || selectedSheet.estimatedDurationMinutes,
      occupancyBp: capacityEval.occupancyBp,
      directVariableCostCents: simResult.directVariableCostCents,
      directStructureRentalCents: selectedSheet.directStructureRentalCents,
      additionalRemunerationCents: selectedSheet.additionalProfessionalRemunerationCents,
      listPriceCents: simResult.listPriceCents,
      discountMode,
      discountValueCents: simResult.appliedDiscountCents,
      discountBp: simResult.appliedDiscountBp,
      negotiatedPriceCents: simResult.negotiatedPriceCents,
      paymentMethodId: pm?.id,
      paymentMethodLabel: pm?.name ?? 'Meio personalizado',
      installmentsCount: Number(installmentsCount) || 1,
      processingFeeBp: Math.round((Number(processingFeePct.replace(',', '.')) || 0) * 100),
      anticipationFeeBp: Math.round((Number(anticipationFeePct.replace(',', '.')) || 0) * 100),
      taxRateBp: Math.round((Number(taxPct.replace(',', '.')) || 0) * 100),
      clinicShareBp: Math.round((Number(clinicSharePct.replace(',', '.')) || 0) * 100),
      commissionBp: Math.round((Number(commissionPct.replace(',', '.')) || 0) * 100),
      targetMarginBp: Math.round((Number(targetMarginPct.replace(',', '.')) || 0) * 100),
      coveragePriceCents: simResult.coveragePriceCents,
      targetPriceCents: simResult.targetPriceCents,
      contributionMarginCents: simResult.contributionMarginCents,
      contributionMarginBp: simResult.contributionMarginBp,
      operatingResultCents: simResult.operatingResultCents,
      operatingMarginBp: simResult.operatingMarginBp,
      marginZone: simResult.marginZone,
    });
    setSaving(false);
    if (!res.ok) {
      showToast('error', res.error ?? 'Erro ao salvar cenário.');
      return;
    }
    setScenarioName('');
    await refresh();
    showToast('success', 'Cenário salvo na tabela comparativa (sem alterar catálogo ou financeiro).');
  };

  if (!selectedSheet || !selectedProfile) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-[#64748B]">
        Cadastre ao menos uma ficha técnica para utilizar o simulador de negociação.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Simulation Inputs */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-[#142D40]">
              Parâmetros da negociação em tempo real
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Recalcula instantaneamente sem modificar catálogo, orçamentos ou lançamentos
              financeiros.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <SelectField
              id="sim-sheet"
              label="Procedimento e estrutura"
              value={selectedSheet.id}
              onChange={(e) => setSelectedSheetId(e.target.value)}
            >
              {sheets.map((s) => {
                const pr = procedures.find((p) => p.id === s.procedureId);
                const pf = profiles.find((p) => p.id === s.profileId);
                return (
                  <option key={s.id} value={s.id}>
                    {pr?.name} — {pf?.name}
                  </option>
                );
              })}
            </SelectField>
            <InputField
              id="sim-list-price"
              label="Preço de tabela / referência (R$)"
              value={listPriceInput}
              onChange={(e) => setListPriceInput(e.target.value)}
            />
            <SelectField
              id="sim-disc-mode"
              label="Tipo de desconto"
              value={discountMode}
              onChange={(e) => setDiscountMode(e.target.value as NegotiationDiscountMode)}
            >
              <option value="percent">Desconto percentual (%)</option>
              <option value="value">Desconto em valor (R$)</option>
            </SelectField>
            {discountMode === 'percent' ? (
              <InputField
                id="sim-disc-pct"
                label="Desconto (%)"
                type="number"
                step="0.5"
                min={0}
                max={100}
                value={discountPercentInput}
                onChange={(e) => setDiscountPercentInput(e.target.value)}
              />
            ) : (
              <InputField
                id="sim-disc-val"
                label="Desconto (R$)"
                value={discountValueInput}
                onChange={(e) => setDiscountValueInput(e.target.value)}
              />
            )}

            <SelectField
              id="sim-pm"
              label="Forma de pagamento (Financeiro)"
              value={paymentMethodId}
              onChange={(e) => handlePaymentMethodChange(e.target.value)}
            >
              {paymentMethods.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} (padrão {formatBasisPointsPercent(m.defaultFeeBp)})
                </option>
              ))}
            </SelectField>
            <InputField
              id="sim-inst"
              label="Parcelas"
              type="number"
              min={1}
              max={24}
              value={installmentsCount}
              onChange={(e) => setInstallmentsCount(e.target.value)}
            />
            <InputField
              id="sim-proc-fee"
              label="Taxa de processamento (%)"
              type="number"
              step="0.1"
              value={processingFeePct}
              onChange={(e) => setProcessingFeePct(e.target.value)}
              hint="Separada da antecipação (nunca duplicada)."
            />
            <InputField
              id="sim-ant-fee"
              label="Taxa de antecipação de recebíveis (%)"
              type="number"
              step="0.1"
              value={anticipationFeePct}
              onChange={(e) => setAnticipationFeePct(e.target.value)}
              hint="Opcional — somente se houver antecipação."
            />
            <InputField
              id="sim-tax"
              label="Tributos gerenciais (%)"
              type="number"
              step="0.1"
              value={taxPct}
              onChange={(e) => setTaxPct(e.target.value)}
            />
            <InputField
              id="sim-share"
              label="Repasse à clínica (%)"
              type="number"
              step="0.5"
              value={clinicSharePct}
              onChange={(e) => setClinicSharePct(e.target.value)}
            />
            <InputField
              id="sim-dur"
              label="Duração simulada (min)"
              type="number"
              value={durationOverride}
              onChange={(e) => setDurationOverride(e.target.value)}
            />
            <InputField
              id="sim-dir"
              label="Custos diretos materiais simulados (R$)"
              value={directCostOverride}
              onChange={(e) => setDirectCostOverride(e.target.value)}
            />
          </div>
        </div>

        {/* Right: Live Results & Alerts */}
        <div className="xl:col-span-5 space-y-4">
          {simResult && !simResult.ok && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-800">
              {simResult.error}
            </div>
          )}

          {simResult?.ok && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className={`border rounded-lg p-3 text-xs ${ZONE_STYLE[simResult.marginZone]}`}>
                <div className="font-semibold flex items-center gap-1.5">
                  {simResult.marginZone === 'acima_alvo' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{NEGOTIATION_ZONE_LABELS[simResult.marginZone]}</span>
                </div>
                {simResult.alerts.map((al, i) => (
                  <p key={i} className="mt-1 leading-relaxed">
                    {al}
                  </p>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="bg-[#F4F7FA] rounded-lg p-3">
                  <span className="text-[11px] text-[#64748B] block">Preço negociado</span>
                  <strong className="text-base text-[#142D40] tabular-nums">
                    {formatCentsBRL(simResult.negotiatedPriceCents)}
                  </strong>
                  <span className="text-[11px] text-[#64748B] block">
                    {installmentsCount}x de {formatCentsBRL(simResult.installmentValueCents)}
                  </span>
                </div>
                <div className="bg-[#F4F7FA] rounded-lg p-3">
                  <span className="text-[11px] text-[#64748B] block">Desconto aplicado</span>
                  <strong className="text-base text-[#142D40] tabular-nums">
                    − {formatCentsBRL(simResult.appliedDiscountCents)}
                  </strong>
                  <span className="text-[11px] text-[#64748B] block">
                    ({formatBasisPointsPercent(simResult.appliedDiscountBp)})
                  </span>
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                <div className="px-3 py-2 flex justify-between">
                  <span className="text-[#64748B]">Preço de cobertura / Preço-alvo</span>
                  <span className="tabular-nums font-medium">
                    {formatCentsBRL(simResult.coveragePriceCents)} /{' '}
                    {formatCentsBRL(simResult.targetPriceCents)}
                  </span>
                </div>
                <div className="px-3 py-2 flex justify-between">
                  <span className="text-[#64748B]">Deduções proporcionais totais</span>
                  <span className="tabular-nums text-red-700">
                    − {formatCentsBRL(simResult.totalDeductionsCents)}
                  </span>
                </div>
                <div className="px-3 py-2 flex justify-between">
                  <span className="text-[#64748B]">Custos diretos variáveis</span>
                  <span className="tabular-nums">
                    − {formatCentsBRL(simResult.directVariableCostCents)}
                  </span>
                </div>
                <div className="px-3 py-2 flex justify-between bg-[#F4F7FA] font-semibold">
                  <span className="text-[#142D40]">Margem de contribuição</span>
                  <span
                    className={`tabular-nums ${
                      simResult.contributionMarginCents < 0 ? 'text-red-700' : 'text-[#24677D]'
                    }`}
                  >
                    {formatCentsBRL(simResult.contributionMarginCents)} (
                    {formatBasisPointsPercent(simResult.contributionMarginBp)})
                  </span>
                </div>
                <div className="px-3 py-2 flex justify-between font-semibold">
                  <span className="text-[#142D40]">Resultado após custos fixos</span>
                  <span
                    className={`tabular-nums ${
                      simResult.operatingResultCents < 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatCentsBRL(simResult.operatingResultCents)} (
                    {formatBasisPointsPercent(simResult.operatingMarginBp)})
                  </span>
                </div>
                {simResult.appliedDiscountCents > 0 && (
                  <div className="px-3 py-2 flex justify-between text-[11px] text-[#64748B]">
                    <span>Efeito do desconto no resultado</span>
                    <span className="tabular-nums text-amber-800 font-medium">
                      {formatCentsBRL(simResult.discountImpactOnResultCents)}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-1">
                <input
                  value={scenarioName}
                  onChange={(e) => setScenarioName(e.target.value)}
                  placeholder="Nome do cenário para comparação..."
                  className="flex-1 h-9 rounded-lg border border-slate-300 px-3 text-xs"
                />
                <Button size="sm" onClick={handleSaveScenario} disabled={saving}>
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  Salvar cenário
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Comparative Scenarios Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-[#142D40]">
            Tabela comparativa de cenários salvos ({savedScenarios.length})
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Compare simultaneamente diferentes estruturas, durações, formas de pagamento, descontos
            e margens sob a mesma metodologia.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                <th className="px-4 py-2.5">Cenário / Estrutura</th>
                <th className="px-4 py-2.5">Pagamento / Taxas</th>
                <th className="px-4 py-2.5 text-right">Negociado</th>
                <th className="px-4 py-2.5 text-right">Cobertura</th>
                <th className="px-4 py-2.5 text-right">Margem contrib.</th>
                <th className="px-4 py-2.5 text-right">Resultado líq.</th>
                <th className="px-4 py-2.5 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs text-[#172B3A]">
              {savedScenarios.map((sc) => {
                const pf = profiles.find((p) => p.id === sc.profileId);
                return (
                  <tr key={sc.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#142D40]">{sc.name}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {pf?.name ?? 'Estrutura'} · {sc.durationMinutes} min · Desc.:{' '}
                        {formatBasisPointsPercent(sc.discountBp)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[11px] text-[#64748B]">
                      <div className="text-[#172B3A] font-medium">
                        {sc.paymentMethodLabel} ({sc.installmentsCount}x)
                      </div>
                      Proc. {formatBasisPointsPercent(sc.processingFeeBp)} + Antec.{' '}
                      {formatBasisPointsPercent(sc.anticipationFeeBp)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatCentsBRL(sc.negotiatedPriceCents)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#64748B]">
                      {formatCentsBRL(sc.coveragePriceCents)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <span className={sc.contributionMarginCents < 0 ? 'text-red-700 font-semibold' : ''}>
                        {formatCentsBRL(sc.contributionMarginCents)} (
                        {formatBasisPointsPercent(sc.contributionMarginBp)})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <span
                        className={
                          sc.operatingResultCents < 0
                            ? 'text-red-700 font-semibold'
                            : 'text-emerald-700 font-semibold'
                        }
                      >
                        {formatCentsBRL(sc.operatingResultCents)} (
                        {formatBasisPointsPercent(sc.operatingMarginBp)})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await pricingService.deleteSimulationScenario(sc.id);
                          await refresh();
                        }}
                        title="Remover cenário"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-600" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {savedScenarios.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-xs text-[#64748B]">
                    Salve cenários acima para compará-los lado a lado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
