import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer, Star } from 'lucide-react';
import { buildBrandExportFilename } from '@/shared/brand';
import { Button } from '@/src/components/ui/Button';
import {
  buildIntegratedReport,
  INTEGRATED_REPORT_CATALOG,
} from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import { downloadCsvFile } from '@/src/lib/csvExport';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { analyticsService } from '@/src/services/analyticsService';
import type { AnalyticsGlobalFilters, AnalyticsReportId } from '@/src/types/analytics';

interface Props {
  snapshot: ClinicDataSnapshot;
  filters: AnalyticsGlobalFilters;
  todayIso: string;
  onRefresh: () => Promise<void>;
}

export function AnalyticsReportsTab({ snapshot, filters, todayIso, onRefresh }: Props) {
  const [selectedReportId, setSelectedReportId] =
    useState<AnalyticsReportId>('executive_summary');
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  const favoriteIds = snapshot.favoriteReportIds ?? [];

  const visibleCatalog = useMemo(() => {
    if (!onlyFavorites) return INTEGRATED_REPORT_CATALOG;
    return INTEGRATED_REPORT_CATALOG.filter((r) => favoriteIds.includes(r.id));
  }, [onlyFavorites, favoriteIds]);

  const builtReport = useMemo(
    () => buildIntegratedReport(selectedReportId, snapshot, filters, todayIso),
    [selectedReportId, snapshot, filters, todayIso]
  );

  const handleToggleFavorite = async (reportId: AnalyticsReportId) => {
    await analyticsService.toggleFavoriteReport(reportId);
    await onRefresh();
  };

  const handleExportCsv = () => {
    const filename = buildBrandExportFilename(
      `${builtReport.definition.id}-${filters.periodStart}-a-${filters.periodEnd}`,
      'csv'
    );
    downloadCsvFile(filename, builtReport.headers, builtReport.rows);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Report Selector Sidebar */}
      <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden print:hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#172B3A]">Catálogo de Relatórios</h2>
          </div>
          <button
            type="button"
            onClick={() => setOnlyFavorites((v) => !v)}
            className={`text-[11px] font-medium px-2 py-1 rounded-md border cursor-pointer ${
              onlyFavorites
                ? 'bg-amber-50 border-amber-300 text-amber-800'
                : 'bg-slate-50 border-slate-200 text-[#64748B]'
            }`}
          >
            Favoritos ({favoriteIds.length})
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {visibleCatalog.map((rep) => {
            const isSelected = rep.id === selectedReportId;
            const isFav = favoriteIds.includes(rep.id);
            return (
              <div
                key={rep.id}
                className={`p-3.5 flex items-start justify-between gap-2 transition-colors ${
                  isSelected ? 'bg-[#F4F7FA] border-l-3 border-l-[#24677D]' : 'hover:bg-slate-50/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedReportId(rep.id)}
                  className="text-left flex-1 min-w-0 cursor-pointer"
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#24677D]">
                    {rep.category}
                  </div>
                  <div className="text-xs font-semibold text-[#172B3A] mt-0.5">{rep.title}</div>
                  <div className="text-[11px] text-[#64748B] mt-0.5 line-clamp-2">
                    {rep.description}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleFavorite(rep.id)}
                  title={isFav ? 'Remover dos favoritos' : 'Salvar como favorito'}
                  aria-label={isFav ? 'Remover dos favoritos' : 'Salvar como favorito'}
                  className="p-1 text-slate-400 hover:text-amber-500 cursor-pointer shrink-0"
                >
                  <Star
                    className={`w-4 h-4 ${isFav ? 'fill-amber-400 text-amber-500' : ''}`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Active Report Viewer */}
      <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-medium text-[#24677D]">
              {builtReport.definition.category} · {builtReport.definition.dataBasisSummary}
            </div>
            <h2 className="text-base font-semibold text-[#142D40] mt-0.5">
              {builtReport.definition.title}
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Período: <span className="font-mono">{builtReport.periodLabel}</span> · Clínica:{' '}
              {snapshot.clinic.tradeName || snapshot.clinic.name}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              variant="secondary"
              size="sm"
              icon={<Printer className="w-3.5 h-3.5" />}
              onClick={handlePrint}
            >
              Imprimir
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={handleExportCsv}
            >
              Exportar CSV seguro
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
                {builtReport.headers.map((h) => (
                  <th key={h} className="py-3 px-4 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {builtReport.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={builtReport.headers.length}
                    className="py-8 text-center text-[#64748B]"
                  >
                    Nenhum registro encontrado para este relatório no período selecionado.
                  </td>
                </tr>
              ) : (
                builtReport.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`py-2.5 px-4 ${
                          cIdx === 0 ? 'font-medium text-[#172B3A]' : 'text-[#172B3A]'
                        }`}
                      >
                        {String(cell)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 text-[11px] text-[#64748B] space-y-1">
          <div className="font-semibold text-[#172B3A]">
            Observações metodológicas e proteção CSV
          </div>
          {builtReport.notes.map((n) => (
            <p key={n}>• {n}</p>
          ))}
          <p>
            • Exportação CSV aplica sanitização contra injeção de fórmulas em planilhas (=, +, -, @)
            com codificação UTF-8 BOM.
          </p>
        </div>
      </section>
    </div>
  );
}
