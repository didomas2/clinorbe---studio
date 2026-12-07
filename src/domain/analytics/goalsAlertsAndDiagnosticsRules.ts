import { formatCentsBRL } from '@/src/domain/financialMath';
import { computeInventoryDashboardKpis } from '@/src/domain/inventory/inventoryCountAndReportingRules';
import { computePreOpPendingSummary } from '@/src/domain/surgery/preOpRules';
import { computeSurgicalDashboardMetrics } from '@/src/domain/surgery/surgicalCaseRules';
import { formatIsoDatePtBr, isValidCivilDate } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import type {
  AnalyticsAlertCategory,
  AnalyticsAlertSeverity,
  AnalyticsAlertState,
  AnalyticsGlobalFilters,
  AnalyticsReportId,
  KpiDataBasis,
  KpiFormatKind,
  ManagerialGoal,
  ManagerialGoalMetricKey,
} from '@/src/types/analytics';
import {
  computeExecutiveKpiSnapshot,
  ExecutiveKpiSnapshot,
} from './kpiCatalogAndComparisonRules';

// ============================================================================
// 014-E — METAS GERENCIAIS E PROJEÇÃO LINEAR SIMPLES (SEM IA)
// ============================================================================

export const GOAL_METRIC_METADATA: Record<
  ManagerialGoalMetricKey,
  { label: string; unit: KpiFormatKind; defaultDirection: 'increase' | 'decrease'; kpiId?: string }
> = {
  recognized_billing_cents: {
    label: 'Faturamento reconhecido (competência)',
    unit: 'currency_cents',
    defaultDirection: 'increase',
    kpiId: 'fin_recognized_billing',
  },
  effective_receipts_cents: {
    label: 'Recebimentos efetivos (caixa)',
    unit: 'currency_cents',
    defaultDirection: 'increase',
    kpiId: 'fin_effective_receipts',
  },
  cash_result_cents: {
    label: 'Resultado operacional de caixa',
    unit: 'currency_cents',
    defaultDirection: 'increase',
    kpiId: 'fin_cash_result',
  },
  agenda_occupancy_percent: {
    label: 'Taxa de ocupação da agenda (%)',
    unit: 'percent',
    defaultDirection: 'increase',
    kpiId: 'op_agenda_occupancy',
  },
  attended_hours: {
    label: 'Horas efetivamente atendidas',
    unit: 'hours',
    defaultDirection: 'increase',
    kpiId: 'op_attended_hours',
  },
  no_show_rate_percent: {
    label: 'Taxa de faltas / no-show (%)',
    unit: 'percent',
    defaultDirection: 'decrease',
    kpiId: 'op_no_show_rate',
  },
  cancellation_rate_percent: {
    label: 'Taxa de cancelamento (%)',
    unit: 'percent',
    defaultDirection: 'decrease',
    kpiId: 'op_cancellation_rate',
  },
  new_patients_attended: {
    label: 'Novos pacientes atendidos',
    unit: 'integer',
    defaultDirection: 'increase',
    kpiId: 'op_new_patients_attended',
  },
  crm_leads_count: {
    label: 'Leads captados no período',
    unit: 'integer',
    defaultDirection: 'increase',
    kpiId: 'crm_leads_period',
  },
  crm_won_opportunities_count: {
    label: 'Oportunidades ganhas no CRM',
    unit: 'integer',
    defaultDirection: 'increase',
  },
  surgeries_performed_count: {
    label: 'Cirurgias realizadas',
    unit: 'integer',
    defaultDirection: 'increase',
    kpiId: 'surg_performed_period',
  },
};

export interface EvaluatedManagerialGoal {
  goal: ManagerialGoal;
  currentValue: number | null;
  dataBasis: KpiDataBasis;
  /** Progresso percentual (0..100+ para increase; 100 quando atingido em decrease). Null se indisponível. */
  progressPercent: number | null;
  achieved: boolean;
  /** Diferença atual - meta (para increase, >=0 bom; para decrease, <=0 bom). */
  deltaFromTarget: number | null;
  /** Projeção linear simples para métricas cumulativas quando período em andamento. */
  projectedEndValue: number | null;
  projectionHypothesis: string;
  elapsedDays: number;
  totalDays: number;
}

function daysBetweenInclusive(startIso: string, endIso: string): number {
  if (!isValidCivilDate(startIso) || !isValidCivilDate(endIso) || startIso > endIso) return 0;
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000) + 1;
}

const CUMULATIVE_GOAL_METRICS = new Set<ManagerialGoalMetricKey>([
  'recognized_billing_cents',
  'effective_receipts_cents',
  'cash_result_cents',
  'attended_hours',
  'new_patients_attended',
  'crm_leads_count',
  'crm_won_opportunities_count',
  'surgeries_performed_count',
]);

/**
 * Avalia atingimento, progresso e projeção linear simples de uma meta gerencial.
 * - Teste obrigatório 5 (crescimento): meta 50.000, atual 40.000 => progressPercent = 80%, achieved = false.
 * - Teste obrigatório 6 (redução): meta <= 5%, atual 4% => achieved = true, progressPercent = 100%.
 */
export function evaluateManagerialGoal(
  goal: ManagerialGoal,
  currentValue: number | null,
  todayIso: string
): EvaluatedManagerialGoal {
  const totalDays = Math.max(1, daysBetweenInclusive(goal.periodStart, goal.periodEnd));
  const clampedToday =
    todayIso < goal.periodStart
      ? goal.periodStart
      : todayIso > goal.periodEnd
        ? goal.periodEnd
        : todayIso;
  const elapsedDays =
    todayIso < goal.periodStart ? 0 : daysBetweenInclusive(goal.periodStart, clampedToday);

  if (currentValue === null || !Number.isFinite(currentValue)) {
    return {
      goal,
      currentValue: null,
      dataBasis: 'indisponivel',
      progressPercent: null,
      achieved: false,
      deltaFromTarget: null,
      projectedEndValue: null,
      projectionHypothesis:
        'Dados insuficientes no período para avaliar a meta ou calcular projeção linear.',
      elapsedDays,
      totalDays,
    };
  }

  let achieved = false;
  let progressPercent: number | null = null;

  if (goal.direction === 'increase') {
    achieved = currentValue >= goal.targetValue;
    if (goal.targetValue > 0) {
      progressPercent = Math.round((currentValue / goal.targetValue) * 10000) / 100;
    } else if (goal.targetValue === 0) {
      progressPercent = currentValue >= 0 ? 100 : 0;
    }
  } else {
    // Decrease goal (e.g., no-show <= 5%)
    achieved = currentValue <= goal.targetValue;
    if (achieved) {
      progressPercent = 100;
    } else if (currentValue > 0 && goal.targetValue > 0) {
      progressPercent = Math.round((goal.targetValue / currentValue) * 10000) / 100;
    } else {
      progressPercent = 0;
    }
  }

  const deltaFromTarget = Math.round((currentValue - goal.targetValue) * 100) / 100;

  let projectedEndValue: number | null = null;
  let projectionHypothesis = '';

  if (!CUMULATIVE_GOAL_METRICS.has(goal.metricKey)) {
    projectedEndValue = currentValue;
    projectionHypothesis =
      'Indicador de taxa/percentual: projeção mantém o patamar atual observado no período (sem modelo preditivo/IA).';
  } else if (elapsedDays <= 0) {
    projectedEndValue = null;
    projectionHypothesis =
      'Período da meta ainda não iniciado: projeção linear indisponível.';
  } else if (todayIso >= goal.periodEnd) {
    projectedEndValue = currentValue;
    projectionHypothesis =
      'Período da meta encerrado: valor projetado coincide com o resultado efetivamente apurado.';
  } else {
    const rawProjection = (currentValue / elapsedDays) * totalDays;
    projectedEndValue =
      goal.unit === 'currency_cents' || goal.unit === 'integer'
        ? Math.round(rawProjection)
        : Math.round(rawProjection * 100) / 100;
    projectionHypothesis = `Projeção linear simples (${elapsedDays} de ${totalDays} dias decorridos, mantendo o ritmo médio diário atual; sem uso de IA).`;
  }

  return {
    goal,
    currentValue,
    dataBasis: 'apurado',
    progressPercent,
    achieved,
    deltaFromTarget,
    projectedEndValue,
    projectionHypothesis,
    elapsedDays,
    totalDays,
  };
}

export function resolveGoalCurrentValue(
  goal: ManagerialGoal,
  snapshot: ClinicDataSnapshot,
  todayIso: string
): number | null {
  const exec = computeExecutiveKpiSnapshot(
    snapshot,
    {
      periodStart: goal.periodStart,
      periodEnd: goal.periodEnd,
      professionalId: goal.professionalId ?? 'all',
      careStructureProfileId: goal.careStructureProfileId ?? 'all',
    },
    todayIso
  );

  switch (goal.metricKey) {
    case 'recognized_billing_cents':
      return exec.kpiById['fin_recognized_billing']?.value ?? null;
    case 'effective_receipts_cents':
      return exec.kpiById['fin_effective_receipts']?.value ?? null;
    case 'cash_result_cents':
      return exec.kpiById['fin_cash_result']?.value ?? null;
    case 'agenda_occupancy_percent':
      return exec.kpiById['op_agenda_occupancy']?.value ?? null;
    case 'attended_hours':
      return exec.kpiById['op_attended_hours']?.value ?? null;
    case 'no_show_rate_percent':
      return exec.kpiById['op_no_show_rate']?.value ?? null;
    case 'cancellation_rate_percent':
      return exec.kpiById['op_cancellation_rate']?.value ?? null;
    case 'new_patients_attended':
      return exec.kpiById['op_new_patients_attended']?.value ?? null;
    case 'crm_leads_count':
      return exec.kpiById['crm_leads_period']?.value ?? null;
    case 'crm_won_opportunities_count':
      return exec.crmMetrics.convertedOpportunitiesCount;
    case 'surgeries_performed_count':
      return exec.kpiById['surg_performed_period']?.value ?? null;
    default:
      return null;
  }
}

// ============================================================================
// 014-F — CENTRAL DE ALERTAS ADMINISTRATIVOS (DEDUPLICADOS; LIDO ≠ RESOLVIDO)
// ============================================================================

export interface OperationalAlertItem {
  /** Chave determinística usada para deduplicação estável (Teste 11). */
  alertKey: string;
  category: AnalyticsAlertCategory;
  severity: AnalyticsAlertSeverity;
  title: string;
  description: string;
  sourceRoute: string;
  sourceModuleLabel: string;
  /** Ciência administrativa do usuário. Marcar como lido NUNCA resolve a causa raiz (Teste 12). */
  isRead: boolean;
  readAt?: string;
  readByName?: string;
  /** Sempre false para alertas ativos presentes na lista: só se resolve ao sanar a causa no módulo de origem. */
  isResolved: false;
  administrativeOnlyNotice: string;
}

export const ALERT_CATEGORY_LABELS: Record<AnalyticsAlertCategory, string> = {
  agenda: 'Agenda',
  financeiro: 'Financeiro',
  cirurgia: 'Cirurgias (Pré-op)',
  pos_operatorio: 'Pós-operatório',
  estoque: 'Estoque',
  crm: 'CRM / Comercial',
  qualidade_dados: 'Qualidade de Dados',
};

const ADMIN_ALERT_DISCLAIMER =
  'Alerta administrativo/operacional — não constitui diagnóstico, triagem ou avaliação clínica.';

/**
 * Gera lista deduplicada de alertas administrativos ativos a partir do estado real dos módulos.
 * - Teste obrigatório 11: chaves determinísticas evitam alertas duplicados para a mesma condição.
 * - Teste obrigatório 12: estado `isRead` preserva `isResolved = false` enquanto a condição persistir na origem.
 */
export function buildOperationalAlerts(
  snapshot: ClinicDataSnapshot,
  alertStates: AnalyticsAlertState[],
  todayIso: string
): OperationalAlertItem[] {
  const stateByKey = new Map(alertStates.map((s) => [s.alertKey, s]));
  const deduped = new Map<string, OperationalAlertItem>();

  const pushAlert = (
    alertKey: string,
    category: AnalyticsAlertCategory,
    severity: AnalyticsAlertSeverity,
    title: string,
    description: string,
    sourceRoute: string,
    sourceModuleLabel: string
  ) => {
    if (deduped.has(alertKey)) return;
    const saved = stateByKey.get(alertKey);
    deduped.set(alertKey, {
      alertKey,
      category,
      severity,
      title,
      description,
      sourceRoute,
      sourceModuleLabel,
      isRead: Boolean(saved?.isRead),
      readAt: saved?.readAt,
      readByName: saved?.readByName,
      isResolved: false,
      administrativeOnlyNotice: ADMIN_ALERT_DISCLAIMER,
    });
  };

  // 1) Agenda: unconfirmed appointments scheduled for today
  const unconfirmedToday = (snapshot.appointments ?? []).filter(
    (a) => a.date === todayIso && a.status === 'agendado'
  );
  if (unconfirmedToday.length > 0) {
    pushAlert(
      `agenda:unconfirmed_today:${todayIso}`,
      'agenda',
      'atencao',
      `${unconfirmedToday.length} agendamento(s) de hoje aguardando confirmação`,
      'Confirme a presença dos pacientes com a recepção para reduzir faltas (no-show).',
      '/agenda',
      'Agenda'
    );
  }

  // 2) Financeiro: overdue receivables & overdue payables
  let overdueReceivablesCount = 0;
  let overdueReceivablesCents = 0;
  for (const title of snapshot.receivableTitles ?? []) {
    if (title.status === 'cancelada') continue;
    for (const inst of title.installments ?? []) {
      const pending = Math.max(0, inst.amountCents - inst.paidAmountCents);
      if (pending > 0 && isValidCivilDate(inst.dueDate) && inst.dueDate < todayIso) {
        overdueReceivablesCount += 1;
        overdueReceivablesCents += pending;
      }
    }
  }
  if (overdueReceivablesCount > 0) {
    pushAlert(
      'financeiro:overdue_receivables',
      'financeiro',
      'critico',
      `${overdueReceivablesCount} parcela(s) a receber em atraso (${formatCentsBRL(overdueReceivablesCents)})`,
      'Verifique cobranças em aberto e regularize recebimentos no módulo Financeiro.',
      '/financeiro',
      'Financeiro'
    );
  }

  const overduePayables = (snapshot.payableTitles ?? []).filter(
    (p) =>
      p.status !== 'cancelada' &&
      p.status !== 'paga' &&
      isValidCivilDate(p.dueDate) &&
      p.dueDate < todayIso
  );
  if (overduePayables.length > 0) {
    const overduePayCents = overduePayables.reduce(
      (s, p) => s + Math.max(0, p.amountCents - p.paidAmountCents),
      0
    );
    pushAlert(
      'financeiro:overdue_payables',
      'financeiro',
      'critico',
      `${overduePayables.length} conta(s) a pagar vencida(s) (${formatCentsBRL(overduePayCents)})`,
      'Regularize pagamentos vencidos para evitar juros e divergências de caixa.',
      '/financeiro',
      'Financeiro'
    );
  }

  // 3) Cirurgias: cases with pending pre-op administrative checklist items
  const casesWithPreOpPending = (snapshot.surgicalCases ?? []).filter((c) => {
    if (
      c.archived ||
      (c.status !== 'em_planejamento' &&
        c.status !== 'preparacao_pre_op' &&
        c.status !== 'programada')
    ) {
      return false;
    }
    return computePreOpPendingSummary(c).totalPendingCount > 0;
  });
  for (const sCase of casesWithPreOpPending) {
    const pending = computePreOpPendingSummary(sCase);
    pushAlert(
      `cirurgia:preop_pending:${sCase.id}`,
      'cirurgia',
      sCase.status === 'programada' ? 'critico' : 'atencao',
      `Pendências pré-operatórias no caso ${sCase.code}`,
      `${pending.totalPendingCount} item(ns) administrativo(s) pré-operatório(s) ainda pendente(s) para "${sCase.primaryProcedureNameSnapshot}".`,
      '/cirurgias',
      'Cirurgias'
    );
  }

  // 4) Pós-operatório: overdue scheduled post-op returns
  for (const plan of snapshot.postOpFollowUpPlans ?? []) {
    if (plan.status !== 'ativo') continue;
    for (const ret of plan.scheduledReturns ?? []) {
      if (
        (ret.status === 'programado' || ret.status === 'reagendado') &&
        isValidCivilDate(ret.plannedDate) &&
        ret.plannedDate < todayIso
      ) {
        pushAlert(
          `pos_op:overdue_return:${plan.id}:${ret.id}`,
          'pos_operatorio',
          'atencao',
          `Retorno pós-operatório em atraso (${formatIsoDatePtBr(ret.plannedDate)})`,
          `Retorno "${ret.followUpType}" aguardando registro ou reagendamento administrativo no módulo Cirurgias.`,
          '/cirurgias',
          'Cirurgias'
        );
      }
    }
  }

  // 5) Estoque: below min, expired, near expiration
  const invKpis = computeInventoryDashboardKpis({
    organizationId: snapshot.selectedOrganizationId,
    products: snapshot.inventoryProducts ?? [],
    locations: snapshot.inventoryLocations ?? [],
    lots: snapshot.inventoryLots ?? [],
    movements: snapshot.inventoryMovements ?? [],
    reservations: snapshot.inventoryReservations ?? [],
    purchaseOrders: snapshot.purchaseOrders ?? [],
    settings: snapshot.inventorySettings,
    referenceIsoDate: todayIso,
  });

  if (invKpis.expiredLotsCount > 0) {
    pushAlert(
      'estoque:expired_lots',
      'estoque',
      'critico',
      `${invKpis.expiredLotsCount} lote(s) de estoque vencido(s)`,
      'Realize conferência física, bloqueio/quarentena ou descarte registrado no módulo Estoque.',
      '/estoque',
      'Estoque'
    );
  }
  if (invKpis.belowMinProductsCount > 0) {
    pushAlert(
      'estoque:below_min_products',
      'estoque',
      'atencao',
      `${invKpis.belowMinProductsCount} produto(s) abaixo do estoque mínimo`,
      'Avalie geração de solicitação ou pedido de compra para reposição.',
      '/estoque',
      'Estoque'
    );
  }
  if (invKpis.nearExpirationLotsCount > 0) {
    pushAlert(
      'estoque:near_expiration_lots',
      'estoque',
      'info',
      `${invKpis.nearExpirationLotsCount} lote(s) próximo(s) do vencimento`,
      'Priorize o giro FEFO ou acompanhe a validade no módulo Estoque.',
      '/estoque',
      'Estoque'
    );
  }

  // 6) CRM: overdue commercial follow-up tasks
  const overdueCrmTasks = (snapshot.crmTasks ?? []).filter(
    (t) => t.status === 'pendente' && isValidCivilDate(t.dueDate) && t.dueDate < todayIso
  );
  if (overdueCrmTasks.length > 0) {
    pushAlert(
      'crm:overdue_tasks',
      'crm',
      'atencao',
      `${overdueCrmTasks.length} tarefa(s) comercial(is) atrasada(s) no CRM`,
      'Retome os follow-ups pendentes para evitar perda de leads e orçamentos em aberto.',
      '/crm',
      'CRM'
    );
  }

  // 7) Qualidade de dados: accounts with unreviewed migrated opening balance date, or professionals without availability
  const unreviewedAccounts = (snapshot.financialAccounts ?? []).filter(
    (a) => a.active && a.initialBalanceDateSource === 'migrated_unreviewed'
  );
  if (unreviewedAccounts.length > 0) {
    pushAlert(
      'qualidade_dados:unreviewed_account_opening_dates',
      'qualidade_dados',
      'info',
      `${unreviewedAccounts.length} conta(s) financeira(s) com data de saldo inicial pendente de revisão`,
      'Revise a data de referência do saldo inicial em Financeiro > Cadastros para maior precisão histórica.',
      '/financeiro',
      'Financeiro'
    );
  }

  const profsWithAvail = new Set(
    (snapshot.professionalAvailabilities ?? []).map((a) => a.professionalId)
  );
  const activeProfsWithoutAvail = (snapshot.professionals ?? []).filter(
    (p) => p.active && !profsWithAvail.has(p.id)
  );
  if (activeProfsWithoutAvail.length > 0) {
    pushAlert(
      'qualidade_dados:professionals_without_availability',
      'qualidade_dados',
      'info',
      `${activeProfsWithoutAvail.length} profissional(is) ativo(s) sem disponibilidade configurada`,
      'Configure horários de atendimento na Agenda para viabilizar o cálculo de taxa de ocupação.',
      '/agenda',
      'Agenda'
    );
  }

  const severityOrder: Record<AnalyticsAlertSeverity, number> = {
    critico: 0,
    atencao: 1,
    info: 2,
  };

  return Array.from(deduped.values()).sort(
    (a, b) => severityOrder[a.severity] - severityOrder[b.severity]
  );
}

// ============================================================================
// 014-G — CENTRAL DE RELATÓRIOS INTEGRADOS (CSV SEGURO + IMPRESSÃO NATIVA)
// ============================================================================

export interface IntegratedReportDefinition {
  id: AnalyticsReportId;
  title: string;
  category: string;
  description: string;
  dataBasisSummary: string;
}

export const INTEGRATED_REPORT_CATALOG: readonly IntegratedReportDefinition[] = [
  {
    id: 'executive_summary',
    title: 'Resumo Executivo Consolidado',
    category: 'Executivo',
    description: 'Visão transversal de finanças, agenda, CRM, cirurgias e estoque com base de dados explícita.',
    dataBasisSummary: 'Misto (apurado + estimado sinalizado por linha)',
  },
  {
    id: 'agenda_productivity',
    title: 'Produtividade e Capacidade da Agenda',
    category: 'Operacional',
    description: 'Horas disponíveis, agendadas (sem sobreposição), atendidas, ocupação, faltas e cancelamentos por profissional.',
    dataBasisSummary: 'Apurado (Agenda)',
  },
  {
    id: 'financial_consolidated',
    title: 'Consolidado Financeiro (Competência vs Caixa)',
    category: 'Financeiro',
    description: 'Faturamento reconhecido, recebimentos, pagamentos, resultado de caixa e carteira em aberto.',
    dataBasisSummary: 'Apurado (Financeiro)',
  },
  {
    id: 'economic_profitability',
    title: 'Rentabilidade por Procedimento e Estruturas',
    category: 'Econômico',
    description: 'Margens de contribuição, ponto de equilíbrio e separação de receita própria vs terceiros.',
    dataBasisSummary: 'Estimado / Misto (Precificação)',
  },
  {
    id: 'commercial_crm',
    title: 'Desempenho Comercial e Aquisição (CRM)',
    category: 'Comercial',
    description: 'Leads, conversões, receitas atribuídas, CAC e canais de aquisição no período.',
    dataBasisSummary: 'Apurado (CRM)',
  },
  {
    id: 'surgical_postop',
    title: 'Gestão Cirúrgica e Pós-Operatório',
    category: 'Cirúrgico',
    description: 'Casos por etapa, pendências pré-operatórias, retornos e intercorrências registradas.',
    dataBasisSummary: 'Apurado (Cirurgias)',
  },
  {
    id: 'inventory_assets',
    title: 'Patrimônio de Estoque Próprio e Reposição',
    category: 'Estoque',
    description: 'Valoração exclusiva de estoque próprio (exclui terceiros), rupturas, validades e alertas.',
    dataBasisSummary: 'Apurado (Estoque)',
  },
  {
    id: 'goals_and_alerts',
    title: 'Acompanhamento de Metas e Alertas Administrativos',
    category: 'Governança',
    description: 'Progresso das metas gerenciais cadastradas e lista consolidada de pendências administrativas.',
    dataBasisSummary: 'Apurado + Projeção linear simples',
  },
];

export interface BuiltIntegratedReport {
  definition: IntegratedReportDefinition;
  generatedAtIso: string;
  periodLabel: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  notes: string[];
}

export function formatKpiValue(value: number | null, format: KpiFormatKind): string {
  if (value === null || !Number.isFinite(value)) return 'Indisponível';
  switch (format) {
    case 'currency_cents':
      return formatCentsBRL(Math.round(value));
    case 'percent':
      return `${value.toFixed(2).replace('.', ',')}%`;
    case 'hours':
      return `${value.toFixed(2).replace('.', ',')} h`;
    case 'integer':
      return String(Math.round(value));
    case 'decimal':
    default:
      return value.toFixed(2).replace('.', ',');
  }
}

export function buildIntegratedReport(
  reportId: AnalyticsReportId,
  snapshot: ClinicDataSnapshot,
  filters: AnalyticsGlobalFilters,
  todayIso: string
): BuiltIntegratedReport {
  const definition =
    INTEGRATED_REPORT_CATALOG.find((r) => r.id === reportId) ?? INTEGRATED_REPORT_CATALOG[0];
  const exec = computeExecutiveKpiSnapshot(snapshot, filters, todayIso);
  const periodLabel = `${formatIsoDatePtBr(filters.periodStart)} a ${formatIsoDatePtBr(filters.periodEnd)}`;
  const generatedAtIso = new Date().toISOString();

  switch (reportId) {
    case 'agenda_productivity':
      return {
        definition,
        generatedAtIso,
        periodLabel,
        headers: [
          'Profissional',
          'Especialidade',
          'Horas Disponíveis',
          'Horas Agendadas (s/ sobreposição)',
          'Horas Atendidas',
          'Ocupação (%)',
          'Atendimentos Concluídos',
          'Faltas (No-show)',
          'Cancelamentos',
          'Novos Pacientes Atendidos',
        ],
        rows: exec.productivity.perProfessional.map((p) => [
          p.professionalName,
          p.specialty,
          p.hasAvailabilityConfigured ? formatKpiValue(p.availableHours, 'hours') : 'Não configurada',
          formatKpiValue(p.scheduledHours, 'hours'),
          formatKpiValue(p.attendedHours, 'hours'),
          formatKpiValue(p.occupancyRatePercent, 'percent'),
          p.attendedCount,
          p.noShowCount,
          p.cancelledCount,
          p.newlyAttendedPatientsCount,
        ]),
        notes: exec.productivity.methodologyNotes,
      };

    case 'financial_consolidated': {
      const c = exec.financialIntelligence.cashVsAccrual;
      return {
        definition,
        generatedAtIso,
        periodLabel,
        headers: ['Indicador Financeiro', 'Regime / Natureza', 'Valor', 'Base'],
        rows: [
          ['Faturamento reconhecido', 'Competência', formatCentsBRL(c.recognizedBillingCents), c.dataBasis],
          ['Recebimentos efetivos (exclui transferências)', 'Caixa', formatCentsBRL(c.effectiveReceiptsCents), c.dataBasis],
          ['Despesas reconhecidas totais', 'Competência', formatCentsBRL(c.recognizedExpensesTotalCents), c.dataBasis],
          ['Pagamentos efetivos (exclui transferências)', 'Caixa', formatCentsBRL(c.effectivePaymentsCents), c.dataBasis],
          ['Resultado operacional de caixa (≠ lucro contábil)', 'Caixa', formatCentsBRL(c.cashResultCents), c.dataBasis],
          ['Resultado gerencial por competência (não é DRE)', 'Competência', formatCentsBRL(c.managerialAccrualResultCents), c.dataBasis],
          ['Transferências internas (entradas — neutras)', 'Movimentação interna', formatCentsBRL(c.internalTransfersInCents), c.dataBasis],
          ['Transferências internas (saídas — neutras)', 'Movimentação interna', formatCentsBRL(c.internalTransfersOutCents), c.dataBasis],
          ['Contas a receber em aberto', 'Carteira', formatCentsBRL(c.openReceivablesCents), c.dataBasis],
          ['Contas a receber em atraso', 'Carteira', formatCentsBRL(c.overdueReceivablesCents), c.dataBasis],
          ['Contas a pagar em aberto', 'Carteira', formatCentsBRL(c.openPayablesCents), c.dataBasis],
          ['Saldo disponível em contas ativas', 'Caixa', formatCentsBRL(c.availableCashBalanceCents), c.dataBasis],
        ],
        notes: exec.financialIntelligence.methodologyDisclaimers,
      };
    }

    case 'economic_profitability':
      return {
        definition,
        generatedAtIso,
        periodLabel,
        headers: [
          'Procedimento',
          'Especialidade',
          'Estrutura',
          'Receita Reconhecida',
          'Custo Estimado Total',
          'Margem Contribuição (%)',
          'Resultado Operacional Estimado',
          'Base dos Dados',
        ],
        rows: exec.financialIntelligence.pricingOverview.procedureRows.map((r) => [
          r.procedureName,
          r.specialty,
          r.profileName,
          formatCentsBRL(r.recognizedRevenueCents),
          formatCentsBRL(r.estimatedTotalCostCents),
          `${(r.estimatedContributionMarginBp / 100).toFixed(2).replace('.', ',')}%`,
          formatCentsBRL(r.estimatedOperatingResultCents),
          r.dataBasisLabel,
        ]),
        notes: exec.financialIntelligence.pricingOverview.methodologyDisclaimers,
      };

    case 'commercial_crm':
      return {
        definition,
        generatedAtIso,
        periodLabel,
        headers: ['Indicador Comercial (CRM)', 'Valor', 'Metodologia'],
        rows: [
          ['Leads captados no período', exec.crmMetrics.newLeadsCount, 'Leads com primeiro contato no período'],
          ['Conversão lead → paciente', formatKpiValue(exec.crmMetrics.commercialConversionRate.ratePercent, 'percent'), exec.crmMetrics.commercialConversionRate.methodologyNote],
          ['Oportunidades abertas', (snapshot.crmOpportunities ?? []).filter((o) => o.status === 'aberta').length, 'Pipeline ativo no período'],
          ['Oportunidades ganhas', exec.crmMetrics.convertedOpportunitiesCount, 'Fechadas como ganhas no período'],
          ['Receita atribuída reconhecida', formatCentsBRL(exec.crmMetrics.attributedRecognizedRevenueCents), 'Sem duplicação orçamento/título'],
          ['Investimento em aquisição', formatCentsBRL(exec.crmMetrics.totalAcquisitionInvestmentCents), 'Campanhas no período'],
          ['CAC (Custo de Aquisição)', formatKpiValue(exec.crmMetrics.cacExpanded.costCents, 'currency_cents'), exec.crmMetrics.cacExpanded.methodologyNote],
          ['CPL (Custo por Lead)', formatKpiValue(exec.crmMetrics.cplTotal.costCents, 'currency_cents'), exec.crmMetrics.cplTotal.methodologyNote],
        ],
        notes: [
          'Pacientes recorrentes não entram no denominador de novos pacientes do CAC.',
          'Atribuição comercial respeita o modelo configurado sem multiplicar receita por múltiplos contatos.',
        ],
      };

    case 'surgical_postop': {
      const s = exec.surgicalMetrics;
      return {
        definition,
        generatedAtIso,
        periodLabel,
        headers: ['Indicador Cirúrgico / Pós-Operatório', 'Quantidade', 'Observação'],
        rows: [
          ['Casos em planejamento', s.plannedCount, 'Fase inicial'],
          ['Casos em preparação pré-operatória', s.inPreOpPreparationCount, 'Checklist e exames'],
          ['Cirurgias programadas', s.scheduledCount, 'Com programação ativa'],
          ['Casos com pendências pré-operatórias', s.withPreOpPendingsCount, 'Requer ação administrativa antes da data'],
          ['Cirurgias realizadas no período', s.performedInPeriodCount, 'Confirmadas no módulo Cirurgias'],
          ['Pacientes em acompanhamento pós-op', s.inPostOpFollowUpCount, 'Planos pós-op ativos'],
          ['Retornos pós-operatórios pendentes', s.pendingPostOpReturnsCount, 'Agendados ou reagendados'],
          ['Intercorrências abertas registradas', s.activeComplicationsCount, 'Sem resolução registrada'],
        ],
        notes: [
          'Nenhuma cirurgia é marcada como realizada apenas pela passagem da data.',
          'Indicadores administrativos; não substituem prontuário clínico nem avaliação médica/odontológica.',
        ],
      };
    }

    case 'inventory_assets': {
      const inv = exec.inventoryKpis;
      return {
        definition,
        generatedAtIso,
        periodLabel,
        headers: ['Indicador de Estoque e Patrimônio', 'Valor / Quantidade', 'Escopo'],
        rows: [
          ['Valor gerencial do estoque próprio', formatCentsBRL(inv.ownStockManagerialValueCents), 'Exclusivamente estoque próprio (exclui terceiros/consignados)'],
          ['Grupos de itens de terceiros/consignados', inv.thirdPartyBucketsCount, 'Separados — não compõem ativo próprio'],
          ['Produtos sem saldo físico', inv.outOfStockProductsCount, 'Ativos com saldo = 0'],
          ['Produtos abaixo do mínimo', inv.belowMinProductsCount, 'Reposição recomendada'],
          ['Lotes vencidos', inv.expiredLotsCount, 'Exigem conferência/bloqueio'],
          ['Lotes próximos do vencimento', inv.nearExpirationLotsCount, 'Priorizar FEFO'],
          ['Reservas cirúrgicas/clínicas ativas', inv.activeReservationsCount, 'Comprometidas'],
          ['Pedidos de compra pendentes', inv.pendingPurchaseOrdersCount, 'Aguardando recebimento'],
          ['Perdas registradas (custo)', formatCentsBRL(inv.lossesTotalCostCents), `${inv.lossesCount} ocorrência(s)`],
        ],
        notes: [
          'Materiais consignados, hospitalares ou pertencentes a terceiros nunca são somados ao valor patrimonial próprio da clínica.',
        ],
      };
    }

    case 'goals_and_alerts': {
      const evalGoals = (snapshot.managerialGoals ?? [])
        .filter((g) => g.active)
        .map((g) => evaluateManagerialGoal(g, resolveGoalCurrentValue(g, snapshot, todayIso), todayIso));
      const alerts = buildOperationalAlerts(snapshot, snapshot.alertStates ?? [], todayIso);
      const rows: Array<Array<string | number>> = [];
      for (const eg of evalGoals) {
        rows.push([
          'Meta Gerencial',
          eg.goal.title,
          formatKpiValue(eg.currentValue, eg.goal.unit),
          formatKpiValue(eg.goal.targetValue, eg.goal.unit),
          eg.achieved ? 'Atingida' : `${eg.progressPercent ?? 0}%`,
        ]);
      }
      for (const al of alerts) {
        rows.push([
          `Alerta (${ALERT_CATEGORY_LABELS[al.category]})`,
          al.title,
          al.severity.toUpperCase(),
          al.isRead ? 'Lido (ativo)' : 'Não lido (ativo)',
          'Pendente na origem',
        ]);
      }
      return {
        definition,
        generatedAtIso,
        periodLabel,
        headers: ['Tipo', 'Descrição', 'Atual / Severidade', 'Meta / Leitura', 'Situação'],
        rows,
        notes: [
          'Alertas marcados como lidos permanecem ativos até que a condição seja sanada no módulo de origem.',
          'Projeções de metas utilizam regra linear simples sem inteligência artificial.',
        ],
      };
    }

    case 'executive_summary':
    default:
      return {
        definition,
        generatedAtIso,
        periodLabel,
        headers: ['Domínio', 'Indicador', 'Valor Atual', 'Variação vs Período Anterior', 'Base dos Dados', 'Fórmula'],
        rows: exec.kpis.map((item) => [
          item.definition.sourceModuleLabel,
          item.definition.title,
          formatKpiValue(item.value, item.definition.format),
          item.variation.percentChange !== null
            ? `${item.variation.percentChange >= 0 ? '+' : ''}${item.variation.percentChange.toFixed(2).replace('.', ',')}%`
            : 'Indisponível',
          item.dataBasis.toUpperCase(),
          item.definition.formulaSummary,
        ]),
        notes: [
          'Todos os indicadores reutilizam exclusivamente os serviços de domínio de origem.',
          'Campos marcados como INDISPONÍVEL indicam ausência de dados suficientes ou denominador zero (nunca convertidos em zero artificial).',
        ],
      };
  }
}

// ============================================================================
// 014-H — DIAGNÓSTICO GERENCIAL DETERMINÍSTICO E AUDITORIA CROSS-MODULE
// ============================================================================

export interface DeterministicInsight {
  id: string;
  severity: AnalyticsAlertSeverity;
  domain: string;
  title: string;
  evidence: string;
  suggestedAction: string;
  route: string;
}

export interface ModuleCompletenessItem {
  moduleName: string;
  completenessPercent: number;
  details: string;
  route: string;
}

export interface CrossModuleConsistencyCheck {
  checkId: string;
  label: string;
  consolidatedValue: string;
  sourceModuleValue: string;
  consistent: boolean;
}

export interface ManagerialDiagnosticsReport {
  generatedAtIso: string;
  overallCompletenessPercent: number;
  moduleCompleteness: ModuleCompletenessItem[];
  deterministicInsights: DeterministicInsight[];
  consistencyChecks: CrossModuleConsistencyCheck[];
  allChecksConsistent: boolean;
  inconsistenciesCount: number;
  disclaimer: string;
}

/**
 * Executa diagnóstico gerencial 100% determinístico (ZERO inteligência artificial),
 * avaliação de completude de dados e auditoria de consistência cross-module (Teste 13).
 */
export function runManagerialDiagnostics(
  snapshot: ClinicDataSnapshot,
  filters: AnalyticsGlobalFilters,
  todayIso: string,
  precomputedExec?: ExecutiveKpiSnapshot
): ManagerialDiagnosticsReport {
  const exec = precomputedExec ?? computeExecutiveKpiSnapshot(snapshot, filters, todayIso);

  // 1) Cross-module consistency verification (Centralized KPI Hub vs direct domain modules)
  const directInv = computeInventoryDashboardKpis({
    organizationId: snapshot.selectedOrganizationId,
    products: snapshot.inventoryProducts ?? [],
    locations: snapshot.inventoryLocations ?? [],
    lots: snapshot.inventoryLots ?? [],
    movements: snapshot.inventoryMovements ?? [],
    reservations: snapshot.inventoryReservations ?? [],
    purchaseOrders: snapshot.purchaseOrders ?? [],
    settings: snapshot.inventorySettings,
    referenceIsoDate: todayIso,
  });

  const activeProfFilter =
    filters.professionalId && filters.professionalId !== 'all' ? filters.professionalId : undefined;
  const activeSpecialtyFilter =
    filters.specialty && filters.specialty !== 'all' ? filters.specialty : undefined;

  const directSurg = computeSurgicalDashboardMetrics({
    cases: (snapshot.surgicalCases ?? []).filter(
      (c) =>
        (!activeProfFilter || c.responsibleProfessionalId === activeProfFilter) &&
        (!activeSpecialtyFilter || c.specialty === activeSpecialtyFilter)
    ),
    followUpPlans: snapshot.postOpFollowUpPlans ?? [],
    complications: snapshot.postOpComplications ?? [],
    todayIso,
    periodStartIso: filters.periodStart,
    periodEndIso: filters.periodEnd,
  });

  const hasInv = (snapshot.inventoryProducts ?? []).some(
    (p) => p.organizationId === snapshot.selectedOrganizationId && p.active
  );

  const consistencyChecks: CrossModuleConsistencyCheck[] = [
    {
      checkId: 'fin_billing_match',
      label: 'Faturamento reconhecido (Central vs Financeiro)',
      consolidatedValue: formatKpiValue(
        exec.kpiById['fin_recognized_billing']?.value ?? null,
        'currency_cents'
      ),
      sourceModuleValue: formatCentsBRL(exec.financialIntelligence.financialOverview.recognizedBillingCents),
      consistent:
        (exec.kpiById['fin_recognized_billing']?.value ?? 0) ===
        exec.financialIntelligence.financialOverview.recognizedBillingCents,
    },
    {
      checkId: 'fin_cash_result_match',
      label: 'Resultado de caixa (Central vs Fluxo Financeiro)',
      consolidatedValue: formatKpiValue(
        exec.kpiById['fin_cash_result']?.value ?? null,
        'currency_cents'
      ),
      sourceModuleValue: formatCentsBRL(exec.financialIntelligence.financialOverview.cashResultCents),
      consistent:
        (exec.kpiById['fin_cash_result']?.value ?? 0) ===
        exec.financialIntelligence.financialOverview.cashResultCents,
    },
    {
      checkId: 'inv_own_stock_match',
      label: 'Valor do estoque próprio (Central vs Estoque)',
      consolidatedValue: formatKpiValue(
        exec.kpiById['inv_own_stock_value']?.value ?? null,
        'currency_cents'
      ),
      sourceModuleValue: hasInv ? formatCentsBRL(directInv.ownStockManagerialValueCents) : 'Indisponível',
      consistent:
        !hasInv
          ? exec.kpiById['inv_own_stock_value']?.value === null
          : exec.kpiById['inv_own_stock_value']?.value === directInv.ownStockManagerialValueCents,
    },
    {
      checkId: 'surg_performed_match',
      label: 'Cirurgias realizadas (Central vs Módulo Cirúrgico)',
      consolidatedValue: formatKpiValue(
        exec.kpiById['surg_performed_period']?.value ?? null,
        'integer'
      ),
      sourceModuleValue: String(directSurg.performedInPeriodCount),
      consistent:
        exec.kpiById['surg_performed_period']?.value === directSurg.performedInPeriodCount,
    },
    {
      checkId: 'crm_leads_match',
      label: 'Leads do período (Central vs CRM)',
      consolidatedValue: formatKpiValue(exec.kpiById['crm_leads_period']?.value ?? null, 'integer'),
      sourceModuleValue: String(exec.crmMetrics.newLeadsCount),
      consistent: exec.kpiById['crm_leads_period']?.value === exec.crmMetrics.newLeadsCount,
    },
  ];

  // 2) Module data completeness (deterministic heuristic)
  const activeProfs = (snapshot.professionals ?? []).filter((p) => p.active);
  const availConfiguredCount = activeProfs.filter((p) =>
    (snapshot.professionalAvailabilities ?? []).some((a) => a.professionalId === p.id)
  ).length;
  const agendaCompleteness =
    activeProfs.length > 0 ? Math.round((availConfiguredCount / activeProfs.length) * 100) : 0;

  const activeProcs = (snapshot.procedures ?? []).filter((p) => p.active);
  const procsWithSheet = activeProcs.filter((p) =>
    (snapshot.procedureTechnicalSheets ?? []).some((s) => s.active && s.procedureId === p.id)
  ).length;
  const pricingCompleteness =
    activeProcs.length > 0 ? Math.round((procsWithSheet / activeProcs.length) * 100) : 0;

  const accounts = (snapshot.financialAccounts ?? []).filter((a) => a.active);
  const reviewedAccounts = accounts.filter(
    (a) => a.initialBalanceDate && a.initialBalanceDateSource !== 'migrated_unreviewed'
  ).length;
  const financialCompleteness =
    accounts.length > 0 ? Math.round((reviewedAccounts / accounts.length) * 100) : 0;

  const leads = snapshot.crmLeads ?? [];
  const attributedLeads = leads.filter((l) => Boolean(l.acquisitionChannelId)).length;
  const crmCompleteness =
    leads.length > 0 ? Math.round((attributedLeads / leads.length) * 100) : 100;

  const invProducts = (snapshot.inventoryProducts ?? []).filter((p) => p.active);
  const invWithMinStock = invProducts.filter((p) => p.minStockQty > 0).length;
  const inventoryCompleteness =
    invProducts.length > 0 ? Math.round((invWithMinStock / invProducts.length) * 100) : 0;

  const moduleCompleteness: ModuleCompletenessItem[] = [
    {
      moduleName: 'Agenda e Capacidade',
      completenessPercent: agendaCompleteness,
      details: `${availConfiguredCount}/${activeProfs.length} profissional(is) ativo(s) com disponibilidade semanal configurada.`,
      route: '/agenda',
    },
    {
      moduleName: 'Financeiro (Contas e Saldos)',
      completenessPercent: financialCompleteness,
      details: `${reviewedAccounts}/${accounts.length} conta(s) ativa(s) com data de saldo inicial revisada.`,
      route: '/financeiro',
    },
    {
      moduleName: 'Precificação (Fichas Técnicas)',
      completenessPercent: pricingCompleteness,
      details: `${procsWithSheet}/${activeProcs.length} procedimento(s) ativo(s) vinculados a ficha técnica.`,
      route: '/precificacao',
    },
    {
      moduleName: 'CRM (Atribuição de Origem)',
      completenessPercent: crmCompleteness,
      details: `${attributedLeads}/${leads.length} lead(s) com canal de aquisição informado.`,
      route: '/crm',
    },
    {
      moduleName: 'Estoque (Parâmetros Mínimos)',
      completenessPercent: inventoryCompleteness,
      details: `${invWithMinStock}/${invProducts.length} produto(s) ativo(s) com estoque mínimo parametrizado.`,
      route: '/estoque',
    },
  ];

  const overallCompletenessPercent = Math.round(
    moduleCompleteness.reduce((s, m) => s + m.completenessPercent, 0) / moduleCompleteness.length
  );

  // 3) Deterministic insights (pure rules, zero generative AI)
  const deterministicInsights: DeterministicInsight[] = [];

  if (
    exec.productivity.occupancyRatePercent !== null &&
    exec.productivity.occupancyRatePercent < 55
  ) {
    deterministicInsights.push({
      id: 'insight_low_occupancy',
      severity: 'atencao',
      domain: 'Agenda',
      title: 'Capacidade ociosa relevante na agenda',
      evidence: `Ocupação apurada de ${formatKpiValue(exec.productivity.occupancyRatePercent, 'percent')} (${exec.productivity.scheduledHours}h agendadas de ${exec.productivity.availableHours}h disponíveis).`,
      suggestedAction: 'Ative campanhas de retorno no CRM ou revise bloqueios e grade de disponibilidade.',
      route: '/agenda',
    });
  }

  if (exec.productivity.noShowRatePercent !== null && exec.productivity.noShowRatePercent > 8) {
    deterministicInsights.push({
      id: 'insight_high_noshow',
      severity: 'critico',
      domain: 'Agenda',
      title: 'Índice de faltas (no-show) acima de 8%',
      evidence: `${exec.productivity.noShowCount} falta(s) registradas (${formatKpiValue(exec.productivity.noShowRatePercent, 'percent')} dos atendimentos não cancelados).`,
      suggestedAction: 'Reforce a confirmação prévia de agendamentos e utilize a lista de espera para encaixes.',
      route: '/agenda',
    });
  }

  if (exec.financialIntelligence.cashVsAccrual.overdueReceivablesCents > 0) {
    deterministicInsights.push({
      id: 'insight_overdue_receivables',
      severity: 'critico',
      domain: 'Financeiro',
      title: 'Recebíveis vencidos impactam o caixa operacional',
      evidence: `${formatCentsBRL(exec.financialIntelligence.cashVsAccrual.overdueReceivablesCents)} em parcelas vencidas; gap competência vs caixa de ${formatCentsBRL(exec.financialIntelligence.cashVsAccrual.billingMinusReceiptsGapCents)}.`,
      suggestedAction: 'Priorize a conciliação e cobrança administrativa em Financeiro > Contas a Receber.',
      route: '/financeiro',
    });
  }

  if (exec.financialIntelligence.lowMarginProcedures.length > 0) {
    deterministicInsights.push({
      id: 'insight_low_margin_procedures',
      severity: 'atencao',
      domain: 'Precificação',
      title: `${exec.financialIntelligence.lowMarginProcedures.length} procedimento(s) com margem operacional abaixo do limite`,
      evidence: `Procedimentos sinalizados na análise estimada: ${exec.financialIntelligence.lowMarginProcedures.slice(0, 3).map((p) => p.procedureName).join(', ')}.`,
      suggestedAction: 'Revise fichas técnicas, tempo clínico ou tabela de honorários em Precificação.',
      route: '/precificacao',
    });
  }

  if (exec.inventoryKpis.expiredLotsCount > 0 || exec.inventoryKpis.belowMinProductsCount > 0) {
    deterministicInsights.push({
      id: 'insight_inventory_risk',
      severity: exec.inventoryKpis.expiredLotsCount > 0 ? 'critico' : 'atencao',
      domain: 'Estoque',
      title: 'Riscos operacionais identificados no estoque',
      evidence: `${exec.inventoryKpis.expiredLotsCount} lote(s) vencido(s) e ${exec.inventoryKpis.belowMinProductsCount} item(ns) abaixo do mínimo.`,
      suggestedAction: 'Verifique a aba de Validade e Compras no módulo Estoque.',
      route: '/estoque',
    });
  }

  if (pricingCompleteness < 100 && activeProcs.length > 0) {
    deterministicInsights.push({
      id: 'insight_missing_tech_sheets',
      severity: 'info',
      domain: 'Qualidade de Dados',
      title: 'Procedimentos sem ficha técnica reduzem a precisão da rentabilidade',
      evidence: `${activeProcs.length - procsWithSheet} de ${activeProcs.length} procedimentos ativos ainda não possuem ficha técnica.`,
      suggestedAction: 'Cadastre fichas técnicas no módulo Precificação para ampliar o mix analisado.',
      route: '/precificacao',
    });
  }

  const inconsistenciesCount =
    exec.financialIntelligence.financialOverview.inconsistentDateIssues.length +
    consistencyChecks.filter((c) => !c.consistent).length;

  return {
    generatedAtIso: new Date().toISOString(),
    overallCompletenessPercent,
    moduleCompleteness,
    deterministicInsights,
    consistencyChecks,
    allChecksConsistent: consistencyChecks.every((c) => c.consistent),
    inconsistenciesCount,
    disclaimer:
      'Diagnóstico gerado exclusivamente por regras determinísticas sobre os registros locais demonstrativos — sem uso de inteligência artificial e sem caráter clínico ou contábil oficial.',
  };
}
