// ============================================================================
// HEALTHTECH — CONTRATOS DE IDENTIDADE, AUTENTICAÇÃO, SESSÃO E RBAC
// Pacote 016 (V0.9.1 – V0.9.7)
// Separa estritamente Usuário, Profissional de Saúde, Funcionário, Paciente,
// Organização, Clínica/Unidade, Local de Atendimento e Vínculo Organizacional.
// Nenhuma interface pública expõe passwordHash, sessionToken ou segredos.
// ============================================================================

export type AccountStatus =
  | 'pending_invite'
  | 'active'
  | 'suspended'
  | 'inactive'
  | 'pending_verification';

export type MembershipStatus =
  | 'pending_invite'
  | 'active'
  | 'suspended'
  | 'inactive';

export type RoleCode =
  | 'org_admin'
  | 'manager'
  | 'health_professional'
  | 'receptionist'
  | 'financial'
  | 'commercial'
  | 'inventory_manager'
  | 'auditor'
  | 'platform_tech_admin';

export type PermissionCode =
  | 'patients.view'
  | 'patients.create'
  | 'patients.edit'
  | 'patients.archive'
  | 'agenda.view'
  | 'agenda.create'
  | 'agenda.reschedule'
  | 'agenda.cancel'
  | 'agenda.authorize_overbooking'
  | 'clinical_records.view'
  | 'clinical_records.create'
  | 'clinical_records.finalize'
  | 'clinical_records.amend'
  | 'documents.view'
  | 'documents.generate'
  | 'finance.view'
  | 'finance.register_receipt'
  | 'finance.register_payment'
  | 'finance.reverse'
  | 'finance.manage_budgets'
  | 'pricing.view'
  | 'inventory.manage'
  | 'inventory.approve_purchase'
  | 'crm.manage'
  | 'data.export'
  | 'users.manage'
  | 'permissions.manage'
  | 'audit.view'
  // Pacote 017 — Gestão Organizacional, Equipes, Unidades e Recursos
  | 'organization.manage'
  | 'professionals.manage'
  | 'employees.manage'
  | 'teams.manage'
  | 'units.manage'
  | 'resources.manage'
  | 'schedules.manage'
  | 'contracts.manage'
  | 'fees.view'
  | 'tasks.manage'
  | 'reports.export'
  // Pacote 018 — Convênios e Faturamento da Saúde Suplementar
  | 'insurance.operators.manage'
  | 'insurance.tables.manage'
  | 'insurance.eligibility.manage'
  | 'insurance.authorizations.manage'
  | 'insurance.guides.manage'
  | 'insurance.billing.manage'
  | 'insurance.glosas.manage'
  | 'insurance.appeals.manage'
  | 'insurance.reconciliation.manage'
  | 'insurance.reports.view'
  | 'insurance.exports.manage'
  // Pacote 019 — Central de Documentos, Contratos e Consentimentos
  | 'documents.templates.manage'
  | 'documents.finalize'
  | 'documents.contracts.manage'
  | 'documents.consents.manage'
  | 'documents.authorizations.revoke'
  // Pacote 019 — Parte 2/2: Arquivos Clínicos, Galeria, Assinaturas, Compartilhamento e Auditoria
  | 'documents.attachments.manage'
  | 'documents.gallery.view'
  | 'documents.signatures.manage'
  | 'documents.share.manage'
  | 'documents.audit.view';

export interface UserIdentityPublic {
  id: string;
  name: string;
  emailNormalized: string;
  authIdentifier: string;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  emailVerifiedAt?: string;
  mfaEnabled: boolean;
  mfaMethod?: 'totp' | null;
  lastLoginAt?: string;
  passwordUpdatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationMembershipPublic {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  userId: string;
  roleCode: RoleCode;
  customRoleId?: string;
  customRoleName?: string;
  membershipStatus: MembershipStatus;
  professionalId?: string;
  employeeId?: string;
  hasClinicalCareLink: boolean;
  clinicScopeIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeRecord {
  id: string;
  organizationId: string;
  clinicId?: string;
  userId?: string;
  fullName: string;
  jobTitle: string;
  department: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceLocationRecord {
  id: string;
  organizationId: string;
  clinicId: string;
  name: string;
  locationType: 'consultorio_proprio' | 'sala_alugada' | 'bloco_cirurgico' | 'hospital_parceiro' | 'unidade_externa';
  address?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomRoleDefinition {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  baseRoleCode: RoleCode;
  permissions: PermissionCode[];
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionSummary {
  id: string;
  activeOrganizationId: string;
  activeOrganizationName?: string;
  createdAt: string;
  lastActivityAt: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  isCurrent: boolean;
  revokedAt?: string;
  userAgent?: string;
  ipAddress?: string;
}

export interface AuthMePayload {
  authenticated: boolean;
  mode: 'authenticated_session' | 'demo_local_simulated';
  user: UserIdentityPublic;
  activeOrganizationId: string;
  activeMembership: OrganizationMembershipPublic;
  authorizedOrganizations: OrganizationMembershipPublic[];
  effectivePermissions: PermissionCode[];
  csrfToken: string;
  session: SessionSummary;
}

export interface PasswordResetRequestResult {
  accepted: true;
  message: string;
  deliveryMode: 'adapter_not_configured' | 'demo_preview_only';
  /** Preenchido apenas no fluxo demonstrativo local para visualização (nunca em produção). */
  demoPreviewToken?: string;
  expiresInMinutes: number;
}

export interface MfaStatusPayload {
  enabled: boolean;
  method: 'totp' | null;
  status: 'not_enrolled' | 'pending_verification' | 'active';
  recoveryCodesRemaining: number;
  implementationNote: string;
}

export type TurnstileAction =
  | 'login'
  | 'password_reset_request'
  | 'password_reset_confirm';

export interface BotProtectionPublicConfig {
  enabled: boolean;
  provider: 'cloudflare_turnstile';
  mode: 'managed';
  siteKey?: string;
  actions: {
    login: 'login';
    passwordResetRequest: 'password_reset_request';
    passwordResetConfirm: 'password_reset_confirm';
  };
  privacyPolicyUrl: string;
  usingOfficialTestKeys?: boolean;
}

export type SecurityAuditCategory =
  | 'authentication'
  | 'session'
  | 'authorization'
  | 'tenancy'
  | 'identity'
  | 'clinical'
  | 'financial'
  | 'inventory'
  | 'export'
  | 'administration';

export type SecurityAuditOutcome = 'allowed' | 'denied' | 'error';

export interface SecurityAuditEvent {
  id: string;
  occurredAt: string;
  userId?: string;
  userEmail?: string;
  organizationId?: string;
  category: SecurityAuditCategory;
  operation: string;
  resourceType: string;
  resourceId?: string;
  outcome: SecurityAuditOutcome;
  correlationId: string;
  source: 'api_v1' | 'demo_local_simulated';
  reasonCode?: string;
}
