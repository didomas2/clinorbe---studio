import { getWeekdayKeyFromIsoDate, isValidCivilDate } from '@/src/lib/date';
import type {
  AbsenceRecord,
  Appointment,
  CareRoom,
  EntityId,
  ProfessionalScheduleVersion,
  ResourceReservation,
  ScheduleVersionSlot,
  ServiceLocation,
  SharedResource,
  TravelBufferRule,
} from '@/src/types/models';

export function parseHhMmToMinutes(time: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!match) return Number.NaN;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return Number.NaN;
  return hh * 60 + mm;
}

export function timeIntervalsOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const a1 = parseHhMmToMinutes(startA);
  const a2 = parseHhMmToMinutes(endA);
  const b1 = parseHhMmToMinutes(startB);
  const b2 = parseHhMmToMinutes(endB);
  if (Number.isNaN(a1) || Number.isNaN(a2) || Number.isNaN(b1) || Number.isNaN(b2)) {
    return false;
  }
  return a1 < b2 && b1 < a2;
}

/**
 * HT-BUG-009: Calcula o pico REAL de reservas simultâneas dentro do intervalo candidato
 * utilizando sweep-line sobre intervalos semiabertos [início, fim).
 * Horários adjacentes (ex.: 08:00–09:00 e 09:00–10:00) NÃO se sobrepõem.
 * Retorna o pico de reservas simultâneas JÁ existentes durante a janela candidata
 * e o pico total caso a nova reserva seja incluída.
 */
export function calculatePeakSimultaneousReservations(
  candidate: { startTime: string; endTime: string },
  existingOverlapping: readonly { startTime: string; endTime: string }[]
): { peakExistingDuringCandidate: number; peakWithCandidate: number } {
  const cStart = parseHhMmToMinutes(candidate.startTime);
  const cEnd = parseHhMmToMinutes(candidate.endTime);
  if (Number.isNaN(cStart) || Number.isNaN(cEnd) || cEnd <= cStart) {
    return { peakExistingDuringCandidate: 0, peakWithCandidate: 0 };
  }

  type SweepEvent = { minute: number; delta: 1 | -1 };
  const events: SweepEvent[] = [];

  for (const item of existingOverlapping) {
    const s = parseHhMmToMinutes(item.startTime);
    const e = parseHhMmToMinutes(item.endTime);
    if (Number.isNaN(s) || Number.isNaN(e) || e <= s) continue;
    // Recorta à janela do candidato para medir concorrência estritamente durante o candidato
    const clippedStart = Math.max(cStart, s);
    const clippedEnd = Math.min(cEnd, e);
    if (clippedStart < clippedEnd) {
      events.push({ minute: clippedStart, delta: 1 });
      events.push({ minute: clippedEnd, delta: -1 });
    }
  }

  // Em caso de empate de minuto, processa términos (-1) ANTES de inícios (+1)
  // para garantir que intervalos adjacentes [08:00,09:00) e [09:00,10:00) nunca somem.
  events.sort((a, b) => (a.minute !== b.minute ? a.minute - b.minute : a.delta - b.delta));

  let active = 0;
  let peakExisting = 0;
  for (const ev of events) {
    active += ev.delta;
    if (active > peakExisting) {
      peakExisting = active;
    }
  }

  return {
    peakExistingDuringCandidate: peakExisting,
    peakWithCandidate: peakExisting + 1,
  };
}

export interface RoomConflictResult {
  hasConflict: boolean;
  currentConcurrentCount: number;
  maxAllowed: number;
  conflictingReservations: ResourceReservation[];
  message?: string;
}

/**
 * Conflito independente de sala exclusiva ou compartilhada (HT-BUG-009):
 * bloqueia qualquer sobreposição acima da capacidade simultânea real,
 * mesmo entre profissionais distintos e MESMO que o encaixe (overbooking) profissional tenha sido autorizado.
 */
export function checkRoomReservationConflicts(input: {
  room: CareRoom;
  date: string;
  startTime: string;
  endTime: string;
  existingReservations: readonly ResourceReservation[];
  ignoreReservationId?: EntityId;
  ignoreAppointmentId?: EntityId;
}): RoomConflictResult {
  const maxAllowed = input.room.exclusive ? 1 : Math.max(1, Math.floor(input.room.capacity || 1));

  if (!input.room.active) {
    return {
      hasConflict: true,
      currentConcurrentCount: 0,
      maxAllowed,
      conflictingReservations: [],
      message: `A sala "${input.room.name}" está inativa e não aceita novas reservas.`,
    };
  }

  const activeOverlaps = input.existingReservations.filter((res) => {
    if (res.status !== 'reservado') return false;
    if (res.roomId !== input.room.id) return false;
    if (res.date !== input.date) return false;
    if (input.ignoreReservationId && res.id === input.ignoreReservationId) return false;
    if (input.ignoreAppointmentId && res.appointmentId === input.ignoreAppointmentId) return false;
    return timeIntervalsOverlap(input.startTime, input.endTime, res.startTime, res.endTime);
  });

  const { peakExistingDuringCandidate, peakWithCandidate } = calculatePeakSimultaneousReservations(
    { startTime: input.startTime, endTime: input.endTime },
    activeOverlaps
  );

  if (peakWithCandidate > maxAllowed) {
    return {
      hasConflict: true,
      currentConcurrentCount: peakExistingDuringCandidate,
      maxAllowed,
      conflictingReservations: activeOverlaps,
      message: `Conflito físico de sala: "${input.room.name}" já atingiu o limite de ${maxAllowed} reserva(s) simultânea(s) neste horário. Encaixe profissional não libera conflito exclusivo de sala.`,
    };
  }

  return {
    hasConflict: false,
    currentConcurrentCount: peakExistingDuringCandidate,
    maxAllowed,
    conflictingReservations: activeOverlaps,
  };
}

export interface ResourceConflictResult {
  hasConflict: boolean;
  currentConcurrentCount: number;
  maxAllowed: number;
  conflictingReservations: ResourceReservation[];
  message?: string;
}

/**
 * Valida reservas para recursos reserváveis exclusivos (capacidade 1) ou compartilháveis (capacidade N).
 * HT-BUG-009: calcula o pico REAL de reservas simultâneas via sweep-line (sem contar horários adjacentes).
 */
export function checkSharedResourceConflicts(input: {
  resource: SharedResource;
  date: string;
  startTime: string;
  endTime: string;
  existingReservations: readonly ResourceReservation[];
  ignoreReservationId?: EntityId;
  ignoreAppointmentId?: EntityId;
}): ResourceConflictResult {
  const maxAllowed = input.resource.exclusive
    ? 1
    : Math.max(1, Math.floor(input.resource.maxConcurrentReservations || 1));

  if (!input.resource.active) {
    return {
      hasConflict: true,
      currentConcurrentCount: 0,
      maxAllowed,
      conflictingReservations: [],
      message: `O recurso "${input.resource.name}" está inativo e não aceita novas reservas.`,
    };
  }

  const overlapping = input.existingReservations.filter((res) => {
    if (res.status !== 'reservado') return false;
    if (res.resourceId !== input.resource.id) return false;
    if (res.date !== input.date) return false;
    if (input.ignoreReservationId && res.id === input.ignoreReservationId) return false;
    if (input.ignoreAppointmentId && res.appointmentId === input.ignoreAppointmentId) return false;
    return timeIntervalsOverlap(input.startTime, input.endTime, res.startTime, res.endTime);
  });

  const { peakExistingDuringCandidate, peakWithCandidate } = calculatePeakSimultaneousReservations(
    { startTime: input.startTime, endTime: input.endTime },
    overlapping
  );

  if (peakWithCandidate > maxAllowed) {
    return {
      hasConflict: true,
      currentConcurrentCount: peakExistingDuringCandidate,
      maxAllowed,
      conflictingReservations: overlapping,
      message: input.resource.exclusive
        ? `Conflito de recurso exclusivo: "${input.resource.name}" já está reservado neste intervalo. Encaixe profissional não libera conflito de recurso exclusivo.`
        : `Capacidade esgotada para o recurso compartilhável "${input.resource.name}": pico de ${peakWithCandidate}/${maxAllowed} reserva(s) simultânea(s) neste horário.`,
    };
  }

  return {
    hasConflict: false,
    currentConcurrentCount: peakExistingDuringCandidate,
    maxAllowed,
    conflictingReservations: overlapping,
  };
}

export interface TravelBufferConflictDetail {
  conflictingAppointmentId: EntityId;
  otherLocationId: EntityId;
  otherLocationName: string;
  requiredBufferMinutes: number;
  actualGapMinutes: number;
  message: string;
}

/**
 * Valida conflitos multiunidade e tempo mínimo manual de deslocamento do mesmo profissional
 * entre dois locais distintos no mesmo dia (zero dependência de API externa de mapas).
 */
export function checkProfessionalMultiUnitAndTravelConflicts(input: {
  professionalId: EntityId;
  serviceLocationId: EntityId;
  date: string;
  startTime: string;
  endTime: string;
  appointments: readonly Appointment[];
  locations: readonly ServiceLocation[];
  travelRules: readonly TravelBufferRule[];
  ignoreAppointmentId?: EntityId;
}): {
  hasDirectOverlap: boolean;
  directOverlapAppointmentIds: EntityId[];
  travelConflicts: TravelBufferConflictDetail[];
} {
  const newStart = parseHhMmToMinutes(input.startTime);
  const newEnd = parseHhMmToMinutes(input.endTime);
  if (Number.isNaN(newStart) || Number.isNaN(newEnd)) {
    return { hasDirectOverlap: false, directOverlapAppointmentIds: [], travelConflicts: [] };
  }

  const locationById = new Map(input.locations.map((l) => [l.id, l]));
  const directOverlapAppointmentIds: EntityId[] = [];
  const travelConflicts: TravelBufferConflictDetail[] = [];

  const sameDayProfAppointments = input.appointments.filter((appt) => {
    if (appt.professionalId !== input.professionalId) return false;
    if (appt.date !== input.date) return false;
    if (appt.status === 'cancelado') return false;
    if (input.ignoreAppointmentId && appt.id === input.ignoreAppointmentId) return false;
    return true;
  });

  const findRuleMinutes = (fromId: EntityId, toId: EntityId): number => {
    const matched = input.travelRules.find(
      (r) =>
        r.active &&
        ((r.fromLocationId === fromId && r.toLocationId === toId) ||
          (r.bidirectional && r.fromLocationId === toId && r.toLocationId === fromId))
    );
    return matched ? Math.max(0, matched.bufferMinutes) : 0;
  };

  for (const appt of sameDayProfAppointments) {
    const otherStart = parseHhMmToMinutes(appt.startTime);
    const otherEnd = parseHhMmToMinutes(appt.endTime);
    if (Number.isNaN(otherStart) || Number.isNaN(otherEnd)) continue;

    // Sobreposição direta do mesmo profissional (mesmo ou outro local)
    if (newStart < otherEnd && otherStart < newEnd) {
      directOverlapAppointmentIds.push(appt.id);
      continue;
    }

    if (!appt.serviceLocationId || appt.serviceLocationId === input.serviceLocationId) {
      continue;
    }

    // Verifica regra manual de deslocamento entre os dois locais
    const isBefore = newEnd <= otherStart;
    const fromId = isBefore ? input.serviceLocationId : appt.serviceLocationId;
    const toId = isBefore ? appt.serviceLocationId : input.serviceLocationId;
    const requiredBuffer = findRuleMinutes(fromId, toId);
    if (requiredBuffer <= 0) continue;

    const actualGap = isBefore ? otherStart - newEnd : newStart - otherEnd;
    if (actualGap < requiredBuffer) {
      const otherName =
        locationById.get(appt.serviceLocationId)?.name ?? 'outro local de atendimento';
      travelConflicts.push({
        conflictingAppointmentId: appt.id,
        otherLocationId: appt.serviceLocationId,
        otherLocationName: otherName,
        requiredBufferMinutes: requiredBuffer,
        actualGapMinutes: actualGap,
        message: `Tempo de deslocamento insuficiente entre locais: intervalo de ${actualGap} min para deslocamento até/desde "${otherName}" (mínimo configurado: ${requiredBuffer} min).`,
      });
    }
  }

  return {
    hasDirectOverlap: directOverlapAppointmentIds.length > 0,
    directOverlapAppointmentIds,
    travelConflicts,
  };
}

function diffDaysCivil(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

/**
 * Resolve a versão de escala vigente para um profissional em uma data específica,
 * preservando integralmente versões históricas anteriores.
 */
export function resolveProfessionalScheduleForDate(input: {
  professionalId: EntityId;
  date: string;
  scheduleVersions: readonly ProfessionalScheduleVersion[];
}): {
  version: ProfessionalScheduleVersion | null;
  slots: ScheduleVersionSlot[];
  blockedByException: boolean;
  exceptionReason?: string;
} {
  if (!isValidCivilDate(input.date)) {
    return { version: null, slots: [], blockedByException: false };
  }

  const eligible = input.scheduleVersions
    .filter((v) => {
      if (v.professionalId !== input.professionalId) return false;
      if (input.date < v.effectiveFrom) return false;
      if (v.effectiveTo && input.date > v.effectiveTo) return false;
      return true;
    })
    .sort((a, b) => b.versionNumber - a.versionNumber);

  const version = eligible[0] ?? null;
  if (!version) {
    return { version: null, slots: [], blockedByException: false };
  }

  // Verifica exceção específica na data
  const dateException = version.exceptions.find((e) => e.date === input.date);
  if (dateException) {
    if (!dateException.available) {
      return {
        version,
        slots: [],
        blockedByException: true,
        exceptionReason: dateException.reason ?? 'Exceção de indisponibilidade na escala.',
      };
    }
    if (dateException.startTime && dateException.endTime && dateException.serviceLocationId) {
      return {
        version,
        slots: [
          {
            id: dateException.id,
            weekday: getWeekdayKeyFromIsoDate(input.date),
            startTime: dateException.startTime,
            endTime: dateException.endTime,
            serviceLocationId: dateException.serviceLocationId,
            roomId: dateException.roomId,
            label: dateException.reason ?? 'Exceção extraordinária de escala',
          },
        ],
        blockedByException: false,
      };
    }
  }

  // Escala quinzenal: ativa apenas em semanas pares desde a data-âncora
  if (version.recurrence === 'quinzenal') {
    const anchor = version.biweeklyAnchorDate || version.effectiveFrom;
    const daysDiff = diffDaysCivil(anchor, input.date);
    const weekIndex = Math.floor(daysDiff / 7);
    if (Math.abs(weekIndex) % 2 !== 0) {
      return { version, slots: [], blockedByException: false };
    }
  }

  const weekday = getWeekdayKeyFromIsoDate(input.date);
  const matchingSlots = version.slots.filter((s) => s.weekday === weekday);

  return {
    version,
    slots: matchingSlots,
    blockedByException: false,
  };
}

/**
 * Identifica consultas existentes impactadas por uma ausência administrativa
 * sem cancelá-las automaticamente.
 */
export function findAppointmentsImpactedByAbsence(input: {
  absence: Pick<
    AbsenceRecord,
    'personKind' | 'personId' | 'startDate' | 'endDate' | 'allDay' | 'startTime' | 'endTime'
  >;
  appointments: readonly Appointment[];
}): Appointment[] {
  if (input.absence.personKind !== 'professional') {
    return [];
  }

  return input.appointments
    .filter((appt) => {
      if (appt.professionalId !== input.absence.personId) return false;
      if (appt.status === 'cancelado' || appt.status === 'concluido') return false;
      if (appt.date < input.absence.startDate || appt.date > input.absence.endDate) return false;
      if (input.absence.allDay || !input.absence.startTime || !input.absence.endTime) {
        return true;
      }
      return timeIntervalsOverlap(
        appt.startTime,
        appt.endTime,
        input.absence.startTime,
        input.absence.endTime
      );
    })
    .sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`));
}

/**
 * Avalia inativação segura de sala ou unidade:
 * sempre preserva histórico de agendamentos e reservas passadas.
 */
export function analyzeLocationOrRoomInactivation(input: {
  entityKind: 'location' | 'room';
  entityId: EntityId;
  todayIso: string;
  appointments: readonly Appointment[];
  reservations: readonly ResourceReservation[];
}): {
  historicalRecordsCount: number;
  futureReservationsCount: number;
  preservesHistoryNotice: string;
} {
  const matchingAppointments = input.appointments.filter((a) =>
    input.entityKind === 'location'
      ? a.serviceLocationId === input.entityId
      : a.roomId === input.entityId
  );
  const matchingReservations = input.reservations.filter((r) =>
    input.entityKind === 'location'
      ? r.serviceLocationId === input.entityId
      : r.roomId === input.entityId
  );
  const futureReservations = matchingReservations.filter(
    (r) => r.status === 'reservado' && r.date >= input.todayIso
  );

  return {
    historicalRecordsCount: matchingAppointments.length + matchingReservations.length,
    futureReservationsCount: futureReservations.length,
    preservesHistoryNotice:
      'A inativação bloqueia novas reservas/agendamentos neste local/sala e preserva integralmente o histórico existente.',
  };
}

export interface AppointmentResourceSyncInput {
  organizationId: EntityId;
  clinicId?: EntityId;
  appointmentId: EntityId;
  professionalId: EntityId;
  date: string;
  startTime: string;
  endTime: string;
  status: Appointment['status'];
  serviceLocationId?: EntityId;
  roomId?: EntityId;
  reservedResourceIds?: EntityId[];
  teamId?: EntityId;
  nowIso: string;
  generateId: () => EntityId;
  appointments: readonly Appointment[];
  locations: readonly ServiceLocation[];
  rooms: readonly CareRoom[];
  resources: readonly SharedResource[];
  existingReservations: readonly ResourceReservation[];
  travelRules: readonly TravelBufferRule[];
}

export interface AppointmentResourceSyncResult {
  ok: boolean;
  error?: string;
  nextReservations?: ResourceReservation[];
}

/**
 * HT-BUG-008: Sincroniza de forma atômica reservas de sala e equipamentos vinculadas a um agendamento
 * (criação, edição, reagendamento, cancelamento e reativação).
 * - Valida local ativo, sala (exclusiva ou compartilhada), recursos compartilháveis (pico simultâneo real)
 *   e intervalo de deslocamento entre unidades.
 * - Um encaixe profissional autorizado NUNCA libera conflito de sala ou recurso exclusivo.
 * - Evita reservas órfãs e escritas parciais: em caso de qualquer conflito, aborta antes de persistir.
 */
export function validateAndPlanAppointmentResourceSync(
  input: AppointmentResourceSyncInput
): AppointmentResourceSyncResult {
  const orgId = input.organizationId;
  const linkedReservations = input.existingReservations.filter(
    (r) => r.organizationId === orgId && r.appointmentId === input.appointmentId
  );

  // Cancelamento: libera reservas ativas vinculadas ao agendamento preservando histórico
  if (input.status === 'cancelado') {
    const nextReservations = input.existingReservations.map((r) => {
      if (r.organizationId === orgId && r.appointmentId === input.appointmentId && r.status === 'reservado') {
        return { ...r, status: 'cancelado' as const, updatedAt: input.nowIso };
      }
      return r;
    });
    return { ok: true, nextReservations };
  }

  const uniqueResourceIds = Array.from(
    new Set((input.reservedResourceIds ?? []).filter((id) => Boolean(id)))
  );
  const requestedRoomId = input.roomId || undefined;
  let resolvedLocationId = input.serviceLocationId || undefined;

  // Resolve local a partir da sala/recurso caso não informado explicitamente
  if (!resolvedLocationId && requestedRoomId) {
    const foundRoom = input.rooms.find((r) => r.id === requestedRoomId && r.organizationId === orgId);
    if (foundRoom) resolvedLocationId = foundRoom.serviceLocationId;
  }
  if (!resolvedLocationId && uniqueResourceIds.length > 0) {
    const foundRes = input.resources.find(
      (r) => r.id === uniqueResourceIds[0] && r.organizationId === orgId
    );
    if (foundRes) resolvedLocationId = foundRes.serviceLocationId;
  }

  if (resolvedLocationId) {
    const loc = input.locations.find(
      (l) => l.id === resolvedLocationId && l.organizationId === orgId
    );
    if (!loc) {
      return { ok: false, error: 'Local de atendimento selecionado não pertence à organização ativa.' };
    }
    if (input.clinicId && loc.clinicId && loc.clinicId !== input.clinicId) {
      return {
        ok: false,
        error: `O local de atendimento "${loc.name}" não pertence ao escopo autorizado da clínica ativa.`,
      };
    }
    if (!loc.active) {
      return {
        ok: false,
        error: `O local de atendimento "${loc.name}" está inativo e não aceita novos agendamentos.`,
      };
    }

    // Valida regra manual de deslocamento do mesmo profissional entre unidades diferentes
    const travelCheck = checkProfessionalMultiUnitAndTravelConflicts({
      professionalId: input.professionalId,
      serviceLocationId: resolvedLocationId,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      appointments: input.appointments,
      locations: input.locations,
      travelRules: input.travelRules,
      ignoreAppointmentId: input.appointmentId,
    });
    if (travelCheck.travelConflicts.length > 0) {
      return { ok: false, error: travelCheck.travelConflicts[0].message };
    }
  }

  const orgReservations = input.existingReservations.filter((r) => r.organizationId === orgId);

  // Valida conflito de sala (independente de encaixe profissional autorizado)
  if (requestedRoomId) {
    const room = input.rooms.find((r) => r.id === requestedRoomId && r.organizationId === orgId);
    if (!room) {
      return { ok: false, error: 'Sala selecionada não pertence à organização ativa.' };
    }
    const roomCheck = checkRoomReservationConflicts({
      room,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      existingReservations: orgReservations,
      ignoreAppointmentId: input.appointmentId,
    });
    if (roomCheck.hasConflict) {
      return { ok: false, error: roomCheck.message };
    }
  }

  // Valida conflito / pico simultâneo de cada equipamento/recurso solicitado
  for (const resId of uniqueResourceIds) {
    const resource = input.resources.find((r) => r.id === resId && r.organizationId === orgId);
    if (!resource) {
      return { ok: false, error: 'Recurso reservável selecionado não pertence à organização ativa.' };
    }
    const resCheck = checkSharedResourceConflicts({
      resource,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      existingReservations: orgReservations,
      ignoreAppointmentId: input.appointmentId,
    });
    if (resCheck.hasConflict) {
      return { ok: false, error: resCheck.message };
    }
  }

  // Se o agendamento não usa sala nem recurso, apenas cancela reservas antigas vinculadas (se houver)
  if (!requestedRoomId && uniqueResourceIds.length === 0) {
    if (linkedReservations.length === 0) {
      return { ok: true, nextReservations: [...input.existingReservations] };
    }
    const nextReservations = input.existingReservations.map((r) =>
      r.organizationId === orgId && r.appointmentId === input.appointmentId && r.status === 'reservado'
        ? { ...r, status: 'cancelado' as const, updatedAt: input.nowIso }
        : r
    );
    return { ok: true, nextReservations };
  }

  const targetStatus = input.status === 'concluido' ? ('liberado' as const) : ('reservado' as const);
  const desiredSpecs: Array<{ roomId?: EntityId; resourceId?: EntityId }> = [];
  if (requestedRoomId) {
    desiredSpecs.push({ roomId: requestedRoomId });
  }
  for (const resId of uniqueResourceIds) {
    desiredSpecs.push({ resourceId: resId });
  }

  const usedExistingIds = new Set<EntityId>();
  const createdOrUpdated: ResourceReservation[] = [];

  for (const spec of desiredSpecs) {
    const match = linkedReservations.find(
      (r) =>
        !usedExistingIds.has(r.id) &&
        (r.roomId || undefined) === spec.roomId &&
        (r.resourceId || undefined) === spec.resourceId
    );
    if (match) {
      usedExistingIds.add(match.id);
      createdOrUpdated.push({
        ...match,
        serviceLocationId: resolvedLocationId || match.serviceLocationId,
        professionalId: input.professionalId,
        teamId: input.teamId,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        status: targetStatus,
        updatedAt: input.nowIso,
      });
    } else {
      createdOrUpdated.push({
        id: input.generateId(),
        organizationId: orgId,
        appointmentId: input.appointmentId,
        serviceLocationId: resolvedLocationId || '',
        roomId: spec.roomId,
        resourceId: spec.resourceId,
        professionalId: input.professionalId,
        teamId: input.teamId,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        status: targetStatus,
        notes: 'Reserva sincronizada automaticamente com agendamento.',
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      });
    }
  }

  const updatedById = new Map(createdOrUpdated.map((r) => [r.id, r]));
  const nextReservations: ResourceReservation[] = input.existingReservations.map((r) => {
    const replacement = updatedById.get(r.id);
    if (replacement) return replacement;
    if (
      r.organizationId === orgId &&
      r.appointmentId === input.appointmentId &&
      r.status === 'reservado'
    ) {
      return { ...r, status: 'cancelado' as const, updatedAt: input.nowIso };
    }
    return r;
  });

  for (const item of createdOrUpdated) {
    if (!input.existingReservations.some((r) => r.id === item.id)) {
      nextReservations.push(item);
    }
  }

  return { ok: true, nextReservations };
}
