import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Building2, Scale, Wallet } from 'lucide-react';
import type { FinancialIntelligenceSummary } from '@/src/domain/analytics/financialIntelligenceRules';
import { formatKpiValue } from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import { formatCentsBRL } from '@/src/domain/financialMath';

interface Props {
  fin: FinancialIntelligenceSummary;
}

export function AnalyticsFinancialTab({ fin }: Props) {
  const { cashVsAccrual, breakEven, ownVsThirdParty } = fin;

  return (
    <div className="space-y-5">
      {/* Regime Comparison: Cash vs Accrual (Apurado) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#24677D]" />
              <h2 className="text-sm font-semibold text-[#172B3A]">
                Regime de Caixa (Entradas e Saídas Efetivas)
              </h2>
            </div>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded border bg-emerald-50 text-emerald-800 border-emerald-200">
              Apurado
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-[#F4F7FA] rounded-lg p-3">
              <div className="text-[#64748B]">Recebimentos efetivos</div>
              <div className="text-base font-semibold font-mono text-emerald-700 mt-1">
                {formatCentsBRL(cashVsAccrual.effectiveReceiptsCents)}
              </div>
            </div>
            <div className="bg-[#F4F7FA] rounded-lg p-3">
              <div className="text-[#64748B]">Pagamentos efetivos</div>
              <div className="text-base font-semibold font-mono text-rose-700 mt-1">
                {formatCentsBRL(cashVsAccrual.effectivePaymentsCents)}
              </div>
            </div>
            <div className="bg-[#F4F7FA] rounded-lg p-3">
              <div className="text-[#64748B]">Resultado de caixa operacional</div>
              <div
                className={`text-base font-semibold font-mono mt-1 ${
                  cashVsAccrual.cashResultCents >= 0 ? 'text-[#142D40]' : 'text-rose-700'
                }`}
              >
                {formatCentsBRL(cashVsAccrual.cashResultCents)}
              </div>
              <div className="text-[10px] text-[#64748B] mt-0.5">≠ Lucro líquido contábil</div>
            </div>
            <div className="bg-[#F4F7FA] rounded-lg p-3">
              <div className="text-[#64748B]">Transferências internas (neutras)</div>
              <div className="text-sm font-semibold font-mono text-[#64748B] mt-1">
                {formatCentsBRL(cashVsAccrual.internalTransfersOutCents)}
              </div>
              <div className="text-[10px] text-[#64748B] mt-0.5">Excluídas do resultado</div>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-[#24677D]" />
              <h2 className="text-sm font-semibold text-[#172B3A]">
                Competência Gerencial & Ponto de Equilíbrio
              </h2>
            </div>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded border bg-amber-50 text-amber-800 border-amber-200">
              Competência + Estimado
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-[#F4F7FA] rounded-lg p-3">
              <div className="text-[#64748B]">Faturamento reconhecido (apurado)</div>
              <div className="text-base font-semibold font-mono text-[#142D40] mt-1">
                {formatCentsBRL(cashVsAccrual.recognizedBillingCents)}
              </div>
              <div className="text-[10px] text-[#64748B] mt-0.5">
                {cashVsAccrual.billedTitlesCount} título(s) no período
              </div>
            </div>
            <div className="bg-[#F4F7FA] rounded-lg p-3">
              <div className="text-[#64748B]">Resultado gerencial (competência)</div>
              <div className="text-base font-semibold font-mono text-[#142D40] mt-1">
                {formatCentsBRL(cashVsAccrual.managerialAccrualResultCents)}
              </div>
              <div className="text-[10px] text-[#64748B] mt-0.5">Não substitui DRE oficial</div>
            </div>
            <div className="bg-amber-50/70 border border-amber-200/70 rounded-lg p-3">
              <div className="text-amber-900 font-medium">Ponto de equilíbrio (estimado)</div>
              <div className="text-base font-semibold font-mono text-[#142D40] mt-1">
                {formatKpiValue(breakEven.breakEvenRevenueCents, 'currency_cents')}
              </div>
              <div className="text-[10px] text-amber-800 mt-0.5">
                Custos fixos: {formatCentsBRL(breakEven.monthlyFixedCostCents)} · MC:{' '}
                {formatKpiValue(breakEven.weightedContributionMarginPercent, 'percent')}
              </div>
            </div>
            <div className="bg-amber-50/70 border border-amber-200/70 rounded-lg p-3">
              <div className="text-amber-900 font-medium">Cobertura sobre PE (estimada)</div>
              <div className="text-base font-semibold font-mono text-[#142D40] mt-1">
                {formatKpiValue(breakEven.recognizedCoveragePercent, 'percent')}
              </div>
              <div className="text-[10px] text-amber-800 mt-0.5">
                Faturamento reconhecido ÷ PE mensal
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Own Revenue vs Third-Party Care Structure Profiles */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <Building2 className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-[#172B3A]">
                Comparativo por Local / Estrutura de Atendimento (Receita Própria vs Terceiros)
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">{ownVsThirdParty.methodologyNote}</p>
            </div>
          </div>
          <Link to="/precificacao" className="text-xs font-medium text-[#24677D] hover:underline shrink-0">
            Ajustar estruturas em Precificação
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
                <th className="py-3 px-4">Estrutura / Local</th>
                <th className="py-3 px-4">Modelo de Receita</th>
                <th className="py-3 px-4 text-right">Custo Fixo Mensal</th>
                <th className="py-3 px-4 text-right">Receita Bruta Ref.</th>
                <th className="py-3 px-4 text-right">Receita Própria (Perfil)</th>
                <th className="py-3 px-4 text-right">MC Estimada</th>
                <th className="py-3 px-4 text-right">PE Estimado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {fin.profileComparisons.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#64748B]">
                    Nenhuma estrutura de atendimento ativa para os filtros atuais.
                  </td>
                </tr>
              ) : (
                fin.profileComparisons.map((p) => (
                  <tr key={p.profileId} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#172B3A]">{p.profileName}</div>
                      <div className="text-[11px] text-[#64748B]">{p.locationName}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-block text-[10px] font-medium px-2 py-0.5 rounded border ${
                          p.isOwnRevenueModel
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-sky-50 text-[#142D40] border-sky-200'
                        }`}
                      >
                        {p.isOwnRevenueModel ? 'Receita Própria' : 'Repasse / Terceiros'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCentsBRL(p.monthlyFixedCostCents)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#64748B]">
                      {formatCentsBRL(p.organizationGrossRevenueCents)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#142D40]">
                      {formatCentsBRL(p.profileOwnRevenueCents)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {(p.estimatedContributionMarginBp / 100).toFixed(1).replace('.', ',')}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {p.breakEvenReachable ? formatCentsBRL(p.breakEvenRevenueCents) : 'Inalcançável'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Procedure Profitability Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#172B3A]">
              Rentabilidade por Procedimento (Receita Apurada + Custo Estimado)
            </h2>
            <p className="text-xs text-[#64748B]">
              Custos baseados nas fichas técnicas ativas de Precificação — nunca confundidos com
              contabilidade de custo efetivo integral.
            </p>
          </div>
          {fin.lowMarginProcedures.length > 0 && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              {fin.lowMarginProcedures.length} margem baixa
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
                <th className="py-3 px-4">Procedimento</th>
                <th className="py-3 px-4">Estrutura</th>
                <th className="py-3 px-4 text-right">Rec. Reconhecida</th>
                <th className="py-3 px-4 text-right">Custo Estimado</th>
                <th className="py-3 px-4 text-right">MC (%)</th>
                <th className="py-3 px-4 text-right">Res. Operac. Est.</th>
                <th className="py-3 px-4">Base dos Dados</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {fin.topProfitableProcedures.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#64748B]">
                    Sem procedimentos com receita ou ficha técnica para os filtros atuais.
                  </td>
                </tr>
              ) : (
                fin.topProfitableProcedures.map((row) => (
                  <tr key={row.procedureId} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#172B3A]">{row.procedureName}</div>
                      <div className="text-[11px] text-[#64748B]">{row.specialty}</div>
                    </td>
                    <td className="py-3 px-4 text-[#64748B]">{row.profileName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCentsBRL(row.recognizedRevenueCents)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#64748B]">
                      {formatCentsBRL(row.estimatedTotalCostCents)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                      {(row.estimatedContributionMarginBp / 100).toFixed(1).replace('.', ',')}%
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        row.estimatedOperatingResultCents >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatCentsBRL(row.estimatedOperatingResultCents)}
                    </td>
                    <td className="py-3 px-4 text-[11px] text-amber-800">{row.dataBasisLabel}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Disclaimers */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1.5 text-xs text-[#64748B]">
        <div className="font-semibold text-[#172B3A]">Notas Metodológicas Financeiras</div>
        <ul className="list-disc pl-4 space-y-1">
          {fin.methodologyDisclaimers.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
