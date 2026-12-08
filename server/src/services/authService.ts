import crypto from 'node:crypto';
import type {
  AuthMePayload,
  BotProtectionPublicConfig,
  CustomRoleDefinition,
  MfaStatusPayload,
  OrganizationMembershipPublic,
  PasswordResetRequestResult,
  PermissionCode,
  RoleCode,
  SecurityAuditCategory,
  SecurityAuditEvent,
  SecurityAuditOutcome,
  SessionSummary,
  TurnstileAction,
  UserIdentityPublic,
} from '../../../shared/authContracts';
import {
  resolveEffectivePermissions,
  validateNotRemovingLastOrgAdmin,
  validatePrivilegeGrant,
  validateSelfPrivilegeAssignment,
} from '../../../shared/rbacCatalog';
import type { StructuredLogger } from '../config/logger';
import { AppError } from '../middleware/errorHandler';
import type {
  AuthPersistenceStore,
  StoredMembershipRecord,
  StoredSessionRecord,
  StoredUserRecord,
} from '../repositories/authStore';
import {
  generateOpaqueToken,
  hashPassword,
  needsPasswordRehash,
  normalizeEmail,
  sha256Hex,
  validatePasswordStrength,
  verifyPassword,
} from '../security/passwordHash';
import { SlidingWindowRateLimiter } from '../security/rateLimiter';
import {
  CLOUDFLARE_TURNSTILE_PRIVACY_URL,
  type TurnstileVerifier,
} from '../security/turnstileService';

// ============================================================================
// HEALTHTECH — SERVIÇO DE AUTENTICAÇÃO, SESSÕES, RECUPERAÇÃO E RBAC (V0.9.2+)
// - Sessões opacas revogáveis (token aleatório 32 bytes -> hash SHA-256 no banco).
// - Limites configuráveis de inatividade e duração absoluta (nunca eternas).
// - Rotação de sessão no login, troca de organização e alteração de senha.
// - Recuperação de senha com resposta genérica, token de uso único com expiração,
//   sem envio real de e-mail e revogando sessões anteriores após redefinição.
// - Nenhuma senha, hash ou token aparece nos logs ou payloads de resposta.
// ============================================================================

export interface AuthSessionPolicyConfig {
  idleTimeoutMinutes: number;
  absoluteTimeoutMinutes: number;
  passwordResetTtlMinutes: number;
  loginRateLimitMaxAttempts: number;
  loginRateLimitWindowMs: number;
  loginRateLimitBlockMs: number;
  loginIpRateLimitMaxAttempts: number;
  resetRequestRateLimitMaxAttempts: number;
  resetRequestIpRateLimitMaxAttempts: number;
  resetConfirmRateLimitMaxAttempts: number;
}

export const DEFAULT_AUTH_SESSION_POLICY: AuthSessionPolicyConfig = {
  idleTimeoutMinutes: 30,
  absoluteTimeoutMinutes: 12 * 60, // 12 horas
  passwordResetTtlMinutes: 30,
  loginRateLimitMaxAttempts: 5,
  loginRateLimitWindowMs: 15 * 60 * 1000,
  loginRateLimitBlockMs: 15 * 60 * 1000,
  loginIpRateLimitMaxAttempts: 20,
  resetRequestRateLimitMaxAttempts: 5,
  resetRequestIpRateLimitMaxAttempts: 10,
  resetConfirmRateLimitMaxAttempts: 10,
};

export interface EmailDeliveryAdapter {
  readonly mode: 'adapter_not_configured' | 'test_capture';
  dispatchPasswordReset(params: {
    toEmail: string;
    expiresInMinutes: number;
    /** Token nunca é logado; só usado em adaptador real futuro ou captura isolada de teste. */
    rawToken: string;
  }): Promise<void>;
}

export const NOOP_EMAIL_ADAPTER: EmailDeliveryAdapter = {
  mode: 'adapter_not_configured',
  async dispatchPasswordReset() {
    // Intencionalmente não envia e-mail real neste pacote (restrição R$ 0,00).
  },
};

export interface ResolvedAuthenticatedContext {
  user: UserIdentityPublic;
  session: StoredSessionRecord;
  activeOrganizationId: string;
  activeMembership: StoredMembershipRecord;
  authorizedMemberships: StoredMembershipRecord[];
  effectivePermissions: PermissionCode[];
}

export interface AuthServiceOptions {
  store: AuthPersistenceStore;
  logger: StructuredLogger;
  policy?: Partial<AuthSessionPolicyConfig>;
  emailAdapter?: EmailDeliveryAdapter;
  turnstileVerifier?: TurnstileVerifier;
  nowProvider?: () => Date;
}

function toPublicUser(user: StoredUserRecord): UserIdentityPublic {
  return {
    id: user.id,
    name: user.name,
    emailNormalized: user.emailNormalized,
    authIdentifier: user.authIdentifier,
    accountStatus: user.accountStatus,
    emailVerified: user.emailVerified,
    emailVerifiedAt: user.emailVerifiedAt,
    mfaEnabled: user.mfaEnabled,
    mfaMethod: user.mfaMethod ?? null,
    lastLoginAt: user.lastLoginAt,
    passwordUpdatedAt: user.passwordUpdatedAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function toPublicMembership(m: StoredMembershipRecord): OrganizationMembershipPublic {
  return {
    id: m.id,
    organizationId: m.organizationId,
    organizationName: m.organizationName,
    organizationSlug: m.organizationSlug,
    userId: m.userId,
    roleCode: m.roleCode,
    customRoleId: m.customRoleId,
    customRoleName: m.customRoleName,
    membershipStatus: m.membershipStatus,
    professionalId: m.professionalId,
    employeeId: m.employeeId,
    hasClinicalCareLink: m.hasClinicalCareLink,
    clinicScopeIds: [...m.clinicScopeIds],
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

function toSessionSummary(
  s: StoredSessionRecord,
  currentSessionId: string,
  orgNameMap: Map<string, string>
): SessionSummary {
  return {
    id: s.id,
    activeOrganizationId: s.activeOrganizationId,
    activeOrganizationName: orgNameMap.get(s.activeOrganizationId),
    createdAt: s.createdAt,
    lastActivityAt: s.lastActivityAt,
    idleExpiresAt: s.idleExpiresAt,
    absoluteExpiresAt: s.absoluteExpiresAt,
    isCurrent: s.id === currentSessionId,
    revokedAt: s.revokedAt,
    userAgent: s.userAgent,
    ipAddress: s.ipAddress,
  };
}

export class AuthService {
  private readonly store: AuthPersistenceStore;
  private readonly logger: StructuredLogger;
  private readonly policy: AuthSessionPolicyConfig;
  private readonly emailAdapter: EmailDeliveryAdapter;
  private readonly turnstileVerifier?: TurnstileVerifier;
  private readonly nowProvider: () => Date;
  private readonly loginLimiter: SlidingWindowRateLimiter;
  private readonly loginIpLimiter: SlidingWindowRateLimiter;
  private readonly resetLimiter: SlidingWindowRateLimiter;
  private readonly resetIpLimiter: SlidingWindowRateLimiter;
  private readonly resetConfirmLimiter: SlidingWindowRateLimiter;

  constructor(options: AuthServiceOptions) {
    this.store = options.store;
    this.logger = options.logger;
    this.policy = { ...DEFAULT_AUTH_SESSION_POLICY, ...(options.policy ?? {}) };
    this.emailAdapter = options.emailAdapter ?? NOOP_EMAIL_ADAPTER;
    this.turnstileVerifier = options.turnstileVerifier;
    this.nowProvider = options.nowProvider ?? (() => new Date());

    this.loginLimiter = new SlidingWindowRateLimiter({
      maxAttempts: this.policy.loginRateLimitMaxAttempts,
      windowMs: this.policy.loginRateLimitWindowMs,
      blockDurationMs: this.policy.loginRateLimitBlockMs,
    });
    this.loginIpLimiter = new SlidingWindowRateLimiter({
      maxAttempts: this.policy.loginIpRateLimitMaxAttempts,
      windowMs: this.policy.loginRateLimitWindowMs,
      blockDurationMs: this.policy.loginRateLimitBlockMs,
    });
    this.resetLimiter = new SlidingWindowRateLimiter({
      maxAttempts: this.policy.resetRequestRateLimitMaxAttempts,
      windowMs: 15 * 60 * 1000,
      blockDurationMs: 15 * 60 * 1000,
    });
    this.resetIpLimiter = new SlidingWindowRateLimiter({
      maxAttempts: this.policy.resetRequestIpRateLimitMaxAttempts,
      windowMs: 15 * 60 * 1000,
      blockDurationMs: 15 * 60 * 1000,
    });
    this.resetConfirmLimiter = new SlidingWindowRateLimiter({
      maxAttempts: this.policy.resetConfirmRateLimitMaxAttempts,
      windowMs: 15 * 60 * 1000,
      blockDurationMs: 15 * 60 * 1000,
    });
  }

  get idleTimeoutSeconds(): number {
    return this.policy.idleTimeoutMinutes * 60;
  }

  get absoluteTimeoutSeconds(): number {
    return this.policy.absoluteTimeoutMinutes * 60;
  }

  getBotProtectionPublicConfig(): BotProtectionPublicConfig {
    if (this.turnstileVerifier) {
      return this.turnstileVerifier.getPublicConfig();
    }
    return {
      enabled: false,
      provider: 'cloudflare_turnstile',
      mode: 'managed',
      actions: {
        login: 'login',
        passwordResetRequest: 'password_reset_request',
        passwordResetConfirm: 'password_reset_confirm',
      },
      privacyPolicyUrl: CLOUDFLARE_TURNSTILE_PRIVACY_URL,
    };
  }

  private async enforceTurnstileIfEnabled(input: {
    token: unknown;
    expectedAction: TurnstileAction;
    operation: string;
    correlationId: string;
    onFailure?: () => void;
  }): Promise<void> {
    if (!this.turnstileVerifier) {
      return;
    }
    const verification = await this.turnstileVerifier.verifyToken({
      token: input.token,
      expectedAction: input.expectedAction,
      correlationId: input.correlationId,
    });
    if (verification.ok) {
      return;
    }
    input.onFailure?.();
    await this.recordAudit({
      category: 'authentication',
      operation: input.operation,
      resourceType: 'bot_protection',
      outcome: 'denied',
      correlationId: input.correlationId,
      reasonCode: verification.reasonCode ?? 'BOT_VERIFICATION_FAILED',
    });
    const statusCode = verification.httpStatus ?? 403;
    throw new AppError({
      statusCode,
      code:
        statusCode === 400
          ? 'VALIDATION_ERROR'
          : statusCode === 503
            ? 'SERVICE_UNAVAILABLE'
            : 'FORBIDDEN',
      message:
        verification.userMessage ??
        'Não foi possível validar a verificação de segurança. Refaça a verificação e tente novamente.',
      retryable: statusCode === 503,
    });
  }

  private now(): Date {
    return this.nowProvider();
  }

  async recordAudit(input: {
    organizationId?: string;
    userId?: string;
    category: SecurityAuditCategory;
    operation: string;
    resourceType: string;
    resourceId?: string;
    outcome: SecurityAuditOutcome;
    correlationId: string;
    reasonCode?: string;
  }): Promise<void> {
    const event: SecurityAuditEvent = {
      id: crypto.randomUUID(),
      occurredAt: this.now().toISOString(),
      organizationId: input.organizationId,
      userId: input.userId,
      category: input.category,
      operation: input.operation,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      outcome: input.outcome,
      correlationId: input.correlationId,
      source: 'api_v1',
      reasonCode: input.reasonCode,
    };
    await this.store.appendSecurityAuditEvent(event);
    this.logger.info('security.audit', {
      category: event.category,
      operation: event.operation,
      resourceType: event.resourceType,
      outcome: event.outcome,
      correlationId: event.correlationId,
      reasonCode: event.reasonCode,
    });
  }

  async login(input: {
    email: string;
    password: string;
    turnstileToken?: unknown;
    ipAddress?: string;
    userAgent?: string;
    correlationId: string;
  }): Promise<{
    rawSessionToken: string;
    rawCsrfToken: string;
    payload: AuthMePayload;
  }> {
    const emailNormalized = normalizeEmail(input.email);
    const clientIp = input.ipAddress || 'unknown';
    const limiterKey = `${clientIp}:${emailNormalized}`;
    const nowDate = this.now();
    const nowMs = nowDate.getTime();

    // 1. Controles de abuso ANTES de qualquer chamada externa ao Turnstile ou consulta ao banco
    const accountRateDecision = this.loginLimiter.check(limiterKey, nowMs);
    const ipRateDecision = this.loginIpLimiter.check(clientIp, nowMs);
    if (!accountRateDecision.allowed || !ipRateDecision.allowed) {
      await this.recordAudit({
        category: 'authentication',
        operation: 'auth.login',
        resourceType: 'user',
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: 'RATE_LIMITED',
      });
      throw new AppError({
        statusCode: 429,
        code: 'FORBIDDEN',
        message:
          'Muitas tentativas de acesso em um curto período. Aguarde antes de tentar novamente.',
        retryable: true,
      });
    }

    // 2. Verificação Cloudflare Turnstile ANTES de processar credenciais ou emitir sessão
    await this.enforceTurnstileIfEnabled({
      token: input.turnstileToken,
      expectedAction: 'login',
      operation: 'auth.login.bot_verification',
      correlationId: input.correlationId,
      onFailure: () => {
        this.loginLimiter.recordFailure(limiterKey, nowMs);
        this.loginIpLimiter.recordFailure(clientIp, nowMs);
      },
    });

    const genericInvalidMessage = 'E-mail ou senha inválidos.';
    const user = await this.store.findUserByEmail(emailNormalized);

    if (!user || !user.passwordHash) {
      this.loginLimiter.recordFailure(limiterKey, nowMs);
      this.loginIpLimiter.recordFailure(clientIp, nowMs);
      await this.recordAudit({
        category: 'authentication',
        operation: 'auth.login',
        resourceType: 'user',
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: 'INVALID_CREDENTIALS',
      });
      throw new AppError({
        statusCode: 401,
        code: 'UNAUTHORIZED',
        message: genericInvalidMessage,
      });
    }

    const passwordMatches = await verifyPassword(input.password, user.passwordHash);
    if (!passwordMatches) {
      this.loginLimiter.recordFailure(limiterKey, nowMs);
      this.loginIpLimiter.recordFailure(clientIp, nowMs);
      await this.recordAudit({
        userId: user.id,
        category: 'authentication',
        operation: 'auth.login',
        resourceType: 'user',
        resourceId: user.id,
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: 'INVALID_CREDENTIALS',
      });
      throw new AppError({
        statusCode: 401,
        code: 'UNAUTHORIZED',
        message: genericInvalidMessage,
      });
    }

    if (user.accountStatus === 'suspended' || user.accountStatus === 'inactive') {
      await this.recordAudit({
        userId: user.id,
        category: 'authentication',
        operation: 'auth.login',
        resourceType: 'user',
        resourceId: user.id,
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: `ACCOUNT_${user.accountStatus.toUpperCase()}`,
      });
      throw new AppError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'Esta conta não está habilitada para acesso. Contate o administrador.',
      });
    }

    if (
      user.accountStatus === 'pending_invite' ||
      user.accountStatus === 'pending_verification'
    ) {
      await this.recordAudit({
        userId: user.id,
        category: 'authentication',
        operation: 'auth.login',
        resourceType: 'user',
        resourceId: user.id,
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: `ACCOUNT_${user.accountStatus.toUpperCase()}`,
      });
      throw new AppError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'Cadastro pendente de ativação ou verificação de e-mail.',
      });
    }

    const memberships = await this.store.listUserMemberships(user.id);
    const activeMemberships = memberships.filter((m) => m.membershipStatus === 'active');
    if (activeMemberships.length === 0) {
      await this.recordAudit({
        userId: user.id,
        category: 'authentication',
        operation: 'auth.login',
        resourceType: 'membership',
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: 'NO_ACTIVE_MEMBERSHIP',
      });
      throw new AppError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'Não há vínculo organizacional ativo autorizado para esta conta.',
      });
    }

    // Rehash transparente se parâmetros do scrypt evoluírem
    if (needsPasswordRehash(user.passwordHash)) {
      const upgraded = await hashPassword(input.password);
      await this.store.updateUserPasswordHash(user.id, upgraded, nowDate.toISOString());
    }

    this.loginLimiter.recordSuccess(limiterKey);

    const activeMembership = activeMemberships[0];
    const rawSessionToken = generateOpaqueToken(32);
    const rawCsrfToken = generateOpaqueToken(24);
    const nowIso = nowDate.toISOString();
    const idleExpiresAt = new Date(
      nowMs + this.policy.idleTimeoutMinutes * 60 * 1000
    ).toISOString();
    const absoluteExpiresAt = new Date(
      nowMs + this.policy.absoluteTimeoutMinutes * 60 * 1000
    ).toISOString();

    const session = await this.store.createSession({
      id: crypto.randomUUID(),
      userId: user.id,
      activeOrganizationId: activeMembership.organizationId,
      sessionTokenHash: sha256Hex(rawSessionToken),
      csrfTokenHash: sha256Hex(rawCsrfToken),
      createdAt: nowIso,
      lastActivityAt: nowIso,
      idleExpiresAt,
      absoluteExpiresAt,
      userAgent: input.userAgent?.slice(0, 180),
      ipAddress: input.ipAddress?.slice(0, 64),
    });

    await this.store.updateUserLastLogin(user.id, nowIso);
    const updatedUser = (await this.store.findUserById(user.id)) ?? user;

    await this.recordAudit({
      organizationId: activeMembership.organizationId,
      userId: user.id,
      category: 'authentication',
      operation: 'auth.login',
      resourceType: 'session',
      resourceId: session.id,
      outcome: 'allowed',
      correlationId: input.correlationId,
    });

    const orgNames = new Map(activeMemberships.map((m) => [m.organizationId, m.organizationName]));
    const effectivePermissions = resolveEffectivePermissions({
      roleCode: activeMembership.roleCode,
      customPermissions: activeMembership.customPermissions,
      hasClinicalCareLink: activeMembership.hasClinicalCareLink,
    });

    return {
      rawSessionToken,
      rawCsrfToken,
      payload: {
        authenticated: true,
        mode: 'authenticated_session',
        user: toPublicUser(updatedUser),
        activeOrganizationId: activeMembership.organizationId,
        activeMembership: toPublicMembership(activeMembership),
        authorizedOrganizations: activeMemberships.map(toPublicMembership),
        effectivePermissions,
        csrfToken: rawCsrfToken,
        session: toSessionSummary(session, session.id, orgNames),
      },
    };
  }

  async resolveSession(rawSessionToken: string): Promise<ResolvedAuthenticatedContext | null> {
    if (!rawSessionToken) return null;
    const tokenHash = sha256Hex(rawSessionToken);
    const session = await this.store.findSessionByTokenHash(tokenHash);
    if (!session || session.revokedAt) return null;

    const nowDate = this.now();
    const nowMs = nowDate.getTime();
    if (
      nowMs >= Date.parse(session.idleExpiresAt) ||
      nowMs >= Date.parse(session.absoluteExpiresAt)
    ) {
      await this.store.revokeSession(session.id, nowDate.toISOString(), 'expired');
      return null;
    }

    const user = await this.store.findUserById(session.userId);
    if (!user || user.accountStatus !== 'active') {
      return null;
    }

    const memberships = await this.store.listUserMemberships(user.id);
    const activeMemberships = memberships.filter((m) => m.membershipStatus === 'active');
    const activeMembership = activeMemberships.find(
      (m) => m.organizationId === session.activeOrganizationId
    );
    if (!activeMembership) {
      return null;
    }

    // Renovação deslizante limitada pela expiração absoluta
    const nextIdleMs = Math.min(
      nowMs + this.policy.idleTimeoutMinutes * 60 * 1000,
      Date.parse(session.absoluteExpiresAt)
    );
    const nowIso = nowDate.toISOString();
    const nextIdleIso = new Date(nextIdleMs).toISOString();
    await this.store.touchSession(session.id, nowIso, nextIdleIso);
    session.lastActivityAt = nowIso;
    session.idleExpiresAt = nextIdleIso;

    const effectivePermissions = resolveEffectivePermissions({
      roleCode: activeMembership.roleCode,
      customPermissions: activeMembership.customPermissions,
      hasClinicalCareLink: activeMembership.hasClinicalCareLink,
    });

    return {
      user: toPublicUser(user),
      session,
      activeOrganizationId: activeMembership.organizationId,
      activeMembership,
      authorizedMemberships: activeMemberships,
      effectivePermissions,
    };
  }

  async buildMePayload(ctx: ResolvedAuthenticatedContext, csrfTokenForClient: string): Promise<AuthMePayload> {
    const orgNames = new Map(
      ctx.authorizedMemberships.map((m) => [m.organizationId, m.organizationName])
    );
    return {
      authenticated: true,
      mode: 'authenticated_session',
      user: ctx.user,
      activeOrganizationId: ctx.activeOrganizationId,
      activeMembership: toPublicMembership(ctx.activeMembership),
      authorizedOrganizations: ctx.authorizedMemberships.map(toPublicMembership),
      effectivePermissions: ctx.effectivePermissions,
      csrfToken: csrfTokenForClient,
      session: toSessionSummary(ctx.session, ctx.session.id, orgNames),
    };
  }

  async refreshCsrfToken(ctx: ResolvedAuthenticatedContext): Promise<string> {
    const rawCsrfToken = generateOpaqueToken(24);
    const nowIso = this.now().toISOString();
    await this.store.updateSessionOrganization(
      ctx.session.id,
      ctx.activeOrganizationId,
      ctx.session.sessionTokenHash,
      sha256Hex(rawCsrfToken),
      nowIso,
      ctx.session.idleExpiresAt
    );
    return rawCsrfToken;
  }

  async logout(ctx: ResolvedAuthenticatedContext, correlationId: string): Promise<void> {
    await this.store.revokeSession(ctx.session.id, this.now().toISOString(), 'user_logout');
    await this.recordAudit({
      organizationId: ctx.activeOrganizationId,
      userId: ctx.user.id,
      category: 'session',
      operation: 'auth.logout',
      resourceType: 'session',
      resourceId: ctx.session.id,
      outcome: 'allowed',
      correlationId,
    });
  }

  async listSessions(ctx: ResolvedAuthenticatedContext): Promise<SessionSummary[]> {
    const sessions = await this.store.listSessionsByUser(ctx.user.id);
    const orgNames = new Map(
      ctx.authorizedMemberships.map((m) => [m.organizationId, m.organizationName])
    );
    return sessions.map((s) => toSessionSummary(s, ctx.session.id, orgNames));
  }

  async revokeSessionById(
    ctx: ResolvedAuthenticatedContext,
    targetSessionId: string,
    correlationId: string
  ): Promise<{ revoked: boolean }> {
    const sessions = await this.store.listSessionsByUser(ctx.user.id);
    const target = sessions.find((s) => s.id === targetSessionId);
    if (!target) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Sessão não encontrada.',
      });
    }
    const revoked = await this.store.revokeSession(
      target.id,
      this.now().toISOString(),
      'user_revoked'
    );
    await this.recordAudit({
      organizationId: ctx.activeOrganizationId,
      userId: ctx.user.id,
      category: 'session',
      operation: 'auth.session.revoke',
      resourceType: 'session',
      resourceId: target.id,
      outcome: 'allowed',
      correlationId,
    });
    return { revoked };
  }

  async revokeOtherSessions(
    ctx: ResolvedAuthenticatedContext,
    correlationId: string
  ): Promise<{ revokedCount: number }> {
    const revokedCount = await this.store.revokeOtherSessions(
      ctx.user.id,
      ctx.session.id,
      this.now().toISOString(),
      'user_revoked_others'
    );
    await this.recordAudit({
      organizationId: ctx.activeOrganizationId,
      userId: ctx.user.id,
      category: 'session',
      operation: 'auth.session.revoke_others',
      resourceType: 'session',
      resourceId: ctx.session.id,
      outcome: 'allowed',
      correlationId,
    });
    return { revokedCount };
  }

  async switchOrganization(
    ctx: ResolvedAuthenticatedContext,
    targetOrganizationId: string,
    correlationId: string
  ): Promise<{
    rawSessionToken: string;
    rawCsrfToken: string;
    payload: AuthMePayload;
  }> {
    const targetMembership = ctx.authorizedMemberships.find(
      (m) => m.organizationId === targetOrganizationId && m.membershipStatus === 'active'
    );

    if (!targetMembership) {
      await this.recordAudit({
        organizationId: ctx.activeOrganizationId,
        userId: ctx.user.id,
        category: 'tenancy',
        operation: 'auth.switch_organization',
        resourceType: 'organization',
        resourceId: targetOrganizationId,
        outcome: 'denied',
        correlationId,
        reasonCode: 'NO_MEMBERSHIP_IN_TARGET_ORG',
      });
      throw new AppError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'Você não possui vínculo organizacional ativo na organização solicitada.',
      });
    }

    // Rotaciona token de sessão e CSRF ao mudar contexto de organização/privilégios
    const rawSessionToken = generateOpaqueToken(32);
    const rawCsrfToken = generateOpaqueToken(24);
    const nowDate = this.now();
    const nowIso = nowDate.toISOString();
    const nextIdleIso = new Date(
      Math.min(
        nowDate.getTime() + this.policy.idleTimeoutMinutes * 60 * 1000,
        Date.parse(ctx.session.absoluteExpiresAt)
      )
    ).toISOString();

    const updatedSession = await this.store.updateSessionOrganization(
      ctx.session.id,
      targetOrganizationId,
      sha256Hex(rawSessionToken),
      sha256Hex(rawCsrfToken),
      nowIso,
      nextIdleIso
    );

    if (!updatedSession) {
      throw new AppError({
        statusCode: 401,
        code: 'UNAUTHORIZED',
        message: 'Sessão inválida ou encerrada.',
      });
    }

    await this.recordAudit({
      organizationId: targetOrganizationId,
      userId: ctx.user.id,
      category: 'tenancy',
      operation: 'auth.switch_organization',
      resourceType: 'organization',
      resourceId: targetOrganizationId,
      outcome: 'allowed',
      correlationId,
    });

    const effectivePermissions = resolveEffectivePermissions({
      roleCode: targetMembership.roleCode,
      customPermissions: targetMembership.customPermissions,
      hasClinicalCareLink: targetMembership.hasClinicalCareLink,
    });
    const orgNames = new Map(
      ctx.authorizedMemberships.map((m) => [m.organizationId, m.organizationName])
    );

    return {
      rawSessionToken,
      rawCsrfToken,
      payload: {
        authenticated: true,
        mode: 'authenticated_session',
        user: ctx.user,
        activeOrganizationId: targetOrganizationId,
        activeMembership: toPublicMembership(targetMembership),
        authorizedOrganizations: ctx.authorizedMemberships.map(toPublicMembership),
        effectivePermissions,
        csrfToken: rawCsrfToken,
        session: toSessionSummary(updatedSession, updatedSession.id, orgNames),
      },
    };
  }

  async requestPasswordReset(input: {
    email: string;
    turnstileToken?: unknown;
    ipAddress?: string;
    correlationId: string;
  }): Promise<PasswordResetRequestResult> {
    const emailNormalized = normalizeEmail(input.email);
    const clientIp = input.ipAddress || 'unknown';
    const limiterKey = `${clientIp}:${emailNormalized}`;
    const nowDate = this.now();
    const nowMs = nowDate.getTime();

    // 1. Controles de abuso atômicos (síncronos) ANTES da verificação Turnstile
    const accountRate = this.resetLimiter.check(limiterKey, nowMs);
    const ipRate = this.resetIpLimiter.check(clientIp, nowMs);
    if (!accountRate.allowed || !ipRate.allowed) {
      await this.recordAudit({
        category: 'authentication',
        operation: 'auth.password_reset.request',
        resourceType: 'user',
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: 'RATE_LIMITED',
      });
      throw new AppError({
        statusCode: 429,
        code: 'FORBIDDEN',
        message: 'Muitas solicitações de recuperação. Aguarde antes de tentar novamente.',
        retryable: true,
      });
    }
    this.resetLimiter.consume(limiterKey, nowMs);
    this.resetIpLimiter.consume(clientIp, nowMs);

    // 2. Verificação Cloudflare Turnstile ANTES de consultar usuário ou gerar token
    await this.enforceTurnstileIfEnabled({
      token: input.turnstileToken,
      expectedAction: 'password_reset_request',
      operation: 'auth.password_reset.request.bot_verification',
      correlationId: input.correlationId,
    });

    // Resposta genérica independente da existência da conta (previne enumeração)
    const genericResponse: PasswordResetRequestResult = {
      accepted: true,
      message:
        'Se o endereço informado corresponder a uma conta ativa, as instruções de redefinição serão processadas pelo adaptador de comunicação configurado.',
      deliveryMode: 'adapter_not_configured',
      expiresInMinutes: this.policy.passwordResetTtlMinutes,
    };

    const user = await this.store.findUserByEmail(emailNormalized);
    if (!user || user.accountStatus !== 'active') {
      await this.recordAudit({
        category: 'authentication',
        operation: 'auth.password_reset.request',
        resourceType: 'user',
        outcome: 'allowed',
        correlationId: input.correlationId,
        reasonCode: 'GENERIC_ACCEPTED',
      });
      return genericResponse;
    }

    const rawToken = generateOpaqueToken(32);
    const expiresAt = new Date(
      nowMs + this.policy.passwordResetTtlMinutes * 60 * 1000
    ).toISOString();

    await this.store.createPasswordResetToken({
      id: crypto.randomUUID(),
      userId: user.id,
      tokenHash: sha256Hex(rawToken),
      createdAt: nowDate.toISOString(),
      expiresAt,
      requestedIp: input.ipAddress?.slice(0, 64),
    });

    await this.emailAdapter.dispatchPasswordReset({
      toEmail: user.emailNormalized,
      expiresInMinutes: this.policy.passwordResetTtlMinutes,
      rawToken,
    });

    await this.recordAudit({
      userId: user.id,
      category: 'authentication',
      operation: 'auth.password_reset.request',
      resourceType: 'password_reset_token',
      outcome: 'allowed',
      correlationId: input.correlationId,
    });

    return genericResponse;
  }

  async confirmPasswordReset(input: {
    token: string;
    newPassword: string;
    turnstileToken?: unknown;
    ipAddress?: string;
    correlationId: string;
  }): Promise<{ passwordUpdated: true; revokedSessionsCount: number }> {
    const clientIp = input.ipAddress || 'unknown';
    const nowDate = this.now();
    const nowMs = nowDate.getTime();

    // 1. Limite de taxa por IP ANTES da verificação Turnstile e busca de token
    const confirmRate = this.resetConfirmLimiter.consume(clientIp, nowMs);
    if (!confirmRate.allowed) {
      await this.recordAudit({
        category: 'authentication',
        operation: 'auth.password_reset.confirm',
        resourceType: 'password_reset_token',
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: 'RATE_LIMITED',
      });
      throw new AppError({
        statusCode: 429,
        code: 'FORBIDDEN',
        message: 'Muitas tentativas de redefinição de senha. Aguarde antes de tentar novamente.',
        retryable: true,
      });
    }

    // 2. Verificação Cloudflare Turnstile ANTES de validar ou consumir o token de recuperação
    await this.enforceTurnstileIfEnabled({
      token: input.turnstileToken,
      expectedAction: 'password_reset_confirm',
      operation: 'auth.password_reset.confirm.bot_verification',
      correlationId: input.correlationId,
    });

    const strength = validatePasswordStrength(input.newPassword);
    if (!strength.valid) {
      throw new AppError({
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: strength.reason ?? 'Nova senha não atende à política mínima.',
        fieldErrors: { newPassword: strength.reason ?? 'Senha inválida.' },
      });
    }

    const record = await this.store.findPasswordResetTokenByHash(sha256Hex(input.token));
    const nowIso = nowDate.toISOString();

    if (!record || record.usedAt || nowMs >= Date.parse(record.expiresAt)) {
      await this.recordAudit({
        userId: record?.userId,
        category: 'authentication',
        operation: 'auth.password_reset.confirm',
        resourceType: 'password_reset_token',
        resourceId: record?.id,
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: !record
          ? 'TOKEN_NOT_FOUND'
          : record.usedAt
            ? 'TOKEN_ALREADY_USED'
            : 'TOKEN_EXPIRED',
      });
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Token de recuperação inválido, já utilizado ou expirado.',
      });
    }

    const newHash = await hashPassword(input.newPassword);
    await this.store.markPasswordResetTokenUsed(record.id, nowIso);
    await this.store.updateUserPasswordHash(record.userId, newHash, nowIso);
    const revokedSessionsCount = await this.store.revokeAllUserSessions(
      record.userId,
      nowIso,
      'password_reset'
    );

    await this.recordAudit({
      userId: record.userId,
      category: 'authentication',
      operation: 'auth.password_reset.confirm',
      resourceType: 'user',
      resourceId: record.userId,
      outcome: 'allowed',
      correlationId: input.correlationId,
    });

    return { passwordUpdated: true, revokedSessionsCount };
  }

  async changePassword(
    ctx: ResolvedAuthenticatedContext,
    input: { currentPassword: string; newPassword: string; correlationId: string }
  ): Promise<{
    rawSessionToken: string;
    rawCsrfToken: string;
    revokedOtherSessionsCount: number;
  }> {
    const user = await this.store.findUserById(ctx.user.id);
    if (!user || !user.passwordHash) {
      throw new AppError({
        statusCode: 401,
        code: 'UNAUTHORIZED',
        message: 'Usuário não autenticado.',
      });
    }

    const matches = await verifyPassword(input.currentPassword, user.passwordHash);
    if (!matches) {
      await this.recordAudit({
        organizationId: ctx.activeOrganizationId,
        userId: ctx.user.id,
        category: 'authentication',
        operation: 'auth.password.change',
        resourceType: 'user',
        resourceId: ctx.user.id,
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: 'INVALID_CURRENT_PASSWORD',
      });
      throw new AppError({
        statusCode: 401,
        code: 'UNAUTHORIZED',
        message: 'Senha atual inválida.',
      });
    }

    const strength = validatePasswordStrength(input.newPassword);
    if (!strength.valid) {
      throw new AppError({
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: strength.reason ?? 'Nova senha inválida.',
      });
    }

    const nowDate = this.now();
    const nowIso = nowDate.toISOString();
    const nextHash = await hashPassword(input.newPassword);
    await this.store.updateUserPasswordHash(ctx.user.id, nextHash, nowIso);

    // Revoga todas as outras sessões e rotaciona a sessão atual
    const revokedOtherSessionsCount = await this.store.revokeOtherSessions(
      ctx.user.id,
      ctx.session.id,
      nowIso,
      'password_changed'
    );
    const rawSessionToken = generateOpaqueToken(32);
    const rawCsrfToken = generateOpaqueToken(24);
    const nextIdleIso = new Date(
      Math.min(
        nowDate.getTime() + this.policy.idleTimeoutMinutes * 60 * 1000,
        Date.parse(ctx.session.absoluteExpiresAt)
      )
    ).toISOString();
    await this.store.updateSessionOrganization(
      ctx.session.id,
      ctx.activeOrganizationId,
      sha256Hex(rawSessionToken),
      sha256Hex(rawCsrfToken),
      nowIso,
      nextIdleIso
    );

    await this.recordAudit({
      organizationId: ctx.activeOrganizationId,
      userId: ctx.user.id,
      category: 'authentication',
      operation: 'auth.password.change',
      resourceType: 'user',
      resourceId: ctx.user.id,
      outcome: 'allowed',
      correlationId: input.correlationId,
    });

    return { rawSessionToken, rawCsrfToken, revokedOtherSessionsCount };
  }

  getMfaStatus(ctx: ResolvedAuthenticatedContext): MfaStatusPayload {
    return {
      enabled: ctx.user.mfaEnabled,
      method: ctx.user.mfaMethod ?? null,
      status: ctx.user.mfaEnabled ? 'active' : 'not_enrolled',
      recoveryCodesRemaining: 0,
      implementationNote:
        'Contrato estrutural preparado para TOTP (RFC 6238) com segredos criptografados e códigos de recuperação de uso único. Ativação definitiva pendente de homologação em ambiente PostgreSQL/KMS (sem códigos fixos simulados).',
    };
  }

  async createCustomRole(
    ctx: ResolvedAuthenticatedContext,
    input: {
      name: string;
      description: string;
      baseRoleCode: RoleCode;
      permissions: PermissionCode[];
      correlationId: string;
    }
  ): Promise<CustomRoleDefinition> {
    const grantCheck = validatePrivilegeGrant({
      actorPermissions: ctx.effectivePermissions,
      requestedPermissions: input.permissions,
    });

    if (!grantCheck.allowed) {
      await this.recordAudit({
        organizationId: ctx.activeOrganizationId,
        userId: ctx.user.id,
        category: 'authorization',
        operation: 'rbac.custom_role.create',
        resourceType: 'custom_role',
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: 'PRIVILEGE_ESCALATION_BLOCKED',
      });
      throw new AppError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: `Escalonamento de privilégios bloqueado: você não pode conceder permissões que não possui (${grantCheck.unauthorizedPermissions.join(', ')}).`,
      });
    }

    const nowIso = this.now().toISOString();
    const created = await this.store.createCustomRole({
      id: crypto.randomUUID(),
      organizationId: ctx.activeOrganizationId,
      name: input.name.trim(),
      description: input.description.trim(),
      baseRoleCode: input.baseRoleCode,
      permissions: Array.from(new Set(input.permissions)).sort(),
      createdByUserId: ctx.user.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    await this.recordAudit({
      organizationId: ctx.activeOrganizationId,
      userId: ctx.user.id,
      category: 'administration',
      operation: 'rbac.custom_role.create',
      resourceType: 'custom_role',
      resourceId: created.id,
      outcome: 'allowed',
      correlationId: input.correlationId,
    });

    return created;
  }

  async updateMembershipRole(
    ctx: ResolvedAuthenticatedContext,
    membershipId: string,
    input: {
      roleCode: RoleCode;
      membershipStatus?: 'active' | 'suspended' | 'inactive';
      correlationId: string;
    }
  ): Promise<OrganizationMembershipPublic> {
    const target = await this.store.findMembershipById(membershipId);
    if (!target || target.organizationId !== ctx.activeOrganizationId) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Vínculo organizacional não encontrado.',
      });
    }

    const selfCheck = validateSelfPrivilegeAssignment({
      actorUserId: ctx.user.id,
      targetUserId: target.userId,
      currentRoleCode: target.roleCode,
      nextRoleCode: input.roleCode,
      currentPermissions: ctx.effectivePermissions,
      nextPermissions: resolveEffectivePermissions({
        roleCode: input.roleCode,
        hasClinicalCareLink: target.hasClinicalCareLink,
      }),
    });
    if (!selfCheck.allowed) {
      await this.recordAudit({
        organizationId: ctx.activeOrganizationId,
        userId: ctx.user.id,
        category: 'authorization',
        operation: 'rbac.membership.update',
        resourceType: 'membership',
        resourceId: membershipId,
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: selfCheck.reasonCode ?? 'SELF_PRIVILEGE_ASSIGNMENT_BLOCKED',
      });
      throw new AppError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message:
          selfCheck.reason ??
          'Operação bloqueada: não é permitido autoatribuir privilégios administrativos.',
      });
    }

    const targetPerms = resolveEffectivePermissions({
      roleCode: input.roleCode,
      hasClinicalCareLink: target.hasClinicalCareLink,
    });
    const grantCheck = validatePrivilegeGrant({
      actorPermissions: ctx.effectivePermissions,
      requestedPermissions: targetPerms,
    });
    if (!grantCheck.allowed) {
      await this.recordAudit({
        organizationId: ctx.activeOrganizationId,
        userId: ctx.user.id,
        category: 'authorization',
        operation: 'rbac.membership.update',
        resourceType: 'membership',
        resourceId: membershipId,
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: 'PRIVILEGE_ESCALATION_BLOCKED',
      });
      throw new AppError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'Escalonamento de privilégios bloqueado: papel solicitado excede suas permissões.',
      });
    }

    const activeAdminsCount = await this.store.countActiveOrgAdmins(ctx.activeOrganizationId);
    const lastAdminCheck = validateNotRemovingLastOrgAdmin({
      activeOrgAdminsCount: activeAdminsCount,
      targetCurrentlyActiveOrgAdmin:
        target.roleCode === 'org_admin' && target.membershipStatus === 'active',
      nextRoleCode: input.roleCode,
      nextActive: (input.membershipStatus ?? target.membershipStatus) === 'active',
    });
    if (!lastAdminCheck.allowed) {
      await this.recordAudit({
        organizationId: ctx.activeOrganizationId,
        userId: ctx.user.id,
        category: 'administration',
        operation: 'rbac.membership.update',
        resourceType: 'membership',
        resourceId: membershipId,
        outcome: 'denied',
        correlationId: input.correlationId,
        reasonCode: 'LAST_ORG_ADMIN_PROTECTED',
      });
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: lastAdminCheck.reason ?? 'Não é permitido remover o último administrador ativo.',
      });
    }

    const nowIso = this.now().toISOString();
    const updated = await this.store.updateMembershipRole(
      membershipId,
      {
        roleCode: input.roleCode,
        membershipStatus: input.membershipStatus,
      },
      nowIso
    );
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Vínculo não encontrado.',
      });
    }

    // Ao desativar ou suspender o vínculo, revoga imediatamente as sessões ativas do usuário
    // preservando integralmente toda autoria histórica clínica, documental e financeira.
    if (input.membershipStatus === 'inactive' || input.membershipStatus === 'suspended') {
      await this.store.revokeAllUserSessions(
        target.userId,
        nowIso,
        `membership_${input.membershipStatus}`
      );
    }

    await this.recordAudit({
      organizationId: ctx.activeOrganizationId,
      userId: ctx.user.id,
      category: 'administration',
      operation: 'rbac.membership.update',
      resourceType: 'membership',
      resourceId: membershipId,
      outcome: 'allowed',
      correlationId: input.correlationId,
    });

    return toPublicMembership(updated);
  }

  async listSecurityEvents(ctx: ResolvedAuthenticatedContext, limit = 100): Promise<SecurityAuditEvent[]> {
    return this.store.listSecurityAuditEvents(ctx.activeOrganizationId, limit);
  }
}
