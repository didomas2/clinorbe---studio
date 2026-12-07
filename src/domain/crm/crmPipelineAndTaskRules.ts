import { addDaysToIsoDate } from '@/src/lib/date';

function compareIsoDates(a: string, b: string): number {
  return a.localeCompare(b);
}
import type { PermissionCode } from '@/shared/authContracts';
import type {
  CrmContactLog,
  CrmFollowUpSourceEventType,
  CrmLead,
  CrmModuleSettings,
  CrmOpportunity,
  CrmOpportunityStatus,
  CrmPatientContactPreference,
  CrmPipelineStage,
  CrmStageSemanticCategory,
  CrmTask,
  CrmTaskPriority,
  CrmTaskType,
} from '@/src/types/crm';
import type {
  Appointment,
  Budget,
  EntityId,
  Patient,
  Professional,
  TreatmentPlan,
} from '@/src/types/models';
import type {
  PostOpFollowUpPlan,
  SurgicalCase,
  SurgicalProtocolTemplate,
} from '@/src/types/surgery';
import { checkPromotionalContactEligibility } from './crmLeadAndDuplicateRules';

/**
 * Deriva se uma tarefa comercial está atrasada com base na data de prazo e situação.
 */
export function isCrmTaskOverdue(task: CrmTask, todayIso: string): boolean {
  if (task.status === 'concluida' || task.status === 'cancelada') return false;
  return task.dueDate < todayIso;
}

export interface StageTransitionVerificationResult {
  allowed: boolean;
  warning?: string;
  derivedStatus: CrmOpportunityStatus;
  verifiesClinicalOrFinancialEvent: boolean;
}

/**
 * Valida movimentação de oportunidade no Kanban (drag and drop ou seletor).
 * Regra crítica (Seção 11 & Teste 14):
 * - Movimentar cartão NUNCA marca consultas como realizadas na Agenda.
 * - Movimentar cartão NUNCA gera receitas financeiras ou contas a receber automaticamente.
 * - Etapas que representam eventos verificáveis (avaliacao_realizada, orcamento_apresentado, convertido)
 *   exibem alerta explícito caso o registro de origem ainda não reflita o evento, preservando a integridade.
 */
export function evaluateStageTransition(params: {
  opportunity: CrmOpportunity;
  targetStage: CrmPipelineStage;
  linkedAppointment?: Appointment;
  linkedBudget?: Budget;
}): StageTransitionVerificationResult {
  const { targetStage, linkedAppointment, linkedBudget } = params;
  const cat: CrmStageSemanticCategory = targetStage.semanticCategory;

  let derivedStatus: CrmOpportunityStatus = 'aberta';
  if (cat === 'convertido') derivedStatus = 'convertida';
  else if (cat === 'nao_convertido') derivedStatus = 'nao_convertida';
  else if (cat === 'arquivado') derivedStatus = 'arquivada';

  if (cat === 'avaliacao_realizada') {
    const apptDone = linkedAppointment?.status === 'concluido';
    if (!apptDone) {
      return {
        allowed: true,
        derivedStatus,
        verifiesClinicalOrFinancialEvent: false,
        warning:
          'Atenção: não há avaliação marcada como "Concluída" na Agenda para esta oportunidade. A movimentação no Kanban é apenas visual e NÃO marca automaticamente o atendimento clínico como realizado.',
      };
    }
    return {
      allowed: true,
      derivedStatus,
      verifiesClinicalOrFinancialEvent: true,
    };
  }

  if (cat === 'orcamento_apresentado') {
    const hasPresentedBudget =
      linkedBudget &&
      linkedBudget.status !== 'rascunho' &&
      linkedBudget.status !== 'cancelado';
    if (!hasPresentedBudget) {
      return {
        allowed: true,
        derivedStatus,
        verifiesClinicalOrFinancialEvent: false,
        warning:
          'Nenhum orçamento apresentado está vinculado a esta oportunidade. Associe um orçamento do módulo Financeiro para manter valores sincronizados.',
      };
    }
    return {
      allowed: true,
      derivedStatus,
      verifiesClinicalOrFinancialEvent: true,
    };
  }

  if (cat === 'convertido') {
    const budgetAccepted = linkedBudget?.status === 'aceito';
    if (!budgetAccepted) {
      return {
        allowed: true,
        derivedStatus,
        verifiesClinicalOrFinancialEvent: false,
        warning:
          'Movimentação comercial registrada. Nenhum título a receber ou lançamento financeiro foi gerado automaticamente — utilize o módulo de Orçamentos/Financeiro para faturamento.',
      };
    }
    return {
      allowed: true,
      derivedStatus,
      verifiesClinicalOrFinancialEvent: true,
    };
  }

  return {
    allowed: true,
    derivedStatus,
    verifiesClinicalOrFinancialEvent: false,
  };
}

export interface CrmTaskCentralSummary {
  todayTasks: CrmTask[];
  overdueTasks: CrmTask[];
  upcomingTasks: CrmTask[];
  leadsWithoutContact: CrmLead[];
  opportunitiesWithoutNextAction: CrmOpportunity[];
  budgetsAwaitingFollowUp: Budget[];
}

export function buildTaskCentralSummary(params: {
  tasks: CrmTask[];
  leads: CrmLead[];
  opportunities: CrmOpportunity[];
  contactLogs: CrmContactLog[];
  budgets: Budget[];
  todayIso: string;
}): CrmTaskCentralSummary {
  const { tasks, leads, opportunities, contactLogs, budgets, todayIso } = params;

  const openTasks = tasks.filter(
    (t) => t.status === 'pendente' || t.status === 'em_andamento'
  );

  const overdueTasks = openTasks
    .filter((t) => t.dueDate < todayIso)
    .sort((a, b) => compareIsoDates(a.dueDate, b.dueDate));

  const todayTasks = openTasks
    .filter((t) => t.dueDate === todayIso)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const upcomingTasks = openTasks
    .filter((t) => t.dueDate > todayIso)
    .sort((a, b) => compareIsoDates(a.dueDate, b.dueDate));

  const contactedLeadIds = new Set<EntityId>();
  for (const log of contactLogs) {
    if (log.leadId) contactedLeadIds.add(log.leadId);
  }

  const leadsWithoutContact = leads.filter(
    (l) =>
      l.status !== 'arquivado' &&
      l.status !== 'nao_convertido' &&
      l.status !== 'convertido' &&
      !contactedLeadIds.has(l.id)
  );

  const openTaskOppIds = new Set<EntityId>();
  for (const t of openTasks) {
    if (t.opportunityId) openTaskOppIds.add(t.opportunityId);
  }

  const opportunitiesWithoutNextAction = opportunities.filter(
    (o) =>
      o.status === 'aberta' &&
      (!o.nextAction || !o.nextAction.trim()) &&
      !openTaskOppIds.has(o.id)
  );

  const budgetsAwaitingFollowUp = budgets.filter(
    (b) => b.status === 'apresentado' || b.status === 'em_negociacao'
  );

  return {
    todayTasks,
    overdueTasks,
    upcomingTasks,
    leadsWithoutContact,
    opportunitiesWithoutNextAction,
    budgetsAwaitingFollowUp,
  };
}

export interface BudgetRecoveryBuckets {
  presented: Budget[];
  inNegotiation: Budget[];
  expiringSoon: Budget[];
  expired: Budget[];
  refused: Budget[];
  withoutRecentContact: Budget[];
}

export function buildBudgetRecoveryBuckets(params: {
  budgets: Budget[];
  opportunities: CrmOpportunity[];
  contactLogs: CrmContactLog[];
  todayIso: string;
  expiringSoonDays: number;
  noRecentContactDays: number;
}): BudgetRecoveryBuckets {
  const {
    budgets,
    opportunities,
    contactLogs,
    todayIso,
    expiringSoonDays,
    noRecentContactDays,
  } = params;

  const soonLimitIso = addDaysToIsoDate(todayIso, expiringSoonDays);
  const recentCutoffIso = addDaysToIsoDate(todayIso, -noRecentContactDays);

  const oppByBudgetId = new Map<EntityId, CrmOpportunity>();
  for (const opp of opportunities) {
    if (opp.linkedBudgetId) oppByBudgetId.set(opp.linkedBudgetId, opp);
  }

  const latestContactByPatient = new Map<EntityId, string>();
  const latestContactByOpp = new Map<EntityId, string>();
  for (const log of contactLogs) {
    const datePart = log.contactedAt.slice(0, 10);
    if (log.patientId) {
      const prev = latestContactByPatient.get(log.patientId);
      if (!prev || datePart > prev) latestContactByPatient.set(log.patientId, datePart);
    }
    if (log.opportunityId) {
      const prev = latestContactByOpp.get(log.opportunityId);
      if (!prev || datePart > prev) latestContactByOpp.set(log.opportunityId, datePart);
    }
  }

  const presented: Budget[] = [];
  const inNegotiation: Budget[] = [];
  const expiringSoon: Budget[] = [];
  const expired: Budget[] = [];
  const refused: Budget[] = [];
  const withoutRecentContact: Budget[] = [];

  for (const b of budgets) {
    if (b.status === 'apresentado') presented.push(b);
    if (b.status === 'em_negociacao') inNegotiation.push(b);
    if (b.status === 'recusado') refused.push(b);

    const isOpenProposal = b.status === 'apresentado' || b.status === 'em_negociacao';
    if (b.status === 'expirado' || (isOpenProposal && b.validUntil && b.validUntil < todayIso)) {
      expired.push(b);
    } else if (
      isOpenProposal &&
      b.validUntil &&
      b.validUntil >= todayIso &&
      b.validUntil <= soonLimitIso
    ) {
      expiringSoon.push(b);
    }

    if (isOpenProposal) {
      const linkedOpp = oppByBudgetId.get(b.id);
      const lastOppContact = linkedOpp ? latestContactByOpp.get(linkedOpp.id) : undefined;
      const lastPatContact = latestContactByPatient.get(b.patientId);
      const latest = [lastOppContact, lastPatContact].filter(Boolean).sort().pop();
      if (!latest || latest < recentCutoffIso) {
        withoutRecentContact.push(b);
      }
    }
  }

  return {
    presented,
    inNegotiation,
    expiringSoon,
    expired,
    refused,
    withoutRecentContact,
  };
}

export type PatientReactivationCategory =
  | 'sem_atendimento_recente'
  | 'retorno_programado'
  | 'tratamento_em_andamento'
  | 'inativo'
  | 'opt_out_promocional';

export interface PatientReactivationRow {
  patient: Patient;
  category: PatientReactivationCategory;
  lastCompletedAppointmentDate?: string;
  nextScheduledAppointmentDate?: string;
  hasActiveTreatmentPlan: boolean;
  daysSinceLastAttendance?: number;
  promotionalAllowed: boolean;
  promotionalReason: string;
}

/**
 * Segmentação estritamente administrativa de relacionamento/reativação (Seção 29 e 30).
 * Nunca interpreta ausência de consulta como necessidade clínica nem gera recomendações clínicas.
 */
export function buildAdministrativeReactivationList(params: {
  patients: Patient[];
  appointments: Appointment[];
  treatmentPlans: TreatmentPlan[];
  contactPreferences: CrmPatientContactPreference[];
  todayIso: string;
  inactivityDays: number;
}): PatientReactivationRow[] {
  const {
    patients,
    appointments,
    treatmentPlans,
    contactPreferences,
    todayIso,
    inactivityDays,
  } = params;

  const prefByPatient = new Map(contactPreferences.map((p) => [p.patientId, p]));
  const cutoffIso = addDaysToIsoDate(todayIso, -Math.max(1, inactivityDays));

  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);

  return patients.map((patient) => {
    const pref = prefByPatient.get(patient.id);
    const promoCheck = checkPromotionalContactEligibility({ patientPreference: pref });

    const patAppts = appointments.filter(
      (a) => a.patientId === patient.id && a.status !== 'cancelado'
    );
    const completedDates = patAppts
      .filter((a) => a.status === 'concluido')
      .map((a) => a.date)
      .sort();
    const lastCompleted = completedDates[completedDates.length - 1];

    const futureDates = patAppts
      .filter(
        (a) =>
          (a.status === 'agendado' || a.status === 'confirmado' || a.status === 'em_atendimento') &&
          a.date >= todayIso
      )
      .map((a) => a.date)
      .sort();
    const nextScheduled = futureDates[0];

    const hasActiveTreatmentPlan = treatmentPlans.some(
      (tp) =>
        tp.patientId === patient.id &&
        (tp.status === 'em_andamento' || tp.status === 'aceito')
    );

    let daysSinceLastAttendance: number | undefined;
    if (lastCompleted) {
      const lastMs = Date.parse(`${lastCompleted}T00:00:00Z`);
      if (Number.isFinite(lastMs) && Number.isFinite(todayMs)) {
        daysSinceLastAttendance = Math.max(0, Math.round((todayMs - lastMs) / 86_400_000));
      }
    }

    let category: PatientReactivationCategory = 'sem_atendimento_recente';
    if (pref?.optOutPromotional) {
      category = 'opt_out_promocional';
    } else if (patient.status === 'inactive') {
      category = 'inativo';
    } else if (nextScheduled) {
      category = 'retorno_programado';
    } else if (hasActiveTreatmentPlan) {
      category = 'tratamento_em_andamento';
    } else if (lastCompleted && lastCompleted >= cutoffIso) {
      // Atendimento recente dentro da janela
      category = 'tratamento_em_andamento';
    } else {
      category = 'sem_atendimento_recente';
    }

    return {
      patient,
      category,
      lastCompletedAppointmentDate: lastCompleted,
      nextScheduledAppointmentDate: nextScheduled,
      hasActiveTreatmentPlan,
      daysSinceLastAttendance,
      promotionalAllowed: promoCheck.allowed,
      promotionalReason: promoCheck.reason,
    };
  });
}

// ============================================================================
// I010: Follow-Up Configurável, Deduplicação por Evento de Origem e Separação Clínica/Administrativa
// ============================================================================

export function buildFollowUpSourceEventKey(params: {
  sourceEventType: Exclude<CrmFollowUpSourceEventType, 'manual'>;
  entityId: EntityId;
  subKey?: string;
}): string {
  const base = `${params.sourceEventType}:${params.entityId}`;
  return params.subKey ? `${base}:${params.subKey}` : base;
}

export interface CrmFollowUpTaskCandidate {
  sourceEventKey: string;
  sourceEventType: Exclude<CrmFollowUpSourceEventType, 'manual'>;
  type: CrmTaskType;
  isClinicalFollowUp: boolean;
  patientId?: EntityId;
  leadId?: EntityId;
  opportunityId?: EntityId;
  budgetId?: EntityId;
  appointmentId?: EntityId;
  surgicalCaseId?: EntityId;
  postOpFollowUpPlanId?: EntityId;
  responsibleProfessionalId?: EntityId;
  responsibleName: string;
  dueDate: string;
  priority: CrmTaskPriority;
  description: string;
  requiresProfessionalReview: boolean;
}

/**
 * Gera candidatos determinísticos de tarefas de follow-up com chaves estáveis por evento de origem:
 * - Faltas em agendamentos (`nao_compareceu`)
 * - Orçamentos pendentes (`apresentado` / `em_negociacao`), deduplicados por família de revisão
 * - Orçamentos com aceite parcial (`status === 'aceito' && partialAcceptance`)
 * - Acompanhamento pós-operatório reutilizando `PostOpFollowUpPlan` e protocolos aprovados pelo profissional
 * - Manutenção periódica respeitando preferências de comunicação / opt-out
 *
 * Nunca realiza diagnóstico, triagem automática, recomendação clínica ou envio automático de mensagens.
 */
export function buildConfigurableFollowUpCandidates(params: {
  todayIso: string;
  patients: Patient[];
  professionals: Professional[];
  appointments: Appointment[];
  budgets: Budget[];
  opportunities: CrmOpportunity[];
  leads: CrmLead[];
  contactPreferences: CrmPatientContactPreference[];
  existingTasks: CrmTask[];
  surgicalCases?: SurgicalCase[];
  postOpFollowUpPlans?: PostOpFollowUpPlan[];
  surgicalProtocolTemplates?: SurgicalProtocolTemplate[];
  settings?: CrmModuleSettings;
  defaultResponsibleName: string;
  defaultResponsibleProfessionalId?: EntityId;
  includeTypes?: Array<Exclude<CrmFollowUpSourceEventType, 'manual'>>;
}): CrmFollowUpTaskCandidate[] {
  const {
    todayIso,
    patients,
    professionals,
    appointments,
    budgets,
    opportunities,
    leads,
    contactPreferences,
    existingTasks,
    surgicalCases = [],
    postOpFollowUpPlans = [],
    surgicalProtocolTemplates = [],
    settings,
    defaultResponsibleName,
    defaultResponsibleProfessionalId,
  } = params;

  const allowedTypes = new Set<Exclude<CrmFollowUpSourceEventType, 'manual'>>(
    params.includeTypes ?? [
      'missed_appointment',
      'pending_quotation',
      'partial_acceptance',
      'postoperative',
      'periodic_maintenance',
    ]
  );

  const existingKeys = new Set<string>();
  for (const t of existingTasks) {
    if (t.sourceEventKey && t.status !== 'cancelada') {
      existingKeys.add(t.sourceEventKey);
    }
  }

  const patientMap = new Map(patients.map((p) => [p.id, p]));
  const profMap = new Map(professionals.map((p) => [p.id, p]));
  const prefByPatient = new Map(contactPreferences.map((p) => [p.patientId, p]));
  const oppByBudget = new Map<EntityId, CrmOpportunity>();
  const leadByPatient = new Map<EntityId, CrmLead>();
  for (const o of opportunities) {
    if (o.linkedBudgetId) oppByBudget.set(o.linkedBudgetId, o);
  }
  for (const l of leads) {
    if (l.linkedPatientId && !leadByPatient.has(l.linkedPatientId)) {
      leadByPatient.set(l.linkedPatientId, l);
    }
  }

  const missedDays = Math.max(0, settings?.missedAppointmentFollowUpDays ?? 1);
  const pendingBudgetDays = Math.max(0, settings?.pendingBudgetFollowUpDays ?? 3);
  const partialDays = Math.max(0, settings?.partialAcceptanceFollowUpDays ?? 7);
  const maintenanceDays = Math.max(30, settings?.periodicMaintenanceDefaultDays ?? 180);

  const candidates: CrmFollowUpTaskCandidate[] = [];
  const emittedKeys = new Set<string>();

  const pushIfNew = (candidate: CrmFollowUpTaskCandidate) => {
    if (existingKeys.has(candidate.sourceEventKey) || emittedKeys.has(candidate.sourceEventKey)) {
      return;
    }
    emittedKeys.add(candidate.sourceEventKey);
    candidates.push(candidate);
  };

  // 1) Faltas em agendamentos (comunicação assistencial/administrativa de reagendamento)
  if (allowedTypes.has('missed_appointment')) {
    for (const appt of appointments) {
      if (appt.status !== 'nao_compareceu') continue;
      const patient = patientMap.get(appt.patientId);
      if (!patient || patient.status !== 'active') continue;
      const prof = profMap.get(appt.professionalId);
      const key = buildFollowUpSourceEventKey({
        sourceEventType: 'missed_appointment',
        entityId: appt.id,
      });
      const dueDate = addDaysToIsoDate(appt.date, missedDays);
      pushIfNew({
        sourceEventKey: key,
        sourceEventType: 'missed_appointment',
        type: 'falta_agendamento',
        isClinicalFollowUp: false,
        patientId: patient.id,
        leadId: leadByPatient.get(patient.id)?.id,
        appointmentId: appt.id,
        responsibleProfessionalId: prof?.id ?? defaultResponsibleProfessionalId,
        responsibleName: prof?.name ?? defaultResponsibleName,
        dueDate: dueDate < todayIso ? todayIso : dueDate,
        priority: 'alta',
        description: `Contato administrativo para reagendamento após falta (${patient.fullName} — ${appt.date} ${appt.startTime}).`,
        requiresProfessionalReview: false,
      });
    }
  }

  // 2) Orçamentos pendentes (deduplicados por família de revisão — exclui revisões substituídas)
  if (allowedTypes.has('pending_quotation')) {
    const activeByFamily = new Map<string, Budget>();
    for (const b of budgets) {
      if (b.supersededByBudgetId) continue;
      if (b.status !== 'apresentado' && b.status !== 'em_negociacao') continue;
      const familyKey = b.budgetFamilyId ?? b.id;
      const prev = activeByFamily.get(familyKey);
      if (!prev || (b.versionNumber ?? 1) >= (prev.versionNumber ?? 1)) {
        activeByFamily.set(familyKey, b);
      }
    }
    for (const [familyKey, budget] of activeByFamily.entries()) {
      const patient = patientMap.get(budget.patientId);
      if (!patient || patient.status !== 'active') continue;
      const opp = oppByBudget.get(budget.id);
      const prof = profMap.get(budget.professionalId);
      const key = buildFollowUpSourceEventKey({
        sourceEventType: 'pending_quotation',
        entityId: familyKey,
      });
      const dueDate = addDaysToIsoDate(budget.issueDate, pendingBudgetDays);
      pushIfNew({
        sourceEventKey: key,
        sourceEventType: 'pending_quotation',
        type: 'acompanhar_orcamento',
        isClinicalFollowUp: false,
        patientId: patient.id,
        leadId: opp?.leadId ?? leadByPatient.get(patient.id)?.id,
        opportunityId: opp?.id,
        budgetId: budget.id,
        responsibleProfessionalId: prof?.id ?? defaultResponsibleProfessionalId,
        responsibleName: opp?.commercialOwnerName ?? prof?.name ?? defaultResponsibleName,
        dueDate: dueDate < todayIso ? todayIso : dueDate,
        priority: 'media',
        description: `Acompanhar proposta pendente ${budget.code} (${budget.title}) — ${patient.fullName}.`,
        requiresProfessionalReview: false,
      });
    }
  }

  // 3) Aceite parcial de orçamento (acompanhamento comercial dos itens remanescentes)
  if (allowedTypes.has('partial_acceptance')) {
    for (const budget of budgets) {
      if (budget.supersededByBudgetId) continue;
      if (budget.status !== 'aceito' || !budget.partialAcceptance) continue;
      const remainingCents =
        budget.acceptedTotalCents !== undefined
          ? Math.max(0, budget.netTotalCents - budget.acceptedTotalCents)
          : 0;
      if (remainingCents <= 0) continue;
      const patient = patientMap.get(budget.patientId);
      if (!patient || patient.status !== 'active') continue;
      const opp = oppByBudget.get(budget.id);
      const prof = profMap.get(budget.professionalId);
      const key = buildFollowUpSourceEventKey({
        sourceEventType: 'partial_acceptance',
        entityId: budget.id,
      });
      const baseDate = budget.acceptedAt?.slice(0, 10) || budget.issueDate;
      const dueDate = addDaysToIsoDate(baseDate, partialDays);
      pushIfNew({
        sourceEventKey: key,
        sourceEventType: 'partial_acceptance',
        type: 'aceite_parcial_orcamento',
        isClinicalFollowUp: false,
        patientId: patient.id,
        leadId: opp?.leadId ?? leadByPatient.get(patient.id)?.id,
        opportunityId: opp?.id,
        budgetId: budget.id,
        responsibleProfessionalId: prof?.id ?? defaultResponsibleProfessionalId,
        responsibleName: opp?.commercialOwnerName ?? prof?.name ?? defaultResponsibleName,
        dueDate: dueDate < todayIso ? todayIso : dueDate,
        priority: 'media',
        description: `Acompanhar itens não aceitos no orçamento ${budget.code} (aceite parcial) — ${patient.fullName}.`,
        requiresProfessionalReview: false,
      });
    }
  }

  // 4) Acompanhamento pós-operatório (reutilizando PostOpFollowUpPlan e protocolos aprovados pelo profissional)
  if (allowedTypes.has('postoperative')) {
    const caseMap = new Map(surgicalCases.map((c) => [c.id, c]));
    const templateMap = new Map(surgicalProtocolTemplates.map((t) => [t.id, t]));
    const coveredCaseIds = new Set<EntityId>();

    for (const plan of postOpFollowUpPlans) {
      if (plan.status === 'encerrado') continue;
      const surgicalCase = caseMap.get(plan.surgicalCaseId);
      if (!surgicalCase || surgicalCase.status === 'cancelada') continue;
      const patient = patientMap.get(plan.patientId);
      if (!patient) continue;
      coveredCaseIds.add(surgicalCase.id);
      const prof = profMap.get(surgicalCase.responsibleProfessionalId);

      for (const ret of plan.scheduledReturns) {
        if (ret.status === 'realizado' || ret.status === 'cancelado') continue;
        const key = buildFollowUpSourceEventKey({
          sourceEventType: 'postoperative',
          entityId: plan.id,
          subKey: ret.id,
        });
        pushIfNew({
          sourceEventKey: key,
          sourceEventType: 'postoperative',
          type: 'acompanhamento_pos_operatorio',
          isClinicalFollowUp: true,
          patientId: patient.id,
          surgicalCaseId: surgicalCase.id,
          postOpFollowUpPlanId: plan.id,
          responsibleProfessionalId: prof?.id ?? defaultResponsibleProfessionalId,
          responsibleName: prof?.name ?? defaultResponsibleName,
          dueDate: ret.plannedDate,
          priority: 'alta',
          description: `Acompanhamento pós-operatório (${ret.followUpType}) — ${patient.fullName} · Caso ${surgicalCase.code}. Requer revisão profissional.`,
          requiresProfessionalReview: true,
        });
      }
    }

    // Fallback para casos realizados/em acompanhamento com protocolo cirúrgico aprovado pelo profissional ainda sem plano de retornos
    for (const sc of surgicalCases) {
      if (coveredCaseIds.has(sc.id)) continue;
      if (sc.status !== 'realizada' && sc.status !== 'em_acompanhamento') continue;
      if (!sc.protocolTemplateId || !sc.plannedDate) continue;
      const tpl = templateMap.get(sc.protocolTemplateId);
      if (!tpl || !tpl.active || !tpl.followUpDayOffsets.length) continue;
      const patient = patientMap.get(sc.patientId);
      if (!patient) continue;
      const prof = profMap.get(sc.responsibleProfessionalId);

      for (const item of tpl.followUpDayOffsets) {
        const key = buildFollowUpSourceEventKey({
          sourceEventType: 'postoperative',
          entityId: sc.id,
          subKey: `D+${item.dayOffset}`,
        });
        pushIfNew({
          sourceEventKey: key,
          sourceEventType: 'postoperative',
          type: 'acompanhamento_pos_operatorio',
          isClinicalFollowUp: true,
          patientId: patient.id,
          surgicalCaseId: sc.id,
          responsibleProfessionalId: prof?.id ?? defaultResponsibleProfessionalId,
          responsibleName: prof?.name ?? defaultResponsibleName,
          dueDate: addDaysToIsoDate(sc.plannedDate, item.dayOffset),
          priority: 'alta',
          description: `Contato pós-operatório D+${item.dayOffset} (${item.label || tpl.name}) — ${patient.fullName} · Caso ${sc.code}. Requer revisão profissional.`,
          requiresProfessionalReview: true,
        });
      }
    }
  }

  // 5) Manutenção periódica (respeita estritamente opt-out promocional e preferências de comunicação)
  if (allowedTypes.has('periodic_maintenance')) {
    const cutoffIso = addDaysToIsoDate(todayIso, -maintenanceDays);
    for (const patient of patients) {
      if (patient.status !== 'active') continue;
      const pref = prefByPatient.get(patient.id);
      const promoCheck = checkPromotionalContactEligibility({
        patientPreference: pref,
        lead: leadByPatient.get(patient.id),
      });
      if (!promoCheck.allowed) continue;

      const patAppts = appointments.filter(
        (a) => a.patientId === patient.id && a.status !== 'cancelado'
      );
      const hasFuture = patAppts.some(
        (a) =>
          (a.status === 'agendado' || a.status === 'confirmado' || a.status === 'em_atendimento') &&
          a.date >= todayIso
      );
      if (hasFuture) continue;

      const lastCompleted = patAppts
        .filter((a) => a.status === 'concluido')
        .map((a) => a.date)
        .sort()
        .pop();
      if (!lastCompleted || lastCompleted > cutoffIso) continue;

      const periodKey = todayIso.slice(0, 7); // YYYY-MM (1 tarefa por ciclo mensal)
      const key = buildFollowUpSourceEventKey({
        sourceEventType: 'periodic_maintenance',
        entityId: patient.id,
        subKey: periodKey,
      });
      pushIfNew({
        sourceEventKey: key,
        sourceEventType: 'periodic_maintenance',
        type: 'manutencao_periodica',
        isClinicalFollowUp: false,
        patientId: patient.id,
        leadId: leadByPatient.get(patient.id)?.id,
        responsibleProfessionalId: defaultResponsibleProfessionalId,
        responsibleName: defaultResponsibleName,
        dueDate: todayIso,
        priority: 'baixa',
        description: `Contato manual de manutenção periódica (${patient.fullName}; último atendimento concluído em ${lastCompleted}).`,
        requiresProfessionalReview: false,
      });
    }
  }

  return candidates;
}

/**
 * Separa tarefas administrativas de detalhes clínicos/pós-operatórios segundo permissões RBAC.
 * Usuários sem `clinical_records.view` não acessam relatos clínicos do paciente nem anotações de revisão clínica.
 */
export function filterAndSanitizeTasksForPermissions(
  tasks: CrmTask[],
  effectivePermissions?: readonly PermissionCode[]
): CrmTask[] {
  if (!effectivePermissions) return tasks;
  const canViewClinical = effectivePermissions.includes('clinical_records.view');
  if (canViewClinical) return tasks;

  return tasks
    .filter((t) => !t.isClinicalFollowUp && t.type !== 'acompanhamento_pos_operatorio')
    .map((t) => ({
      ...t,
      patientReportedSummary: undefined,
      professionalReviewNotes: undefined,
    }));
}

