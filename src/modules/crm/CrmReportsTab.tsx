import React, { useMemo, useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import { buildBrandExportFilename } from '@/shared/brand';
import { Button } from '@/src/components/ui/Button';
import {
  buildCrmReportTable,
  type CrmAnalyticsFilters,
  type CrmReportKey,
} from '@/src/domain/crm/crmAnalyticsAndAttributionRules';
import { downloadCsvFile } from '@/src/lib/csvExport';
import { getTodayIsoDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import type { CrmAttributionModel } from '@/src/types/crm';

interface CrmReportsTabProps {
  snapshot: ClinicDataSnapshot;
  onFeedback: (fb: { type: 'success' | 'error'; text: string }) => void;
}

const REPORT_OPTIONS: Array<{ key: CrmReportKey; label: string }> = [
  { key: 'leads_por_origem', label: '1. Leads por origem' },
  { key: 'leads_por_campanha', label: '2. Leads por campanha' },
  { key: 'conversao_por_canal', label: '3. Conversão por canal' },
  { key: 'conversao_por_profissional', label: '4. Conversão por profissional' },
  { key: 'oportunidades_por_etapa', label: '5. Oportunidades por etapa' },
  { key: 'motivos_nao_conversao', label: '6. Motivos de não conversão' },
  { key: 'orcamentos_pendentes', label: '7. Orçamentos pendentes' },
  { key: 'investimento_por_campanha', label: '8. Investimento por campanha' },
  { key: 'cpl', label: '9. CPL (Custo por Lead)' },
  { key: 'cac', label: '10. CAC (Custo de Aquisição)' },
  { key: 'roas', label: '11. ROAS' },
  { key: 'roi_gerencial', label: '12. ROI gerencial' },
  { key: 'tempo_conversao', label: '13. Tempo de conversão' },
  { key: 'tarefas_comerciais', label: '14. Tarefas comerciais' },
];

export function CrmReportsTab({ snapshot, onFeedback }: CrmReportsTabProps) {
  const todayIso = getTodayIsoDate(snapshot.clinic.timezone);
  const [selectedReport, setSelectedReport] = useState<CrmReportKey>('leads_por_origem');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [professionalId, setProfessionalId] = useState('');
  const [channelId, setChannelId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [attributionModel, setAttributionModel] = useState<CrmAttributionModel>(
    snapshot.crmSettings?.defaultAttributionModel ?? 'primeira_origem'
  );

  const specialties = useMemo(
    () =>
      Array.from(
        new Set(snapshot.professionals.map((p) => p.specialty).filter(Boolean))
      ),
    [snapshot.professionals]
  );

  const report = useMemo(() => {
    const filters: CrmAnalyticsFilters = {
      periodStart: periodStart || undefined,
      periodEnd: periodEnd || undefined,
      professionalId: professionalId || undefined,
      channelId: channelId || undefined,
      campaignId: campaignId || undefined,
      specialty: specialty || undefined,
      attributionModel,
    };
    return buildCrmReportTable(selectedReport, {
      leads: snapshot.crmLeads ?? [],
      opportunities: snapshot.crmOpportunities ?? [],
      stages: snapshot.crmPipelineStages ?? [],
      channels: snapshot.crmAcquisitionChannels ?? [],
      contactLogs: snapshot.crmContactLogs ?? [],
      tasks: snapshot.crmTasks ?? [],
      campaigns: snapshot.crmCampaigns ?? [],
      campaignInvestments: snapshot.crmCampaignInvestments ?? [],
      patients: snapshot.patients,
      professionals: snapshot.professionals,
      appointments: snapshot.appointments,
      budgets: snapshot.budgets,
      receivableTitles: snapshot.receivableTitles,
      receiptRecords: snapshot.receiptRecords,
      technicalSheets: snapshot.procedureTechnicalSheets ?? [],
      settings: snapshot.crmSettings,
      todayIso,
      filters,
    });
  }, [
    selectedReport,
    snapshot,
    todayIso,
    periodStart,
    periodEnd,
    professionalId,
    channelId,
    campaignId,
    specialty,
    attributionModel,
  ]);

  function handleExportCsv() {
    downloadCsvFile(
      buildBrandExportFilename(`crm-${report.key}-${todayIso}`, 'csv'),
      report.headers,
      report.rows
    );
    onFeedback({
      type: 'success',
      text: `Relatório "${report.title}" exportado em CSV com proteção contra injeção de fórmulas.`,
    });
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#24677D]" />
            <select
              value={selectedReport}
              onChange={(e) => setSelectedReport(e.target.value as CrmReportKey)}
              className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-[#142D40]"
            >
              {REPORT_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <Button
            size="sm"
            variant="secondary"
            icon={<Download className="w-3.5 h-3.5" />}
            onClick={handleExportCsv}
          >
            Exportar CSV seguro
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          <input
            type="date"
            value={periodStart}
            onChange={(e) => setPeriodStart(e.target.value)}
            title="Início"
            className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="date"
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
            title="Fim"
            className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
          />
          <select
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
            className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Profissional</option>
            {snapshot.professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
            className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Canal origem</option>
            {(snapshot.crmAcquisitionChannels ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="__unattributed__">Não atribuída</option>
          </select>
          <select
            value={campaignId}
            onChange={(e) => setCampaignId(e.target.value)}
            className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Campanha</option>
            {(snapshot.crmCampaigns ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.name}
              </option>
            ))}
          </select>
          <select
            value={specialty}
            onChange={(e) => setSpecialty(e.target.value)}
            className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Especialidade</option>
            {specialties.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={attributionModel}
            onChange={(e) => setAttributionModel(e.target.value as CrmAttributionModel)}
            aria-label="Modelo de atribuição"
            className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="primeira_origem">Atribuição: Primeira origem</option>
            <option value="origem_recente">Atribuição: Origem recente</option>
          </select>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-[#142D40]">{report.title}</h3>
          <p className="text-xs text-[#64748B] mt-0.5">{report.subtitle}</p>
        </div>

        <div className="overflow-x-auto">
          {report.rows.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B]">
              Nenhum registro compatível com os filtros selecionados.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
                  {report.headers.map((h) => (
                    <th key={h} className="py-2.5 px-3">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {report.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {row.map((cell, ci) => (
                      <td key={ci} className="py-2.5 px-3 text-[#172B3A]">
                        {String(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
