import React from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, Clock, Info, UserCheck, UserX } from 'lucide-react';
import { formatKpiValue } from '@/src/domain/analytics/goalsAlertsAndDiagnosticsRules';
import type { AgendaProductivityMetrics } from '@/src/domain/analytics/productivityAndCapacityRules';

interface Props {
  productivity: AgendaProductivityMetrics;
}

export function AnalyticsProductivityTab({ productivity }: Props) {
  return (
    <div className="space-y-5">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64748B]">Taxa de ocupação (agendada)</span>
            <CalendarClock className="w-4 h-4 text-[#24677D]" />
          </div>
          <p className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1.5">
            {formatKpiValue(productivity.occupancyRatePercent, 'percent')}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">
            {formatKpiValue(productivity.scheduledHours, 'hours')} agendadas /{' '}
            {formatKpiValue(productivity.availableHours, 'hours')} disponíveis
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64748B]">Horas efetivamente atendidas</span>
            <Clock className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="text-2xl font-semibold text-emerald-700 font-mono tabular-nums mt-1.5">
            {formatKpiValue(productivity.attendedHours, 'hours')}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">
            {productivity.attendedCount} atendimento(s) com status "Concluído"
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64748B]">Faltas (no-show) e cancelamentos</span>
            <UserX className="w-4 h-4 text-amber-700" />
          </div>
          <p className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1.5">
            {formatKpiValue(productivity.noShowRatePercent, 'percent')}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">
            {productivity.noShowCount} falta(s) · {productivity.cancelledCount} cancelamento(s) (
            {formatKpiValue(productivity.cancellationRatePercent, 'percent')})
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64748B]">Novos pacientes atendidos</span>
            <UserCheck className="w-4 h-4 text-[#24677D]" />
          </div>
          <p className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1.5">
            {productivity.newlyAttendedPatientsCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">
            1º atendimento concluído no período (≠ cadastro)
          </p>
        </div>
      </div>

      {productivity.overlapMinutesAvoided > 0 && (
        <div className="bg-sky-50 border border-sky-200 rounded-xl px-4 py-3 text-xs text-[#142D40] flex items-center gap-2">
          <Info className="w-4 h-4 text-[#24677D] shrink-0" />
          <span>
            União de intervalos aplicada: <strong>{productivity.overlapMinutesAvoided} min</strong>{' '}
            de encaixes/sobreposições simultâneas foram consolidados para evitar contagem duplicada
            da capacidade.
          </span>
        </div>
      )}

      {/* Per-Professional Breakdown Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#172B3A]">
              Produtividade e ocupação por profissional
            </h2>
            <p className="text-xs text-[#64748B]">
              Diferenciação explícita entre horas disponíveis, agendadas (sem sobreposição) e
              efetivamente concluídas.
            </p>
          </div>
          <Link to="/agenda" className="text-xs font-medium text-[#24677D] hover:underline">
            Gerenciar disponibilidades na Agenda
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F7FA] border-b border-slate-200 text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
                <th className="py-3 px-4">Profissional</th>
                <th className="py-3 px-4 text-right">Disponível</th>
                <th className="py-3 px-4 text-right">Agendado</th>
                <th className="py-3 px-4 text-right">Atendido</th>
                <th className="py-3 px-4 text-right">Ocupação</th>
                <th className="py-3 px-4 text-right">Concluídos</th>
                <th className="py-3 px-4 text-right">Faltas</th>
                <th className="py-3 px-4 text-right">Cancel.</th>
                <th className="py-3 px-4 text-right">Novos pac.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {productivity.perProfessional.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-[#64748B]">
                    Nenhum profissional elegível para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                productivity.perProfessional.map((row) => (
                  <tr key={row.professionalId} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#172B3A]">{row.professionalName}</div>
                      <div className="text-[11px] text-[#64748B]">{row.specialty}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172B3A]">
                      {row.hasAvailabilityConfigured
                        ? formatKpiValue(row.availableHours, 'hours')
                        : 'Não config.'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172B3A]">
                      {formatKpiValue(row.scheduledHours, 'hours')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">
                      {formatKpiValue(row.attendedHours, 'hours')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <div className="flex items-center justify-end gap-2">
                        <span className="font-semibold text-[#142D40]">
                          {formatKpiValue(row.occupancyRatePercent, 'percent')}
                        </span>
                        {row.occupancyRatePercent !== null && (
                          <div className="w-14 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                            <div
                              className="h-full bg-[#24677D]"
                              style={{ width: `${Math.min(100, row.occupancyRatePercent)}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {row.attendedCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-800">
                      {row.noShowCount}{' '}
                      {row.noShowRatePercent !== null && (
                        <span className="text-[10px] text-[#64748B]">
                          ({row.noShowRatePercent.toFixed(0)}%)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-700">
                      {row.cancelledCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#24677D]">
                      {row.newlyAttendedPatientsCount}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Methodology Box */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1.5 text-xs text-[#64748B]">
        <div className="font-semibold text-[#172B3A]">Metodologia de Produtividade</div>
        <ul className="list-disc pl-4 space-y-1">
          {productivity.methodologyNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
