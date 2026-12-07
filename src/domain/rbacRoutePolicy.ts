import type { PermissionCode } from '@/shared/authContracts';

export interface RoutePermissionRule {
  pathPrefix: string;
  label: string;
  permission?: PermissionCode;
  anyOf?: readonly PermissionCode[];
  domain: 'general' | 'clinical' | 'administrative' | 'commercial' | 'financial' | 'governance';
}

/**
 * Política centralizada de autorização de rotas (URLs diretas e navegação).
 * Garante que o acesso direto por URL seja negado para papéis não autorizados,
 * mantendo separação estrita entre domínios clínico, administrativo, comercial e financeiro.
 */
export const ROUTE_PERMISSION_RULES: readonly RoutePermissionRule[] = [
  {
    pathPrefix: '/prontuarios',
    label: 'Prontuário Clínico',
    permission: 'clinical_records.view',
    domain: 'clinical',
  },
  {
    pathPrefix: '/planos-tratamento',
    label: 'Planos de Tratamento',
    anyOf: ['clinical_records.view', 'finance.manage_budgets'],
    domain: 'clinical',
  },
  {
    pathPrefix: '/cirurgias',
    label: 'Cirurgias e Pós-Operatório',
    anyOf: ['clinical_records.view', 'agenda.view'],
    domain: 'clinical',
  },
  {
    pathPrefix: '/documentos',
    label: 'Central de Documentos',
    anyOf: ['documents.view', 'documents.contracts.manage', 'documents.templates.manage'],
    domain: 'clinical',
  },
  {
    pathPrefix: '/agenda',
    label: 'Agenda',
    permission: 'agenda.view',
    domain: 'administrative',
  },
  {
    pathPrefix: '/pacientes',
    label: 'Pacientes',
    permission: 'patients.view',
    domain: 'administrative',
  },
  {
    pathPrefix: '/financeiro',
    label: 'Financeiro',
    permission: 'finance.view',
    domain: 'financial',
  },
  {
    pathPrefix: '/precificacao',
    label: 'Precificação',
    permission: 'pricing.view',
    domain: 'financial',
  },
  {
    pathPrefix: '/estoque',
    label: 'Estoque',
    permission: 'inventory.manage',
    domain: 'administrative',
  },
  {
    pathPrefix: '/crm',
    label: 'CRM',
    permission: 'crm.manage',
    domain: 'commercial',
  },
  {
    pathPrefix: '/convenios',
    label: 'Convênios',
    anyOf: ['insurance.reports.view', 'insurance.eligibility.manage', 'insurance.billing.manage'],
    domain: 'financial',
  },
  {
    pathPrefix: '/relatorios',
    label: 'Relatórios e Analytics',
    anyOf: ['pricing.view', 'reports.export', 'audit.view'],
    domain: 'financial',
  },
  {
    pathPrefix: '/organizacao',
    label: 'Organização e Unidades',
    anyOf: ['units.manage', 'organization.manage'],
    domain: 'governance',
  },
  {
    pathPrefix: '/equipe',
    label: 'Equipe e Tarefas',
    anyOf: ['tasks.manage', 'teams.manage', 'professionals.manage', 'employees.manage'],
    domain: 'governance',
  },
  {
    pathPrefix: '/seguranca/auditoria',
    label: 'Auditoria de Segurança',
    permission: 'audit.view',
    domain: 'governance',
  },
  {
    pathPrefix: '/configuracoes',
    label: 'Configurações Administrativas',
    anyOf: ['users.manage', 'organization.manage'],
    domain: 'governance',
  },
];

export interface RouteAccessEvaluation {
  allowed: boolean;
  matchedRule?: RoutePermissionRule;
  requiredLabel?: string;
}

export function evaluateRouteAccess(
  pathname: string,
  effectivePermissions: readonly PermissionCode[]
): RouteAccessEvaluation {
  const normalizedPath = pathname.split('?')[0].trim() || '/';
  const permSet = new Set<PermissionCode>(effectivePermissions);

  // Avalia regras mais específicas primeiro (ex.: /seguranca/auditoria antes de /seguranca)
  const sortedRules = [...ROUTE_PERMISSION_RULES].sort(
    (a, b) => b.pathPrefix.length - a.pathPrefix.length
  );

  const matched = sortedRules.find(
    (rule) =>
      normalizedPath === rule.pathPrefix || normalizedPath.startsWith(`${rule.pathPrefix}/`)
  );

  if (!matched) {
    return { allowed: true };
  }

  const allowed = matched.anyOf
    ? matched.anyOf.some((code) => permSet.has(code))
    : matched.permission
      ? permSet.has(matched.permission)
      : true;

  const requiredLabel = matched.permission ?? matched.anyOf?.join(' ou ');

  return {
    allowed,
    matchedRule: matched,
    requiredLabel,
  };
}
