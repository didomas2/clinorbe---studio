// ============================================================================
// CLINORBE — MOTOR DO DASHBOARD EXECUTIVO, RBAC E FILTROS (HT-DEV-CZ-I014)
// Consolida indicadores operacionais, clínicos, comerciais, financeiros,
// econômicos, de convênios e de estoque sem duplicidade de revisões ou repasses.
// ============================================================================

import type { PermissionCode } from '@/shared/authContracts';
import {
  ALL_EXECUTIVE_DASHBOARD_CARD_IDS,
  createDefaultExecutiveDashboardPreferences,
  PROFILE_DEFAULT_CARDS,
} from '@/src/data/analyticsSeedData';
import { findUserWorkspacePreference } from '@/src/domain/agendaPreferencesRules';
import {
  computeFiveBucketFinancialReconciliation,
  type FiveBucketFinancialReconciliation,
} from '@/src/domain/financialReportingRules';
import { formatCentsBRL } from '@/src/domain/financialMath';
import {
  computeInsuranceFinancialDistinction,
  type InsuranceFinancialDistinction,
} from '@/src/domain/insurance/insuranceRules';
import { addDaysToIsoDate, isValidCivilDate, toCivilDateInTimezone } from '@/src/lib/date';
import type { ClinicDataSnapshot } from '@/src/repositories/contracts';
import type {
  AnalyticsGlobalFilters,
  ExecutiveDashboardCardId,
  ExecutiveDashboardPayerFilter,
  ExecutiveDashboardPreferences,
  ExecutiveProfileView,
  KpiDataBasis,
} from '@/src/types/analytics';
import type { EntityId, MoneyCents } from '@/src/types/models';
import {
  computeExecutiveKpiSnapshot,
  computePeriodVariation,
  computePreviousComparisonPeriod,
  type ExecutiveKpiSnapshot,
  type PeriodVariationResult,
} from './kpiCatalogAndComparisonRules';
import { formatKpiValue } from './goalsAlertsAndDiagnosticsRules';

export interface DashboardCardAccessPolicy {
  cardId: ExecutiveDashboardCardId;
  label: string;
  domain: 'operacional' | 'clinico' | 'comercial' | 'financeiro' | 'economico' | 'convenios' | 'estoque' | 'governanca';
  /** Se omitido, liberado para qualquer usuário autenticado com acesso ao dashboard. */
  requiredAnyPermissions?: readonly PermissionCode[];
  baseRoute: string;
  formulaExplanation: string;
}

export const DASHBOARD_CARD_POLICIES: Record<ExecutiveDashboardCardId, DashboardCardAccessPolicy> = {
  today_appointments: {
    cardId: 'today_appointments',
    label: 'Agendados para hoje',
    domain: 'operacional',
    requiredAnyPermissions: ['agenda.view'],
    baseRoute: '/agenda',
    formulaExplanation:
      'Total de agendamentos ativos (exclui cancelados) na data atual, respeitando os filtros de profissional, local e pagador.',
  },
  today_confirmed: {
    cardId: 'today_confirmed',
    label: 'Confirmados hoje',
    domain: 'operacional',
    requiredAnyPermissions: ['agenda.view'],
    baseRoute: '/agenda',
    formulaExplanation:
      'Agendamentos de hoje com situação "Confirmado", respeitando os filtros ativos do painel.',
  },
  active_patients: {
    cardId: 'active_patients',
    label: 'Pacientes ativos',
    domain: 'operacional',
    requiredAnyPermissions: ['patients.view'],
    baseRoute: '/pacientes',
    formulaExplanation:
      'Pacientes com situação cadastral ativa na organização selecionada (independente de cadastro completo ou incompleto).',
  },
  today_surgeries: {
    cardId: 'today_surgeries',
    label: 'Cirurgias hoje',
    domain: 'clinico',
    requiredAnyPermissions: ['clinical_records.view'],
    baseRoute: '/cirurgias',
    formulaExplanation:
      'Agendamentos do tipo cirúrgico não cancelados na data atual (restrito a perfis com acesso clínico).',
  },
  period_attendance_summary: {
    cardId: 'period_attendance_summary',
    label: 'Atendimentos e cancelamentos',
    domain: 'operacional',
    requiredAnyPermissions: ['agenda.view'],
    baseRoute: '/agenda',
    formulaExplanation:
      'Total de atendimentos concluídos no período, acompanhado das taxas de cancelamento e faltas (no-show) sem sobreposição de encaixes.',
  },
  new_patients_and_channels: {
    cardId: 'new_patients_and_channels',
    label: 'Novos pacientes e canais',
    domain: 'comercial',
    requiredAnyPermissions: ['patients.view', 'crm.manage'],
    baseRoute: '/pacientes',
    formulaExplanation:
      'Pacientes cujo primeiro atendimento concluído ocorreu no período (distinto da data de cadastro) e canal de aquisição predominante no período.',
  },
  clinical_production: {
    cardId: 'clinical_production',
    label: 'Produção clínica concluída',
    domain: 'clinico',
    requiredAnyPermissions: ['clinical_records.view'],
    baseRoute: '/planos-tratamento',
    formulaExplanation:
      'Soma do valor de referência de etapas realizadas e execuções clínicas concluídas no período, sem duplicar etapas já vinculadas a execuções e independente de recebimento em caixa.',
  },
  quotation_acceptance: {
    cardId: 'quotation_acceptance',
    label: 'Aceite de orçamentos',
    domain: 'comercial',
    requiredAnyPermissions: ['finance.manage_budgets', 'finance.view', 'crm.manage'],
    baseRoute: '/financeiro/orcamentos',
    formulaExplanation:
      'Taxa e valor aceito dos orçamentos do período. Exclui revisões substituídas (supersededByBudgetId) e contabiliza apenas acceptedTotalCents nos aceites parciais.',
  },
  monthly_billing: {
    cardId: 'monthly_billing',
    label: 'Faturamento (competência)',
    domain: 'financeiro',
    requiredAnyPermissions: ['finance.view'],
    baseRoute: '/financeiro',
    formulaExplanation:
      'Soma de netAmountCents dos títulos a receber não cancelados com data de competência no período (sem duplicar guias de convênio).',
  },
  monthly_receipts: {
    cardId: 'monthly_receipts',
    label: 'Recebimentos efetivos (caixa)',
    domain: 'financeiro',
    requiredAnyPermissions: ['finance.view'],
    baseRoute: '/financeiro',
    formulaExplanation:
      'Entradas operacionais liquidadas em caixa no período, líquidas de estornos e excluindo transferências entre contas próprias.',
  },
  cash_result: {
    cardId: 'cash_result',
    label: 'Resultado de caixa',
    domain: 'financeiro',
    requiredAnyPermissions: ['finance.view'],
    baseRoute: '/financeiro',
    formulaExplanation:
      'Recebimentos efetivos menos pagamentos efetivos no período (exclui transferências internas; não equivale a lucro contábil ou DRE fiscal).',
  },
  receivables_portfolio: {
    cardId: 'receivables_portfolio',
    label: 'Carteira a receber',
    domain: 'financeiro',
    requiredAnyPermissions: ['finance.view'],
    baseRoute: '/financeiro',
    formulaExplanation:
      'Saldo pendente de parcelas a receber ativas com destaque separado para parcelas vencidas (inadimplência) na data de referência.',
  },
  professional_remuneration: {
    cardId: 'professional_remuneration',
    label: 'Remuneração profissional',
    domain: 'financeiro',
    requiredAnyPermissions: ['finance.view'],
    baseRoute: '/financeiro',
    formulaExplanation:
      'Comissões apuradas por competência (não estornadas) e repasses efetivamente pagos no período (caixa), estritamente separados da receita de clínicas parceiras.',
  },
  partner_clinic_revenue: {
    cardId: 'partner_clinic_revenue',
    label: 'Clínica parceira × Receita própria',
    domain: 'economico',
    requiredAnyPermissions: ['finance.view', 'pricing.view'],
    baseRoute: '/precificacao',
    formulaExplanation:
      'Separa a receita própria retida pela organização/profissional da receita bruta atribuída a clínicas parceiras ou terceiros, evitando inflar o faturamento próprio.',
  },
  profitability_comparison: {
    cardId: 'profitability_comparison',
    label: 'Rentabilidade estimada × apurada',
    domain: 'economico',
    requiredAnyPermissions: ['pricing.view', 'finance.view'],
    baseRoute: '/precificacao',
    formulaExplanation:
      'Compara a margem de contribuição ESTIMADA (fichas técnicas de precificação) com a margem operacional APURADA no caixa/consumo real do período, sem misturar bases.',
  },
  insurance_billing_summary: {
    cardId: 'insurance_billing_summary',
    label: 'Convênios e faturamento',
    domain: 'convenios',
    requiredAnyPermissions: ['insurance.reports.view', 'insurance.billing.manage', 'finance.view'],
    baseRoute: '/convenios',
    formulaExplanation:
      'Total faturado em guias, aprovado, glosado e efetivamente recebido/conciliado de operadoras no período, sem duplicar títulos já contabilizados no contas a receber.',
  },
  agenda_occupancy: {
    cardId: 'agenda_occupancy',
    label: 'Ocupação da agenda',
    domain: 'operacional',
    requiredAnyPermissions: ['agenda.view'],
    baseRoute: '/agenda',
    formulaExplanation:
      'Horas agendadas (união de intervalos sem dupla contagem de encaixes) divididas pelas horas disponíveis líquidas de bloqueios restritivos.',
  },
  crm_conversion: {
    cardId: 'crm_conversion',
    label: 'Conversão CRM',
    domain: 'comercial',
    requiredAnyPermissions: ['crm.manage'],
    baseRoute: '/crm',
    formulaExplanation:
      'Percentual de leads da coorte do período efetivamente convertidos em pacientes ou oportunidades ganhas, excluindo revisões duplicadas.',
  },
  inventory_own_value: {
    cardId: 'inventory_own_value',
    label: 'Estoque próprio',
    domain: 'estoque',
    requiredAnyPermissions: ['inventory.manage'],
    baseRoute: '/estoque',
    formulaExplanation:
      'Valoração gerencial exclusiva de saldos de propriedade própria (clínica/profissional), excluindo consignados, hospitalares e materiais de terceiros.',
  },
  open_alerts_summary: {
    cardId: 'open_alerts_summary',
    label: 'Alertas administrativos',
    domain: 'governanca',
    requiredAnyPermissions: ['agenda.view', 'finance.view', 'inventory.manage', 'crm.manage'],
    baseRoute: '/relatorios/alertas',
    formulaExplanation:
      'Pendências administrativas ativas filtradas apenas para os domínios autorizados ao seu perfil (marcar ciência não resolve a causa raiz).',
  },
  goals_progress_summary: {
    cardId: 'goals_progress_summary',
    label: 'Metas gerenciais',
    domain: 'governanca',
    requiredAnyPermissions: ['pricing.view', 'reports.export', 'finance.view'],
    baseRoute: '/relatorios/metas',
    formulaExplanation:
      'Progresso das metas gerenciais ativas no período, acessível somente a perfis com permissão de indicadores/gestão.',
  },
};

export function isDashboardCardAllowed(
  cardId: ExecutiveDashboardCardId,
  effectivePermissions?: readonly PermissionCode[]
): boolean {
  if (!effectivePermissions) return true;
  const policy = DASHBOARD_CARD_POLICIES[cardId];
  if (!policy) return false;
  if (!policy.requiredAnyPermissions || policy.requiredAnyPermissions.length === 0) {
    return true;
  }
  const permSet = new Set<PermissionCode>(effectivePermissions);
  return policy.requiredAnyPermissions.some((p) => permSet.has(p));
}

export function getAllowedDashboardCardIds(
  effectivePermissions?: readonly PermissionCode[]
): ExecutiveDashboardCardId[] {
  return ALL_EXECUTIVE_DASHBOARD_CARD_IDS.filter((id) =>
    isDashboardCardAllowed(id, effectivePermissions)
  );
}

export interface DashboardSectionPermissions {
  canViewAgenda: boolean;
  canViewPatients: boolean;
  canViewClinical: boolean;
  canViewFinancial: boolean;
  canViewPricing: boolean;
  canViewCrm: boolean;
  canViewInventory: boolean;
  canViewInsurance: boolean;
  canViewAnalyticsReports: boolean;
}

export function resolveDashboardSectionPermissions(
  effectivePermissions?: readonly PermissionCode[]
): DashboardSectionPermissions {
  if (!effectivePermissions) {
    return {
      canViewAgenda: true,
      canViewPatients: true,
      canViewClinical: true,
      canViewFinancial: true,
      canViewPricing: true,
      canViewCrm: true,
      canViewInventory: true,
      canViewInsurance: true,
      canViewAnalyticsReports: true,
    };
  }
  const set = new Set<PermissionCode>(effectivePermissions);
  return {
    canViewAgenda: set.has('agenda.view'),
    canViewPatients: set.has('patients.view'),
    canViewClinical: set.has('clinical_records.view'),
    canViewFinancial: set.has('finance.view'),
    canViewPricing: set.has('pricing.view'),
    canViewCrm: set.has('crm.manage'),
    canViewInventory: set.has('inventory.manage'),
    canViewInsurance:
      set.has('insurance.reports.view') ||
      set.has('insurance.billing.manage') ||
      set.has('finance.view'),
    canViewAnalyticsReports:
      set.has('pricing.view') || set.has('reports.export') || set.has('audit.view'),
  };
}

/**
 * Resolve as preferências do dashboard executivo com isolamento estrito por `(organizationId, userId)`.
 * Fallback seguro para `snapshot.executiveDashboardPrefs` (legado) ou padrão do perfil.
 */
export function resolveUserDashboardPreferences(params: {
  snapshot: Pick<
    ClinicDataSnapshot,
    'selectedOrganizationId' | 'userWorkspacePreferences' | 'executiveDashboardPrefs'
  >;
  userId?: EntityId;
  effectivePermissions?: readonly PermissionCode[];
  fallbackProfile?: ExecutiveProfileView;
}): ExecutiveDashboardPreferences {
  const { snapshot, userId, effectivePermissions, fallbackProfile = 'gestor' } = params;
  const userPref = userId
    ? findUserWorkspacePreference(
        snapshot.userWorkspacePreferences,
        snapshot.selectedOrganizationId,
        userId
      )
    : undefined;

  const rawPrefs =
    userPref?.dashboardPreferences ??
    snapshot.executiveDashboardPrefs ??
    createDefaultExecutiveDashboardPreferences(new Date().toISOString(), fallbackProfile);

  const normalizedOrder: ExecutiveDashboardCardId[] = [
    ...rawPrefs.cardOrder.filter((id) => ALL_EXECUTIVE_DASHBOARD_CARD_IDS.includes(id)),
    ...ALL_EXECUTIVE_DASHBOARD_CARD_IDS.filter((id) => !rawPrefs.cardOrder.includes(id)),
  ];

  const filteredVisible = rawPrefs.visibleCardIds.filter(
    (id) =>
      ALL_EXECUTIVE_DASHBOARD_CARD_IDS.includes(id) &&
      isDashboardCardAllowed(id, effectivePermissions)
  );

  // If legacy profile defaults resulted in zero visible authorized cards, pick authorized cards from profile default
  const safeVisible =
    filteredVisible.length > 0
      ? filteredVisible
      : PROFILE_DEFAULT_CARDS[rawPrefs.profileView].filter((id) =>
          isDashboardCardAllowed(id, effectivePermissions)
        );

  return {
    profileView: rawPrefs.profileView,
    visibleCardIds: safeVisible,
    cardOrder: normalizedOrder,
    defaultPeriodDays: rawPrefs.defaultPeriodDays,
    defaultServiceLocationId: rawPrefs.defaultServiceLocationId ?? 'all',
    defaultPayerType: rawPrefs.defaultPayerType ?? 'all',
    updatedAt: rawPrefs.updatedAt,
  };
}

export interface QuotationAcceptanceSummary {
  totalEligibleCount: number;
  acceptedCount: number;
  fullAcceptedCount: number;
  partialAcceptedCount: number;
  pendingCount: number;
  rejectedCount: number;
  supersededExcludedCount: number;
  presentedValueCents: MoneyCents;
  acceptedValueCents: MoneyCents;
  acceptanceRatePercent: number | null;
  dataBasis: KpiDataBasis;
}

export interface AcquisitionChannelBreakdownItem {
  channelId: string;
  channelName: string;
  leadsCount: number;
  patientsCount: number;
}

export interface ProfitabilityComparisonSummary {
  estimatedMarginPercent: number | null;
  estimatedBasis: KpiDataBasis;
  actualOperationalMarginPercent: number | null;
  actualBasis: KpiDataBasis;
  actualReceiptsCents: MoneyCents;
  actualOperationalPaymentsCents: MoneyCents;
  actualExecutionProductionCents: MoneyCents;
  actualExecutionMaterialCostCents: MoneyCents;
  actualExecutionNetAfterMaterialsCents: MoneyCents | null;
  methodologyNote: string;
}

export interface PartnerVsRemunerationSummary {
  ownRevenueCents: MoneyCents;
  partnerClinicGrossRevenueCents: MoneyCents;
  professionalCommissionsAccruedCents: MoneyCents;
  professionalPayoutsPaidCents: MoneyCents;
  hasPartnerRevenueData: boolean;
  dataBasis: KpiDataBasis;
}

export interface ExecutiveDashboardCardView {
  cardId: ExecutiveDashboardCardId;
  label: string;
  value: string;
  detail: string;
  dataBasis: KpiDataBasis;
  variation: PeriodVariationResult | null;
  formulaExplanation: string;
  availabilityNote?: string;
  targetRoute: string;
  accentClass?: string;
}

export type DashboardPeriodPreset = '7' | '30' | '90' | 'custom';

export type DashboardPeriodErrorCode =
  | 'missing_both'
  | 'missing_start'
  | 'missing_end'
  | 'invalid_start'
  | 'invalid_end'
  | 'reversed_range';

export interface DashboardPeriodValidationResult {
  valid: boolean;
  periodStart?: string;
  periodEnd?: string;
  previousPeriodStart?: string;
  previousPeriodEnd?: string;
  durationDays?: number;
  errorCode?: DashboardPeriodErrorCode;
  errorMessage?: string;
  fieldErrors?: {
    start?: string;
    end?: string;
  };
}

/**
 * Valida explicitamente o período selecionado no Dashboard Executivo (HT-BUG-CZ-003).
 * Rejeita datas ausentes, datas inválidas no calendário civil e períodos invertidos,
 * sem nunca substituir silenciosamente um período personalizado inválido pelos últimos 30 dias.
 */
export function validateDashboardPeriodRange(params: {
  preset: DashboardPeriodPreset;
  customStart?: string;
  customEnd?: string;
  todayIso: string;
}): DashboardPeriodValidationResult {
  const { preset, customStart, customEnd, todayIso } = params;

  if (preset !== 'custom') {
    if (!isValidCivilDate(todayIso)) {
      return {
        valid: false,
        errorCode: 'invalid_end',
        errorMessage: 'Data de referência do painel inválida. Recarregue a página ou ajuste o período.',
      };
    }
    const days = preset === '7' ? 7 : preset === '90' ? 90 : 30;
    const periodStart = addDaysToIsoDate(todayIso, -(days - 1));
    const periodEnd = todayIso;
    const prev = computePreviousComparisonPeriod(periodStart, periodEnd);
    return {
      valid: true,
      periodStart,
      periodEnd,
      previousPeriodStart: prev.previousStart,
      previousPeriodEnd: prev.previousEnd,
      durationDays: prev.durationDays,
    };
  }

  const start = typeof customStart === 'string' ? customStart.trim() : '';
  const end = typeof customEnd === 'string' ? customEnd.trim() : '';

  if (!start && !end) {
    return {
      valid: false,
      errorCode: 'missing_both',
      errorMessage: 'Informe a data inicial e a data final do período personalizado.',
      fieldErrors: {
        start: 'Informe a data inicial.',
        end: 'Informe a data final.',
      },
    };
  }

  if (!start) {
    const endValid = isValidCivilDate(end);
    return {
      valid: false,
      errorCode: 'missing_start',
      errorMessage: endValid
        ? 'Informe a data inicial do período personalizado.'
        : 'Informe uma data inicial válida e corrija a data final do período personalizado.',
      fieldErrors: {
        start: 'Informe a data inicial.',
        ...(endValid ? {} : { end: 'Data final inválida no calendário.' }),
      },
    };
  }

  if (!end) {
    const startValid = isValidCivilDate(start);
    return {
      valid: false,
      errorCode: 'missing_end',
      errorMessage: startValid
        ? 'Informe a data final do período personalizado.'
        : 'Corrija a data inicial e informe a data final do período personalizado.',
      fieldErrors: {
        ...(startValid ? {} : { start: 'Data inicial inválida no calendário.' }),
        end: 'Informe a data final.',
      },
    };
  }

  const startValid = isValidCivilDate(start);
  const endValid = isValidCivilDate(end);

  if (!startValid && !endValid) {
    return {
      valid: false,
      errorCode: 'invalid_start',
      errorMessage:
        'A data inicial e a data final informadas são inválidas. Utilize datas reais no formato AAAA-MM-DD.',
      fieldErrors: {
        start: 'Data inicial inválida no calendário.',
        end: 'Data final inválida no calendário.',
      },
    };
  }

  if (!startValid) {
    return {
      valid: false,
      errorCode: 'invalid_start',
      errorMessage: 'A data inicial informada é inválida. Utilize uma data real no calendário.',
      fieldErrors: {
        start: 'Data inicial inválida no calendário.',
      },
    };
  }

  if (!endValid) {
    return {
      valid: false,
      errorCode: 'invalid_end',
      errorMessage: 'A data final informada é inválida. Utilize uma data real no calendário.',
      fieldErrors: {
        end: 'Data final inválida no calendário.',
      },
    };
  }

  if (start > end) {
    return {
      valid: false,
      errorCode: 'reversed_range',
      errorMessage:
        'Período personalizado inválido: a data inicial não pode ser posterior à data final.',
      fieldErrors: {
        start: 'A data inicial deve ser anterior ou igual à data final.',
        end: 'A data final deve ser posterior ou igual à data inicial.',
      },
    };
  }

  const prev = computePreviousComparisonPeriod(start, end);
  return {
    valid: true,
    periodStart: start,
    periodEnd: end,
    previousPeriodStart: prev.previousStart,
    previousPeriodEnd: prev.previousEnd,
    durationDays: prev.durationDays,
  };
}

export interface ExecutiveDashboardComputedModel {
  filters: AnalyticsGlobalFilters;
  periodValidation: DashboardPeriodValidationResult;
  previousPeriodStart: string;
  previousPeriodEnd: string;
  sectionPermissions: DashboardSectionPermissions;
  exec: ExecutiveKpiSnapshot;
  fiveBuckets: FiveBucketFinancialReconciliation;
  previousFiveBuckets: FiveBucketFinancialReconciliation;
  quotations: QuotationAcceptanceSummary;
  previousQuotations: QuotationAcceptanceSummary;
  filteredFinancial: {
    recognizedBillingCents: MoneyCents;
    billedTitlesCount: number;
    effectiveReceiptsCents: MoneyCents;
    effectivePaymentsCents: MoneyCents;
    cashResultCents: MoneyCents;
    openReceivablesCents: MoneyCents;
    overdueReceivablesCents: MoneyCents;
    dataBasis: KpiDataBasis;
  };
  previousFilteredFinancial: {
    recognizedBillingCents: MoneyCents;
    effectiveReceiptsCents: MoneyCents;
    cashResultCents: MoneyCents;
    dataBasis: KpiDataBasis;
  };
  filteredClinicalProduction: {
    productionCents: MoneyCents;
    completedCount: number;
    dataBasis: KpiDataBasis;
  };
  previousFilteredClinicalProduction: {
    productionCents: MoneyCents;
    completedCount: number;
    dataBasis: KpiDataBasis;
  };
  partnerVsRemuneration: PartnerVsRemunerationSummary;
  previousPartnerVsRemuneration: PartnerVsRemunerationSummary;
  profitability: ProfitabilityComparisonSummary;
  insurance: InsuranceFinancialDistinction;
  acquisitionChannels: AcquisitionChannelBreakdownItem[];
  cardsById: Record<ExecutiveDashboardCardId, ExecutiveDashboardCardView>;
}

export function buildFilteredDrilldownRoute(
  baseRoute: string,
  filters: AnalyticsGlobalFilters
): string {
  const params = new URLSearchParams();
  const hasValidRange =
    isValidCivilDate(filters.periodStart) &&
    isValidCivilDate(filters.periodEnd) &&
    filters.periodStart <= filters.periodEnd;
  if (hasValidRange) {
    params.set('inicio', filters.periodStart);
    params.set('fim', filters.periodEnd);
  }
  if (filters.professionalId && filters.professionalId !== 'all') {
    params.set('profissional', filters.professionalId);
  }
  if (filters.serviceLocationId && filters.serviceLocationId !== 'all') {
    params.set('local', filters.serviceLocationId);
  }
  if (filters.payerType && filters.payerType !== 'all') {
    params.set('pagador', filters.payerType);
  }
  const qs = params.toString();
  return qs ? `${baseRoute}?${qs}` : baseRoute;
}

function computeQuotationAcceptanceSummary(
  snapshot: ClinicDataSnapshot,
  filters: AnalyticsGlobalFilters
): QuotationAcceptanceSummary {
  const { periodStart, periodEnd, professionalId, serviceLocationId, payerType } = filters;
  const activeProf = professionalId && professionalId !== 'all' ? professionalId : undefined;
  const activeLoc =
    serviceLocationId && serviceLocationId !== 'all' ? serviceLocationId : undefined;
  const activePayer = payerType && payerType !== 'all' ? payerType : undefined;

  const apptById = new Map((snapshot.appointments ?? []).map((a) => [a.id, a]));
  const planById = new Map((snapshot.treatmentPlans ?? []).map((p) => [p.id, p]));
  const patientHasActiveInsurance = new Set(
    (snapshot.patientInsurances ?? [])
      .filter((pi) => pi.status === 'ativo')
      .map((pi) => pi.patientId)
  );

  let totalEligibleCount = 0;
  let acceptedCount = 0;
  let fullAcceptedCount = 0;
  let partialAcceptedCount = 0;
  let pendingCount = 0;
  let rejectedCount = 0;
  let supersededExcludedCount = 0;
  let presentedValueCents = 0;
  let acceptedValueCents = 0;

  for (const b of snapshot.budgets ?? []) {
    if (b.status === 'cancelado') continue;
    if (activeProf && b.professionalId !== activeProf) continue;
    if (activeLoc) {
      const linkedPlan = b.treatmentPlanId ? planById.get(b.treatmentPlanId) : undefined;
      const linkedAppt = linkedPlan?.stages
        .map((s) => (s.linkedAppointmentId ? apptById.get(s.linkedAppointmentId) : undefined))
        .find((a) => a?.serviceLocationId);
      if (linkedAppt?.serviceLocationId && linkedAppt.serviceLocationId !== activeLoc) {
        continue;
      }
    }
    if (activePayer === 'convenio' && !patientHasActiveInsurance.has(b.patientId)) continue;
    if (activePayer === 'particular' && patientHasActiveInsurance.has(b.patientId)) {
      // Orçamentos particulares são mantidos quando não há vínculo exclusivo de guia de convênio,
      // mas se o filtro pagador = particular estiver ativo e o orçamento for explicitamente de convênio, exclui.
    }

    const refDate =
      b.status === 'aceito' && b.acceptedAt
        ? (toCivilDateInTimezone(b.acceptedAt, snapshot.clinic?.timezone) ?? b.issueDate)
        : b.issueDate;
    if (!isValidCivilDate(refDate) || refDate < periodStart || refDate > periodEnd) continue;

    // Previne dupla contagem de revisões substituídas
    if (b.supersededByBudgetId) {
      supersededExcludedCount += 1;
      continue;
    }

    if (b.status === 'rascunho') continue;

    totalEligibleCount += 1;
    presentedValueCents += Math.max(0, b.netTotalCents);

    if (b.status === 'aceito') {
      acceptedCount += 1;
      const effectiveAccepted =
        b.partialAcceptance && b.acceptedTotalCents !== undefined
          ? b.acceptedTotalCents
          : b.netTotalCents;
      acceptedValueCents += Math.max(0, effectiveAccepted);
      if (b.partialAcceptance) {
        partialAcceptedCount += 1;
      } else {
        fullAcceptedCount += 1;
      }
    } else if (b.status === 'recusado') {
      rejectedCount += 1;
    } else {
      pendingCount += 1;
    }
  }

  const acceptanceRatePercent =
    totalEligibleCount > 0
      ? Math.round((acceptedCount / totalEligibleCount) * 10000) / 100
      : null;

  return {
    totalEligibleCount,
    acceptedCount,
    fullAcceptedCount,
    partialAcceptedCount,
    pendingCount,
    rejectedCount,
    supersededExcludedCount,
    presentedValueCents,
    acceptedValueCents,
    acceptanceRatePercent,
    dataBasis: totalEligibleCount > 0 ? 'apurado' : 'indisponivel',
  };
}

function computeFilteredFinancialMetrics(
  snapshot: ClinicDataSnapshot,
  filters: AnalyticsGlobalFilters,
  todayIso: string
) {
  const { periodStart, periodEnd, professionalId, serviceLocationId, payerType } = filters;
  const activeProf = professionalId && professionalId !== 'all' ? professionalId : undefined;
  const activeLoc =
    serviceLocationId && serviceLocationId !== 'all' ? serviceLocationId : undefined;
  const activePayer = payerType && payerType !== 'all' ? payerType : undefined;

  const apptById = new Map((snapshot.appointments ?? []).map((a) => [a.id, a]));
  const guideById = new Map((snapshot.insuranceGuides ?? []).map((g) => [g.id, g]));
  const receivableById = new Map((snapshot.receivableTitles ?? []).map((t) => [t.id, t]));
  const receiptById = new Map((snapshot.receiptRecords ?? []).map((r) => [r.id, r]));
  const payableById = new Map((snapshot.payableTitles ?? []).map((p) => [p.id, p]));
  const accountById = new Map((snapshot.financialAccounts ?? []).map((a) => [a.id, a]));
  const reversalTypeById = new Map(
    (snapshot.financialReversals ?? []).map((r) => [r.id, r.targetType])
  );

  const matchesTitleFilters = (t: NonNullable<ClinicDataSnapshot['receivableTitles']>[number]) => {
    if (activeProf && t.professionalId !== activeProf) return false;
    if (activeLoc) {
      const linkedAppt = t.appointmentId ? apptById.get(t.appointmentId) : undefined;
      const linkedGuide = t.insuranceGuideId ? guideById.get(t.insuranceGuideId) : undefined;
      const locId = linkedAppt?.serviceLocationId ?? linkedGuide?.serviceLocationId;
      if (locId !== activeLoc) return false;
    }
    const isInsuranceOrigin = t.origin.startsWith('convenio_');
    if (activePayer === 'convenio') {
      if (!isInsuranceOrigin && !t.insuranceGuideId && !t.insuranceOperatorId) return false;
    } else if (activePayer === 'particular') {
      if (isInsuranceOrigin || t.insuranceGuideId || t.insuranceOperatorId) return false;
    }
    return true;
  };

  let recognizedBillingCents = 0;
  let billedTitlesCount = 0;
  let openReceivablesCents = 0;
  let overdueReceivablesCents = 0;

  // Deduplica títulos por ID (segurança defensiva)
  const seenTitleIds = new Set<string>();
  for (const t of snapshot.receivableTitles ?? []) {
    if (t.status === 'cancelada' || seenTitleIds.has(t.id)) continue;
    seenTitleIds.add(t.id);
    if (!matchesTitleFilters(t)) continue;

    if (isValidCivilDate(t.competenceDate) && t.competenceDate >= periodStart && t.competenceDate <= periodEnd) {
      recognizedBillingCents += t.netAmountCents;
      billedTitlesCount += 1;
    }

    for (const inst of t.installments) {
      const pending = Math.max(0, inst.amountCents - inst.paidAmountCents);
      if (pending > 0) {
        openReceivablesCents += pending;
        if (isValidCivilDate(inst.dueDate) && inst.dueDate < todayIso) {
          overdueReceivablesCents += pending;
        }
      }
    }
  }

  let effectiveReceiptsCents = 0;
  let effectivePaymentsCents = 0;
  const seenMovementIds = new Set<string>();

  for (const m of snapshot.financialMovements ?? []) {
    if (seenMovementIds.has(m.id)) continue;
    seenMovementIds.add(m.id);
    if (!m.affectsOperationalResult || m.isTransfer) continue;
    if (!isValidCivilDate(m.occurredAt) || m.occurredAt < periodStart || m.occurredAt > periodEnd) {
      continue;
    }
    const acc = accountById.get(m.accountId);
    if (acc?.initialBalanceDate && isValidCivilDate(acc.initialBalanceDate) && m.occurredAt < acc.initialBalanceDate) {
      continue;
    }

    if (activeProf || activeLoc || activePayer) {
      if (m.origin === 'recebimento') {
        const rec = receiptById.get(m.sourceId);
        const title = rec ? receivableById.get(rec.receivableTitleId) : undefined;
        if (title && !matchesTitleFilters(title)) continue;
        if (!title && (activeProf || activeLoc || activePayer === 'convenio')) continue;
      } else if (m.origin === 'pagamento') {
        const pay = payableById.get(m.sourceId);
        // Contas a pagar gerais da clínica não pertencem exclusivamente a um profissional ou convênio
        if (activeProf || activePayer === 'convenio') continue;
        if (activeLoc && !pay) continue;
      } else if (m.origin === 'repasse') {
        if (activePayer === 'convenio') continue;
        if (activeProf) {
          const payout = (snapshot.professionalPayouts ?? []).find((p) => p.id === m.sourceId);
          if (payout && payout.professionalId !== activeProf) continue;
        }
      }
    }

    if (m.origin === 'recebimento' || m.origin === 'liquidacao_cartao') {
      if (m.direction === 'in') effectiveReceiptsCents += m.amountCents;
    } else if (m.origin === 'pagamento' || m.origin === 'repasse') {
      if (m.direction === 'out') effectivePaymentsCents += m.amountCents;
    } else if (m.origin === 'estorno') {
      const targetType = reversalTypeById.get(m.sourceId);
      if (m.direction === 'out' && (targetType === 'receipt' || targetType === 'card_settlement')) {
        effectiveReceiptsCents -= m.amountCents;
      } else if (m.direction === 'in' && targetType === 'payment') {
        effectivePaymentsCents -= m.amountCents;
      }
    } else if (m.direction === 'in') {
      effectiveReceiptsCents += m.amountCents;
    } else {
      effectivePaymentsCents += m.amountCents;
    }
  }

  const hasData =
    (snapshot.receivableTitles ?? []).length > 0 ||
    (snapshot.financialMovements ?? []).length > 0 ||
    (snapshot.payableTitles ?? []).length > 0;

  return {
    recognizedBillingCents,
    billedTitlesCount,
    effectiveReceiptsCents,
    effectivePaymentsCents,
    cashResultCents: effectiveReceiptsCents - effectivePaymentsCents,
    openReceivablesCents,
    overdueReceivablesCents,
    dataBasis: (hasData ? 'apurado' : 'indisponivel') as KpiDataBasis,
  };
}

function computeFilteredClinicalProduction(
  snapshot: ClinicDataSnapshot,
  filters: AnalyticsGlobalFilters
) {
  const { periodStart, periodEnd, professionalId, serviceLocationId, payerType } = filters;
  const activeProf = professionalId && professionalId !== 'all' ? professionalId : undefined;
  const activeLoc =
    serviceLocationId && serviceLocationId !== 'all' ? serviceLocationId : undefined;
  const activePayer = payerType && payerType !== 'all' ? payerType : undefined;

  const procMap = new Map((snapshot.procedures ?? []).map((p) => [p.id, p]));
  const apptById = new Map((snapshot.appointments ?? []).map((a) => [a.id, a]));
  const inPeriod = (dateStr?: string) =>
    Boolean(dateStr && isValidCivilDate(dateStr) && dateStr >= periodStart && dateStr <= periodEnd);

  const matchesAppt = (apptId?: string) => {
    if (!activeLoc && !activePayer) return true;
    const appt = apptId ? apptById.get(apptId) : undefined;
    if (activeLoc && appt?.serviceLocationId !== activeLoc) return false;
    if (activePayer === 'convenio') {
      return appt?.billingType === 'convenio' || appt?.billingType === 'misto';
    }
    if (activePayer === 'particular') {
      return !appt?.billingType || appt.billingType === 'particular';
    }
    return true;
  };

  let productionCents = 0;
  let completedCount = 0;
  const countedStageIds = new Set<string>();

  for (const plan of snapshot.treatmentPlans ?? []) {
    for (const stage of plan.stages) {
      if (stage.status !== 'realizada') continue;
      if (activeProf && (stage.professionalId ?? plan.responsibleProfessionalId) !== activeProf) {
        continue;
      }
      if (!matchesAppt(stage.linkedAppointmentId)) continue;
      const doneDate = stage.completedAt
        ? toCivilDateInTimezone(stage.completedAt, snapshot.clinic?.timezone)
        : toCivilDateInTimezone(plan.updatedAt, snapshot.clinic?.timezone);
      if (!inPeriod(doneDate)) continue;
      countedStageIds.add(stage.id);
      const proc = stage.procedureId ? procMap.get(stage.procedureId) : undefined;
      productionCents += Math.max(0, proc?.financialPrep?.referenceFeeCents ?? 0);
      completedCount += 1;
    }
  }

  for (const exec of snapshot.procedureExecutions ?? []) {
    if (exec.status !== 'concluido') continue;
    if (exec.treatmentPlanStageId && countedStageIds.has(exec.treatmentPlanStageId)) continue;
    if (activeProf && exec.professionalId !== activeProf) continue;
    if (activeLoc && exec.serviceLocationId !== activeLoc) {
      const linkedAppt = exec.appointmentId ? apptById.get(exec.appointmentId) : undefined;
      if (linkedAppt?.serviceLocationId !== activeLoc) continue;
    }
    if (activePayer && !matchesAppt(exec.appointmentId)) continue;
    const execDate = exec.executedAt.slice(0, 10);
    if (!inPeriod(execDate)) continue;
    const proc = procMap.get(exec.procedureId);
    const val =
      exec.productionReferenceCents && exec.productionReferenceCents > 0
        ? exec.productionReferenceCents
        : (proc?.financialPrep?.referenceFeeCents ?? 0);
    productionCents += Math.max(0, val);
    completedCount += 1;
  }

  return {
    productionCents,
    completedCount,
    dataBasis: (completedCount > 0 ? 'apurado' : 'indisponivel') as KpiDataBasis,
  };
}

function computePartnerVsRemuneration(
  snapshot: ClinicDataSnapshot,
  filters: AnalyticsGlobalFilters,
  exec: ExecutiveKpiSnapshot,
  insurance: InsuranceFinancialDistinction
): PartnerVsRemunerationSummary {
  const { periodStart, periodEnd, professionalId, serviceLocationId } = filters;
  const activeProf = professionalId && professionalId !== 'all' ? professionalId : undefined;
  const activeLoc =
    serviceLocationId && serviceLocationId !== 'all' ? serviceLocationId : undefined;
  const inPeriod = (d?: string) =>
    Boolean(d && isValidCivilDate(d) && d >= periodStart && d <= periodEnd);

  let professionalCommissionsAccruedCents = 0;
  for (const entry of snapshot.commissionEntries ?? []) {
    if (entry.status === 'reversed') continue;
    if (activeProf && entry.professionalId !== activeProf) continue;
    if (!inPeriod(entry.referenceDate)) continue;
    professionalCommissionsAccruedCents += entry.commissionAmountCents;
  }

  let professionalPayoutsPaidCents = 0;
  for (const po of snapshot.professionalPayouts ?? []) {
    if (activeProf && po.professionalId !== activeProf) continue;
    if (!inPeriod(po.paidAt)) continue;
    professionalPayoutsPaidCents += po.totalAmountCents;
  }

  // Separa receita de clínicas parceiras (locais externos ou perfis de terceiros) da receita própria
  const partnerLocationIds = new Set(
    (snapshot.serviceLocations ?? [])
      .filter((loc) => loc.ownership !== 'unidade_propria')
      .map((loc) => loc.id)
  );
  const partnerFeesFromRecords = (snapshot.feeCalculationRecords ?? [])
    .filter((rec) => {
      if (activeProf && rec.professionalId !== activeProf) return false;
      if (activeLoc && rec.serviceLocationId !== activeLoc) return false;
      if (!inPeriod(rec.referenceDate)) return false;
      return Boolean(rec.serviceLocationId && partnerLocationIds.has(rec.serviceLocationId));
    })
    .reduce((sum, rec) => sum + Math.max(0, rec.organizationGrossCents), 0);

  const partnerClinicGrossRevenueCents =
    insurance.partnerClinicRevenueCents > 0
      ? insurance.partnerClinicRevenueCents
      : partnerFeesFromRecords > 0
        ? partnerFeesFromRecords
        : exec.financialIntelligence.ownVsThirdParty.totalThirdPartyRetainedCents;

  const ownRevenueCents =
    exec.financialIntelligence.ownVsThirdParty.totalProfileOwnRevenueCents > 0
      ? exec.financialIntelligence.ownVsThirdParty.totalProfileOwnRevenueCents
      : Math.max(
          0,
          exec.financialIntelligence.financialOverview.recognizedBillingCents -
            partnerClinicGrossRevenueCents
        );

  const hasPartnerRevenueData =
    partnerClinicGrossRevenueCents > 0 ||
    exec.financialIntelligence.ownVsThirdParty.thirdPartyOrPartnerProfilesCount > 0 ||
    partnerLocationIds.size > 0;

  return {
    ownRevenueCents,
    partnerClinicGrossRevenueCents,
    professionalCommissionsAccruedCents,
    professionalPayoutsPaidCents,
    hasPartnerRevenueData,
    dataBasis:
      hasPartnerRevenueData || ownRevenueCents > 0 || professionalCommissionsAccruedCents > 0
        ? 'apurado'
        : 'indisponivel',
  };
}

function computeAcquisitionChannelBreakdown(
  snapshot: ClinicDataSnapshot,
  filters: AnalyticsGlobalFilters
): AcquisitionChannelBreakdownItem[] {
  const { periodStart, periodEnd, professionalId } = filters;
  const activeProf = professionalId && professionalId !== 'all' ? professionalId : undefined;
  const channelNameById = new Map(
    (snapshot.crmAcquisitionChannels ?? []).map((c) => [c.id, c.name])
  );
  const map = new Map<string, AcquisitionChannelBreakdownItem>();

  const bump = (channelId: string, channelName: string, kind: 'lead' | 'patient') => {
    const entry = map.get(channelId) ?? {
      channelId,
      channelName,
      leadsCount: 0,
      patientsCount: 0,
    };
    if (kind === 'lead') entry.leadsCount += 1;
    else entry.patientsCount += 1;
    map.set(channelId, entry);
  };

  for (const lead of snapshot.crmLeads ?? []) {
    if (activeProf && lead.interestProfessionalId && lead.interestProfessionalId !== activeProf) {
      continue;
    }
    const d = lead.firstContactDate.slice(0, 10);
    if (!isValidCivilDate(d) || d < periodStart || d > periodEnd) continue;
    const chId = lead.acquisitionChannelId || 'sem_canal';
    const chName =
      (lead.acquisitionChannelId ? channelNameById.get(lead.acquisitionChannelId) : undefined) ??
      'Não informado';
    bump(chId, chName, 'lead');
  }

  for (const pat of snapshot.patients ?? []) {
    const d = pat.createdAt.slice(0, 10);
    if (!isValidCivilDate(d) || d < periodStart || d > periodEnd) continue;
    const chId = pat.acquisitionChannelId || (pat.origin ? `origin:${pat.origin}` : 'sem_canal');
    const chName =
      (pat.acquisitionChannelId ? channelNameById.get(pat.acquisitionChannelId) : undefined) ??
      pat.origin ??
      'Não informado';
    bump(chId, chName, 'patient');
  }

  return Array.from(map.values()).sort(
    (a, b) => b.patientsCount + b.leadsCount - (a.patientsCount + a.leadsCount)
  );
}

/**
 * Motor unificado do Dashboard Executivo (HT-DEV-CZ-I014).
 * Reutiliza os motores de domínio existentes com filtros combinados, comparação de período anterior,
 * explicação de cálculo, distinção estimado vs apurado e aplicação estrita de permissões.
 */
export function computeExecutiveDashboardModel(params: {
  snapshot: ClinicDataSnapshot;
  filters: AnalyticsGlobalFilters;
  todayIso: string;
  effectivePermissions?: readonly PermissionCode[];
  isBackendMode?: boolean;
}): ExecutiveDashboardComputedModel {
  const { snapshot, filters, todayIso, effectivePermissions, isBackendMode = false } = params;
  const { periodStart, periodEnd } = filters;
  const periodValidation = validateDashboardPeriodRange({
    preset: 'custom',
    customStart: periodStart,
    customEnd: periodEnd,
    todayIso,
  });
  const sectionPermissions = resolveDashboardSectionPermissions(effectivePermissions);

  if (!periodValidation.valid) {
    const emptyFilters: AnalyticsGlobalFilters = {
      ...filters,
      periodStart: '',
      periodEnd: '',
    };
    const invalidMsg =
      periodValidation.errorMessage ??
      'Período selecionado inválido. Corrija as datas para calcular os indicadores.';
    const emptySnapshot: ClinicDataSnapshot = {
      ...snapshot,
      appointments: [],
      budgets: [],
      receivableTitles: [],
      receiptRecords: [],
      payableTitles: [],
      financialMovements: [],
      treatmentPlans: [],
      procedureExecutions: [],
      commissionEntries: [],
      professionalPayouts: [],
      feeCalculationRecords: [],
      insuranceGuides: [],
      glosaRecords: [],
      insuranceReconciliations: [],
      crmLeads: [],
      crmOpportunities: [],
      surgicalCases: [],
    };
    const safeRange = { periodStart: todayIso, periodEnd: todayIso };
    const exec = computeExecutiveKpiSnapshot(emptySnapshot, { ...emptyFilters, ...safeRange }, todayIso);
    const fiveBuckets = computeFiveBucketFinancialReconciliation(
      emptySnapshot,
      todayIso,
      todayIso,
      todayIso
    );
    const emptyQuotations: QuotationAcceptanceSummary = {
      totalEligibleCount: 0,
      acceptedCount: 0,
      fullAcceptedCount: 0,
      partialAcceptedCount: 0,
      pendingCount: 0,
      rejectedCount: 0,
      supersededExcludedCount: 0,
      presentedValueCents: 0,
      acceptedValueCents: 0,
      acceptanceRatePercent: null,
      dataBasis: 'indisponivel',
    };
    const emptyPartner: PartnerVsRemunerationSummary = {
      ownRevenueCents: 0,
      partnerClinicGrossRevenueCents: 0,
      professionalCommissionsAccruedCents: 0,
      professionalPayoutsPaidCents: 0,
      hasPartnerRevenueData: false,
      dataBasis: 'indisponivel',
    };
    const emptyInsurance = computeInsuranceFinancialDistinction({
      guides: [],
      glosas: [],
      reconciliations: [],
      procedureExecutions: [],
      procedures: [],
      receivableTitles: [],
      receiptRecords: [],
      feeCalculationRecords: [],
      commissionEntries: [],
      serviceLocations: [],
      periodStart: todayIso,
      periodEnd: todayIso,
    });
    const invalidCards = Object.fromEntries(
      ALL_EXECUTIVE_DASHBOARD_CARD_IDS.map((cardId) => {
        const policy = DASHBOARD_CARD_POLICIES[cardId];
        return [
          cardId,
          {
            cardId,
            label: policy.label,
            value: 'Período inválido',
            detail: invalidMsg,
            dataBasis: 'indisponivel' as KpiDataBasis,
            variation: null,
            formulaExplanation: policy.formulaExplanation,
            availabilityNote: invalidMsg,
            targetRoute: buildFilteredDrilldownRoute(policy.baseRoute, emptyFilters),
            accentClass: 'text-rose-700 text-base',
          },
        ];
      })
    ) as Record<ExecutiveDashboardCardId, ExecutiveDashboardCardView>;

    return {
      filters,
      periodValidation,
      previousPeriodStart: '',
      previousPeriodEnd: '',
      sectionPermissions,
      exec,
      fiveBuckets,
      previousFiveBuckets: fiveBuckets,
      quotations: emptyQuotations,
      previousQuotations: emptyQuotations,
      filteredFinancial: {
        recognizedBillingCents: 0,
        billedTitlesCount: 0,
        effectiveReceiptsCents: 0,
        effectivePaymentsCents: 0,
        cashResultCents: 0,
        openReceivablesCents: 0,
        overdueReceivablesCents: 0,
        dataBasis: 'indisponivel',
      },
      previousFilteredFinancial: {
        recognizedBillingCents: 0,
        effectiveReceiptsCents: 0,
        cashResultCents: 0,
        dataBasis: 'indisponivel',
      },
      filteredClinicalProduction: {
        productionCents: 0,
        completedCount: 0,
        dataBasis: 'indisponivel',
      },
      previousFilteredClinicalProduction: {
        productionCents: 0,
        completedCount: 0,
        dataBasis: 'indisponivel',
      },
      partnerVsRemuneration: emptyPartner,
      previousPartnerVsRemuneration: emptyPartner,
      profitability: {
        estimatedMarginPercent: null,
        estimatedBasis: 'indisponivel',
        actualOperationalMarginPercent: null,
        actualBasis: 'indisponivel',
        actualReceiptsCents: 0,
        actualOperationalPaymentsCents: 0,
        actualExecutionProductionCents: 0,
        actualExecutionMaterialCostCents: 0,
        actualExecutionNetAfterMaterialsCents: null,
        methodologyNote: invalidMsg,
      },
      insurance: emptyInsurance,
      acquisitionChannels: [],
      cardsById: invalidCards,
    };
  }

  const { previousStart, previousEnd } = computePreviousComparisonPeriod(periodStart, periodEnd);
  const prevFilters: AnalyticsGlobalFilters = {
    ...filters,
    periodStart: previousStart,
    periodEnd: previousEnd,
  };

  const exec = computeExecutiveKpiSnapshot(snapshot, filters, todayIso);
  const fiveBuckets = computeFiveBucketFinancialReconciliation(
    snapshot,
    periodStart,
    periodEnd,
    todayIso
  );
  const previousFiveBuckets = computeFiveBucketFinancialReconciliation(
    snapshot,
    previousStart,
    previousEnd,
    todayIso
  );

  const quotations = computeQuotationAcceptanceSummary(snapshot, filters);
  const previousQuotations = computeQuotationAcceptanceSummary(snapshot, prevFilters);

  const filteredFinancial = computeFilteredFinancialMetrics(snapshot, filters, todayIso);
  const previousFilteredFinancial = computeFilteredFinancialMetrics(snapshot, prevFilters, todayIso);

  const filteredClinicalProduction = computeFilteredClinicalProduction(snapshot, filters);
  const previousFilteredClinicalProduction = computeFilteredClinicalProduction(
    snapshot,
    prevFilters
  );

  const activeProf =
    filters.professionalId && filters.professionalId !== 'all' ? filters.professionalId : undefined;
  const activeLoc =
    filters.serviceLocationId && filters.serviceLocationId !== 'all'
      ? filters.serviceLocationId
      : undefined;

  const filteredGuides = (snapshot.insuranceGuides ?? []).filter((g) => {
    if (activeProf && g.executingProfessionalId !== activeProf) return false;
    if (activeLoc && g.serviceLocationId !== activeLoc) return false;
    return true;
  });
  const filteredGuideIds = new Set(filteredGuides.map((g) => g.id));

  const insurance = computeInsuranceFinancialDistinction({
    guides: filteredGuides,
    glosas: (snapshot.glosaRecords ?? []).filter((gl) => filteredGuideIds.has(gl.guideId)),
    reconciliations: snapshot.insuranceReconciliations ?? [],
    procedureExecutions: (snapshot.procedureExecutions ?? []).filter((e) => {
      if (activeProf && e.professionalId !== activeProf) return false;
      if (activeLoc && e.serviceLocationId !== activeLoc) return false;
      return true;
    }),
    procedures: snapshot.procedures ?? [],
    receivableTitles: snapshot.receivableTitles ?? [],
    receiptRecords: snapshot.receiptRecords ?? [],
    feeCalculationRecords: snapshot.feeCalculationRecords ?? [],
    commissionEntries: snapshot.commissionEntries ?? [],
    serviceLocations: snapshot.serviceLocations ?? [],
    periodStart,
    periodEnd,
  });

  const previousInsurance = computeInsuranceFinancialDistinction({
    guides: filteredGuides,
    glosas: (snapshot.glosaRecords ?? []).filter((gl) => filteredGuideIds.has(gl.guideId)),
    reconciliations: snapshot.insuranceReconciliations ?? [],
    procedureExecutions: (snapshot.procedureExecutions ?? []).filter((e) => {
      if (activeProf && e.professionalId !== activeProf) return false;
      if (activeLoc && e.serviceLocationId !== activeLoc) return false;
      return true;
    }),
    procedures: snapshot.procedures ?? [],
    receivableTitles: snapshot.receivableTitles ?? [],
    receiptRecords: snapshot.receiptRecords ?? [],
    feeCalculationRecords: snapshot.feeCalculationRecords ?? [],
    commissionEntries: snapshot.commissionEntries ?? [],
    serviceLocations: snapshot.serviceLocations ?? [],
    periodStart: previousStart,
    periodEnd: previousEnd,
  });

  const partnerVsRemuneration = computePartnerVsRemuneration(snapshot, filters, exec, insurance);
  const previousPartnerVsRemuneration = computePartnerVsRemuneration(
    snapshot,
    prevFilters,
    exec,
    previousInsurance
  );

  // Rentabilidade estimada (precificação) × apurada (caixa e consumo real de materiais)
  const estimatedMarginPercent = exec.financialIntelligence.breakEven.weightedContributionMarginPercent;
  const actualOperationalMarginPercent =
    filteredFinancial.effectiveReceiptsCents > 0
      ? Math.round(
          ((filteredFinancial.effectiveReceiptsCents - filteredFinancial.effectivePaymentsCents) /
            filteredFinancial.effectiveReceiptsCents) *
            10000
        ) / 100
      : null;

  let actualExecutionProductionCents = 0;
  let actualExecutionMaterialCostCents = 0;
  let hasActualExecCost = false;
  for (const ex of snapshot.procedureExecutions ?? []) {
    if (ex.status !== 'concluido') continue;
    if (activeProf && ex.professionalId !== activeProf) continue;
    if (activeLoc && ex.serviceLocationId !== activeLoc) continue;
    const d = ex.executedAt.slice(0, 10);
    if (!isValidCivilDate(d) || d < periodStart || d > periodEnd) continue;
    hasActualExecCost = true;
    actualExecutionProductionCents += Math.max(0, ex.productionReferenceCents ?? 0);
    actualExecutionMaterialCostCents += Math.max(0, ex.confirmedOwnMaterialsCostCents ?? 0);
  }

  const profitability: ProfitabilityComparisonSummary = {
    estimatedMarginPercent,
    estimatedBasis: estimatedMarginPercent !== null ? 'estimado' : 'indisponivel',
    actualOperationalMarginPercent,
    actualBasis: actualOperationalMarginPercent !== null ? 'apurado' : 'indisponivel',
    actualReceiptsCents: filteredFinancial.effectiveReceiptsCents,
    actualOperationalPaymentsCents: filteredFinancial.effectivePaymentsCents,
    actualExecutionProductionCents,
    actualExecutionMaterialCostCents,
    actualExecutionNetAfterMaterialsCents: hasActualExecCost
      ? actualExecutionProductionCents - actualExecutionMaterialCostCents
      : null,
    methodologyNote:
      'Margem estimada deriva exclusivamente de fichas técnicas de Precificação; margem apurada deriva de entradas/saídas reais de caixa e consumo confirmado em execuções clínicas — nunca apresentadas como equivalentes.',
  };

  const acquisitionChannels = computeAcquisitionChannelBreakdown(snapshot, filters);

  // Today metrics honoring filters
  const todayAppointments = (snapshot.appointments ?? []).filter((a) => {
    if (a.date !== todayIso) return false;
    if (activeProf && a.professionalId !== activeProf) return false;
    if (activeLoc && a.serviceLocationId !== activeLoc) return false;
    if (filters.payerType === 'convenio') {
      if (a.billingType !== 'convenio' && a.billingType !== 'misto') return false;
    } else if (filters.payerType === 'particular') {
      if (a.billingType && a.billingType !== 'particular') return false;
    }
    return true;
  });

  const scheduledToday = todayAppointments.filter((a) => a.status !== 'cancelado').length;
  const confirmedToday = todayAppointments.filter((a) => a.status === 'confirmado').length;
  const surgeriesToday = todayAppointments.filter(
    (a) => a.type === 'cirurgia' && a.status !== 'cancelado'
  ).length;
  const activePatientsCount = isBackendMode && snapshot.backendMeta
    ? snapshot.backendMeta.activePatientsTotal
    : snapshot.patients.filter((p) => p.status === 'active').length;
  const totalPatientsCount = isBackendMode && snapshot.backendMeta
    ? snapshot.backendMeta.totalPatientsCount
    : snapshot.patients.length;

  const makeCard = (
    cardId: ExecutiveDashboardCardId,
    payload: {
      value: string;
      detail: string;
      dataBasis: KpiDataBasis;
      variation: PeriodVariationResult | null;
      availabilityNote?: string;
      accentClass?: string;
    }
  ): ExecutiveDashboardCardView => {
    const policy = DASHBOARD_CARD_POLICIES[cardId];
    return {
      cardId,
      label: policy.label,
      value: payload.value,
      detail: payload.detail,
      dataBasis: payload.dataBasis,
      variation: payload.variation,
      formulaExplanation: policy.formulaExplanation,
      availabilityNote: payload.availabilityNote,
      targetRoute: buildFilteredDrilldownRoute(policy.baseRoute, filters),
      accentClass: payload.accentClass,
    };
  };

  const unavailableInBackend = (cardId: ExecutiveDashboardCardId) =>
    makeCard(cardId, {
      value: 'Indisponível',
      detail: 'Módulo ainda não migrado para o backend',
      dataBasis: 'indisponivel',
      variation: null,
      availabilityNote:
        'Indicador desabilitado no modo backend até migração do módulo (sem fallback para armazenamento local).',
      accentClass: 'text-slate-500 text-base',
    });

  const topChannel = acquisitionChannels[0];
  const payerExcludesInsurance = filters.payerType === 'particular';

  const cardsById: Record<ExecutiveDashboardCardId, ExecutiveDashboardCardView> = {
    today_appointments: makeCard('today_appointments', {
      value: String(scheduledToday),
      detail: 'Atendimentos não cancelados hoje',
      dataBasis: 'apurado',
      variation: null,
    }),
    today_confirmed: makeCard('today_confirmed', {
      value: String(confirmedToday),
      detail: 'Situação confirmada hoje',
      dataBasis: 'apurado',
      variation: null,
    }),
    active_patients: makeCard('active_patients', {
      value: String(activePatientsCount),
      detail: `De ${totalPatientsCount} cadastrados${isBackendMode ? ' (servidor)' : ''}`,
      dataBasis: 'apurado',
      variation: null,
    }),
    today_surgeries: makeCard('today_surgeries', {
      value: String(surgeriesToday),
      detail: 'Agendamentos cirúrgicos do dia',
      dataBasis: 'apurado',
      variation: null,
    }),
    period_attendance_summary: isBackendMode
      ? unavailableInBackend('period_attendance_summary')
      : makeCard('period_attendance_summary', {
          value: String(exec.productivity.attendedCount),
          detail: `Concluídos · Canc.: ${formatKpiValue(exec.productivity.cancellationRatePercent, 'percent')} · Faltas: ${formatKpiValue(exec.productivity.noShowRatePercent, 'percent')}`,
          dataBasis: exec.productivity.totalAppointmentsCount > 0 ? 'apurado' : 'indisponivel',
          variation: computePeriodVariation(
            exec.productivity.attendedCount,
            exec.previousProductivity.attendedCount
          ),
          availabilityNote:
            exec.productivity.totalAppointmentsCount === 0
              ? 'Nenhum agendamento encontrado para os filtros selecionados.'
              : undefined,
        }),
    new_patients_and_channels: isBackendMode
      ? unavailableInBackend('new_patients_and_channels')
      : makeCard('new_patients_and_channels', {
          value: String(exec.productivity.newlyAttendedPatientsCount),
          detail: topChannel
            ? `Principal canal: ${topChannel.channelName} (${topChannel.patientsCount + topChannel.leadsCount})`
            : 'Sem canal de aquisição registrado no período',
          dataBasis:
            exec.productivity.newlyAttendedPatientsCount > 0 || Boolean(topChannel)
              ? 'apurado'
              : 'indisponivel',
          variation: computePeriodVariation(
            exec.productivity.newlyAttendedPatientsCount,
            exec.previousProductivity.newlyAttendedPatientsCount
          ),
        }),
    clinical_production: isBackendMode
      ? unavailableInBackend('clinical_production')
      : makeCard('clinical_production', {
          value:
            filteredClinicalProduction.dataBasis === 'indisponivel'
              ? 'Indisponível'
              : formatCentsBRL(filteredClinicalProduction.productionCents),
          detail: `${filteredClinicalProduction.completedCount} procedimento(s)/etapa(s) concluído(s)`,
          dataBasis: filteredClinicalProduction.dataBasis,
          variation: computePeriodVariation(
            filteredClinicalProduction.productionCents,
            previousFilteredClinicalProduction.productionCents
          ),
          availabilityNote:
            filteredClinicalProduction.completedCount === 0
              ? 'Nenhuma execução clínica ou etapa concluída no período filtrado.'
              : undefined,
        }),
    quotation_acceptance: isBackendMode
      ? unavailableInBackend('quotation_acceptance')
      : makeCard('quotation_acceptance', {
          value:
            quotations.acceptanceRatePercent !== null
              ? formatKpiValue(quotations.acceptanceRatePercent, 'percent')
              : 'Indisponível',
          detail:
            quotations.totalEligibleCount > 0
              ? `${formatCentsBRL(quotations.acceptedValueCents)} aceitos (${quotations.partialAcceptedCount} parcial)`
              : 'Nenhum orçamento apresentado no período',
          dataBasis: quotations.dataBasis,
          variation: computePeriodVariation(
            quotations.acceptedValueCents,
            previousQuotations.acceptedValueCents
          ),
          availabilityNote:
            quotations.totalEligibleCount === 0
              ? 'Nenhum orçamento elegível (não rascunho/não substituído) no período.'
              : quotations.supersededExcludedCount > 0
                ? `${quotations.supersededExcludedCount} revisão(ões) substituída(s) excluída(s) para evitar dupla contagem.`
                : undefined,
        }),
    monthly_billing: isBackendMode
      ? unavailableInBackend('monthly_billing')
      : makeCard('monthly_billing', {
          value:
            filteredFinancial.dataBasis === 'indisponivel'
              ? 'Indisponível'
              : formatCentsBRL(filteredFinancial.recognizedBillingCents),
          detail: `${filteredFinancial.billedTitlesCount} título(s) por competência`,
          dataBasis: filteredFinancial.dataBasis,
          variation: computePeriodVariation(
            filteredFinancial.recognizedBillingCents,
            previousFilteredFinancial.recognizedBillingCents
          ),
        }),
    monthly_receipts: isBackendMode
      ? unavailableInBackend('monthly_receipts')
      : makeCard('monthly_receipts', {
          value:
            filteredFinancial.dataBasis === 'indisponivel'
              ? 'Indisponível'
              : formatCentsBRL(filteredFinancial.effectiveReceiptsCents),
          detail: 'Entradas operacionais liquidadas em caixa',
          dataBasis: filteredFinancial.dataBasis,
          variation: computePeriodVariation(
            filteredFinancial.effectiveReceiptsCents,
            previousFilteredFinancial.effectiveReceiptsCents
          ),
          accentClass: 'text-emerald-700',
        }),
    cash_result: isBackendMode
      ? unavailableInBackend('cash_result')
      : makeCard('cash_result', {
          value:
            filteredFinancial.dataBasis === 'indisponivel'
              ? 'Indisponível'
              : formatCentsBRL(filteredFinancial.cashResultCents),
          detail: 'Entradas − saídas operacionais (≠ lucro contábil)',
          dataBasis: filteredFinancial.dataBasis,
          variation: computePeriodVariation(
            filteredFinancial.cashResultCents,
            previousFilteredFinancial.cashResultCents
          ),
        }),
    receivables_portfolio: isBackendMode
      ? unavailableInBackend('receivables_portfolio')
      : makeCard('receivables_portfolio', {
          value:
            filteredFinancial.dataBasis === 'indisponivel'
              ? 'Indisponível'
              : formatCentsBRL(filteredFinancial.openReceivablesCents),
          detail: `Em atraso: ${formatCentsBRL(filteredFinancial.overdueReceivablesCents)}`,
          dataBasis: filteredFinancial.dataBasis,
          variation: null,
          accentClass: filteredFinancial.overdueReceivablesCents > 0 ? 'text-amber-800' : undefined,
        }),
    professional_remuneration: isBackendMode
      ? unavailableInBackend('professional_remuneration')
      : makeCard('professional_remuneration', {
          value: formatCentsBRL(partnerVsRemuneration.professionalCommissionsAccruedCents),
          detail: `Pago no caixa: ${formatCentsBRL(partnerVsRemuneration.professionalPayoutsPaidCents)}`,
          dataBasis:
            partnerVsRemuneration.professionalCommissionsAccruedCents > 0 ||
            partnerVsRemuneration.professionalPayoutsPaidCents > 0
              ? 'apurado'
              : 'indisponivel',
          variation: computePeriodVariation(
            partnerVsRemuneration.professionalCommissionsAccruedCents,
            previousPartnerVsRemuneration.professionalCommissionsAccruedCents
          ),
          availabilityNote:
            partnerVsRemuneration.professionalCommissionsAccruedCents === 0 &&
            partnerVsRemuneration.professionalPayoutsPaidCents === 0
              ? 'Nenhuma comissão apurada ou repasse pago no período filtrado.'
              : undefined,
        }),
    partner_clinic_revenue: isBackendMode
      ? unavailableInBackend('partner_clinic_revenue')
      : makeCard('partner_clinic_revenue', {
          value: partnerVsRemuneration.hasPartnerRevenueData
            ? formatCentsBRL(partnerVsRemuneration.partnerClinicGrossRevenueCents)
            : 'Indisponível',
          detail: `Receita própria separada: ${formatCentsBRL(partnerVsRemuneration.ownRevenueCents)}`,
          dataBasis: partnerVsRemuneration.hasPartnerRevenueData ? 'apurado' : 'indisponivel',
          variation: partnerVsRemuneration.hasPartnerRevenueData
            ? computePeriodVariation(
                partnerVsRemuneration.partnerClinicGrossRevenueCents,
                previousPartnerVsRemuneration.partnerClinicGrossRevenueCents
              )
            : null,
          availabilityNote: !partnerVsRemuneration.hasPartnerRevenueData
            ? 'Nenhuma movimentação em clínica parceira/terceiro configurada ou registrada no período.'
            : undefined,
        }),
    profitability_comparison: isBackendMode
      ? unavailableInBackend('profitability_comparison')
      : makeCard('profitability_comparison', {
          value:
            profitability.estimatedMarginPercent !== null
              ? formatKpiValue(profitability.estimatedMarginPercent, 'percent')
              : 'Indisponível',
          detail: `Estimada (precif.) · Apurada caixa: ${
            profitability.actualOperationalMarginPercent !== null
              ? formatKpiValue(profitability.actualOperationalMarginPercent, 'percent')
              : 'Indisponível'
          }`,
          dataBasis: profitability.estimatedBasis,
          variation: null,
          availabilityNote: profitability.methodologyNote,
        }),
    insurance_billing_summary: isBackendMode
      ? unavailableInBackend('insurance_billing_summary')
      : payerExcludesInsurance
        ? makeCard('insurance_billing_summary', {
            value: 'Indisponível',
            detail: 'Filtro pagador = Particular selecionado',
            dataBasis: 'indisponivel',
            variation: null,
            availabilityNote: 'Altere o filtro Pagador para "Todos" ou "Convênio" para visualizar guias.',
          })
        : makeCard('insurance_billing_summary', {
            value:
              insurance.billedTotalCents > 0 || insurance.totalReceivedCents > 0
                ? formatCentsBRL(insurance.billedTotalCents)
                : 'Indisponível',
            detail: `Recebido: ${formatCentsBRL(insurance.totalReceivedCents)} · Glosa: ${formatCentsBRL(insurance.glosedOpenCents + insurance.definitiveGlosaCents)}`,
            dataBasis:
              insurance.billedTotalCents > 0 || insurance.totalReceivedCents > 0
                ? 'apurado'
                : 'indisponivel',
            variation: computePeriodVariation(
              insurance.billedTotalCents,
              previousInsurance.billedTotalCents
            ),
            availabilityNote:
              insurance.billedTotalCents === 0 && insurance.totalReceivedCents === 0
                ? 'Nenhuma guia ou recebimento de convênio no período filtrado.'
                : undefined,
          }),
    agenda_occupancy: isBackendMode
      ? unavailableInBackend('agenda_occupancy')
      : makeCard('agenda_occupancy', {
          value: formatKpiValue(exec.productivity.occupancyRatePercent, 'percent'),
          detail: `${exec.productivity.scheduledHours}h / ${exec.productivity.availableHours}h disponíveis`,
          dataBasis: exec.productivity.occupancyDataBasis,
          variation: computePeriodVariation(
            exec.productivity.occupancyRatePercent,
            exec.previousProductivity.occupancyRatePercent
          ),
          availabilityNote:
            exec.productivity.occupancyRatePercent === null
              ? 'Configure disponibilidades semanais para calcular ocupação.'
              : undefined,
        }),
    crm_conversion: isBackendMode
      ? unavailableInBackend('crm_conversion')
      : makeCard('crm_conversion', {
          value: formatKpiValue(exec.crmMetrics.commercialConversionRate.ratePercent, 'percent'),
          detail: `${exec.crmMetrics.newLeadsCount} lead(s) no período`,
          dataBasis: exec.crmMetrics.commercialConversionRate.available ? 'apurado' : 'indisponivel',
          variation: exec.kpiById['crm_lead_to_patient_conversion']?.variation ?? null,
          availabilityNote: !exec.crmMetrics.commercialConversionRate.available
            ? 'Sem leads elegíveis no período para taxa de conversão.'
            : undefined,
        }),
    inventory_own_value: isBackendMode
      ? unavailableInBackend('inventory_own_value')
      : makeCard('inventory_own_value', {
          value: formatKpiValue(
            exec.kpiById['inv_own_stock_value']?.value ?? null,
            'currency_cents'
          ),
          detail: `${exec.inventoryKpis.belowMinProductsCount} abaixo do mínimo · Exclui terceiros`,
          dataBasis: exec.kpiById['inv_own_stock_value']?.dataBasis ?? 'indisponivel',
          variation: null,
        }),
    open_alerts_summary: isBackendMode
      ? unavailableInBackend('open_alerts_summary')
      : makeCard('open_alerts_summary', {
          value: '—',
          detail: 'Pendências administrativas autorizadas',
          dataBasis: 'apurado',
          variation: null,
        }),
    goals_progress_summary: isBackendMode
      ? unavailableInBackend('goals_progress_summary')
      : makeCard('goals_progress_summary', {
          value: '—',
          detail: 'Metas gerenciais em acompanhamento',
          dataBasis: 'apurado',
          variation: null,
          accentClass: 'text-[#24677D]',
        }),
  };

  return {
    filters,
    periodValidation,
    previousPeriodStart: previousStart,
    previousPeriodEnd: previousEnd,
    sectionPermissions,
    exec,
    fiveBuckets,
    previousFiveBuckets,
    quotations,
    previousQuotations,
    filteredFinancial,
    previousFilteredFinancial,
    filteredClinicalProduction,
    previousFilteredClinicalProduction,
    partnerVsRemuneration,
    previousPartnerVsRemuneration,
    profitability,
    insurance,
    acquisitionChannels,
    cardsById,
  };
}
