import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  Info,
  Scale,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { formatBasisPointsPercent, formatCentsBRL } from '@/src/domain/financialMath';
import { CARE_STRUCTURE_MODEL_LABELS } from '@/src/domain/pricing/careStructureRules';
import { detectGlobalCostAlerts } from '@/src/domain/pricing/costManagementRules';
import { computePricingProfitabilityOverview } from '@/src/domain/pricing/profitabilityRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addDaysToIsoDate, getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';

export function PricingOverviewTab() {
  const { snapshot } = useClinicData();
  const navigate = useNavigate();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);
  const [periodStart, setPeriodStart] = useState(addDaysToIsoDate(todayIso, -30));
  const [periodEnd, setPeriodEnd] = useState(todayIso);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('all');

  const profiles = snapshot?.careStructureProfiles ?? [];
  const costItems = snapshot?.pricingCostItems ?? [];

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
      settings: snapshot.pricingSettings,
      periodStart,
      periodEnd,
      profileFilterId: selectedProfileId,
    });
  }, [snapshot, periodStart, periodEnd, selectedProfileId, dateRangeValid]);

  const costAlerts = useMemo(
    () => detectGlobalCostAlerts(costItems, profiles),
    [costItems, profiles]
  );

  if (!snapshot) return null;

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
          <div className="flex flex-col gap-1">
            <label htmlFor="pricing-ov-profile" className="text-xs font-semibold text-[#172B3A]">
              Estrutura de atendimento
            </label>
            <select
              id="pricing-ov-profile"
              value={selectedProfileId}
              onChange={(e) => setSelectedProfileId(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
            >
              <option value="all">Todas as estruturas ativas</option>
              {profiles.filter((p) => p.active).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="pricing-ov-start" className="text-xs font-semibold text-[#172B3A]">
              Início do período (financeiro)
            </label>
            <input
              id="pricing-ov-start"
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="pricing-ov-end" className="text-xs font-semibold text-[#172B3A]">
              Fim do período (financeiro)
            </label>
            <input
              id="pricing-ov-end"
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate('/precificacao/precificacao')}
          >
            <Calculator className="w-3.5 h-3.5" />
            Precificar procedimento
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate('/precificacao/simulador')}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Simular negociação
          </Button>
          <Button
            size="sm"
            onClick={() => navigate('/precificacao/ponto-equilibrio')}
          >
            <Scale className="w-3.5 h-3.5" />
            Ponto de equilíbrio
          </Button>
        </div>
      </div>

      {!dateRangeValid && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-800">
          Período inválido: informe datas civis válidas com data inicial anterior ou igual à final.
        </div>
      )}

      {costAlerts.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Alertas de governança de custos ({costAlerts.length})</span>
          </div>
          <ul className="list-disc list-inside text-xs text-amber-800 space-y-0.5">
            {costAlerts.map((msg, idx) => (
              <li key={idx}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      {overview && (
        <>
          {/* KPIs Grid — explicitly separating Estimated vs Actual */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                <span>Custos fixos mensais alocados</span>
                <span className="font-mono text-[#24677D]">Estimado</span>
              </div>
              <div className="text-xl font-semibold text-[#142D40] mt-1 tabular-nums">
                {formatCentsBRL(overview.monthlyFixedCostCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                {overview.estimatedProductiveHours.toFixed(1)}h produtivas estimadas/mês
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                <span>Custo da hora clínica</span>
                <span className="font-mono text-[#24677D]">Estimado</span>
              </div>
              <div className="text-xl font-semibold text-[#142D40] mt-1 tabular-nums">
                {overview.estimatedProductiveHours > 0
                  ? formatCentsBRL(overview.clinicalHourCostCents)
                  : 'Incompleto'}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                Margem de contribuição média: {formatBasisPointsPercent(overview.averageContributionMarginBp)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                <span>Ponto de equilíbrio mensal</span>
                <span className="font-mono text-[#24677D]">Estimado</span>
              </div>
              <div className="text-xl font-semibold text-[#142D40] mt-1 tabular-nums">
                {overview.breakEvenReachable
                  ? formatCentsBRL(overview.breakEvenRevenueCents)
                  : 'Não alcançável'}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                {overview.lowMarginProceduresCount > 0
                  ? `${overview.lowMarginProceduresCount} procedimento(s) abaixo do limiar de margem`
                  : 'Nenhum procedimento abaixo do limiar configurado'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                <span>Receita reconhecida (Financeiro)</span>
                <span className="font-mono text-emerald-700">Apurado</span>
              </div>
              <div className="text-xl font-semibold text-[#142D40] mt-1 tabular-nums">
                {formatCentsBRL(overview.recognizedRevenueInPeriodCents)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-1">
                Resultado estimado no período:{' '}
                <strong
                  className={
                    overview.estimatedOperatingResultCents >= 0
                      ? 'text-emerald-700'
                      : 'text-red-700'
                  }
                >
                  {formatCentsBRL(overview.estimatedOperatingResultCents)}
                </strong>
              </div>
            </div>
          </div>

          {/* Comparison between Care Structures */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#142D40]">
                  Comparação entre estruturas de atendimento
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Diferencia faturamento da organização da receita própria do profissional em
                  modelos de honorário.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/precificacao/estruturas')}
                className="text-xs font-medium text-[#24677D] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Gerenciar estruturas <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                    <th className="px-4 py-2.5">Estrutura / Local físico</th>
                    <th className="px-4 py-2.5">Modelo</th>
                    <th className="px-4 py-2.5 text-right">Custo fixo/mês</th>
                    <th className="px-4 py-2.5 text-right">Horas prod.</th>
                    <th className="px-4 py-2.5 text-right">Hora clínica</th>
                    <th className="px-4 py-2.5 text-right">MC ponderada</th>
                    <th className="px-4 py-2.5 text-right">Ponto de equilíbrio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs text-[#172B3A]">
                  {overview.profileComparisons.map((row) => (
                    <tr key={row.profileId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#142D40]">{row.profileName}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {row.locationName}
                          {!row.isOwnRevenueModel && ' · Receita por honorário (não fatura bruto)'}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {CARE_STRUCTURE_MODEL_LABELS[row.modelType]}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCentsBRL(row.monthlyFixedCostCents)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {row.capacityValid ? `${row.productiveHours.toFixed(1)}h` : 'Incompleto'}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {row.capacityValid ? formatCentsBRL(row.hourlyFixedCostCents) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {row.estimatedContributionMarginBp > 0
                          ? formatBasisPointsPercent(row.estimatedContributionMarginBp)
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {row.breakEvenReachable
                          ? formatCentsBRL(row.breakEvenRevenueCents)
                          : 'Não alcançável'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Procedures with Low Margin or Overview */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#142D40]">
                  Procedimentos analisados e alertas de margem
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Limiar de atenção configurado:{' '}
                  {formatBasisPointsPercent(
                    snapshot.pricingSettings?.lowMarginAlertThresholdBp ?? 1000
                  )}{' '}
                  de margem de resultado estimada.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/precificacao/rentabilidade')}
                className="text-xs font-medium text-[#24677D] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Ver rentabilidade completa <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B]">
                    <th className="px-4 py-2.5">Procedimento</th>
                    <th className="px-4 py-2.5">Base de dados</th>
                    <th className="px-4 py-2.5 text-right">Receita reconhecida</th>
                    <th className="px-4 py-2.5 text-right">Custo unit. estimado</th>
                    <th className="px-4 py-2.5 text-right">MC estimada (%)</th>
                    <th className="px-4 py-2.5 text-right">Margem resultado (%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs text-[#172B3A]">
                  {overview.procedureRows.map((row) => (
                    <tr key={row.procedureId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#142D40]">
                          {row.procedureCode} · {row.procedureName}
                        </div>
                        <div className="text-[11px] text-[#64748B]">{row.profileName}</div>
                      </td>
                      <td className="px-4 py-3 text-[11px] text-[#64748B]">
                        {row.dataBasisLabel}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCentsBRL(row.recognizedRevenueCents)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCentsBRL(row.estimatedUnitCostCents)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatBasisPointsPercent(row.estimatedContributionMarginBp)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <span
                          className={
                            row.lowMarginAlert
                              ? 'text-red-700 font-semibold'
                              : 'text-emerald-700 font-medium'
                          }
                        >
                          {formatBasisPointsPercent(row.estimatedOperatingMarginBp)}
                        </span>
                        {row.lowMarginAlert && (
                          <span className="block text-[10px] text-red-600">Margem insuficiente</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {overview.procedureRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-xs text-[#64748B]">
                        Nenhum procedimento com ficha técnica ou movimentação no período selecionado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Methodological Disclaimers */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#142D40]">
              <Info className="w-4 h-4 text-[#24677D] shrink-0" />
              <span>Notas metodológicas e limitações</span>
            </div>
            <ul className="list-disc list-inside text-xs text-[#64748B] space-y-1">
              {overview.methodologyDisclaimers.map((d, idx) => (
                <li key={idx}>{d}</li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
