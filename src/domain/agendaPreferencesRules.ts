// ============================================================================
// CLINORBE — REGRAS DE PREFERÊNCIAS, LOCAIS, CORES E CARTÕES DA AGENDA
// HT-DEV-CZ-I002 (V0.12.11 — CZ-005, CZ-006, CZ-008)
// ============================================================================

import { APPOINTMENT_BLOCK_STATUS_CLASSES } from '@/src/domain/appointmentCalendarLayout';
import type {
  AgendaColorMode,
  AgendaDisplayPreferences,
  AgendaPaletteKey,
  AgendaViewPreference,
  AgendaVisibleFields,
  Appointment,
  AppointmentStatus,
  AppointmentType,
  Clinic,
  EntityId,
  Professional,
  ServiceLocation,
  UserWorkspacePreference,
} from '@/src/types/models';

export type CalendarViewMode = 'daily_calendar' | 'weekly_calendar' | 'monthly_calendar';

export const DEFAULT_AGENDA_VIEW_PREFERENCE: AgendaViewPreference = 'week';

export const DEFAULT_AGENDA_VISIBLE_FIELDS: Readonly<AgendaVisibleFields> = Object.freeze({
  time: true,
  patient: true,
  location: true,
  procedure: true,
  professional: true,
  status: true,
});

export const DEFAULT_AGENDA_DISPLAY_PREFERENCES: Readonly<AgendaDisplayPreferences> = Object.freeze({
  selectedLocationId: 'all',
  colorBy: 'status',
  colorOverrides: {},
  visibleFields: { ...DEFAULT_AGENDA_VISIBLE_FIELDS },
});

export const AGENDA_COLOR_MODE_LABELS: Record<AgendaColorMode, string> = {
  status: 'Situação do atendimento',
  location: 'Local de atendimento',
  type: 'Tipo de atendimento',
  professional: 'Profissional',
};

export interface AgendaPaletteVisual {
  key: AgendaPaletteKey;
  label: string;
  cardClass: string;
  swatchClass: string;
}

export const AGENDA_PALETTE: Record<AgendaPaletteKey, AgendaPaletteVisual> = {
  slate: {
    key: 'slate',
    label: 'Ardósia',
    cardClass: 'bg-slate-100/95 text-[#172B3A] border-slate-300 border-l-[3px] border-l-slate-500 hover:bg-slate-100',
    swatchClass: 'bg-slate-500',
  },
  teal: {
    key: 'teal',
    label: 'Azul-petróleo',
    cardClass: 'bg-teal-50/95 text-[#142D40] border-teal-300 border-l-[3px] border-l-[#24677D] hover:bg-teal-100/70',
    swatchClass: 'bg-[#24677D]',
  },
  emerald: {
    key: 'emerald',
    label: 'Verde clínico',
    cardClass: 'bg-emerald-50/95 text-emerald-950 border-emerald-300 border-l-[3px] border-l-emerald-600 hover:bg-emerald-100/70',
    swatchClass: 'bg-emerald-600',
  },
  sky: {
    key: 'sky',
    label: 'Azul claro',
    cardClass: 'bg-sky-50/95 text-[#142D40] border-sky-300 border-l-[3px] border-l-sky-600 hover:bg-sky-100/70',
    swatchClass: 'bg-sky-600',
  },
  amber: {
    key: 'amber',
    label: 'Âmbar',
    cardClass: 'bg-amber-50/90 text-amber-950 border-amber-300 border-l-[3px] border-l-amber-600 hover:bg-amber-100/70',
    swatchClass: 'bg-amber-600',
  },
  indigo: {
    key: 'indigo',
    label: 'Índigo',
    cardClass: 'bg-indigo-50/90 text-indigo-950 border-indigo-300 border-l-[3px] border-l-indigo-600 hover:bg-indigo-100/70',
    swatchClass: 'bg-indigo-600',
  },
  rose: {
    key: 'rose',
    label: 'Bordô discreto',
    cardClass: 'bg-rose-50/90 text-rose-950 border-rose-300 border-l-[3px] border-l-rose-600 hover:bg-rose-100/70',
    swatchClass: 'bg-rose-600',
  },
  violet: {
    key: 'violet',
    label: 'Violeta',
    cardClass: 'bg-violet-50/90 text-violet-950 border-violet-300 border-l-[3px] border-l-violet-600 hover:bg-violet-100/70',
    swatchClass: 'bg-violet-600',
  },
};

export const AGENDA_PALETTE_KEYS: readonly AgendaPaletteKey[] = [
  'teal',
  'sky',
  'emerald',
  'indigo',
  'amber',
  'violet',
  'rose',
  'slate',
];

export const DEFAULT_TYPE_PALETTE_KEYS: Record<AppointmentType, AgendaPaletteKey> = {
  consulta: 'teal',
  avaliacao: 'sky',
  retorno: 'emerald',
  procedimento: 'indigo',
  cirurgia: 'rose',
  pos_operatorio: 'amber',
  teleconsulta: 'violet',
};

export const DEFAULT_STATUS_PALETTE_KEYS: Record<AppointmentStatus, AgendaPaletteKey> = {
  agendado: 'slate',
  confirmado: 'emerald',
  em_atendimento: 'sky',
  concluido: 'teal',
  cancelado: 'rose',
  nao_compareceu: 'amber',
};

/**
 * Símbolos e rótulos independentes de cor para garantir identificação acessível da situação
 * mesmo quando o modo de coloração estiver por local, tipo ou profissional.
 */
export const APPOINTMENT_STATUS_NON_COLOR_META: Record<
  AppointmentStatus,
  { symbol: string; shortLabel: string; fullLabel: string }
> = {
  agendado: { symbol: '○', shortLabel: 'Agend.', fullLabel: 'Agendado' },
  confirmado: { symbol: '✓', shortLabel: 'Confirm.', fullLabel: 'Confirmado' },
  em_atendimento: { symbol: '▶', shortLabel: 'Em atend.', fullLabel: 'Em atendimento' },
  concluido: { symbol: '✓✓', shortLabel: 'Concl.', fullLabel: 'Concluído' },
  cancelado: { symbol: '✕', shortLabel: 'Canc.', fullLabel: 'Cancelado' },
  nao_compareceu: { symbol: '!', shortLabel: 'Faltou', fullLabel: 'Não compareceu' },
};

export const CLINIC_DEFAULT_LOCATION_COLOR_KEY = '__clinic_default__';

export function isValidAgendaViewPreference(value: unknown): value is AgendaViewPreference {
  return value === 'day' || value === 'week' || value === 'month';
}

export function isValidAgendaColorMode(value: unknown): value is AgendaColorMode {
  return value === 'status' || value === 'location' || value === 'type' || value === 'professional';
}

export function isValidAgendaPaletteKey(value: unknown): value is AgendaPaletteKey {
  return typeof value === 'string' && value in AGENDA_PALETTE;
}

/**
 * Converte a preferência salva para o modo de visualização da Agenda.
 * Sem preferência explícita válida, assume sempre a visualização semanal (`weekly_calendar`).
 */
export function resolveAgendaCalendarViewMode(
  preference?: Pick<UserWorkspacePreference, 'defaultAgendaView'> | null
): CalendarViewMode {
  const pref = preference?.defaultAgendaView;
  if (pref === 'day') return 'daily_calendar';
  if (pref === 'month') return 'monthly_calendar';
  return 'weekly_calendar';
}

export function calendarViewModeToPreference(mode: CalendarViewMode): AgendaViewPreference {
  if (mode === 'daily_calendar') return 'day';
  if (mode === 'monthly_calendar') return 'month';
  return 'week';
}

/**
 * Normaliza os campos visíveis garantindo preservação da identificação essencial
 * (horário e paciente permanecem sempre visíveis para evitar cartões vazios ou ambíguos).
 */
export function normalizeAgendaVisibleFields(
  input?: Partial<AgendaVisibleFields> | null
): AgendaVisibleFields {
  return {
    time: true,
    patient: true,
    location: input?.location !== undefined ? Boolean(input.location) : DEFAULT_AGENDA_VISIBLE_FIELDS.location,
    procedure: input?.procedure !== undefined ? Boolean(input.procedure) : DEFAULT_AGENDA_VISIBLE_FIELDS.procedure,
    professional:
      input?.professional !== undefined
        ? Boolean(input.professional)
        : DEFAULT_AGENDA_VISIBLE_FIELDS.professional,
    status: input?.status !== undefined ? Boolean(input.status) : DEFAULT_AGENDA_VISIBLE_FIELDS.status,
  };
}

export function normalizeAgendaColorOverrides(
  input?: Record<string, unknown> | null
): Record<string, AgendaPaletteKey> {
  if (!input || typeof input !== 'object') return {};
  const result: Record<string, AgendaPaletteKey> = {};
  for (const [key, val] of Object.entries(input)) {
    const cleanKey = key.trim();
    if (cleanKey && isValidAgendaPaletteKey(val)) {
      result[cleanKey] = val;
    }
  }
  return result;
}

export function resolveAgendaDisplayPreferences(
  preference?: UserWorkspacePreference | null,
  authorizedLocations: readonly ServiceLocation[] = []
): AgendaDisplayPreferences {
  const raw = preference?.agendaPreferences;
  const authorizedIds = new Set(authorizedLocations.map((l) => l.id));
  const candidateLoc = raw?.selectedLocationId?.trim();
  const selectedLocationId =
    candidateLoc && candidateLoc !== 'all' && authorizedIds.has(candidateLoc)
      ? candidateLoc
      : 'all';

  return {
    selectedLocationId,
    colorBy: isValidAgendaColorMode(raw?.colorBy) ? raw.colorBy : 'status',
    colorOverrides: normalizeAgendaColorOverrides(raw?.colorOverrides),
    visibleFields: normalizeAgendaVisibleFields(raw?.visibleFields),
  };
}

/**
 * Localiza a preferência de workspace isolada por `(organizationId, userId)`.
 */
export function findUserWorkspacePreference(
  preferences: readonly UserWorkspacePreference[] | undefined,
  organizationId: EntityId,
  userId: EntityId
): UserWorkspacePreference | undefined {
  if (!preferences || !organizationId || !userId) return undefined;
  return preferences.find(
    (p) => p.organizationId === organizationId && p.userId === userId
  );
}

/**
 * Retorna os locais de atendimento autorizados para o contexto ativo sem ampliar escopos:
 * - Pertencentes estritamente à `organizationId` ativa.
 * - Se `clinicId` for informado, locais próprios vinculados a outra clínica são excluídos
 *   (locais externos da organização sem `clinicId` permanecem permitidos).
 * - Se `allowedLocationIds` for informado, aplica interseção estrita.
 */
export function resolveAuthorizedServiceLocations(params: {
  serviceLocations?: readonly ServiceLocation[];
  organizationId: EntityId;
  clinicId?: EntityId;
  includeInactive?: boolean;
  allowedLocationIds?: readonly EntityId[];
}): ServiceLocation[] {
  const allowedSet = params.allowedLocationIds ? new Set(params.allowedLocationIds) : null;
  return (params.serviceLocations ?? []).filter((loc) => {
    if (loc.organizationId !== params.organizationId) return false;
    if (!params.includeInactive && !loc.active) return false;
    if (params.clinicId && loc.clinicId && loc.clinicId !== params.clinicId) return false;
    if (allowedSet && !allowedSet.has(loc.id)) return false;
    return true;
  });
}

/**
 * Resolve o nome amigável do local de atendimento de um agendamento para exibição nos cartões.
 */
export function resolveAppointmentLocationName(params: {
  appointment: Pick<Appointment, 'serviceLocationId' | 'organizationId'>;
  serviceLocations?: readonly ServiceLocation[];
  clinic?: Pick<Clinic, 'tradeName' | 'name'> | null;
}): string {
  const { appointment, serviceLocations = [], clinic } = params;
  if (appointment.serviceLocationId) {
    const loc = serviceLocations.find(
      (l) => l.id === appointment.serviceLocationId && l.organizationId === appointment.organizationId
    );
    if (loc) return loc.name;
  }
  return clinic?.tradeName || clinic?.name || 'Unidade padrão';
}

/**
 * Filtra agendamentos respeitando estritamente locais autorizados:
 * - `'all'`: exibe agendamentos sem local específico (padrão da clínica) ou vinculados a um local autorizado.
 * - ID específico: somente retorna agendamentos daquele local se ele estiver autorizado; ID não autorizado retorna lista vazia.
 */
export function filterAppointmentsByLocation(params: {
  appointments: readonly Appointment[];
  locationFilter: string;
  authorizedLocations: readonly ServiceLocation[];
}): Appointment[] {
  const authorizedIds = new Set(params.authorizedLocations.map((l) => l.id));
  if (params.locationFilter === 'all' || !params.locationFilter) {
    return params.appointments.filter(
      (appt) => !appt.serviceLocationId || authorizedIds.has(appt.serviceLocationId)
    );
  }
  if (!authorizedIds.has(params.locationFilter)) {
    return [];
  }
  return params.appointments.filter((appt) => appt.serviceLocationId === params.locationFilter);
}

function stableHashIndex(key: string, modulo: number): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return hash % Math.max(1, modulo);
}

export function resolveEntityPaletteKey(params: {
  colorBy: AgendaColorMode;
  entityKey: string;
  orderedIds?: readonly string[];
  colorOverrides?: Record<string, AgendaPaletteKey>;
}): AgendaPaletteKey {
  const overrideKey = `${params.colorBy}:${params.entityKey}`;
  const override = params.colorOverrides?.[overrideKey] ?? params.colorOverrides?.[params.entityKey];
  if (override && isValidAgendaPaletteKey(override)) {
    return override;
  }

  if (params.colorBy === 'status' && params.entityKey in DEFAULT_STATUS_PALETTE_KEYS) {
    return DEFAULT_STATUS_PALETTE_KEYS[params.entityKey as AppointmentStatus];
  }

  if (params.colorBy === 'type' && params.entityKey in DEFAULT_TYPE_PALETTE_KEYS) {
    return DEFAULT_TYPE_PALETTE_KEYS[params.entityKey as AppointmentType];
  }

  if (params.orderedIds && params.orderedIds.length > 0) {
    const idx = params.orderedIds.indexOf(params.entityKey);
    if (idx >= 0) {
      return AGENDA_PALETTE_KEYS[idx % AGENDA_PALETTE_KEYS.length];
    }
  }

  return AGENDA_PALETTE_KEYS[stableHashIndex(params.entityKey, AGENDA_PALETTE_KEYS.length)];
}

export interface ResolvedAppointmentCardVisual {
  paletteKey: AgendaPaletteKey;
  cardClasses: string;
  swatchClass: string;
  statusMeta: { symbol: string; shortLabel: string; fullLabel: string };
  isCancelled: boolean;
}

/**
 * Resolve as classes visuais do cartão de agendamento conforme o critério de cor configurado,
 * preservando a identificação não cromática de situação em todos os modos.
 */
export function resolveAppointmentCardVisual(params: {
  appointment: Pick<Appointment, 'status' | 'type' | 'professionalId' | 'serviceLocationId'>;
  colorBy: AgendaColorMode;
  colorOverrides?: Record<string, AgendaPaletteKey>;
  locations?: readonly ServiceLocation[];
  professionals?: readonly Professional[];
}): ResolvedAppointmentCardVisual {
  const { appointment, colorBy, colorOverrides, locations = [], professionals = [] } = params;
  const statusMeta =
    APPOINTMENT_STATUS_NON_COLOR_META[appointment.status] ??
    APPOINTMENT_STATUS_NON_COLOR_META.agendado;
  const isCancelled = appointment.status === 'cancelado';

  if (colorBy === 'status') {
    const statusOverride =
      colorOverrides?.[`status:${appointment.status}`] ?? colorOverrides?.[appointment.status];
    if (!statusOverride || !isValidAgendaPaletteKey(statusOverride)) {
      const paletteKey = DEFAULT_STATUS_PALETTE_KEYS[appointment.status] ?? 'slate';
      return {
        paletteKey,
        cardClasses:
          APPOINTMENT_BLOCK_STATUS_CLASSES[appointment.status] ??
          APPOINTMENT_BLOCK_STATUS_CLASSES.agendado,
        swatchClass: AGENDA_PALETTE[paletteKey].swatchClass,
        statusMeta,
        isCancelled,
      };
    }
    const visual = AGENDA_PALETTE[statusOverride];
    return {
      paletteKey: statusOverride,
      cardClasses: isCancelled ? `${visual.cardClass} opacity-75 hover:opacity-100` : visual.cardClass,
      swatchClass: visual.swatchClass,
      statusMeta,
      isCancelled,
    };
  }

  let entityKey: string;
  let orderedIds: string[] | undefined;

  if (colorBy === 'location') {
    entityKey = appointment.serviceLocationId || CLINIC_DEFAULT_LOCATION_COLOR_KEY;
    orderedIds = [...locations.map((l) => l.id), CLINIC_DEFAULT_LOCATION_COLOR_KEY];
  } else if (colorBy === 'type') {
    entityKey = appointment.type;
  } else {
    entityKey = appointment.professionalId;
    orderedIds = professionals.map((p) => p.id);
  }

  const paletteKey = resolveEntityPaletteKey({
    colorBy,
    entityKey,
    orderedIds,
    colorOverrides,
  });
  const visual = AGENDA_PALETTE[paletteKey];

  return {
    paletteKey,
    cardClasses: isCancelled ? `${visual.cardClass} opacity-75 hover:opacity-100` : visual.cardClass,
    swatchClass: visual.swatchClass,
    statusMeta,
    isCancelled,
  };
}
