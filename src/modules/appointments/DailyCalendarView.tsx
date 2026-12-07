import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GripVertical, Lock, MapPin, ShieldAlert, Video } from 'lucide-react';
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
  doesBlockApplyToDate,
  doesBlockApplyToProfessional,
  getBlockDailyMinuteRange,
} from '@/src/domain/scheduleBlockRules';
import {
  DragRescheduleProposal,
  useAppointmentDragDrop,
} from '@/src/hooks/useAppointmentDragDrop';
import { getCurrentTime24hInTimezone, timeToMinutes } from '@/src/lib/date';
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

interface DailyCalendarViewProps {
  selectedDate: string;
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
  onRequestReschedule?: (proposal: DragRescheduleProposal) => void;
}

export function DailyCalendarView({
  selectedDate,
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
  onRequestReschedule,
}: DailyCalendarViewProps) {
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

  const visibleProfessionals = useMemo(() => {
    if (selectedProfessionalFilter !== 'all') {
      return professionals.filter((p) => p.id === selectedProfessionalFilter);
    }
    return professionals;
  }, [professionals, selectedProfessionalFilter]);

  const { endHour, hours, totalMinutes, startOffsetMinutes } = useMemo(
    () => computeCalendarTimeRange(appointments),
    [appointments]
  );

  const totalHeightPx = (totalMinutes / 60) * CALENDAR_HOUR_HEIGHT_PX;
  const endOffsetMinutes = endHour * 60;

  // Initial scroll to 07:45 / working start without locking access to earlier hours
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const targetMinutes = Math.max(startOffsetMinutes, 7 * 60 + 45);
    const targetScrollTop = Math.max(
      0,
      ((targetMinutes - startOffsetMinutes) / 60) * CALENDAR_HOUR_HEIGHT_PX
    );
    el.scrollTop = targetScrollTop;
  }, [selectedDate, startOffsetMinutes]);

  const nowMinutes = timeToMinutes(nowTime);
  const showNowLine =
    selectedDate === todayIso &&
    nowMinutes >= startOffsetMinutes &&
    nowMinutes <= endOffsetMinutes;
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

  return (
    <div
      className={`bg-white border border-slate-200 rounded-xl overflow-hidden ${
        activeDrag ? 'select-none' : ''
      }`}
    >
      <div
        ref={scrollContainerRef}
        data-calendar-scroll="true"
        className="overflow-auto max-h-[660px]"
      >
        <div className="min-w-[680px]">
          {/* Professional Column Headers */}
          <div className="sticky top-0 z-30 flex border-b border-slate-200 bg-[#F4F7FA]">
            <div className="w-16 shrink-0 py-3 px-2 text-[11px] font-semibold text-[#64748B] text-right border-r border-slate-200">
              Horário
            </div>
            <div
              className="flex-1 grid divide-x divide-slate-200"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, visibleProfessionals.length)}, minmax(260px, 1fr))`,
              }}
            >
              {visibleProfessionals.map((prof) => {
                const profCount = appointments.filter((a) => a.professionalId === prof.id).length;
                const vis = computeDayVisualAvailability({
                  professionalId: prof.id,
                  isoDate: selectedDate,
                  startOffsetMinutes,
                  endOffsetMinutes: endHour * 60,
                  availabilities,
                  timezone,
                });
                return (
                  <div key={prof.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#142D40] truncate">{prof.name}</p>
                      <p className="text-[11px] text-[#64748B] truncate">
                        {prof.category} · {prof.specialty}
                      </p>
                      <p className="text-[10px] text-[#64748B] truncate mt-0.5 font-mono tabular-nums">
                        {!vis.configured
                          ? 'Horários não configurados'
                          : !vis.dayHasShift
                            ? 'Sem expediente regular'
                            : `Expediente: ${vis.regularPeriods
                                .map((p) => `${p.startTime}–${p.endTime}`)
                                .join(' · ')}`}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-[11px] text-[#64748B] shrink-0">
                      {profCount} {profCount === 1 ? 'horário' : 'horários'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Time Grid Body */}
          <div className="flex relative" style={{ height: `${totalHeightPx}px` }}>
            {/* Time Axis */}
            <div className="w-16 shrink-0 border-r border-slate-200 bg-[#F4F7FA]/50 relative select-none">
              {hours.map((hour, index) => (
                <div
                  key={hour}
                  style={{
                    top: `${index * CALENDAR_HOUR_HEIGHT_PX}px`,
                    height: `${CALENDAR_HOUR_HEIGHT_PX}px`,
                  }}
                  className="absolute inset-x-0 px-2 pt-1 text-right font-mono tabular-nums text-[11px] text-[#64748B] border-b border-slate-100"
                >
                  {String(hour).padStart(2, '0')}:00
                </div>
              ))}
            </div>

            {/* Professional Lanes */}
            <div
              className="flex-1 grid divide-x divide-slate-200 relative"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, visibleProfessionals.length)}, minmax(260px, 1fr))`,
              }}
            >
              {visibleProfessionals.map((prof) => {
                const profAppointments = appointments.filter(
                  (a) => a.professionalId === prof.id
                );
                const positionedBlocks = computeDailyOverlapLayout(profAppointments);
                const isTargetLane = Boolean(
                  activeDrag?.target &&
                    activeDrag.target.targetDate === selectedDate &&
                    activeDrag.target.targetProfessionalId === prof.id
                );
                const vis = computeDayVisualAvailability({
                  professionalId: prof.id,
                  isoDate: selectedDate,
                  startOffsetMinutes,
                  endOffsetMinutes: endHour * 60,
                  availabilities,
                  timezone,
                });

                return (
                  <div
                    key={prof.id}
                    data-drop-lane="true"
                    data-lane-date={selectedDate}
                    data-lane-professional-id={prof.id}
                    className={`relative h-full transition-colors ${
                      isTargetLane ? 'bg-[#24677D]/[0.05] ring-1 ring-inset ring-[#24677D]/30' : ''
                    }`}
                  >
                    {/* Unavailable / non-working intervals (discreet shading behind appointments) */}
                    {vis.unavailableBands.map((band, idx) => {
                      const topPx =
                        ((band.startMinutes - startOffsetMinutes) / 60) * CALENDAR_HOUR_HEIGHT_PX;
                      const heightPx =
                        ((band.endMinutes - band.startMinutes) / 60) * CALENDAR_HOUR_HEIGHT_PX;
                      return (
                        <div
                          key={`unavail-${idx}`}
                          aria-hidden="true"
                          style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                          className="absolute inset-x-0 pointer-events-none z-0 bg-[repeating-linear-gradient(-45deg,rgba(148,163,184,0.11),rgba(148,163,184,0.11)_6px,rgba(241,245,249,0.55)_6px,rgba(241,245,249,0.55)_12px)] border-y border-slate-200/50"
                        >
                          {!vis.dayHasShift && idx === 0 && (
                            <span className="inline-block m-2 px-2 py-0.5 rounded bg-white/85 border border-slate-200 text-[10px] font-medium text-[#64748B]">
                              Sem expediente regular
                            </span>
                          )}
                        </div>
                      );
                    })}

                    {/* Schedule Blocks for this professional (including clinic-wide blocks) */}
                    {scheduleBlocks
                      .filter(
                        (b) =>
                          doesBlockApplyToProfessional(b, prof.id, organizationId) &&
                          doesBlockApplyToDate(b, selectedDate, timezone)
                      )
                      .map((block) => {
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
                        return (
                          <button
                            key={`blk-${prof.id}-${block.id}`}
                            type="button"
                            onClick={() => onSelectBlock?.(block)}
                            style={{ top: `${topPx + 1}px`, height: `${heightPx - 2}px` }}
                            title={`${block.title} · ${SCHEDULE_BLOCK_TYPE_LABELS[block.type]} · ${
                              isRestrictive ? 'Restritivo' : 'Flexível'
                            }`}
                            className={`absolute inset-x-1.5 z-[5] rounded-lg px-2.5 py-1.5 text-left overflow-hidden cursor-pointer transition-colors ${
                              isRestrictive
                                ? 'border border-red-300 bg-red-50/85 text-red-950 hover:bg-red-100/80'
                                : 'border border-dashed border-amber-400 bg-amber-50/75 text-amber-950 hover:bg-amber-100/75'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 text-[11px] font-semibold">
                              <span className="inline-flex items-center gap-1 truncate">
                                {isRestrictive ? (
                                  <Lock className="w-3 h-3 shrink-0" />
                                ) : (
                                  <ShieldAlert className="w-3 h-3 shrink-0" />
                                )}
                                <span className="truncate">{block.title}</span>
                              </span>
                              <span className="font-mono tabular-nums text-[10px] shrink-0">
                                {range.label}
                              </span>
                            </div>
                            {heightPx >= 44 && (
                              <div className="text-[10px] opacity-85 truncate mt-0.5">
                                {SCHEDULE_BLOCK_TYPE_LABELS[block.type]} ·{' '}
                                {isRestrictive ? 'Bloqueio restritivo' : 'Bloqueio flexível'}
                                {!block.professionalId ? ' · Toda a clínica' : ''}
                              </div>
                            )}
                          </button>
                        );
                      })}

                    {/* Horizontal Hour & Half-Hour Grid Lines */}
                    {hours.map((hour, index) => (
                      <div
                        key={hour}
                        style={{
                          top: `${index * CALENDAR_HOUR_HEIGHT_PX}px`,
                          height: `${CALENDAR_HOUR_HEIGHT_PX}px`,
                        }}
                        className="absolute inset-x-0 border-b border-slate-200/80 pointer-events-none"
                      >
                        <div className="h-1/2 border-b border-dashed border-slate-100" />
                      </div>
                    ))}

                    {/* Current Time Indicator */}
                    {showNowLine && (
                      <div
                        aria-hidden="true"
                        style={{ top: `${nowLineTopPx}px` }}
                        className="absolute inset-x-0 z-20 pointer-events-none flex items-center"
                      >
                        <span className="w-2 h-2 rounded-full bg-red-600 -ml-1 shrink-0" />
                        <div className="flex-1 h-[2px] bg-red-600/85" />
                        <span className="mr-1.5 px-1 rounded bg-red-600 text-white font-mono tabular-nums text-[10px] leading-tight">
                          {nowTime}
                        </span>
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

                    {/* Appointment Blocks */}
                    {positionedBlocks.map((block) => {
                      const appt = block.appointment;
                      const patient = patientMap.get(appt.patientId);
                      const isOverbooking = Boolean(appt.overbooking?.isOverbooking);
                      const isTele = isTeleconsultationAppointment(appt);
                      const movable = Boolean(onRequestReschedule) && canDragAppointment(appt);
                      const isBeingDragged = activeDrag?.appointment.id === appt.id;

                      const topPx =
                        ((block.startMinutes - startOffsetMinutes) / 60) *
                        CALENDAR_HOUR_HEIGHT_PX;
                      const durationMinutes = block.endMinutes - block.startMinutes;
                      const heightPx = Math.max(
                        28,
                        (durationMinutes / 60) * CALENDAR_HOUR_HEIGHT_PX
                      );
                      const isCompact = heightPx < 60;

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
                      const visibleFields = agendaPreferences.visibleFields;

                      const detailParts: string[] = [];
                      if (visibleFields.procedure) detailParts.push(procedureLabel);
                      if (visibleFields.professional) detailParts.push(prof.name);
                      if (visibleFields.status) {
                        detailParts.push(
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
                            height: `${Math.max(26, heightPx - 2)}px`,
                            left: `calc(${block.leftPercent}% + 3px)`,
                            width: `calc(${block.widthPercent}% - 6px)`,
                          }}
                          title={`${appt.startTime}–${appt.endTime} · ${
                            patient?.fullName ?? 'Paciente'
                          } · ${locationName} · ${procedureLabel} · ${prof.name} · ${
                            APPOINTMENT_STATUS_LABELS[appt.status]
                          }${isOverbooking ? ' · Encaixe' : ''}${
                            movable
                              ? ' · Arraste para reagendar ou clique para detalhes'
                              : ''
                          }`}
                          className={`absolute rounded-lg px-2 py-1 text-left transition-shadow overflow-hidden flex flex-col justify-start focus-visible:outline-2 focus-visible:outline-[#24677D] z-10 hover:z-20 shadow-2xs ${visual.cardClasses} ${
                            movable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                          } ${
                            isBeingDragged
                              ? 'opacity-40 border-2 border-dashed border-[#24677D]'
                              : isOverbooking
                                ? 'border-2 border-amber-500 ring-1 ring-amber-400/50'
                                : 'border'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 min-w-0">
                            <span className="inline-flex items-center gap-1 min-w-0">
                              {movable && (
                                <GripVertical
                                  className="w-3 h-3 opacity-50 shrink-0 hidden sm:inline"
                                  aria-hidden="true"
                                />
                              )}
                              {visibleFields.time && (
                                <span className="font-mono tabular-nums text-[11px] font-semibold truncate">
                                  {appt.startTime}–{appt.endTime}
                                </span>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1 shrink-0">
                              <span
                                aria-label={`Situação: ${visual.statusMeta.fullLabel}`}
                                title={`Situação: ${visual.statusMeta.fullLabel}`}
                                className="inline-flex items-center gap-0.5 px-1 rounded border border-current/20 bg-white/60 text-[10px] font-semibold leading-tight"
                              >
                                <span aria-hidden="true">{visual.statusMeta.symbol}</span>
                                {visibleFields.status && isCompact && (
                                  <span className="hidden sm:inline">{visual.statusMeta.shortLabel}</span>
                                )}
                              </span>
                              {isTele && (
                                <span
                                  title="Teleconsulta"
                                  className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-violet-900 bg-violet-100 border border-violet-300 rounded px-1 py-0 leading-tight shrink-0"
                                >
                                  <Video className="w-2.5 h-2.5" aria-hidden="true" />
                                  <span>Tele</span>
                                </span>
                              )}
                              {isOverbooking && (
                                <span className="text-[10px] font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded px-1 py-0 leading-tight shrink-0">
                                  Encaixe
                                </span>
                              )}
                            </span>
                          </div>

                          {visibleFields.patient && (
                            <div className="text-xs font-semibold truncate leading-snug">
                              {patient?.fullName ?? 'Paciente'}
                            </div>
                          )}

                          {visibleFields.location && (
                            <div className="inline-flex items-center gap-1 text-[10px] opacity-85 truncate leading-tight">
                              <MapPin className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">{locationName}</span>
                            </div>
                          )}

                          {!isCompact && detailParts.length > 0 && (
                            <div className="text-[11px] opacity-85 truncate leading-tight mt-0.5">
                              {detailParts.join(' · ')}
                            </div>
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
