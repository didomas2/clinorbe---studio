import { isValidCivilDate } from '@/src/lib/date';
import type {
  Appointment,
  EntityId,
  PostOpComplication,
  PostOpFollowUpPlan,
  SurgicalCase,
  SurgicalCaseStatus,
  SurgicalLocationType,
  SurgicalTeamRole,
} from '@/src/types/models';
import { computePreOpPendingSummary } from './preOpRules';

export const SURGICAL_STATUS_LABELS: Record<SurgicalCaseStatus, string> = {
  em_planejamento: 'Em planejamento',
  preparacao_pre_op: 'Preparação pré-operatória',
  programada: 'Programada',
  em_andamento: 'Em andamento',
  realizada: 'Realizada',
  em_acompanhamento: 'Em acompanhamento pós-operatório',
  encerrada: 'Encerrada',
  adiada: 'Adiada',
  cancelada: 'Cancelada',
};

export const SURGICAL_STATUS_BADGE_CLASSES: Record<SurgicalCaseStatus, string> = {
  em_planejamento: 'bg-slate-100 text-slate-700 border-slate-200',
  preparacao_pre_op: 'bg-amber-50 text-amber-800 border-amber-200',
  programada: 'bg-sky-50 text-[#142D40] border-sky-200',
  em_andamento: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  realizada: 'bg-teal-50 text-teal-800 border-teal-200',
  em_acompanhamento: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  encerrada: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  adiada: 'bg-orange-50 text-orange-800 border-orange-200',
  cancelada: 'bg-rose-50 text-rose-800 border-rose-200',
};

export const SURGICAL_LOCATION_TYPE_LABELS: Record<SurgicalLocationType, string> = {
  consultorio_odontologico: 'Consultório odontológico',
  clinica: 'Clínica',
  centro_cirurgico_ambulatorial: 'Centro cirúrgico ambulatorial',
  hospital: 'Hospital',
  outro: 'Outro local',
};

export const SURGICAL_TEAM_ROLE_LABELS: Record<SurgicalTeamRole, string> = {
  cirurgiao_responsavel: 'Cirurgião responsável',
  cirurgiao_auxiliar: 'Cirurgião auxiliar',
  anestesiologista: 'Anestesiologista',
  instrumentador: 'Instrumentador',
  enfermagem: 'Enfermagem',
  auxiliar: 'Auxiliar',
  outro: 'Outro participante',
};

/**
 * Estados pós-cirúrgicos em que o histórico de agendamento/data original
 * NÃO deve ser sobrescrito automaticamente por alterações posteriores na agenda.
 */
export const POST_SURGERY_STATUSES: readonly SurgicalCaseStatus[] = [
  'realizada',
  'em_acompanhamento',
  'encerrada',
];

/**
 * Mapa explícito de transições válidas do ciclo cirúrgico.
 * Regra obrigatória: nenhuma cirurgia é marcada automaticamente como "realizada"
 * apenas pela passagem da data, e "encerrada" exige confirmação explícita do profissional.
 */
export const ALLOWED_SURGICAL_STATUS_TRANSITIONS: Record<
  SurgicalCaseStatus,
  readonly SurgicalCaseStatus[]
> = {
  em_planejamento: ['preparacao_pre_op', 'programada', 'adiada', 'cancelada'],
  preparacao_pre_op: ['em_planejamento', 'programada', 'adiada', 'cancelada'],
  programada: ['preparacao_pre_op', 'em_andamento', 'realizada', 'adiada', 'cancelada'],
  em_andamento: ['realizada', 'adiada', 'cancelada'],
  realizada: ['em_acompanhamento', 'encerrada'],
  em_acompanhamento: ['encerrada'],
  encerrada: ['em_acompanhamento'],
  adiada: ['em_planejamento', 'preparacao_pre_op', 'programada', 'cancelada'],
  cancelada: ['em_planejamento'],
};

export interface StatusTransitionValidationResult {
  valid: boolean;
  error?: string;
}

export function validateSurgicalStatusTransition(params: {
  currentStatus: SurgicalCaseStatus;
  nextStatus: SurgicalCaseStatus;
  explicitClosureConfirmed?: boolean;
  closureSummary?: string;
}): StatusTransitionValidationResult {
  if (params.currentStatus === params.nextStatus) {
    return { valid: true };
  }

  const allowed = ALLOWED_SURGICAL_STATUS_TRANSITIONS[params.currentStatus] ?? [];
  if (!allowed.includes(params.nextStatus)) {
    return {
      valid: false,
      error: `Transição inválida de "${SURGICAL_STATUS_LABELS[params.currentStatus]}" para "${SURGICAL_STATUS_LABELS[params.nextStatus]}".`,
    };
  }

  if (params.nextStatus === 'encerrada' && !params.explicitClosureConfirmed) {
    return {
      valid: false,
      error:
        'O encerramento do caso cirúrgico exige confirmação explícita do profissional responsável.',
    };
  }

  return { valid: true };
}

export function generateNextSurgicalCaseCode(existingCases: SurgicalCase[]): string {
  let maxNumber = 0;
  for (const item of existingCases) {
    const match = /^CIR-(\d+)$/i.exec(item.code.trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNumber) {
        maxNumber = parsed;
      }
    }
  }
  return `CIR-${String(maxNumber + 1).padStart(4, '0')}`;
}

export function isValidTimeHHmm(time?: string): boolean {
  if (!time) return false;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time.trim());
}

export function isPostSurgeryStatus(status: SurgicalCaseStatus): boolean {
  return POST_SURGERY_STATUSES.includes(status);
}

export interface ScheduleDivergenceNotice {
  hasDivergence: boolean;
  message?: string;
  appointmentDate?: string;
  appointmentStartTime?: string;
  appointmentEndTime?: string;
  appointmentStatus?: Appointment['status'];
}

/**
 * Compara a data/horário planejados do caso cirúrgico com o agendamento vinculado.
 * Para cirurgias já realizadas/acompanhamento/encerradas, apenas informa divergência
 * sem sugerir ou executar sobrescrita histórica.
 */
export function detectScheduleDivergence(
  surgicalCase: SurgicalCase,
  linkedAppointment?: Appointment | null
): ScheduleDivergenceNotice {
  if (!linkedAppointment) {
    return { hasDivergence: false };
  }

  if (linkedAppointment.status === 'cancelado') {
    return {
      hasDivergence: true,
      message:
        'O agendamento vinculado na agenda está cancelado. Revise o status do caso cirúrgico ou vincule um novo agendamento.',
      appointmentDate: linkedAppointment.date,
      appointmentStartTime: linkedAppointment.startTime,
      appointmentEndTime: linkedAppointment.endTime,
      appointmentStatus: linkedAppointment.status,
    };
  }

  const dateDiffers =
    Boolean(surgicalCase.plannedDate) && surgicalCase.plannedDate !== linkedAppointment.date;
  const timeDiffers =
    Boolean(surgicalCase.plannedStartTime) &&
    surgicalCase.plannedStartTime !== linkedAppointment.startTime;

  if (!dateDiffers && !timeDiffers) {
    return {
      hasDivergence: false,
      appointmentDate: linkedAppointment.date,
      appointmentStartTime: linkedAppointment.startTime,
      appointmentEndTime: linkedAppointment.endTime,
      appointmentStatus: linkedAppointment.status,
    };
  }

  if (isPostSurgeryStatus(surgicalCase.status)) {
    return {
      hasDivergence: true,
      message:
        'O agendamento vinculado possui data/horário distintos do planejamento original. Como o caso já avançou para fase pós-cirúrgica, o histórico original foi preservado.',
      appointmentDate: linkedAppointment.date,
      appointmentStartTime: linkedAppointment.startTime,
      appointmentEndTime: linkedAppointment.endTime,
      appointmentStatus: linkedAppointment.status,
    };
  }

  return {
    hasDivergence: true,
    message: `O agendamento vinculado está em ${linkedAppointment.date} às ${linkedAppointment.startTime}, diferente do planejamento (${surgicalCase.plannedDate ?? 'sem data'} ${surgicalCase.plannedStartTime ?? ''}).`,
    appointmentDate: linkedAppointment.date,
    appointmentStartTime: linkedAppointment.startTime,
    appointmentEndTime: linkedAppointment.endTime,
    appointmentStatus: linkedAppointment.status,
  };
}

export interface SurgicalDashboardFilters {
  professionalId?: EntityId | 'all';
  locationType?: SurgicalLocationType | 'all';
  procedureId?: EntityId | 'all';
  status?: SurgicalCaseStatus | 'all';
  dateFrom?: string;
  dateTo?: string;
  searchTerm?: string;
  includeArchived?: boolean;
}

export interface SurgicalDashboardMetrics {
  plannedCount: number;
  inPreOpPreparationCount: number;
  scheduledCount: number;
  withPreOpPendingsCount: number;
  performedInPeriodCount: number;
  inPostOpFollowUpCount: number;
  pendingPostOpReturnsCount: number;
  activeComplicationsCount: number;
  upcomingSurgeriesCount: number;
}

export function filterSurgicalCases(
  cases: SurgicalCase[],
  filters: SurgicalDashboardFilters,
  patientNameById?: Map<EntityId, string>
): SurgicalCase[] {
  const search = (filters.searchTerm ?? '').trim().toLowerCase();
  return cases.filter((item) => {
    if (!filters.includeArchived && item.archived) return false;
    if (
      filters.professionalId &&
      filters.professionalId !== 'all' &&
      item.responsibleProfessionalId !== filters.professionalId
    ) {
      return false;
    }
    if (
      filters.locationType &&
      filters.locationType !== 'all' &&
      item.locationType !== filters.locationType
    ) {
      return false;
    }
    if (
      filters.procedureId &&
      filters.procedureId !== 'all' &&
      item.primaryProcedureId !== filters.procedureId &&
      !item.associatedProcedureIds.includes(filters.procedureId)
    ) {
      return false;
    }
    if (filters.status && filters.status !== 'all' && item.status !== filters.status) {
      return false;
    }
    if (filters.dateFrom && isValidCivilDate(filters.dateFrom)) {
      const refDate = item.plannedDate ?? item.createdAt.slice(0, 10);
      if (refDate < filters.dateFrom) return false;
    }
    if (filters.dateTo && isValidCivilDate(filters.dateTo)) {
      const refDate = item.plannedDate ?? item.createdAt.slice(0, 10);
      if (refDate > filters.dateTo) return false;
    }
    if (search) {
      const patientName = (patientNameById?.get(item.patientId) ?? '').toLowerCase();
      const haystack = [
        item.code,
        item.primaryProcedureNameSnapshot,
        item.specialty,
        item.locationName,
        item.description,
        patientName,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
}

export function computeSurgicalDashboardMetrics(params: {
  cases: SurgicalCase[];
  followUpPlans: PostOpFollowUpPlan[];
  complications: PostOpComplication[];
  todayIso: string;
  periodStartIso?: string;
  periodEndIso?: string;
}): SurgicalDashboardMetrics {
  const activeCases = params.cases.filter((c) => !c.archived);
  const caseIds = new Set(activeCases.map((c) => c.id));

  let plannedCount = 0;
  let inPreOpPreparationCount = 0;
  let scheduledCount = 0;
  let withPreOpPendingsCount = 0;
  let performedInPeriodCount = 0;
  let inPostOpFollowUpCount = 0;
  let upcomingSurgeriesCount = 0;

  for (const c of activeCases) {
    if (c.status === 'em_planejamento') plannedCount += 1;
    if (c.status === 'preparacao_pre_op') inPreOpPreparationCount += 1;
    if (c.status === 'programada') scheduledCount += 1;
    if (c.status === 'em_acompanhamento') inPostOpFollowUpCount += 1;

    if (
      c.status === 'em_planejamento' ||
      c.status === 'preparacao_pre_op' ||
      c.status === 'programada'
    ) {
      const pending = computePreOpPendingSummary(c);
      if (pending.totalPendingCount > 0) {
        withPreOpPendingsCount += 1;
      }
      if (c.status === 'programada' && c.plannedDate && c.plannedDate >= params.todayIso) {
        upcomingSurgeriesCount += 1;
      }
    }

    if (isPostSurgeryStatus(c.status)) {
      const refDate = c.plannedDate ?? c.updatedAt.slice(0, 10);
      const afterStart = !params.periodStartIso || refDate >= params.periodStartIso;
      const beforeEnd = !params.periodEndIso || refDate <= params.periodEndIso;
      if (afterStart && beforeEnd) {
        performedInPeriodCount += 1;
      }
    }
  }

  let pendingPostOpReturnsCount = 0;
  for (const plan of params.followUpPlans) {
    if (!caseIds.has(plan.surgicalCaseId) || plan.status !== 'ativo') continue;
    for (const ret of plan.scheduledReturns) {
      if (ret.status === 'programado' || ret.status === 'reagendado') {
        pendingPostOpReturnsCount += 1;
      }
    }
  }

  const activeComplicationsCount = params.complications.filter(
    (comp) =>
      caseIds.has(comp.surgicalCaseId) &&
      comp.status !== 'resolvida_registro_profissional'
  ).length;

  return {
    plannedCount,
    inPreOpPreparationCount,
    scheduledCount,
    withPreOpPendingsCount,
    performedInPeriodCount,
    inPostOpFollowUpCount,
    pendingPostOpReturnsCount,
    activeComplicationsCount,
    upcomingSurgeriesCount,
  };
}
