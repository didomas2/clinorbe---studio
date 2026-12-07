import React from 'react';
import { AlertTriangle, Calendar, Clock } from 'lucide-react';
import { CALENDAR_HOUR_HEIGHT_PX } from '@/src/domain/appointmentCalendarLayout';
import { ActiveDragState, DragDropTargetPreview } from '@/src/hooks/useAppointmentDragDrop';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { Professional } from '@/src/types/models';

export function DragDropLanePreviewBlock({
  target,
  patientName,
  startOffsetMinutes,
  hourHeightPx = CALENDAR_HOUR_HEIGHT_PX,
}: {
  target: DragDropTargetPreview;
  patientName: string;
  startOffsetMinutes: number;
  hourHeightPx?: number;
}) {
  const topPx = ((target.startMinutes - startOffsetMinutes) / 60) * hourHeightPx;
  const durationMinutes = target.endMinutes - target.startMinutes;
  const heightPx = Math.max(24, (durationMinutes / 60) * hourHeightPx);

  return (
    <div
      style={{
        top: `${topPx + 1}px`,
        height: `${Math.max(22, heightPx - 2)}px`,
        left: '4px',
        right: '4px',
      }}
      className={`pointer-events-none absolute z-30 rounded-lg border-2 border-dashed px-2 py-1 overflow-hidden shadow-sm ${
        target.isNoOp
          ? 'border-slate-400 bg-slate-100/85 text-[#172B3A]'
          : target.hasConflict
            ? 'border-amber-600 bg-amber-50/90 text-amber-950'
            : 'border-[#24677D] bg-[#24677D]/15 text-[#142D40]'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="font-mono tabular-nums text-[10px] font-semibold truncate">
          {target.newStartTime}–{target.newEndTime}
        </span>
        <span className="text-[9px] font-semibold shrink-0">
          {target.isNoOp ? 'Posição atual' : target.hasConflict ? 'Encaixe' : 'Prévia'}
        </span>
      </div>
      <div className="text-[11px] font-semibold truncate leading-tight">{patientName}</div>
    </div>
  );
}

export function DragDropFloatingCard({
  activeDrag,
  professionals,
}: {
  activeDrag: ActiveDragState;
  professionals: Professional[];
}) {
  const { target, patientName, clientX, clientY } = activeDrag;
  const targetProf = target
    ? professionals.find((p) => p.id === target.targetProfessionalId)
    : undefined;

  return (
    <div
      style={{
        left: `${Math.min(window.innerWidth - 260, clientX + 14)}px`,
        top: `${Math.min(window.innerHeight - 110, clientY + 14)}px`,
      }}
      className={`pointer-events-none fixed z-50 w-60 rounded-lg border bg-white p-2.5 shadow-lg text-xs ${
        !target
          ? 'border-red-300'
          : target.hasConflict
            ? 'border-amber-500'
            : 'border-[#24677D]'
      }`}
    >
      <div className="font-semibold text-[#142D40] truncate">{patientName}</div>

      {target ? (
        <div className="mt-1 space-y-0.5">
          <div className="flex items-center gap-1.5 font-mono tabular-nums text-[11px] font-semibold text-[#24677D]">
            <Calendar className="w-3 h-3 shrink-0" />
            <span>{formatIsoDatePtBr(target.targetDate)}</span>
            <Clock className="w-3 h-3 shrink-0 ml-1" />
            <span>
              {target.newStartTime}–{target.newEndTime}
            </span>
          </div>
          {targetProf && (
            <div className="text-[11px] text-[#64748B] truncate">{targetProf.name}</div>
          )}
          {target.isNoOp ? (
            <div className="text-[10px] text-[#64748B]">Mesma posição original</div>
          ) : target.hasConflict ? (
            <div className="flex items-center gap-1 text-[10px] font-semibold text-amber-800 pt-0.5">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>Conflito no destino (exigirá encaixe)</span>
            </div>
          ) : (
            <div className="text-[10px] text-emerald-700 font-medium">Solte para confirmar</div>
          )}
        </div>
      ) : (
        <div className="mt-1 text-[11px] text-red-700">
          Solte sobre um horário válido da agenda (Esc para cancelar)
        </div>
      )}
    </div>
  );
}
