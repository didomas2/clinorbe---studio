import React, { useMemo } from 'react';
import { AlertTriangle, CalendarCheck2, CalendarPlus, Lock, Scissors } from 'lucide-react';
import { computeMonthlyDayMetrics } from '@/src/domain/appointmentCalendarLayout';
import { getBlocksForDate } from '@/src/domain/scheduleBlockRules';
import { formatIsoDatePtBr, getMonthGridDates } from '@/src/lib/date';
import { Appointment, ScheduleBlock } from '@/src/types/models';

interface MonthlyCalendarProps {
  selectedDate: string;
  todayIso: string;
  appointments: Appointment[];
  scheduleBlocks?: ScheduleBlock[];
  professionalFilter?: string;
  timezone?: string;
  onSelectDay: (date: string) => void;
  onCreateAppointmentForDate: (date: string) => void;
}

const WEEKDAY_HEADERS = [
  { short: 'Seg', full: 'Segunda-feira' },
  { short: 'Ter', full: 'Terça-feira' },
  { short: 'Qua', full: 'Quarta-feira' },
  { short: 'Qui', full: 'Quinta-feira' },
  { short: 'Sex', full: 'Sexta-feira' },
  { short: 'Sáb', full: 'Sábado' },
  { short: 'Dom', full: 'Domingo' },
] as const;

export function MonthlyCalendar({
  selectedDate,
  todayIso,
  appointments,
  scheduleBlocks = [],
  professionalFilter = 'all',
  timezone,
  onSelectDay,
  onCreateAppointmentForDate,
}: MonthlyCalendarProps) {
  const monthGrid = useMemo(() => getMonthGridDates(selectedDate), [selectedDate]);
  const metricsByDate = useMemo(() => computeMonthlyDayMetrics(appointments), [appointments]);

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Weekday Header Row (Monday - Sunday) */}
      <div
        role="row"
        className="grid grid-cols-7 divide-x divide-slate-200 border-b border-slate-200 bg-[#F4F7FA]"
      >
        {WEEKDAY_HEADERS.map((wd) => (
          <div
            key={wd.short}
            role="columnheader"
            title={wd.full}
            className="py-2.5 px-1.5 sm:px-3 text-center sm:text-left text-[11px] sm:text-xs font-semibold text-[#142D40]"
          >
            <span className="sm:hidden">{wd.short}</span>
            <span className="hidden sm:inline md:hidden">{wd.short}</span>
            <span className="hidden md:inline">{wd.full.replace('-feira', '')}</span>
          </div>
        ))}
      </div>

      {/* Month Days Grid (4, 5 or 6 weeks dynamically) */}
      <div
        role="grid"
        aria-label="Calendário mensal de agendamentos"
        className="grid grid-cols-7 divide-x divide-y divide-slate-200"
      >
        {monthGrid.days.map((day) => {
          const isToday = day.date === todayIso;
          const isSelected = day.date === selectedDate;
          const formattedPtBr = formatIsoDatePtBr(day.date);
          const metrics = metricsByDate.get(day.date);
          const total = metrics?.nonCancelledCount ?? 0;
          const surgeries = metrics?.surgeryCount ?? 0;
          const overbookings = metrics?.overbookingCount ?? 0;
          const dayBlocksCount = getBlocksForDate({
            blocks: scheduleBlocks,
            isoDate: day.date,
            professionalFilter,
            timezone,
          }).length;

          return (
            <div
              key={day.date}
              role="gridcell"
              data-calendar-date={day.date}
              data-current-month={day.isCurrentMonth ? 'true' : 'false'}
              aria-selected={isSelected}
              className={`group relative flex flex-col min-h-[78px] sm:min-h-[112px] p-1 sm:p-2 transition-colors ${
                isSelected
                  ? 'ring-2 ring-inset ring-[#24677D] bg-[#24677D]/[0.05]'
                  : isToday
                    ? 'bg-[#142D40]/[0.03]'
                    : day.isCurrentMonth
                      ? 'bg-white hover:bg-slate-50/80'
                      : 'bg-[#F4F7FA]/80 hover:bg-slate-100/70'
              }`}
            >
              {/* Top Row: Day Number + Discrete New Appointment Action */}
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => onSelectDay(day.date)}
                  aria-label={`Abrir agenda diária de ${formattedPtBr}`}
                  aria-current={isToday ? 'date' : undefined}
                  className="inline-flex items-center gap-1.5 text-left rounded px-1 py-0.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#24677D]"
                >
                  <span
                    className={`font-mono tabular-nums text-xs sm:text-sm font-semibold leading-none ${
                      isToday
                        ? 'inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#142D40] text-white'
                        : isSelected
                          ? 'text-[#24677D]'
                          : day.isCurrentMonth
                            ? 'text-[#172B3A]'
                            : 'text-slate-400'
                    }`}
                  >
                    {day.dayNumber}
                  </span>
                  {isToday && (
                    <span className="hidden lg:inline text-[10px] font-semibold text-[#142D40]">
                      Hoje
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onCreateAppointmentForDate(day.date)}
                  title={`Novo agendamento em ${formattedPtBr}`}
                  aria-label={`Novo agendamento em ${formattedPtBr}`}
                  className="w-6 h-6 sm:w-7 sm:h-7 rounded-md inline-flex items-center justify-center text-[#64748B] hover:text-[#142D40] hover:bg-slate-200/70 sm:opacity-70 sm:group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-[#24677D] transition-opacity cursor-pointer shrink-0"
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Daily Metrics Body (click opens Daily Calendar) */}
              <button
                type="button"
                onClick={() => onSelectDay(day.date)}
                aria-label={
                  total > 0
                    ? `${formattedPtBr}: ${total} atendimento${total === 1 ? '' : 's'}${
                        surgeries > 0 ? `, ${surgeries} cirurgia${surgeries === 1 ? '' : 's'}` : ''
                      }${
                        overbookings > 0
                          ? `, ${overbookings} encaixe${overbookings === 1 ? '' : 's'}`
                          : ''
                      }. Clique para abrir agenda diária.`
                    : `${formattedPtBr}: sem atendimentos ativos. Clique para abrir agenda diária.`
                }
                className="mt-1 sm:mt-1.5 flex-1 w-full text-left flex flex-col justify-start gap-0.5 sm:gap-1 rounded px-1 py-0.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#24677D]"
              >
                {total > 0 && (
                  <>
                    {/* Total non-cancelled appointments */}
                    <div
                      className={`flex items-center gap-1 text-[10px] sm:text-xs font-medium leading-tight ${
                        day.isCurrentMonth ? 'text-[#142D40]' : 'text-slate-500'
                      }`}
                    >
                      <CalendarCheck2
                        className="w-3 h-3 text-[#24677D] shrink-0 hidden sm:inline"
                        aria-hidden="true"
                      />
                      <span className="font-mono tabular-nums">{total}</span>
                      <span className="hidden sm:inline truncate">
                        {total === 1 ? 'atend.' : 'atend.'}
                      </span>
                    </div>

                    {/* Surgeries subset */}
                    {surgeries > 0 && (
                      <div
                        title={`${surgeries} ${surgeries === 1 ? 'cirurgia' : 'cirurgias'}`}
                        className={`flex items-center gap-1 text-[10px] sm:text-[11px] font-medium leading-tight ${
                          day.isCurrentMonth ? 'text-[#24677D]' : 'text-slate-500'
                        }`}
                      >
                        <Scissors
                          className="w-3 h-3 shrink-0 hidden sm:inline"
                          aria-hidden="true"
                        />
                        <span className="sm:hidden font-mono tabular-nums">C:{surgeries}</span>
                        <span className="hidden sm:inline font-mono tabular-nums">
                          {surgeries} {surgeries === 1 ? 'cirurgia' : 'cirurgias'}
                        </span>
                      </div>
                    )}

                    {/* Authorized overbookings subset */}
                    {overbookings > 0 && (
                      <div
                        title={`${overbookings} ${
                          overbookings === 1 ? 'encaixe autorizado' : 'encaixes autorizados'
                        }`}
                        className={`flex items-center gap-1 text-[10px] sm:text-[11px] font-medium leading-tight ${
                          day.isCurrentMonth ? 'text-amber-800' : 'text-amber-700/80'
                        }`}
                      >
                        <AlertTriangle
                          className="w-3 h-3 shrink-0 hidden sm:inline"
                          aria-hidden="true"
                        />
                        <span className="sm:hidden font-mono tabular-nums">E:{overbookings}</span>
                        <span className="hidden sm:inline font-mono tabular-nums">
                          {overbookings} {overbookings === 1 ? 'encaixe' : 'encaixes'}
                        </span>
                      </div>
                    )}
                  </>
                )}

                {dayBlocksCount > 0 && (
                  <div
                    title={`${dayBlocksCount} bloqueio(s) de agenda`}
                    className="flex items-center gap-1 text-[10px] sm:text-[11px] font-medium leading-tight text-red-800"
                  >
                    <Lock className="w-3 h-3 shrink-0 hidden sm:inline" aria-hidden="true" />
                    <span className="sm:hidden font-mono tabular-nums">B:{dayBlocksCount}</span>
                    <span className="hidden sm:inline font-mono tabular-nums">
                      {dayBlocksCount} {dayBlocksCount === 1 ? 'bloqueio' : 'bloqueios'}
                    </span>
                  </div>
                )}
              </button>
            </div>
          );
        })}
      </div>

      {/* Compact Legend Footer */}
      <div className="px-4 py-2.5 border-t border-slate-200 bg-[#F4F7FA]/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1 text-[#142D40] font-medium">
            <CalendarCheck2 className="w-3.5 h-3.5 text-[#24677D]" aria-hidden="true" />
            <span>Total de atendimentos não cancelados</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-[#24677D] font-medium">
            <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cirurgias (C)</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Encaixes autorizados (E)</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-red-800 font-medium">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Bloqueios (B)</span>
          </span>
        </div>
        <span>Cirurgias e encaixes são subconjuntos do total do dia.</span>
      </div>
    </div>
  );
}
