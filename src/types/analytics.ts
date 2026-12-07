import type { EntityId, Timestamps } from './models';

export type ExecutiveProfileView =
  | 'gestor'
  | 'profissional_autonomo'
  | 'recepcao_comercial'
  | 'financeiro';

export type ExecutiveDashboardCardId =
  | 'today_appointments'
  | 'today_confirmed'
  | 'active_patients'
  | 'today_surgeries'
  | 'period_attendance_summary'
  | 'new_patients_and_channels'
  | 'clinical_production'
  | 'quotation_acceptance'
  | 'monthly_billing'
  | 'monthly_receipts'
  | 'cash_result'
  | 'receivables_portfolio'
  | 'professional_remuneration'
  | 'partner_clinic_revenue'
  | 'profitability_comparison'
  | 'insurance_billing_summary'
  | 'agenda_occupancy'
  | 'crm_conversion'
  | 'inventory_own_value'
  | 'open_alerts_summary'
  | 'goals_progress_summary';

export type ExecutiveDashboardPayerFilter = 'all' | 'particular' | 'convenio';

export interface ExecutiveDashboardPreferences {
  profileView: ExecutiveProfileView;
  visibleCardIds: ExecutiveDashboardCardId[];
  cardOrder: ExecutiveDashboardCardId[];
  defaultPeriodDays: 7 | 30 | 90;
  defaultServiceLocationId?: EntityId | 'all';
  defaultPayerType?: ExecutiveDashboardPayerFilter;
  updatedAt: string;
}

export type KpiDataBasis = 'apurado' | 'estimado' | 'previsto' | 'indisponivel';

export type KpiDomainCategory =
  | 'financeiro'
  | 'operacional'
  | 'economico'
  | 'comercial'
  | 'cirurgico'
  | 'estoque'
  | 'convenios';

export type KpiFormatKind = 'currency_cents' | 'percent' | 'integer' | 'hours' | 'decimal';

export type ManagerialGoalMetricKey =
  | 'recognized_billing_cents'
  | 'effective_receipts_cents'
  | 'cash_result_cents'
  | 'agenda_occupancy_percent'
  | 'attended_hours'
  | 'no_show_rate_percent'
  | 'cancellation_rate_percent'
  | 'new_patients_attended'
  | 'crm_leads_count'
  | 'crm_won_opportunities_count'
  | 'surgeries_performed_count';

export type ManagerialGoalDirection = 'increase' | 'decrease';

export interface ManagerialGoal extends Timestamps {
  id: EntityId;
  organizationId: EntityId;
  clinicId: EntityId;
  title: string;
  metricKey: ManagerialGoalMetricKey;
  direction: ManagerialGoalDirection;
  /** Valor-alvo: em centavos para métricas monetárias, percentual (0..100) para taxas, ou número inteiro/horas. */
  targetValue: number;
  unit: KpiFormatKind;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  professionalId?: EntityId;
  careStructureProfileId?: EntityId;
  notes?: string;
  active: boolean;
}

export type AnalyticsAlertCategory =
  | 'agenda'
  | 'financeiro'
  | 'cirurgia'
  | 'pos_operatorio'
  | 'estoque'
  | 'crm'
  | 'qualidade_dados';

export type AnalyticsAlertSeverity = 'info' | 'atencao' | 'critico';

/**
 * Estado administrativo de leitura/ciência de um alerta.
 * IMPORTANTE: marcar um alerta como lido (isRead = true) NUNCA resolve sua causa raiz!
 * A resolução (isResolved) depende exclusivamente da eliminação da condição no módulo de origem.
 */
export interface AnalyticsAlertState {
  alertKey: string;
  isRead: boolean;
  readAt?: string;
  readByName?: string;
  updatedAt: string;
}

export type AnalyticsReportId =
  | 'executive_summary'
  | 'agenda_productivity'
  | 'financial_consolidated'
  | 'economic_profitability'
  | 'commercial_crm'
  | 'surgical_postop'
  | 'inventory_assets'
  | 'goals_and_alerts';

export interface AnalyticsGlobalFilters {
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  professionalId?: EntityId | 'all';
  serviceLocationId?: EntityId | 'all';
  payerType?: ExecutiveDashboardPayerFilter;
  careStructureProfileId?: EntityId | 'all';
  specialty?: string | 'all';
}
