import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GripVertical, Lock, MapPin, Plus, ShieldAlert, Video } from 'lucide-react';
import {
  DEFAULT_AGENDA_DISPLAY_PREFERENCES,
  resolveAppointmentCardVisual,
  resolveAppointmentLocationName,
} from '@/src/domain/agendaPreferencesRules';
import { isTeleconsultationAppointment } from '@/src/domain/teleconsultationRules';
import {
  CALENDAR_HOUR_HEIGHT_PX,
  computeCalendarTimeRange,
  computeDailyOverlapLayout,
} from '@/src/domain/appointmentCalendarLayout';
import { canDragAppointment } from '@/src/domain/appointmentDragDrop';
import { computeDayVisualAvailability } from '@/src/domain/availabilityRules';
import {
  getBlockDailyMinuteRange,
  getBlocksForDate,
} from '@/src/domain/scheduleBlockRules';
import {
  DragRescheduleProposal,
  useAppointmentDragDrop,
} from '@/src/hooks/useAppointmentDragDrop';
import {
  addMinutesToTime24h,
  formatShortWeekdayPtBr,
  getCurrentTime24hInTimezone,
  minutesToTime24h,
  timeToMinutes,
} from '@/src/lib/date';
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TYPE_LABELS,
  SCHEDULE_BLOCK_TYPE_LABELS,
} from '@/src/lib/locale';
import {
  AgendaDisplayPreferences,
  Appointment,
  Clinic,
  Patient,
  Professional,
  ProfessionalAvailability,
  ScheduleBlock,
  ServiceLocation,
} from '@/src/types/models';
import { DragDropFloatingCard, DragDropLanePreviewBlock } from './DragDropPreview';

interface WeeklyCalendarProps {
  weekDates: string[];
  todayIso: string;
  appointments: Appointment[];
  allOrgAppointments: Appointment[];
  professionals: Professional[];
  availabilities: ProfessionalAvailability[];
  scheduleBlocks?: ScheduleBlock[];
  patients: Patient[];
  serviceLocations?: ServiceLocation[];
  clinic?: Clinic;
  agendaPreferences?: AgendaDisplayPreferences;
  organizationId: string;
  timezone: string;
  selectedProfessionalFilter: string;
  onSelectAppointment: (appointment: Appointment) => void;
  onSelectBlock?: (block: ScheduleBlock) => void;
  onSelectFreeSlot: (date: string, startTime: string, endTime: string) => void;
  onSelectDayHeader: (date: string) => void;
  onRequestReschedule?: (proposal: DragRescheduleProposal) => void;
}

function formatShortProfessionalLabel(prof?: Professional): string {
  if (!prof) return 'Profissional';
  const cleaned = prof.name.trim();
  const tokens = cleaned.split(/\s+/);
  const shortName =
    tokens.length >= 2 && /^(Dr\.|Dra\.)$/i.test(tokens[0])
      ? `${tokens[0]} ${tokens[1]}`
      : tokens[0];
  const shortCategory = prof.category.split('-')[0].slice(0, 6);
  return `${shortName} (${shortCategory})`;
}

export function WeeklyCalendar({
  weekDates,
  todayIso,
  appointments,
  allOrgAppointments,
  professionals,
  availabilities,
  scheduleBlocks = [],
  patients,
  serviceLocations = [],
  clinic,
  agendaPreferences = DEFAULT_AGENDA_DISPLAY_PREFERENCES,
  organizationId,
  timezone,
  selectedProfessionalFilter,
  onSelectAppointment,
  onSelectBlock,
  onSelectFreeSlot,
  onSelectDayHeader,
  onRequestReschedule,
}: WeeklyCalendarProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [nowTime, setNowTime] = useState(() => getCurrentTime24hInTimezone(timezone));

  useEffect(() => {
    setNowTime(getCurrentTime24hInTimezone(timezone));
    const timer = window.setInterval(() => {
      setNowTime(getCurrentTime24hInTimezone(timezone));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [timezone]);

  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);
  const profMap = useMemo(() => new Map(professionals.map((p) => [p.id, p])), [professionals]);
  const singleFilteredProf =
    selectedProfessionalFilter !== 'all' ? profMap.get(selectedProfessionalFilter) : undefined;
  const singleProfHasConfig = singleFilteredProf
    ? availabilities.some((a) => a.professionalId === singleFilteredProf.id)
    : false;

  const { endHour, hours, totalMinutes, startOffsetMinutes } = useMemo(
    () => computeCalendarTimeRange(appointments),
    [appointments]
  );

  const totalHeightPx = (totalMinutes / 60) * CALENDAR_HOUR_HEIGHT_PX;
  const halfHourHeightPx = CALENDAR_HOUR_HEIGHT_PX / 2;
  const endOffsetMinutes = endHour * 60;

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const targetMinutes = Math.max(startOffsetMinutes, 7 * 60 + 45);
    el.scrollTop = Math.max(
      0,
      ((targetMinutes - startOffsetMinutes) / 60) * CALENDAR_HOUR_HEIGHT_PX
    );
  }, [weekDates, startOffsetMinutes]);

  const nowMinutes = timeToMinutes(nowTime);
  const nowInWindow = nowMinutes >= startOffsetMinutes && nowMinutes <= endOffsetMinutes;
  const nowLineTopPx = ((nowMinutes - startOffsetMinutes) / 60) * CALENDAR_HOUR_HEIGHT_PX;

  const { activeDrag, handleAppointmentPointerDown, shouldSuppressClick } =
    useAppointmentDragDrop({
      enabled: Boolean(onRequestReschedule),
      appointments,
      allOrgAppointments,
      patients,
      professionals,
      organizationId,
      timezone,
      startOffsetMinutes,
      endOffsetMinutes,
      onRequestReschedule: (proposal) => onRequestReschedule?.(proposal),
    });

  const appointmentsByDate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const date of weekDates) {
      map.set(date, []);
    }
    for (const appt of appointments) {
      const bucket = map.get(appt.date);
      if (bucket) {
        bucket.push(appt);
      }
    }
    return map;
  }, [appointments, weekDates]);

  const halfHourSlots = useMemo(() => {
    const slots: Array<{ startTime: string; endTime: string; topPx: number }> = [];
    hours.forEach((hour, hourIndex) => {
      for (const minuteOffset of [0, 30]) {
        const startMins = hour * 60 + minuteOffset;
        const startTime = minutesToTime24h(startMins);
        const endTime =
          startMins >= 23 * 60 + 30 ? '23:59' : addMinutesToTime24h(startTime, 30);
        const topPx =
          hourIndex * CALENDAR_HOUR_HEIGHT_PX + (minuteOffset === 30 ? halfHourHeightPx : 0);
        slots.push({ startTime, endTime, topPx });
      }
    });
    return slots;
  }, [hours, halfHourHeightPx]);

  return (
    <div
      className={`bg-white border border-slate-200 rounded-xl overflow-hidden ${
        activeDrag ? 'select-none' : ''
      }`}
    >
      {/* Availability context banner (avoids misleading collective availability) */}
      <div className="px-4 py-2 border-b border-slate-200 bg-[#F4F7FA]/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
        {selectedProfessionalFilter === 'all' ? (
          <span>
            Exibição consolidada de todos os profissionais — selecione um profissional no filtro
            para visualizar sua disponibilidade individual na semana.
          </span>
        ) : singleProfHasConfig ? (
          <span>
            Disponibilidade semanal de{' '}
            <strong className="text-[#142D40]">{singleFilteredProf?.name}</strong>: áreas
            hachuradas indicam períodos sem expediente regular.
          </span>
        ) : (
          <span>
            <strong className="text-[#142D40]">{singleFilteredProf?.name}</strong>: Horários não
            configurados (sem restrição de expediente).
          </span>
        )}
      </div>

      <div
        ref={scrollContainerRef}
        data-calendar-scroll="true"
        className="overflow-auto max-h-[660px]"
      >
        <div className="min-w-[980px]">
          {/* Weekday Headers (Mon - Sun) */}
          <div className="sticky top-0 z-30 flex border-b border-slate-200 bg-[#F4F7FA]">
            <div className="sticky left-0 z-20 w-16 shrink-0 py-3 px-2 text-[11px] font-semibold text-[#64748B] text-right border-r border-slate-200 bg-[#F4F7FA]">
              Horário
            </div>
            <div className="flex-1 grid grid-cols-7 divide-x divide-slate-200">
              {weekDates.map((date) => {
                const { weekday, dayMonth } = formatShortWeekdayPtBr(date);
                const isToday = date === todayIso;
                const dayCount = (appointmentsByDate.get(date) ?? []).length;
                const dayVis = singleFilteredProf
                  ? computeDayVisualAvailability({
                      professionalId: singleFilteredProf.id,
                      isoDate: date,
                      startOffsetMinutes,
                      endOffsetMinutes: endHour * 60,
                      availabilities,
                      timezone,
                    })
                  : null;

                return (
                  <button
                    key={date}
                    type="button"
                    onClick={() => onSelectDayHeader(date)}
                    title={`Abrir agenda diária de ${weekday}, ${dayMonth}`}
                    aria-label={`Abrir agenda diária de ${weekday}, ${dayMonth}`}
                    className={`px-2.5 py-2.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#24677D] ${
                      isToday
                        ? 'bg-[#142D40] text-white hover:bg-[#1B3A52]'
                        : 'bg-[#F4F7FA] text-[#172B3A] hover:bg-slate-200/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold truncate">{weekday}</span>
                      {isToday && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#24677D] text-white shrink-0">
                          Hoje
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1 mt-0.5">
                      <span
                        className={`font-mono tabular-nums text-[11px] ${
                          isToday ? 'text-slate-200' : 'text-[#64748B]'
                        }`}
                      >
                        {dayMonth}
                      </span>
                      <span
                        className={`font-mono tabular-nums text-[10px] ${
                          isToday ? 'text-slate-300' : 'text-[#64748B]'
                        }`}
                      >
                        {dayVis && dayVis.configured && !dayVis.dayHasShift
                          ? 'Sem exp.'
                          : dayCount}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time Grid Body */}
          <div className="flex relative" style={{ height: `${totalHeightPx}px` }}>
            {/* Sticky Left Time Axis */}
            <div className="sticky left-0 z-20 w-16 shrink-0 border-r border-slate-200 bg-[#F4F7FA] select-none">
              {hours.map((hour, index) => (
                <div
                  key={hour}
                  style={{
                    top: `${index * CALENDAR_HOUR_HEIGHT_PX}px`,
                    height: `${CALENDAR_HOUR_HEIGHT_PX}px`,
                  }}
                  className="absolute inset-x-0 px-2 pt-1 text-right font-mono tabular-nums text-[11px] text-[#64748B] border-b border-slate-200/80"
                >
                  {String(hour).padStart(2, '0')}:00
                </div>
              ))}
            </div>

            {/* 7 Day Columns */}
            <div className="flex-1 grid grid-cols-7 divide-x divide-slate-200 relative">
              {weekDates.map((date) => {
                const isToday = date === todayIso;
                const dayAppointments = appointmentsByDate.get(date) ?? [];
                const positionedBlocks = computeDailyOverlapLayout(dayAppointments);
                const { dayMonth } = formatShortWeekdayPtBr(date);
                const isTargetLane = Boolean(
                  activeDrag?.target && activeDrag.target.targetDate === date
                );
                const dayVis = singleFilteredProf
                  ? computeDayVisualAvailability({
                      professionalId: singleFilteredProf.id,
                      isoDate: date,
                      startOffsetMinutes,
                      endOffsetMinutes: endHour * 60,
                      availabilities,
                      timezone,
                    })
                  : null;

                return (
                  <div
                    key={date}
                    data-calendar-date={date}
                    data-drop-lane="true"
                    data-lane-date={date}
                    data-lane-professional-id="preserve"
                    className={`relative h-full transition-colors ${
                      isTargetLane
                        ? 'bg-[#24677D]/[0.06] ring-1 ring-inset ring-[#24677D]/35'
                        : isToday
                          ? 'bg-[#24677D]/[0.03]'
                          : 'bg-white'
                    }`}
                  >
                    {/* Individual unavailable bands (only when a single professional is filtered) */}
                    {dayVis?.unavailableBands.map((band, idx) => {
                      const topPx =
                        ((band.startMinutes - startOffsetMinutes) / 60) * CALENDAR_HOUR_HEIGHT_PX;
                      const heightPx =
                        ((band.endMinutes - band.startMinutes) / 60) * CALENDAR_HOUR_HEIGHT_PX;
                      return (
                        <div
                          key={`wk-unavail-${idx}`}
                          aria-hidden="true"
                          style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                          className="absolute inset-x-0 pointer-events-none z-0 bg-[repeating-linear-gradient(-45deg,rgba(148,163,184,0.11),rgba(148,163,184,0.11)_6px,rgba(241,245,249,0.55)_6px,rgba(241,245,249,0.55)_12px)]"
                        />
                      );
                    })}

                    {/* Interactive 30-minute free slots layer */}
                    {halfHourSlots.map((slot) => (
                      <button
                        key={`${date}-${slot.startTime}`}
                        type="button"
                        onClick={() => {
                          if (activeDrag) return;
                          onSelectFreeSlot(date, slot.startTime, slot.endTime);
                        }}
                        aria-label={`Agendar em ${dayMonth} das ${slot.startTime} às ${slot.endTime}`}
                        title={`Novo agendamento: ${dayMonth} · ${slot.startTime}–${slot.endTime}`}
                        style={{
                          top: `${slot.topPx}px`,
                          height: `${halfHourHeightPx}px`,
                        }}
                        className="group absolute inset-x-0 z-0 text-left hover:bg-[#24677D]/[0.07] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#24677D]"
                      >
                        <span className="opacity-0 group-hover:opacity-100 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-[#24677D] pointer-events-none">
                          <Plus className="w-2.5 h-2.5" />
                          {slot.startTime}
                        </span>
                      </button>
                    ))}

                    {/* Schedule Blocks for this day */}
                    {getBlocksForDate({
                      blocks: scheduleBlocks,
                      isoDate: date,
                      professionalFilter: selectedProfessionalFilter,
                      timezone,
                    }).map((block) => {
                      const range = getBlockDailyMinuteRange(block);
                      const clampedStart = Math.max(startOffsetMinutes, range.startMinutes);
                      const clampedEnd = Math.min(endOffsetMinutes, range.endMinutes);
                      if (clampedEnd <= clampedStart) return null;
                      const topPx =
                        ((clampedStart - startOffsetMinutes) / 60) * CALENDAR_HOUR_HEIGHT_PX;
                      const heightPx = Math.max(
                        24,
                        ((clampedEnd - clampedStart) / 60) * CALENDAR_HOUR_HEIGHT_PX
                      );
                      const isRestrictive = block.modality === 'restritivo';
                      const scopeProf = block.professionalId
                        ? profMap.get(block.professionalId)?.name
                        : 'Toda a clínica';
                      return (
                        <button
                          key={`wk-blk-${date}-${block.id}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectBlock?.(block);
                          }}
                          style={{ top: `${topPx + 1}px`, height: `${heightPx - 2}px` }}
                          title={`${block.title} · ${scopeProf} · ${SCHEDULE_BLOCK_TYPE_LABELS[block.type]}`}
                          className={`absolute inset-x-1 z-[5] rounded-md px-1.5 py-1 text-left overflow-hidden cursor-pointer transition-colors ${
                            isRestrictive
                              ? 'border border-red-300 bg-red-50/85 text-red-950 hover:bg-red-100/85'
                              : 'border border-dashed border-amber-400 bg-amber-50/80 text-amber-950 hover:bg-amber-100/80'
                          }`}
                        >
                          <div className="flex items-center gap-1 text-[10px] font-semibold truncate">
                            {isRestrictive ? (
                              <Lock className="w-2.5 h-2.5 shrink-0" />
                            ) : (
                              <ShieldAlert className="w-2.5 h-2.5 shrink-0" />
                            )}
                            <span className="truncate">{block.title}</span>
                          </div>
                          {heightPx >= 38 && (
                            <div className="text-[9px] opacity-85 truncate">
                              {range.label} · {scopeProf}
                            </div>
                          )}
                        </button>
                      );
                    })}

                    {/* Non-interactive Hour & Half-Hour Visual Grid Lines */}
                    {hours.map((hour, index) => (
                      <div
                        key={hour}
                        style={{
                          top: `${index * CALENDAR_HOUR_HEIGHT_PX}px`,
                          height: `${CALENDAR_HOUR_HEIGHT_PX}px`,
                        }}
                        className="absolute inset-x-0 border-b border-slate-200/80 pointer-events-none z-[1]"
                      >
                        <div className="h-1/2 border-b border-dashed border-slate-100" />
                      </div>
                    ))}

                    {/* Current Time Indicator on Today Column */}
                    {isToday && nowInWindow && (
                      <div
                        aria-hidden="true"
                        style={{ top: `${nowLineTopPx}px` }}
                        className="absolute inset-x-0 z-20 pointer-events-none flex items-center"
                      >
                        <span className="w-2 h-2 rounded-full bg-red-600 -ml-1 shrink-0" />
                        <div className="flex-1 h-[2px] bg-red-600/85" />
                      </div>
                    )}

                    {/* Drag Target Preview */}
                    {isTargetLane && activeDrag?.target && (
                      <DragDropLanePreviewBlock
                        target={activeDrag.target}
                        patientName={activeDrag.patientName}
                        startOffsetMinutes={startOffsetMinutes}
                      />
                    )}

                    {/* Proportional Appointment Blocks */}
                    {positionedBlocks.map((block) => {
                      const appt = block.appointment;
                      const patient = patientMap.get(appt.patientId);
                      const prof = profMap.get(appt.professionalId);
                      const isOverbooking = Boolean(appt.overbooking?.isOverbooking);
                      const isTele = isTeleconsultationAppointment(appt);
                      const movable = Boolean(onRequestReschedule) && canDragAppointment(appt);
                      const isBeingDragged = activeDrag?.appointment.id === appt.id;

                      const topPx =
                        ((block.startMinutes - startOffsetMinutes) / 60) *
                        CALENDAR_HOUR_HEIGHT_PX;
                      const durationMinutes = block.endMinutes - block.startMinutes;
                      const heightPx = Math.max(
                        30,
                        (durationMinutes / 60) * CALENDAR_HOUR_HEIGHT_PX
                      );
                      const isCompact = heightPx < 58;
                      const isVeryCompact = heightPx < 38;

                      const visual = resolveAppointmentCardVisual({
                        appointment: appt,
                        colorBy: agendaPreferences.colorBy,
                        colorOverrides: agendaPreferences.colorOverrides,
                        locations: serviceLocations,
                        professionals,
                      });
                      const locationName = resolveAppointmentLocationName({
                        appointment: appt,
                        serviceLocations,
                        clinic,
                      });
                      const procedureLabel =
                        appt.procedureNameSnapshot ||
                        APPOINTMENT_TYPE_LABELS[appt.type] ||
                        appt.type;
                      const profLabel = formatShortProfessionalLabel(prof);
                      const visibleFields = agendaPreferences.visibleFields;

                      const detailLineParts: string[] = [];
                      if (visibleFields.procedure) detailLineParts.push(procedureLabel);
                      if (visibleFields.status) {
                        detailLineParts.push(
                          `${visual.statusMeta.symbol} ${APPOINTMENT_STATUS_LABELS[appt.status] ?? appt.status}`
                        );
                      }

                      return (
                        <button
                          key={appt.id}
                          type="button"
                          draggable={false}
                          onPointerDown={(e) =>
                            handleAppointmentPointerDown(
                              e,
                              appt,
                              patient?.fullName ?? 'Paciente'
                            )
                          }
                          onClick={() => {
                            if (shouldSuppressClick()) return;
                            onSelectAppointment(appt);
                          }}
                          style={{
                            top: `${topPx + 1}px`,
                            height: `${Math.max(28, heightPx - 2)}px`,
                            left: `calc(${block.leftPercent}% + 2px)`,
                            width: `calc(${block.widthPercent}% - 4px)`,
                          }}
                          title={`${appt.startTime}–${appt.endTime} · ${
                            patient?.fullName ?? 'Paciente'
                          } · ${locationName} · ${procedureLabel} · ${
                            prof?.name ?? 'Profissional'
                          } · ${APPOINTMENT_STATUS_LABELS[appt.status]}${
                            isOverbooking ? ' · Encaixe' : ''
                          }${movable ? ' · Arraste para reagendar' : ''}`}
                          className={`absolute rounded-md px-1.5 py-1 text-left transition-shadow overflow-hidden flex flex-col justify-start focus-visible:outline-2 focus-visible:outline-[#24677D] z-10 hover:z-20 shadow-2xs ${visual.cardClasses} ${
                            movable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                          } ${
                            isBeingDragged
                              ? 'opacity-40 border-2 border-dashed border-[#24677D]'
                              : isOverbooking
                                ? 'border-2 border-amber-500 ring-1 ring-amber-400/50'
                                : 'border'
                          }`}
                        >
                          {/* Top Line: Time, Non-Color Status Marker & Overbooking */}
                          <div className="flex items-center justify-between gap-1 min-w-0">
                            <span className="inline-flex items-center gap-0.5 min-w-0">
                              {movable && block.columnCount === 1 && (
                                <GripVertical
                                  className="w-2.5 h-2.5 opacity-50 shrink-0 hidden sm:inline"
                                  aria-hidden="true"
                                />
                              )}
                              {visibleFields.time && (
                                <span className="font-mono tabular-nums text-[10px] font-semibold truncate">
                                  {isVeryCompact ? appt.startTime : `${appt.startTime}–${appt.endTime}`}
                                </span>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-0.5 shrink-0">
                              <span
                                aria-label={`Situação: ${visual.statusMeta.fullLabel}`}
                                title={`Situação: ${visual.statusMeta.fullLabel}`}
                                className="inline-flex items-center px-1 rounded border border-current/20 bg-white/60 text-[9px] font-semibold leading-tight"
                              >
                                <span aria-hidden="true">{visual.statusMeta.symbol}</span>
                              </span>
                              {isTele && (
                                <span
                                  title="Teleconsulta"
                                  className="inline-flex items-center gap-0.5 text-[9px] font-semibold text-violet-900 bg-violet-100 border border-violet-300 rounded px-1 py-0 leading-tight shrink-0"
                                >
                                  <Video className="w-2.5 h-2.5" aria-hidden="true" />
                                  <span>Tele</span>
                                </span>
                              )}
                              {isOverbooking && (
                                <span className="text-[9px] font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded px-1 py-0 leading-tight shrink-0">
                                  Encaixe
                                </span>
                              )}
                            </span>
                          </div>

                          {/* Patient Name */}
                          {visibleFields.patient && (
                            <div className="text-[11px] font-semibold truncate leading-tight">
                              {patient?.fullName ?? 'Paciente'}
                            </div>
                          )}

                          {/* Attendance Location immediately below Patient Name */}
                          {visibleFields.location && (
                            <div className="inline-flex items-center gap-0.5 text-[10px] opacity-85 truncate leading-tight">
                              <MapPin className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">{locationName}</span>
                            </div>
                          )}

                          {/* Procedure, Status & Professional */}
                          {!isCompact ? (
                            <>
                              {detailLineParts.length > 0 && (
                                <div className="text-[10px] opacity-90 truncate leading-tight mt-0.5">
                                  {detailLineParts.join(' · ')}
                                </div>
                              )}
                              {visibleFields.professional && heightPx >= 72 && (
                                <div className="text-[10px] opacity-80 truncate leading-tight">
                                  {selectedProfessionalFilter === 'all'
                                    ? profLabel
                                    : prof?.name ?? profLabel}
                                </div>
                              )}
                            </>
                          ) : (
                            heightPx >= 48 &&
                            (visibleFields.professional || visibleFields.procedure) && (
                              <div className="text-[10px] opacity-85 truncate leading-tight">
                                {[
                                  visibleFields.procedure ? procedureLabel : null,
                                  visibleFields.professional ? profLabel : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {activeDrag && (
        <DragDropFloatingCard activeDrag={activeDrag} professionals={professionals} />
      )}
    </div>
  );
}
