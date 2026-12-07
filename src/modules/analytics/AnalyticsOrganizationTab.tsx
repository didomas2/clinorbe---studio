import React, { useMemo } from 'react';
import { Building2, Download, FileSpreadsheet, Stethoscope } from 'lucide-react';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { formatCentsBRL } from '@/src/domain/financialMath';
import {
  ORGANIZATIONAL_CSV_REPORTS,
  computeOrganizationDashboardMetrics,
  computeProfessionalProductivityRows,
  computeUnitPerformanceRows,
} from '@/src/domain/organization/remunerationAndTasksRules';
import { organizationService } from '@/src/services/organizationService';
import type { ClinicDataSnapshot } from '@/src/types/models';

interface Props {
  snapshot: ClinicDataSnapshot;
  todayIso: string;
}

export function AnalyticsOrganizationTab({ snapshot, todayIso }: Props) {
  const { showToast } = useToast();

  const metrics = useMemo(
    () => computeOrganizationDashboardMetrics(snapshot, todayIso),
    [snapshot, todayIso]
  );
  const profRows = useMemo(() => computeProfessionalProductivityRows(snapshot), [snapshot]);
  const unitRows = useMemo(() => computeUnitPerformanceRows(snapshot), [snapshot]);

  return (
    <div className="space-y-6">
      {/* KPIs Organizacionais Calculados */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] text-[#64748B] font-medium">Unidades e Locais Ativos</div>
          <div className="text-xl font-semibold text-[#142D40] mt-1 font-mono tabular-nums">
            {metrics.ownUnitsCount} próprias · {metrics.externalLocationsCount} externos
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">
            {metrics.activeRoomsCount} salas · {metrics.activeSharedResourcesCount} recursos
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] text-[#64748B] font-medium">Equipe Ativa</div>
          <div className="text-xl font-semibold text-[#142D40] mt-1 font-mono tabular-nums">
            {metrics.activeProfessionalsCount} prof. · {metrics.activeEmployeesCount} colab.
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">
            {metrics.employeesWithoutAppAccessCount} colaborador(es) sem acesso ao app ·{' '}
            {metrics.activeTeamsCount} equipe(s)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] text-[#64748B] font-medium">
            Honorários vs Bruto Org (Snapshots)
          </div>
          <div className="text-xl font-semibold text-[#142D40] mt-1 font-mono tabular-nums">
            {formatCentsBRL(metrics.totalCalculatedFeesCents)}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">
            Sobre bruto org: {formatCentsBRL(metrics.totalOrganizationGrossFromFeesCents)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] text-[#64748B] font-medium">Tarefas Internas & Avisos</div>
          <div className="text-xl font-semibold text-[#142D40] mt-1 font-mono tabular-nums">
            {metrics.openInternalTasksCount} abertas
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">
            {metrics.overdueInternalTasksCount} vencida(s) · {metrics.activeAnnouncementsCount}{' '}
            aviso(s) ativo(s)
          </div>
        </div>
      </div>

      {/* Produtividade Profissional */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Produtividade Profissional (Operacional e Honorários)
            </h2>
          </div>
          <span className="text-[11px] text-[#64748B]">
            Indicadores operacionais/financeiros não representam nem medem qualidade clínica.
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-3 font-medium">Profissional</th>
                <th className="py-2 pr-3 font-medium">Especialidade</th>
                <th className="py-2 pr-3 font-medium text-right">Agendados</th>
                <th className="py-2 pr-3 font-medium text-right">Concluídos</th>
                <th className="py-2 pr-3 font-medium text-right">Taxa conclusão</th>
                <th className="py-2 pr-3 font-medium text-right">Bruto org vinculado</th>
                <th className="py-2 text-right font-medium">Honorário devido</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {profRows.map((r) => (
                <tr key={r.professionalId}>
                  <td className="py-2.5 pr-3 font-medium text-[#172B3A]">{r.professionalName}</td>
                  <td className="py-2.5 pr-3 text-[#64748B]">{r.specialty}</td>
                  <td className="py-2.5 pr-3 text-right font-mono">{r.scheduledCount}</td>
                  <td className="py-2.5 pr-3 text-right font-mono">{r.completedCount}</td>
                  <td className="py-2.5 pr-3 text-right font-mono">{r.attendanceRatePct}%</td>
                  <td className="py-2.5 pr-3 text-right font-mono text-[#64748B]">
                    {formatCentsBRL(r.organizationGrossLinkedCents)}
                  </td>
                  <td className="py-2.5 text-right font-mono font-semibold text-[#142D40]">
                    {formatCentsBRL(r.calculatedFeesCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Desempenho por Unidade e Local Externo */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#24677D]" />
            <h2 className="text-sm font-semibold text-[#142D40]">
              Desempenho por Unidade Própria e Local Externo
            </h2>
          </div>
          <span className="text-[11px] text-[#64748B]">
            Locais externos excluem receitas de terceiros e exibem nota explícita de comparabilidade.
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B]">
                <th className="py-2 pr-3 font-medium">Local</th>
                <th className="py-2 pr-3 font-medium">Natureza</th>
                <th className="py-2 pr-3 font-medium text-right">Salas</th>
                <th className="py-2 pr-3 font-medium text-right">Reservas</th>
                <th className="py-2 pr-3 font-medium text-right">Atendimentos</th>
                <th className="py-2 pr-3 font-medium text-right">Bruto org</th>
                <th className="py-2 font-medium">Comparabilidade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {unitRows.map((u) => (
                <tr key={u.locationId}>
                  <td className="py-2.5 pr-3 font-medium text-[#172B3A]">{u.locationName}</td>
                  <td className="py-2.5 pr-3 text-[#64748B]">
                    {u.ownership === 'unidade_propria' ? 'Unidade própria' : 'Local externo'}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">{u.roomsCount}</td>
                  <td className="py-2.5 pr-3 text-right font-mono">{u.reservationsCount}</td>
                  <td className="py-2.5 pr-3 text-right font-mono">{u.appointmentsCount}</td>
                  <td className="py-2.5 pr-3 text-right font-mono font-semibold text-[#142D40]">
                    {formatCentsBRL(u.organizationGrossCents)}
                  </td>
                  <td className="py-2.5 text-[11px] text-[#64748B] max-w-xs">
                    {u.comparabilityNote}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 12 Relatórios Organizacionais Exportáveis em CSV */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-[#24677D]" />
          <h2 className="text-sm font-semibold text-[#142D40]">
            Relatórios Organizacionais Exportáveis (12 relatórios CSV)
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {ORGANIZATIONAL_CSV_REPORTS.map((rep) => (
            <div
              key={rep.id}
              className="border border-slate-200 rounded-lg p-3.5 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="text-xs font-semibold text-[#142D40]">{rep.title}</div>
                <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">
                  {rep.description}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                icon={<Download className="w-3.5 h-3.5" />}
                onClick={() => {
                  const res = organizationService.exportOrganizationalCsvReport(rep.id, snapshot);
                  showToast({
                    variant: 'success',
                    title: 'CSV exportado',
                    description: `${res.filename} (${res.rowsCount} registro(s)).`,
                  });
                }}
              >
                Exportar CSV
              </Button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
