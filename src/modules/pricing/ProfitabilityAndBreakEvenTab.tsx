import React, { useMemo, useState } from 'react';
import { AlertTriangle, Info, Scale, TrendingUp } from 'lucide-react';
import {
  formatBasisPointsPercent,
  formatCentsBRL,
  parseOptionalCurrencyInputToCents,
} from '@/src/domain/financialMath';
import { CARE_STRUCTURE_MODEL_LABELS } from '@/src/domain/pricing/careStructureRules';
import { evaluateCapacityConfig } from '@/src/domain/pricing/capacityRules';
import { computeProfileAllocatedFixedCosts } from '@/src/domain/pricing/costManagementRules';
import {
  buildDeductionRulesFromDefaults,
  calculateProcedurePricing,
  evaluateMetricsForPrice,
} from '@/src/domain/pricing/pricingEngine';
import {
  BreakEvenMixItemInput,
  calculateWeightedBreakEven,
  computePricingProfitabilityOverview,
  ProfitabilityPayerType,
} from '@/src/domain/pricing/profitabilityRules';
import { computeProcedureMaterialCostComparison } from '@/src/domain/inventory/inventoryCountAndReportingRules';
import { computeSeparatedAcquisitionVsConsumptionSummary } from '@/src/domain/inventory/procurementRules';
import { isOwnStockOwnership } from '@/src/domain/inventory/stockLedgerRules';
import { summarizeTechnicalSheetCosts } from '@/src/domain/pricing/technicalSheetRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addDaysToIsoDate, getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';

export function ProfitabilityAndBreakEvenTab({
  mode,
}: {
  mode: 'rentabilidade' | 'ponto-equilibrio';
}) {
  const { snapshot } = useClinicData();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const profiles = useMemo(
    () => (snapshot?.careStructureProfiles ?? []).filter((p) => p.active),
    [snapshot]
  );
  const professionals = snapshot?.professionals ?? [];
  const procedures = snapshot?.procedures ?? [];
  const specialties = useMemo(
    () => Array.from(new Set(procedures.map((p) => p.specialty))).sort(),
    [procedures]
  );

  // Filters for Rentabilidade
  const [periodStart, setPeriodStart] = useState(addDaysToIsoDate(todayIso, -30));
  const [periodEnd, setPeriodEnd] = useState(todayIso);
  const [profileFilter, setProfileFilter] = useState<string>('all');
  const [profFilter, setProfFilter] = useState<string>('all');
  const [specFilter, setSpecFilter] = useState<string>('all');
  const [payerFilter, setPayerFilter] = useState<ProfitabilityPayerType | 'all'>('all');

  // Break-even specific state
  const [beProfileId, setBeProfileId] = useState<string>(profiles[0]?.id ?? '');
  const [desiredProfitInput, setDesiredProfitInput] = useState('5.000,00');
  const [mixWeightsPct, setMixWeightsPct] = useState<Record<string, string>>({});

  const dateRangeValid =
    isValidCivilDate(periodStart) && isValidCivilDate(periodEnd) && periodStart <= periodEnd;

  const overview = useMemo(() => {
    if (!snapshot || !dateRangeValid) return null;
    return computePricingProfitabilityOverview({
      profiles: snapshot.careStructureProfiles ?? [],
      costItems: snapshot.pricingCostItems ?? [],
      capacityConfigs: snapshot.productiveCapacityConfigs ?? [],
      technicalSheets: snapshot.procedureTechnicalSheets ?? [],
      snapshots: snapshot.pricingSnapshots ?? [],
      procedures: snapshot.procedures,
      professionals: snapshot.professionals,
      budgets: snapshot.budgets,
      receivableTitles: snapshot.receivableTitles,
      receiptRecords: snapshot.receiptRecords,
      commissionEntries: snapshot.commissionEntries,
      inventoryMovements: snapshot.inventoryMovements ?? [],
      patients: snapshot.patients,
      patientInsurances: snapshot.patientInsurances ?? [],
      serviceLocations: snapshot.serviceLocations ?? [],
      settings: snapshot.pricingSettings,
      periodStart,
      periodEnd,
      profileFilterId: profileFilter,
      professionalFilterId: profFilter,
      specialtyFilter: specFilter,
      payerFilter,
    });
  }, [snapshot, periodStart, periodEnd, profileFilter, profFilter, specFilter, payerFilter, dateRangeValid]);

  // Break-even calculation for selected profile
  const beProfile = profiles.find((p) => p.id === beProfileId) ?? profiles[0];
  const beAnalysis = useMemo(() => {
    if (!snapshot || !beProfile) return null;
    const costItems = snapshot.pricingCostItems ?? [];
    const capCfg = (snapshot.productiveCapacityConfigs ?? []).find(
      (c) => c.profileId === beProfile.id
    );
    const fixedPool = computeProfileAllocatedFixedCosts(beProfile, costItems);
    const capEval = evaluateCapacityConfig(capCfg, fixedPool.totalAllocatedFixedMonthlyCents);
    const sheets = (snapshot.procedureTechnicalSheets ?? []).filter(
      (s) => s.active && s.isCurrentVersion && s.profileId === beProfile.id
    );
    const deductionRules = buildDeductionRulesFromDefaults(beProfile.defaultDeductions);

    const mixItems: BreakEvenMixItemInput[] = sheets
      .map((sheet) => {
        const proc = procedures.find((p) => p.id === sheet.procedureId);
        const sum = summarizeTechnicalSheetCosts(sheet, beProfile);
        const snap = (snapshot.pricingSnapshots ?? []).find(
          (sn) =>
            sn.procedureId === sheet.procedureId &&
            sn.profileId === beProfile.id &&
            sn.status === 'aprovada'
        );
        const pricing = calculateProcedurePricing({
          hourlyFixedCostCents: capEval.valid ? capEval.hourlyFixedCostCents : 0,
          durationMinutes: sheet.estimatedDurationMinutes,
          directVariableCostCents: sum.profileDirectVariableCostCents,
          directStructureRentalCents: sum.directStructureRentalCents,
          additionalProfessionalRemunerationCents: sum.additionalProfessionalRemunerationCents,
          remunerationAlreadyInFixedPool: fixedPool.professionalFixedRemunerationMonthlyCents > 0,
          deductionRules,
          targetMarginBp: beProfile.defaultDeductions.targetMarginBp,
          capacityValid: capEval.valid,
        });
        const unitPrice =
          snap?.approvedPriceCents ??
          pricing.memory?.targetPriceCents ??
          proc?.financialPrep?.referenceFeeCents ??
          0;
        const m = evaluateMetricsForPrice({
          grossRevenueCents: unitPrice,
          deductionRules,
          directVariableCostCents: sum.profileDirectVariableCostCents,
          allocatedFixedCostCents: pricing.memory?.allocatedFixedCostCents ?? 0,
        });

        const customWeight = Number((mixWeightsPct[sheet.procedureId] ?? '').replace(',', '.'));
        const weightCents =
          Number.isFinite(customWeight) && customWeight > 0
            ? Math.round(customWeight * 10000)
            : Math.max(10000, unitPrice);

        return {
          procedureId: sheet.procedureId,
          procedureName: proc?.name ?? sheet.techniqueLabel,
          revenueWeightCents: weightCents,
          unitPriceCents: unitPrice,
          durationMinutes: sheet.estimatedDurationMinutes,
          contributionMarginOnGrossBp: m.contributionMarginOnGrossBp,
        };
      })
      .filter((i) => i.unitPriceCents > 0);

    const desiredProfitCents = parseOptionalCurrencyInputToCents(desiredProfitInput) ?? 0;

    return {
      capEval,
      fixedPool,
      mixItems,
      result: calculateWeightedBreakEven({
        monthlyFixedCostCents: fixedPool.totalAllocatedFixedMonthlyCents,
        availableNetHours: capEval.netAvailableHours,
        mixItems,
        desiredMonthlyProfitCents: desiredProfitCents,
      }),
    };
  }, [snapshot, beProfile, procedures, desiredProfitInput, mixWeightsPct]);

  if (!snapshot) return null;

  if (mode === 'rentabilidade') {
    return (
      <div className="space-y-6">
        {/* Filters */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="rent-start" className="text-xs font-semibold text-[#172B3A]">
              Início
            </label>
            <input
              id="rent-start"
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="rent-end" className="text-xs font-semibold text-[#172B3A]">
              Fim
            </label>
            <input
              id="rent-end"
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="rent-prof-struct" className="text-xs font-semibold text-[#172B3A]">
              Estrutura / Local
            </label>
            <select
              id="rent-prof-struct"
              value={profileFilter}
              onChange={(e) => setProfileFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            >
              <option value="all">Todas as estruturas</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="rent-doctor" className="text-xs font-semibold text-[#172B3A]">
              Profissional
            </label>
            <select
              id="rent-doctor"
              value={profFilter}
              onChange={(e) => setProfFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            >
              <option value="all">Todos os profissionais</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="rent-spec" className="text-xs font-semibold text-[#172B3A]">
              Especialidade
            </label>
            <select
              id="rent-spec"
              value={specFilter}
              onChange={(e) => setSpecFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            >
              <option value="all">Todas as especialidades</option>
              {specialties.map((sp) => (
                <option key={sp} value={sp}>
                  {sp}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="rent-payer" className="text-xs font-semibold text-[#172B3A]">
              Pagador
            </label>
            <select
              id="rent-payer"
              value={payerFilter}
              onChange={(e) => setPayerFilter(e.target.value as ProfitabilityPayerType | 'all')}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            >
              <option value="all">Todos os pagadores</option>
              <option value="particular">Particular (Paciente)</option>
              <option value="convenio">Convênio / Operadora</option>
              <option value="responsavel_financeiro">Responsável Financeiro</option>
            </select>
          </div>
        </div>

        {!dateRangeValid && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-800">
            Informe datas civis válidas com início anterior ou igual ao fim.
          </div>
        )}

        {overview && (
          <>
            {/* Procedure Profitability Table */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#24677D]" />
                <div>
                  <h2 className="text-sm font-semibold text-[#142D40]">
                    Rentabilidade por procedimento (Estimada vs. Apurada)
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Custos estimados de ficha técnica não são apresentados como custos efetivos
                    incorridos.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                      <th className="px-3.5 py-2.5">Procedimento</th>
                      <th className="px-3.5 py-2.5 text-right">Orçado</th>
                      <th className="px-3.5 py-2.5 text-right">Contratado</th>
                      <th className="px-3.5 py-2.5 text-right">Receita rec.</th>
                      <th className="px-3.5 py-2.5 text-right">Recebido</th>
                      <th className="px-3.5 py-2.5 text-right">Custo est.</th>
                      <th className="px-3.5 py-2.5 text-right">Custo reg.</th>
                      <th className="px-3.5 py-2.5 text-right">MC est.</th>
                      <th className="px-3.5 py-2.5 text-right">Result. após fixo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs text-[#172B3A]">
                    {overview.procedureRows.map((row) => (
                      <tr key={row.procedureId} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-3">
                          <div className="font-semibold text-[#142D40]">{row.procedureName}</div>
                          <div className="text-[11px] text-[#64748B]">
                            {row.specialty} · {row.dataBasisLabel}
                          </div>
                        </td>
                        <td className="px-3.5 py-3 text-right tabular-nums">
                          {formatCentsBRL(row.quotedTotalCents)}
                        </td>
                        <td className="px-3.5 py-3 text-right tabular-nums">
                          {formatCentsBRL(row.contractedTotalCents)}
                        </td>
                        <td className="px-3.5 py-3 text-right tabular-nums font-medium">
                          {formatCentsBRL(row.recognizedRevenueCents)}
                        </td>
                        <td className="px-3.5 py-3 text-right tabular-nums text-emerald-700">
                          {formatCentsBRL(row.realizedReceiptsCents)}
                        </td>
                        <td className="px-3.5 py-3 text-right tabular-nums">
                          {formatCentsBRL(row.estimatedTotalCostCents)}
                        </td>
                        <td className="px-3.5 py-3 text-right tabular-nums text-[#64748B]">
                          {row.hasActualCostData
                            ? formatCentsBRL(row.recordedDirectCostCents)
                            : 'Sem registro'}
                        </td>
                        <td className="px-3.5 py-3 text-right tabular-nums">
                          {formatCentsBRL(row.estimatedContributionMarginCents)}
                          <span className="block text-[10px] text-[#64748B]">
                            {formatBasisPointsPercent(row.estimatedContributionMarginBp)}
                          </span>
                        </td>
                        <td className="px-3.5 py-3 text-right tabular-nums">
                          <span
                            className={
                              row.estimatedOperatingResultCents < 0
                                ? 'text-red-700 font-semibold'
                                : 'text-emerald-700 font-semibold'
                            }
                          >
                            {formatCentsBRL(row.estimatedOperatingResultCents)}
                          </span>
                          <span className="block text-[10px] text-[#64748B]">
                            {formatBasisPointsPercent(row.estimatedOperatingMarginBp)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Organization vs Individual Professional Structure Viability */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-[#142D40]">
                  Viabilidade por local de atendimento (Organização × Profissional autônomo)
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Em perfis de honorário (hospital ou clínica parceira), a receita própria do
                  profissional é exibida separadamente do faturamento bruto do estabelecimento.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                      <th className="px-4 py-2.5">Estrutura / Local</th>
                      <th className="px-4 py-2.5">Regime de receita</th>
                      <th className="px-4 py-2.5 text-right">Faturamento estab. (ref.)</th>
                      <th className="px-4 py-2.5 text-right">Receita própria perfil</th>
                      <th className="px-4 py-2.5 text-right">Custo fixo/mês</th>
                      <th className="px-4 py-2.5 text-right">Resultado estimado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs text-[#172B3A]">
                    {overview.profileComparisons.map((c) => (
                      <tr key={c.profileId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#142D40]">{c.profileName}</div>
                          <div className="text-[11px] text-[#64748B]">
                            {c.locationName} · {CARE_STRUCTURE_MODEL_LABELS[c.modelType]}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[11px]">
                          {c.isOwnRevenueModel
                            ? 'Receita integral própria'
                            : 'Honorário próprio (terceiro fatura)'}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[#64748B]">
                          {formatCentsBRL(c.organizationGrossRevenueCents)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold text-[#142D40]">
                          {formatCentsBRL(c.profileOwnRevenueCents)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatCentsBRL(c.monthlyFixedCostCents)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-semibold">
                          <span
                            className={
                              c.estimatedMonthlyResultCents >= 0
                                ? 'text-emerald-700'
                                : 'text-red-700'
                            }
                          >
                            {formatCentsBRL(c.estimatedMonthlyResultCents)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Profitability by Professional & by Payer */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h3 className="text-sm font-semibold text-[#142D40]">
                    Rentabilidade por profissional
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Remuneração profissional separada do resultado líquido da clínica.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                        <th className="px-3.5 py-2">Profissional</th>
                        <th className="px-3.5 py-2 text-right">Receita rec.</th>
                        <th className="px-3.5 py-2 text-right">Remun. prof.</th>
                        <th className="px-3.5 py-2 text-right">Mat. conf.</th>
                        <th className="px-3.5 py-2 text-right">Líq. clínica</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.byProfessional.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3.5 py-4 text-center text-[#64748B]">
                            Sem registros financeiros/consumo por profissional no período.
                          </td>
                        </tr>
                      ) : (
                        overview.byProfessional.map((p) => (
                          <tr key={p.professionalId}>
                            <td className="px-3.5 py-2.5 font-medium text-[#142D40]">
                              {p.professionalName}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums">
                              {formatCentsBRL(p.recognizedRevenueCents)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums text-[#24677D]">
                              {formatCentsBRL(p.professionalRemunerationCents)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums text-[#64748B]">
                              {formatCentsBRL(p.confirmedMaterialCostCents)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold">
                              {formatCentsBRL(p.clinicNetAfterRemunerationAndConfirmedCostsCents)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h3 className="text-sm font-semibold text-[#142D40]">
                    Rentabilidade por pagador
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Particular × Convênio × Responsável financeiro no período selecionado.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                        <th className="px-3.5 py-2">Pagador</th>
                        <th className="px-3.5 py-2 text-right">Receita rec.</th>
                        <th className="px-3.5 py-2 text-right">Recebido</th>
                        <th className="px-3.5 py-2 text-right">Em aberto</th>
                        <th className="px-3.5 py-2 text-right">Estornos</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.byPayer.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3.5 py-4 text-center text-[#64748B]">
                            Sem títulos por pagador no período.
                          </td>
                        </tr>
                      ) : (
                        overview.byPayer.map((py) => (
                          <tr key={py.payerType}>
                            <td className="px-3.5 py-2.5 font-medium text-[#142D40]">
                              {py.payerLabel} ({py.titlesCount})
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums">
                              {formatCentsBRL(py.recognizedRevenueCents)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums text-emerald-700">
                              {formatCentsBRL(py.realizedReceiptsCents)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums">
                              {formatCentsBRL(py.outstandingCents)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right tabular-nums text-red-700">
                              {formatCentsBRL(py.refundedOrReversedCents)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Integração Estoque × Rentabilidade: Separação Aquisição × Consumo Efetivo (sem dupla contagem) */}
            {(() => {
              const movements = snapshot.inventoryMovements ?? [];
              const products = snapshot.inventoryProducts ?? [];
              const reversedIds = new Set(
                movements.filter((m) => m.reversedMovementId).map((m) => m.reversedMovementId!)
              );
              const periodConsumptions = movements.filter(
                (m) =>
                  m.movementType === 'saida_consumo' &&
                  isOwnStockOwnership(m.ownership) &&
                  !reversedIds.has(m.id) &&
                  m.movementDate >= periodStart &&
                  m.movementDate <= periodEnd
              );
              const consumedCostCents = periodConsumptions.reduce(
                (acc, m) => acc + m.totalCostCentsSnapshot,
                0
              );
              const acquisitionPayablesCents = (snapshot.payableTitles ?? [])
                .filter(
                  (t) =>
                    t.isInventoryAcquisition &&
                    t.status !== 'cancelada' &&
                    t.issueDate >= periodStart &&
                    t.issueDate <= periodEnd
                )
                .reduce((acc, t) => acc + t.amountCents, 0);

              const separation = computeSeparatedAcquisitionVsConsumptionSummary({
                inventoryAcquisitionPayablesCents: acquisitionPayablesCents,
                consumedMaterialsCostCents: consumedCostCents,
              });

              const surgicalCaseComparisons = (snapshot.surgicalCases ?? [])
                .map((sc) => {
                  const caseMats = (snapshot.surgicalMaterialItems ?? []).filter(
                    (m) => m.surgicalCaseId === sc.id
                  );
                  const caseMovs = movements.filter(
                    (m) => m.surgicalCaseId === sc.id && !reversedIds.has(m.id)
                  );
                  if (caseMats.length === 0 && caseMovs.length === 0) return null;
                  const variance = computeProcedureMaterialCostComparison({
                    surgicalMaterials: caseMats,
                    consumptionMovements: caseMovs,
                    products,
                  });
                  return { sc, variance };
                })
                .filter((x): x is NonNullable<typeof x> => x !== null);

              return (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[#142D40]">
                      Materiais e Insumos — Aquisição (Caixa) × Consumo Efetivo (Custo Econômico)
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5">{separation.methodologyNote}</p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="rounded-lg bg-[#F4F7FA] border border-slate-200 p-3">
                      <span className="text-[11px] text-[#64748B] block">
                        Aquisições de estoque no período (Contas a Pagar)
                      </span>
                      <strong className="text-base font-semibold text-[#142D40] tabular-nums">
                        {formatCentsBRL(separation.acquisitionCashOutflowCents)}
                      </strong>
                      <span className="block text-[10px] text-[#64748B] mt-0.5">
                        Ativo em estoque — não somado ao custo de consumo
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#F4F7FA] border border-slate-200 p-3">
                      <span className="text-[11px] text-[#64748B] block">
                        Custo econômico de materiais consumidos
                      </span>
                      <strong className="text-base font-semibold text-[#24677D] tabular-nums">
                        {formatCentsBRL(separation.economicCostOfProceduresCents)}
                      </strong>
                      <span className="block text-[10px] text-[#64748B] mt-0.5">
                        {periodConsumptions.length} movimentações próprias confirmadas no período
                      </span>
                    </div>
                    <div className="rounded-lg bg-emerald-50/70 border border-emerald-200 p-3">
                      <span className="text-[11px] text-emerald-900 block">
                        Proteção contra dupla contagem
                      </span>
                      <strong className="text-sm font-semibold text-emerald-800 block mt-0.5">
                        Ativa · Preços contratados preservados
                      </strong>
                      <span className="block text-[10px] text-emerald-900/80 mt-0.5">
                        Variações de custo não alteram preços já contratados com pacientes
                      </span>
                    </div>
                  </div>

                  {surgicalCaseComparisons.length > 0 && (
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                            <th className="px-3.5 py-2">Caso / Procedimento</th>
                            <th className="px-3.5 py-2 text-right">Custo previsto</th>
                            <th className="px-3.5 py-2 text-right">Custo realizado</th>
                            <th className="px-3.5 py-2 text-right">Desvio</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {surgicalCaseComparisons.map(({ sc, variance }) => (
                            <tr key={sc.id}>
                              <td className="px-3.5 py-2 font-medium text-[#142D40]">
                                {sc.code} · {sc.primaryProcedureNameSnapshot}
                              </td>
                              <td className="px-3.5 py-2 text-right tabular-nums">
                                {formatCentsBRL(variance.plannedMaterialsCostCents)}
                              </td>
                              <td className="px-3.5 py-2 text-right tabular-nums font-semibold">
                                {formatCentsBRL(variance.actualMaterialsCostCents)}
                              </td>
                              <td
                                className={`px-3.5 py-2 text-right tabular-nums font-semibold ${
                                  variance.differenceCents > 0
                                    ? 'text-amber-700'
                                    : variance.differenceCents < 0
                                      ? 'text-emerald-700'
                                      : 'text-[#64748B]'
                                }`}
                              >
                                {variance.differenceCents > 0 ? '+' : ''}
                                {formatCentsBRL(variance.differenceCents)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}
          </>
        )}
      </div>
    );
  }

  // MODE 2: PONTO DE EQUILÍBRIO & CAPACIDADE NECESSÁRIA
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#142D40]">
          <Scale className="w-4 h-4 text-[#24677D]" />
          <span>Ponto de equilíbrio ponderado e capacidade necessária</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="be-prof" className="text-xs font-semibold text-[#172B3A]">
              Estrutura de atendimento
            </label>
            <select
              id="be-prof"
              value={beProfile?.id ?? ''}
              onChange={(e) => setBeProfileId(e.target.value)}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-[#172B3A]"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="be-profit" className="text-xs font-semibold text-[#172B3A]">
              Resultado mensal desejado acima do equilíbrio (R$)
            </label>
            <input
              id="be-profit"
              value={desiredProfitInput}
              onChange={(e) => setDesiredProfitInput(e.target.value)}
              placeholder="5.000,00"
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-[#172B3A]"
            />
          </div>
        </div>
      </div>

      {beAnalysis && !beAnalysis.result.reachable && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-red-800">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Ponto de equilíbrio não alcançável:</strong> {beAnalysis.result.reason}
          </div>
        </div>
      )}

      {beAnalysis && beAnalysis.result.reachable && (
        <>
          {beAnalysis.result.exceedsAvailableCapacity && beAnalysis.result.capacityWarning && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-red-900">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{beAnalysis.result.capacityWarning}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-[#64748B]">Custos fixos mensais</div>
              <div className="text-xl font-semibold text-[#142D40] mt-1 tabular-nums">
                {formatCentsBRL(beAnalysis.result.monthlyFixedCostCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">
                MC ponderada pelo mix:{' '}
                {formatBasisPointsPercent(beAnalysis.result.weightedContributionMarginBp)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-[#64748B]">Ponto de equilíbrio (receita)</div>
              <div className="text-xl font-semibold text-[#24677D] mt-1 tabular-nums">
                {formatCentsBRL(beAnalysis.result.breakEvenRevenueCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">
                Custos fixos ÷ MC ponderada
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-[#64748B]">Faturamento-alvo (com resultado)</div>
              <div className="text-xl font-semibold text-[#142D40] mt-1 tabular-nums">
                {formatCentsBRL(beAnalysis.result.targetRevenueForDesiredProfitCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">
                Inclui {formatCentsBRL(beAnalysis.result.desiredProfitCents)} de resultado-alvo
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-[11px] text-[#64748B]">Capacidade necessária</div>
              <div
                className={`text-xl font-semibold mt-1 tabular-nums ${
                  beAnalysis.result.exceedsAvailableCapacity ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {beAnalysis.result.estimatedRequiredHours.toFixed(1)}h /{' '}
                {beAnalysis.result.availableCapacityHours.toFixed(1)}h
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">
                Ocupação necessária:{' '}
                {formatBasisPointsPercent(beAnalysis.result.requiredOccupancyBp)}
              </div>
            </div>
          </div>

          {/* Mix Breakdown */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-[#142D40]">
                Composição do mix de receitas e volume estimado para equilíbrio
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">{beAnalysis.result.methodologyNote}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                    <th className="px-4 py-2.5">Procedimento no mix</th>
                    <th className="px-4 py-2.5 text-right">Peso relativo (opcional)</th>
                    <th className="px-4 py-2.5 text-right">Participação mix</th>
                    <th className="px-4 py-2.5 text-right">Receita no equilíbrio</th>
                    <th className="px-4 py-2.5 text-right">Qtd. estimada</th>
                    <th className="px-4 py-2.5 text-right">Horas necessárias</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs text-[#172B3A]">
                  {beAnalysis.result.estimatedProcedureMixBreakdown.map((item) => (
                    <tr key={item.procedureId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-semibold text-[#142D40]">
                        {item.procedureName}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <input
                          type="number"
                          min={0}
                          step={5}
                          placeholder="Auto"
                          value={mixWeightsPct[item.procedureId] ?? ''}
                          onChange={(e) =>
                            setMixWeightsPct((prev) => ({
                              ...prev,
                              [item.procedureId]: e.target.value,
                            }))
                          }
                          className="w-20 h-7 rounded border border-slate-300 px-2 text-right text-xs"
                        />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatBasisPointsPercent(item.mixShareBp)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-medium">
                        {formatCentsBRL(item.breakEvenRevenueShareCents)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        ~{item.estimatedUnitsNeeded} atend.
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {item.estimatedHoursNeeded.toFixed(1)}h
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-start gap-2 text-xs text-[#64748B]">
            <Info className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
            <span>
              As quantidades estimadas dependem estritamente da manutenção do mix de receitas e dos
              preços unitários configurados. Alterações no mix modificam a margem de contribuição
              ponderada e o volume necessário.
            </span>
          </div>
        </>
      )}
    </div>
  );
}
