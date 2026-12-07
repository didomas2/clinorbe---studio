import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Info,
  ShieldCheck,
} from 'lucide-react';
import type { ManagerialDiagnosticsReport } from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';

interface Props {
  diagnostics: ManagerialDiagnosticsReport;
}

export function AnalyticsDiagnosticsTab({ diagnostics }: Props) {
  return (
    <div className="space-y-5">
      {/* Top Health Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Completude geral dos cadastros</div>
          <div className="text-2xl font-semibold font-mono text-[#142D40] mt-1">
            {diagnostics.overallCompletenessPercent}%
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mt-2">
            <div
              className="h-full bg-[#24677D]"
              style={{ width: `${diagnostics.overallCompletenessPercent}%` }}
            />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Consistência entre módulos</div>
          <div
            className={`text-lg font-semibold mt-1.5 flex items-center gap-1.5 ${
              diagnostics.allChecksConsistent ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {diagnostics.allChecksConsistent ? (
              <>
                <ShieldCheck className="w-5 h-5" />
                100% Consistente
              </>
            ) : (
              <>
                <AlertCircle className="w-5 h-5" />
                Divergência detectada
              </>
            )}
          </div>
          <p className="text-[11px] text-[#64748B] mt-1">
            {diagnostics.consistencyChecks.filter((c) => c.consistent).length} de{' '}
            {diagnostics.consistencyChecks.length} auditoria(s) cross-module aprovada(s)
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-[#64748B]">Achados determinísticos ativos</div>
          <div className="text-2xl font-semibold font-mono text-[#142D40] mt-1">
            {diagnostics.deterministicInsights.length}
          </div>
          <p className="text-[11px] text-[#64748B] mt-1">
            Regras puras sobre dados locais (sem IA generativa)
          </p>
        </div>
      </div>

      {/* Cross-Module Consistency Audit Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-[#24677D]" />
          <div>
            <h2 className="text-sm font-semibold text-[#172B3A]">
              Auditoria de Consistência Cross-Module (Central vs Módulos de Origem)
            </h2>
            <p className="text-xs text-[#64748B]">
              Verifica em tempo real que os indicadores consolidados coincidem exatamente com os
              cálculos dos módulos individuais.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
                <th className="py-3 px-4">Verificação</th>
                <th className="py-3 px-4 text-right">Valor na Central</th>
                <th className="py-3 px-4 text-right">Valor no Módulo de Origem</th>
                <th className="py-3 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {diagnostics.consistencyChecks.map((chk) => (
                <tr key={chk.checkId}>
                  <td className="py-3 px-4 font-medium text-[#172B3A]">{chk.label}</td>
                  <td className="py-3 px-4 text-right font-mono">{chk.consolidatedValue}</td>
                  <td className="py-3 px-4 text-right font-mono">{chk.sourceModuleValue}</td>
                  <td className="py-3 px-4 text-right">
                    {chk.consistent ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Consistente
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                        <AlertCircle className="w-3.5 h-3.5" />
                        Divergente
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Completeness by Module */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[#172B3A]">
          Avaliação de Completude de Dados por Módulo
        </h2>
        <div className="space-y-3">
          {diagnostics.moduleCompleteness.map((mod) => (
            <div
              key={mod.moduleName}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 last:border-b-0 last:pb-0"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#172B3A]">{mod.moduleName}</span>
                  <span className="font-mono font-semibold text-[#142D40]">
                    {mod.completenessPercent}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden my-1.5">
                  <div
                    className={`h-full ${
                      mod.completenessPercent >= 80
                        ? 'bg-emerald-600'
                        : mod.completenessPercent >= 50
                          ? 'bg-[#24677D]'
                          : 'bg-amber-500'
                    }`}
                    style={{ width: `${mod.completenessPercent}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#64748B]">{mod.details}</p>
              </div>
              <Link
                to={mod.route}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#24677D] hover:underline shrink-0"
              >
                Abrir módulo
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </div>

      {/* Deterministic Managerial Insights */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-[#172B3A]">
            Insights Gerenciais Determinísticos
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">{diagnostics.disclaimer}</p>
        </div>

        {diagnostics.deterministicInsights.length === 0 ? (
          <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
            Nenhum desvio operacional ou financeiro relevante identificado pelas regras
            determinísticas no período selecionado.
          </div>
        ) : (
          <div className="space-y-3">
            {diagnostics.deterministicInsights.map((ins) => (
              <div
                key={ins.id}
                className="border border-slate-200 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {ins.severity === 'critico' ? (
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    ) : ins.severity === 'atencao' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : (
                      <Info className="w-4 h-4 text-[#24677D] shrink-0" />
                    )}
                    <span className="text-[11px] font-semibold uppercase text-[#24677D]">
                      {ins.domain}
                    </span>
                    <span className="text-xs font-semibold text-[#172B3A]">{ins.title}</span>
                  </div>
                  <p className="text-xs text-[#172B3A]">{ins.evidence}</p>
                  <p className="text-[11px] text-[#64748B]">Ação sugerida: {ins.suggestedAction}</p>
                </div>

                <Link
                  to={ins.route}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#24677D] hover:underline shrink-0"
                >
                  Investigar
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
