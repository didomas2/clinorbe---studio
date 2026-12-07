import { addDaysToIsoDate } from '@/src/lib/date';
import { generateUuid } from '@/src/lib/uuid';
import type {
  AnalyticsAlertState,
  AnalyticsReportId,
  ExecutiveDashboardCardId,
  ExecutiveDashboardPreferences,
  ExecutiveProfileView,
  ManagerialGoal,
} from '@/src/types/analytics';
import type { CareStructureProfile, EntityId, Professional } from '@/src/types/models';

export const ALL_EXECUTIVE_DASHBOARD_CARD_IDS: ExecutiveDashboardCardId[] = [
  'today_appointments',
  'today_confirmed',
  'active_patients',
  'today_surgeries',
  'period_attendance_summary',
  'new_patients_and_channels',
  'clinical_production',
  'quotation_acceptance',
  'monthly_billing',
  'monthly_receipts',
  'cash_result',
  'receivables_portfolio',
  'professional_remuneration',
  'partner_clinic_revenue',
  'profitability_comparison',
  'insurance_billing_summary',
  'agenda_occupancy',
  'crm_conversion',
  'inventory_own_value',
  'open_alerts_summary',
  'goals_progress_summary',
];

export const PROFILE_DEFAULT_CARDS: Record<ExecutiveProfileView, ExecutiveDashboardCardId[]> = {
  gestor: [
    'today_appointments',
    'period_attendance_summary',
    'new_patients_and_channels',
    'clinical_production',
    'quotation_acceptance',
    'monthly_billing',
    'monthly_receipts',
    'cash_result',
    'receivables_portfolio',
    'professional_remuneration',
    'partner_clinic_revenue',
    'profitability_comparison',
    'insurance_billing_summary',
    'agenda_occupancy',
    'crm_conversion',
    'inventory_own_value',
  ],
  profissional_autonomo: [
    'today_appointments',
    'today_confirmed',
    'period_attendance_summary',
    'clinical_production',
    'quotation_acceptance',
    'agenda_occupancy',
    'professional_remuneration',
    'partner_clinic_revenue',
    'profitability_comparison',
    'today_surgeries',
  ],
  recepcao_comercial: [
    'today_appointments',
    'today_confirmed',
    'active_patients',
    'period_attendance_summary',
    'new_patients_and_channels',
    'quotation_acceptance',
    'agenda_occupancy',
    'crm_conversion',
  ],
  financeiro: [
    'monthly_billing',
    'monthly_receipts',
    'cash_result',
    'receivables_portfolio',
    'quotation_acceptance',
    'professional_remuneration',
    'partner_clinic_revenue',
    'profitability_comparison',
    'insurance_billing_summary',
    'inventory_own_value',
  ],
};

export function createDefaultExecutiveDashboardPreferences(
  nowIso: string,
  profileView: ExecutiveProfileView = 'gestor'
): ExecutiveDashboardPreferences {
  return {
    profileView,
    visibleCardIds: [...PROFILE_DEFAULT_CARDS[profileView]],
    cardOrder: [...ALL_EXECUTIVE_DASHBOARD_CARD_IDS],
    defaultPeriodDays: 30,
    defaultServiceLocationId: 'all',
    defaultPayerType: 'all',
    updatedAt: nowIso,
  };
}

export function createDefaultFavoriteReportIds(): AnalyticsReportId[] {
  return ['executive_summary', 'financial_consolidated', 'agenda_productivity'];
}

export interface AnalyticsSeedBundle {
  executiveDashboardPrefs: ExecutiveDashboardPreferences;
  managerialGoals: ManagerialGoal[];
  alertStates: AnalyticsAlertState[];
  favoriteReportIds: AnalyticsReportId[];
}

export function createAnalyticsSeedData(params: {
  organizationId: EntityId;
  clinicId: EntityId;
  todayIso: string;
  nowIso: string;
  professionals: Professional[];
  careStructureProfiles: CareStructureProfile[];
}): AnalyticsSeedBundle {
  const { organizationId, clinicId, todayIso, nowIso, professionals, careStructureProfiles } = params;

  // Monthly reference window anchored on the current month of todayIso
  const monthStart = `${todayIso.slice(0, 7)}-01`;
  const monthEnd = addDaysToIsoDate(monthStart, 29);
  const firstProf = professionals[0];
  const ownProfile = careStructureProfiles.find((p) => p.active);

  const managerialGoals: ManagerialGoal[] = [
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      title: 'Meta mensal de faturamento reconhecido',
      metricKey: 'recognized_billing_cents',
      direction: 'increase',
      targetValue: 3500000, // R$ 35.000,00
      unit: 'currency_cents',
      periodStart: monthStart,
      periodEnd: monthEnd,
      careStructureProfileId: ownProfile?.id,
      notes: 'Baseada em títulos de contas a receber não cancelados por data de competência.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      title: 'Taxa de ocupação operacional da agenda',
      metricKey: 'agenda_occupancy_percent',
      direction: 'increase',
      targetValue: 75,
      unit: 'percent',
      periodStart: monthStart,
      periodEnd: monthEnd,
      notes: 'Horas ocupadas sem sobreposição divididas pelas horas disponíveis no período.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      title: 'Redução da taxa de faltas (no-show)',
      metricKey: 'no_show_rate_percent',
      direction: 'decrease',
      targetValue: 5,
      unit: 'percent',
      periodStart: monthStart,
      periodEnd: monthEnd,
      notes: 'Meta de redução: manter índice de faltas igual ou inferior a 5%.',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      title: 'Recebimentos efetivos no caixa',
      metricKey: 'effective_receipts_cents',
      direction: 'increase',
      targetValue: 2800000, // R$ 28.000,00
      unit: 'currency_cents',
      periodStart: monthStart,
      periodEnd: monthEnd,
      professionalId: firstProf?.id,
      notes: 'Entradas operacionais liquidadas em caixa no período (exclui transferências internas).',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: generateUuid(),
      organizationId,
      clinicId,
      title: 'Novos pacientes efetivamente atendidos',
      metricKey: 'new_patients_attended',
      direction: 'increase',
      targetValue: 12,
      unit: 'integer',
      periodStart: monthStart,
      periodEnd: monthEnd,
      notes: 'Pacientes com primeiro atendimento concluído no período (distinto de cadastro).',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  return {
    executiveDashboardPrefs: createDefaultExecutiveDashboardPreferences(nowIso, 'gestor'),
    managerialGoals,
    alertStates: [],
    favoriteReportIds: createDefaultFavoriteReportIds(),
  };
}
