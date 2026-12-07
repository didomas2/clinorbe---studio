import React from 'react';
import { formatShortWeekdayPtBr } from '@/src/lib/date';

export interface WeeklyDayCount {
  date: string;
  activeCount: number;
  cancelledCount: number;
  isToday: boolean;
}

interface WeeklyChartProps {
  days: WeeklyDayCount[];
}

export function WeeklyChart({ days }: WeeklyChartProps) {
  const maxTotal = Math.max(
    4,
    ...days.map((d) => d.activeCount + d.cancelledCount)
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-40 pt-4">
        {days.map((day) => {
          const { weekday, dayMonth } = formatShortWeekdayPtBr(day.date);
          const activeHeightPct = Math.round((day.activeCount / maxTotal) * 100);
          const cancelledHeightPct = Math.round((day.cancelledCount / maxTotal) * 100);
          const total = day.activeCount + day.cancelledCount;

          return (
            <div key={day.date} className="flex flex-col items-center h-full justify-end gap-1.5">
              <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
                {total}
              </span>
              <div className="w-full max-w-[34px] flex-1 bg-slate-100 rounded-md flex flex-col justify-end overflow-hidden border border-slate-200/70">
                {day.cancelledCount > 0 && (
                  <div
                    style={{ height: `${cancelledHeightPct}%` }}
                    className="w-full bg-red-300 transition-all"
                    title={`${day.cancelledCount} cancelado(s)`}
                  />
                )}
                {day.activeCount > 0 && (
                  <div
                    style={{ height: `${activeHeightPct}%` }}
                    className={`w-full transition-all ${
                      day.isToday ? 'bg-[#142D40]' : 'bg-[#24677D]'
                    }`}
                    title={`${day.activeCount} atendimento(s) ativo(s)`}
                  />
                )}
              </div>
              <div className="text-center leading-tight">
                <div
                  className={`text-[11px] font-medium ${
                    day.isToday ? 'text-[#142D40] font-semibold' : 'text-[#172B3A]'
                  }`}
                >
                  {weekday}
                </div>
                <div className="text-[10px] font-mono tabular-nums text-[#64748B]">
                  {dayMonth}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-slate-100 text-xs text-[#64748B]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#142D40] inline-block" />
          <span>Hoje (ativos)</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#24677D] inline-block" />
          <span>Demais dias da semana</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-red-300 inline-block" />
          <span>Cancelados</span>
        </span>
      </div>
    </div>
  );
}
