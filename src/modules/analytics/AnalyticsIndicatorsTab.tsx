import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Filter, Info, TrendingDown, TrendingUp } from 'lucide-react';
import { formatKpiValue } from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import type { ExecutiveKpiSnapshot } from '@/src/domain/analytics/kpiCatalogAndComparisonRules';
import { formatIsoDatePtBr } from '@/src/lib/date';
import type { KpiDataBasis, KpiDomainCategory } from '@/src/types/analytics';

const DOMAIN_LABELS: Record<KpiDomainCategory | 'all', string> = {
  all: 'Todos os domínios',
  financeiro: 'Financeiro',
  operacional: 'Operacional / Agenda',
  economico: 'Econômico / Precificação',
  comercial: 'Comercial / CRM',
  cirurgico: 'Cirúrgico',
  estoque: 'Estoque',
  convenios: 'Convênios / Faturamento',
};

const DATA_BASIS_STYLES: Record<KpiDataBasis, { label: string; className: string }> = {
  apurado: {
    label: 'Apurado',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  estimado: {
    label: 'Estimado',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  previsto: {
    label: 'Previsto',
    className: 'bg-sky-50 text-[#142D40] border-sky-200',
  },
  indisponivel: {
    label: 'Indisponível',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

interface Props {
  exec: ExecutiveKpiSnapshot;
}

export function AnalyticsIndicatorsTab({ exec }: Props) {
  const [domainFilter, setDomainFilter] = useState<KpiDomainCategory | 'all'>('all');
  const [basisFilter, setBasisFilter] = useState<KpiDataBasis | 'all'>('all');

  const visibleKpis = exec.kpis.filter((item) => {
    if (domainFilter !== 'all' && item.definition.domain !== domainFilter) return false;
    if (basisFilter !== 'all' && item.dataBasis !== basisFilter) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Period Comparison Context & Domain Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-[#64748B]">
          <Info className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
          <div>
            <p className="text-[#172B3A] font-medium">
              Comparação temporal automática:{' '}
              <span className="font-mono">
                {formatIsoDatePtBr(exec.periodStart)} – {formatIsoDatePtBr(exec.periodEnd)}
              </span>{' '}
              vs período anterior{' '}
              <span className="font-mono">
                {formatIsoDatePtBr(exec.previousPeriodStart)} –{' '}
                {formatIsoDatePtBr(exec.previousPeriodEnd)}
              </span>
            </p>
            <p className="mt-0.5">
              Todas as fórmulas reutilizam diretamente os motores de domínio de origem. Ausência de
              dados ou denominador zero resulta em <strong>Indisponível</strong> (nunca 0 artificial).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
            <Filter className="w-3.5 h-3.5" />
            <select
              aria-label="Filtrar indicadores por domínio"
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value as KpiDomainCategory | 'all')}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#172B3A]"
            >
              {Object.entries(DOMAIN_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <select
            aria-label="Filtrar indicadores por natureza dos dados"
            value={basisFilter}
            onChange={(e) => setBasisFilter(e.target.value as KpiDataBasis | 'all')}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-[#172B3A]"
          >
            <option value="all">Todas as bases</option>
            <option value="apurado">Apenas Apurados</option>
            <option value="estimado">Apenas Estimados</option>
            <option value="indisponivel">Apenas Indisponíveis</option>
          </select>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {visibleKpis.map((item) => {
          const basis = DATA_BASIS_STYLES[item.dataBasis];
          const pct = item.variation.percentChange;
          const isPositiveDelta = pct !== null && pct > 0;
          const isNegativeDelta = pct !== null && pct < 0;

          let deltaColor = 'text-[#64748B]';
          if (pct !== null && item.definition.higherIsBetter !== null) {
            const good = item.definition.higherIsBetter ? pct > 0 : pct < 0;
            const bad = item.definition.higherIsBetter ? pct < 0 : pct > 0;
            if (good) deltaColor = 'text-emerald-700';
            else if (bad) deltaColor = 'text-rose-700';
          }

          return (
            <div
              key={item.definition.id}
              className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-[#24677D]">
                    {item.definition.sourceModuleLabel}
                  </span>
                  <span
                    className={`text-[10px] font-medium px-2 py-0.5 rounded border ${basis.className}`}
                  >
                    {basis.label}
                  </span>
                </div>

                <h3 className="text-sm font-semibold text-[#172B3A] mt-1.5">
                  {item.definition.title}
                </h3>

                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span
                    className={`text-xl font-semibold font-mono tabular-nums ${
                      item.value === null ? 'text-slate-400 text-base' : 'text-[#142D40]'
                    }`}
                  >
                    {formatKpiValue(item.value, item.definition.format)}
                  </span>

                  {pct !== null ? (
                    <span className={`inline-flex items-center gap-0.5 text-xs font-mono font-medium ${deltaColor}`}>
                      {isPositiveDelta && <TrendingUp className="w-3.5 h-3.5" />}
                      {isNegativeDelta && <TrendingDown className="w-3.5 h-3.5" />}
                      {pct >= 0 ? '+' : ''}
                      {pct.toFixed(1).replace('.', ',')}%
                    </span>
                  ) : (
                    <span className="text-[11px] text-[#64748B]" title={item.variation.reason}>
                      s/ var. %
                    </span>
                  )}
                </div>

                <p className="text-[11px] text-[#64748B] mt-2 leading-relaxed">
                  {item.definition.formulaSummary}
                </p>

                {item.availabilityNote && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-2">
                    {item.availabilityNote}
                  </p>
                )}
              </div>

              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
                <span className="text-[#64748B]">
                  Anterior:{' '}
                  <span className="font-mono text-[#172B3A]">
                    {formatKpiValue(item.previousValue, item.definition.format)}
                  </span>
                </span>
                <Link
                  to={item.definition.sourceRoute}
                  className="inline-flex items-center gap-1 text-[#24677D] font-medium hover:underline"
                >
                  Origem
                  <ArrowUpRight className="w-3 h-3" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
