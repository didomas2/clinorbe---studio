import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  canDragAppointment,
  computeSnappedDropRange,
  getAppointmentDurationMinutes,
  hasEffectiveScheduleChange,
} from '@/src/domain/appointmentDragDrop';
import {
  findAppointmentConflicts,
  findPatientSimultaneousConflicts,
} from '@/src/domain/appointmentRules';
import { CALENDAR_HOUR_HEIGHT_PX } from '@/src/domain/appointmentCalendarLayout';
import { Appointment, Patient, Professional } from '@/src/types/models';

const DRAG_ACTIVATION_DISTANCE_PX = 6;
const AUTO_SCROLL_EDGE_PX = 56;
const AUTO_SCROLL_STEP_PX = 14;

export interface DragDropTargetPreview {
  targetDate: string;
  targetProfessionalId: string;
  newStartTime: string;
  newEndTime: string;
  startMinutes: number;
  endMinutes: number;
  isNoOp: boolean;
  hasConflict: boolean;
}

export interface DragRescheduleProposal {
  appointment: Appointment;
  targetDate: string;
  targetProfessionalId: string;
  newStartTime: string;
  newEndTime: string;
}

export interface ActiveDragState {
  appointment: Appointment;
  patientName: string;
  clientX: number;
  clientY: number;
  target: DragDropTargetPreview | null;
}

interface PendingPointerSession {
  appointment: Appointment;
  patientName: string;
  startX: number;
  startY: number;
  grabOffsetInBlockPx: number;
  activated: boolean;
  target: DragDropTargetPreview | null;
}

interface UseAppointmentDragDropParams {
  enabled?: boolean;
  appointments: Appointment[];
  allOrgAppointments: Appointment[];
  patients: Patient[];
  professionals: Professional[];
  organizationId: string;
  timezone: string;
  startOffsetMinutes: number;
  endOffsetMinutes: number;
  hourHeightPx?: number;
  onRequestReschedule: (proposal: DragRescheduleProposal) => void;
}

export function useAppointmentDragDrop({
  enabled = true,
  allOrgAppointments,
  patients,
  professionals,
  organizationId,
  timezone,
  startOffsetMinutes,
  endOffsetMinutes,
  hourHeightPx = CALENDAR_HOUR_HEIGHT_PX,
  onRequestReschedule,
}: UseAppointmentDragDropParams) {
  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);
  const sessionRef = useRef<PendingPointerSession | null>(null);
  const suppressNextClickRef = useRef(false);

  const latestDepsRef = useRef({
    allOrgAppointments,
    patients,
    professionals,
    organizationId,
    timezone,
    startOffsetMinutes,
    endOffsetMinutes,
    hourHeightPx,
    onRequestReschedule,
  });

  latestDepsRef.current = {
    allOrgAppointments,
    patients,
    professionals,
    organizationId,
    timezone,
    startOffsetMinutes,
    endOffsetMinutes,
    hourHeightPx,
    onRequestReschedule,
  };

  const evaluateDropTarget = useCallback(
    (
      clientX: number,
      clientY: number,
      appointment: Appointment,
      grabOffsetInBlockPx: number
    ): DragDropTargetPreview | null => {
      const deps = latestDepsRef.current;
      const elements = document.elementsFromPoint(clientX, clientY);
      const laneEl = elements.find(
        (el): el is HTMLElement =>
          el instanceof HTMLElement && el.dataset.dropLane === 'true'
      );

      if (!laneEl) return null;

      const targetDate = laneEl.dataset.laneDate;
      const rawProf = laneEl.dataset.laneProfessionalId;
      if (!targetDate) return null;

      const targetProfessionalId =
        rawProf && rawProf !== 'preserve' ? rawProf : appointment.professionalId;

      const rect = laneEl.getBoundingClientRect();
      const offsetYPx = clientY - rect.top - grabOffsetInBlockPx;
      const durationMinutes = getAppointmentDurationMinutes(appointment);

      const snapped = computeSnappedDropRange({
        offsetYPx,
        startOffsetMinutes: deps.startOffsetMinutes,
        endOffsetMinutes: deps.endOffsetMinutes,
        durationMinutes,
        hourHeightPx: deps.hourHeightPx,
      });

      if (!snapped) return null;

      const isNoOp = !hasEffectiveScheduleChange(appointment, {
        date: targetDate,
        startTime: snapped.startTime,
        endTime: snapped.endTime,
        professionalId: targetProfessionalId,
      });

      let hasConflict = false;
      if (!isNoOp) {
        const profConflicts = findAppointmentConflicts({
          candidate: {
            id: appointment.id,
            organizationId: deps.organizationId,
            patientId: appointment.patientId,
            professionalId: targetProfessionalId,
            date: targetDate,
            startTime: snapped.startTime,
            endTime: snapped.endTime,
            status: appointment.status,
          },
          existingAppointments: deps.allOrgAppointments,
          timezone: deps.timezone,
          patients: deps.patients,
          professionals: deps.professionals,
        });

        const patConflicts = findPatientSimultaneousConflicts({
          candidate: {
            id: appointment.id,
            organizationId: deps.organizationId,
            patientId: appointment.patientId,
            professionalId: targetProfessionalId,
            date: targetDate,
            startTime: snapped.startTime,
            endTime: snapped.endTime,
            status: appointment.status,
          },
          existingAppointments: deps.allOrgAppointments,
          timezone: deps.timezone,
          patients: deps.patients,
          professionals: deps.professionals,
        });

        hasConflict =
          profConflicts.appointments.length > 0 || patConflicts.appointments.length > 0;
      }

      return {
        targetDate,
        targetProfessionalId,
        newStartTime: snapped.startTime,
        newEndTime: snapped.endTime,
        startMinutes: snapped.startMinutes,
        endMinutes: snapped.endMinutes,
        isNoOp,
        hasConflict,
      };
    },
    []
  );

  const performAutoScroll = useCallback((clientX: number, clientY: number) => {
    const scrollContainers = document.querySelectorAll<HTMLElement>('[data-calendar-scroll="true"]');
    scrollContainers.forEach((container) => {
      const rect = container.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        if (clientX - rect.left < AUTO_SCROLL_EDGE_PX) {
          container.scrollLeft -= AUTO_SCROLL_STEP_PX;
        } else if (rect.right - clientX < AUTO_SCROLL_EDGE_PX) {
          container.scrollLeft += AUTO_SCROLL_STEP_PX;
        }
      }
    });

    if (clientY < AUTO_SCROLL_EDGE_PX) {
      window.scrollBy({ top: -AUTO_SCROLL_STEP_PX });
    } else if (window.innerHeight - clientY < AUTO_SCROLL_EDGE_PX) {
      window.scrollBy({ top: AUTO_SCROLL_STEP_PX });
    }
  }, []);

  const cleanupListeners = useCallback(() => {
    sessionRef.current = null;
    setActiveDrag(null);
  }, []);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const session = sessionRef.current;
      if (!session) return;

      const dist = Math.hypot(e.clientX - session.startX, e.clientY - session.startY);
      if (!session.activated && dist < DRAG_ACTIVATION_DISTANCE_PX) {
        return;
      }

      if (!session.activated) {
        session.activated = true;
        suppressNextClickRef.current = true;
      }

      performAutoScroll(e.clientX, e.clientY);

      const target = evaluateDropTarget(
        e.clientX,
        e.clientY,
        session.appointment,
        session.grabOffsetInBlockPx
      );
      session.target = target;

      setActiveDrag({
        appointment: session.appointment,
        patientName: session.patientName,
        clientX: e.clientX,
        clientY: e.clientY,
        target,
      });
    };

    const handlePointerUp = () => {
      const session = sessionRef.current;
      if (!session) return;

      const wasActivated = session.activated;
      const finalTarget = session.target;
      const appointment = session.appointment;

      cleanupListeners();

      if (wasActivated) {
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);

        if (finalTarget && !finalTarget.isNoOp) {
          latestDepsRef.current.onRequestReschedule({
            appointment,
            targetDate: finalTarget.targetDate,
            targetProfessionalId: finalTarget.targetProfessionalId,
            newStartTime: finalTarget.newStartTime,
            newEndTime: finalTarget.newEndTime,
          });
        }
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sessionRef.current) {
        e.preventDefault();
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
        cleanupListeners();
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [cleanupListeners, evaluateDropTarget, performAutoScroll]);

  const handleAppointmentPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>, appointment: Appointment, patientName: string) => {
      if (!enabled) return;
      // Reliable desktop mouse/pen drag; preserve smooth touch scrolling on mobile devices
      if (e.button !== 0 || e.pointerType === 'touch') return;
      if (!canDragAppointment(appointment)) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const grabOffsetInBlockPx = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

      suppressNextClickRef.current = false;
      sessionRef.current = {
        appointment,
        patientName,
        startX: e.clientX,
        startY: e.clientY,
        grabOffsetInBlockPx,
        activated: false,
        target: null,
      };
    },
    [enabled]
  );

  const shouldSuppressClick = useCallback(() => suppressNextClickRef.current, []);

  return {
    activeDrag,
    handleAppointmentPointerDown,
    shouldSuppressClick,
  };
}
