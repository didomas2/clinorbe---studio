import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, ShieldCheck } from 'lucide-react';
import { buildBrandExportFilename } from '@/shared/brand';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField } from '@/src/components/ui/FormFields';
import {
  buildFinancialReport,
  FINANCIAL_REPORT_DEFINITIONS,
  FinancialReportId,
} from '@/src/domain/financialReportingRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { downloadCsvFile } from '@/src/lib/csvExport';
import { addDaysToIsoDate, getTodayIsoDate, isValidCivilDate } from '@/src/lib/date';

export function FinanceReportsTab() {
  const { snapshot } = useClinicData();
  const { showToast } = useToast();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const [reportId, setReportId] = useState<FinancialReportId>('receivables');
  const [startDate, setStartDate] = useState<string>(() => addDaysToIsoDate(todayIso, -29));
  const [endDate, setEndDate] = useState<string>(todayIso);
  const [accountId, setAccountId] = useState<string>('all');

  const validRange =
    isValidCivilDate(startDate) && isValidCivilDate(endDate) && startDate <= endDate;

  const activeDef =
    FINANCIAL_REPORT_DEFINITIONS.find((d) => d.id === reportId) ?? FINANCIAL_REPORT_DEFINITIONS[0];

  const report = useMemo(() => {
    if (!snapshot || !validRange) return null;
    return buildFinancialReport(reportId, snapshot, {
      startDate,
      endDate,
      accountId,
      todayIso,
    });
  }, [snapshot, reportId, startDate, endDate, accountId, todayIso, validRange]);

  if (!snapshot) return null;

  const accounts = snapshot.financialAccounts ?? [];
  const showAccountFilter = reportId === 'account_statement' || reportId === 'cash_flow';

  const handleExportCsv = () => {
    if (!report) return;
    const filename = buildBrandExportFilename(`${report.id}-${startDate}-a-${endDate}`, 'csv');
    downloadCsvFile(filename, report.columns, report.rows);
    showToast({
      variant: 'success',
      title: 'CSV gerado com proteção de fórmulas',
      description: `${report.rows.length} linha(s) exportada(s) em ${filename}.`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Controls & Report Selector */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
            <SelectField
              id="report-selector"
              label="Relatório financeiro"
              value={reportId}
              onChange={(e) => setReportId(e.target.value as FinancialReportId)}
            >
              {FINANCIAL_REPORT_DEFINITIONS.map((def) => (
                <option key={def.id} value={def.id}>
                  {def.label}
                </option>
              ))}
            </SelectField>

            <InputField
              id="report-start-date"
              label="Data inicial"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />

            <InputField
              id="report-end-date"
              label="Data final"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              error={
                !validRange
                  ? 'Informe datas civis válidas com data final igual ou posterior à inicial.'
                  : undefined
              }
            />

            {showAccountFilter && (
              <SelectField
                id="report-account-filter"
                label="Conta financeira"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="all">Todas as contas</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </SelectField>
            )}
          </div>

          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!report || !validRange}
            onClick={handleExportCsv}
            icon={<Download className="w-4 h-4" />}
          >
            Exportar CSV seguro
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs text-[#64748B]">
          <span>{activeDef.description}</span>
          <span className="inline-flex items-center gap-1.5 text-[#24677D] shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>UTF-8 BOM · separador &quot;;&quot; · neutralização contra injeção de fórmulas</span>
          </span>
        </div>
      </section>

      {/* Report Table Preview */}
      {report && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#142D40]">{report.title}</h2>
              <p className="text-xs text-[#64748B] mt-0.5">{report.subtitle}</p>
            </div>
            <p className="text-xs font-medium text-[#172B3A] font-mono tabular-nums">
              {report.summaryNote}
            </p>
          </div>

          {report.rows.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<FileSpreadsheet className="w-5 h-5" />}
                title="Sem registros para os filtros selecionados"
                description="Ajuste o intervalo de datas ou a conta financeira para visualizar dados neste relatório."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F4F7FA]">
                    {report.columns.map((col) => (
                      <th
                        key={col}
                        className="px-4 py-2.5 text-[11px] font-semibold text-[#64748B] uppercase tracking-wide whitespace-nowrap"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {report.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/70 transition-colors">
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={`px-4 py-2.5 text-[#172B3A] whitespace-nowrap ${
                            cell.includes('R$') ? 'font-mono tabular-nums font-medium' : ''
                          }`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
