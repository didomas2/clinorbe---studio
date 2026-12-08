import { Router, type NextFunction, type Request, type Response } from 'express';
import type { ApiSuccessResponse, PersistenceMode } from '../../../shared/apiContracts';
import type { PermissionCode, RoleCode } from '../../../shared/authContracts';
import { PERMISSION_CATALOG, ROLE_CATALOG } from '../../../shared/rbacCatalog';
import type { ServerConfig } from '../config/env';
import { requirePermission } from '../middleware/authorize';
import { AppError } from '../middleware/errorHandler';
import {
  assertAllowedKeys,
  assertNonEmptyString,
  assertOptionalString,
  assertPlainObject,
  assertUuidParam,
} from '../middleware/validate';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  extractSessionTokenFromRequest,
  isRequestHttps,
  verifyCsrfForAuthenticatedSession,
} from '../security/csrfAndCookies';
import { extractTrustedClientIp } from '../security/rateLimiter';
import type { AuthService } from '../services/authService';

const VALID_ROLE_CODES = new Set<string>(Object.keys(ROLE_CATALOG));
const VALID_PERMISSION_CODES = new Set<string>(PERMISSION_CATALOG.map((p) => p.code));

function sendOk<T>(
  req: Request,
  res: Response,
  persistenceMode: PersistenceMode,
  data: T,
  statusCode = 200
): void {
  const payload: ApiSuccessResponse<T> = {
    ok: true,
    data,
    meta: {
      requestId: req.requestId,
      timestamp: new Date().toISOString(),
      apiVersion: 'v1',
      persistenceMode,
    },
  };
  res.status(statusCode).json(payload);
}

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void handler(req, res, next).catch(next);
  };
}

function getClientIp(req: Request, config: ServerConfig): string {
  return extractTrustedClientIp(
    {
      remoteAddress: req.socket?.remoteAddress,
      forwardedForHeader: req.headers['x-forwarded-for'],
    },
    {
      trustProxyHops: config.trustProxyHops,
      trustedProxyIps: config.trustedProxyIps,
    }
  );
}

function createRequireAuthSession(authService: AuthService, config: ServerConfig) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawToken = extractSessionTokenFromRequest(req);
      if (!rawToken) {
        next(
          new AppError({
            statusCode: 401,
            code: 'UNAUTHORIZED',
            message: 'Sessão não autenticada.',
          })
        );
        return;
      }

      const resolved = await authService.resolveSession(rawToken);
      if (!resolved) {
        next(
          new AppError({
            statusCode: 401,
            code: 'UNAUTHORIZED',
            message: 'Sessão inválida, expirada ou revogada.',
          })
        );
        return;
      }

      verifyCsrfForAuthenticatedSession(req, config, resolved.session.csrfTokenHash);

      req.authContext = resolved;
      req.tenantContext = {
        organizationId: resolved.activeOrganizationId,
        clinicId: resolved.activeMembership.clinicScopeIds[0],
        actorUserId: resolved.user.id,
        membershipId: resolved.activeMembership.id,
        roleCode: resolved.activeMembership.roleCode,
        effectivePermissions: resolved.effectivePermissions,
        source: 'authenticated_session',
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function createAuthRouter(
  authService: AuthService,
  config: ServerConfig
): Router {
  const router = Router();
  const requireAuth = createRequireAuthSession(authService, config);

  // --- GET /api/v1/auth/bot-protection ---
  // Expõe apenas metadados públicos (siteKey/status/policy URL) — NUNCA segredos
  router.get(
    '/auth/bot-protection',
    asyncRoute(async (req, res) => {
      sendOk(req, res, config.persistenceMode, authService.getBotProtectionPublicConfig());
    })
  );

  // --- POST /api/v1/auth/login ---
  router.post(
    '/auth/login',
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, new Set(['email', 'password', 'turnstileToken']));
      const email = assertNonEmptyString(body.email, 'email', 160);
      const password = assertNonEmptyString(body.password, 'password', 256);

      const result = await authService.login({
        email,
        password,
        turnstileToken: body.turnstileToken,
        ipAddress: getClientIp(req, config),
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
        correlationId: req.requestId,
      });

      res.setHeader(
        'Set-Cookie',
        buildSessionCookieHeader(result.rawSessionToken, {
          maxAgeSeconds: authService.absoluteTimeoutSeconds,
          secure: isRequestHttps(req, config),
        })
      );
      sendOk(req, res, config.persistenceMode, result.payload);
    })
  );

  // --- POST /api/v1/auth/password-reset/request ---
  router.post(
    '/auth/password-reset/request',
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, new Set(['email', 'turnstileToken']));
      const email = assertNonEmptyString(body.email, 'email', 160);
      const result = await authService.requestPasswordReset({
        email,
        turnstileToken: body.turnstileToken,
        ipAddress: getClientIp(req, config),
        correlationId: req.requestId,
      });
      sendOk(req, res, config.persistenceMode, result);
    })
  );

  // --- POST /api/v1/auth/password-reset/confirm ---
  router.post(
    '/auth/password-reset/confirm',
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, new Set(['token', 'newPassword', 'turnstileToken']));
      const token = assertNonEmptyString(body.token, 'token', 256);
      const newPassword = assertNonEmptyString(body.newPassword, 'newPassword', 256);
      const result = await authService.confirmPasswordReset({
        token,
        newPassword,
        turnstileToken: body.turnstileToken,
        ipAddress: getClientIp(req, config),
        correlationId: req.requestId,
      });
      sendOk(req, res, config.persistenceMode, result);
    })
  );

  // --- GET /api/v1/auth/me ---
  router.get(
    '/auth/me',
    requireAuth,
    asyncRoute(async (req, res) => {
      const ctx = req.authContext!;
      const shouldRefreshCsrf = req.query.refreshCsrf === '1' || req.query.refreshCsrf === 'true';
      const csrfToken = shouldRefreshCsrf ? await authService.refreshCsrfToken(ctx) : '';
      const payload = await authService.buildMePayload(ctx, csrfToken);
      sendOk(req, res, config.persistenceMode, payload);
    })
  );

  // --- POST /api/v1/auth/logout ---
  router.post(
    '/auth/logout',
    requireAuth,
    asyncRoute(async (req, res) => {
      await authService.logout(req.authContext!, req.requestId);
      res.setHeader(
        'Set-Cookie',
        buildClearSessionCookieHeader({ secure: isRequestHttps(req, config) })
      );
      sendOk(req, res, config.persistenceMode, { loggedOut: true });
    })
  );

  // --- GET /api/v1/auth/sessions ---
  router.get(
    '/auth/sessions',
    requireAuth,
    asyncRoute(async (req, res) => {
      const sessions = await authService.listSessions(req.authContext!);
      sendOk(req, res, config.persistenceMode, sessions);
    })
  );

  // --- POST /api/v1/auth/sessions/revoke-others ---
  router.post(
    '/auth/sessions/revoke-others',
    requireAuth,
    asyncRoute(async (req, res) => {
      const result = await authService.revokeOtherSessions(req.authContext!, req.requestId);
      sendOk(req, res, config.persistenceMode, result);
    })
  );

  // --- POST /api/v1/auth/sessions/:id/revoke ---
  router.post(
    '/auth/sessions/:id/revoke',
    requireAuth,
    asyncRoute(async (req, res) => {
      const id = assertUuidParam(req.params.id, 'id');
      const result = await authService.revokeSessionById(req.authContext!, id, req.requestId);
      if (id === req.authContext!.session.id) {
        res.setHeader(
          'Set-Cookie',
          buildClearSessionCookieHeader({ secure: isRequestHttps(req, config) })
        );
      }
      sendOk(req, res, config.persistenceMode, result);
    })
  );

  // --- POST /api/v1/auth/switch-organization ---
  router.post(
    '/auth/switch-organization',
    requireAuth,
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, new Set(['organizationId']));
      const organizationId = assertUuidParam(body.organizationId, 'organizationId');

      const rotated = await authService.switchOrganization(
        req.authContext!,
        organizationId,
        req.requestId
      );
      res.setHeader(
        'Set-Cookie',
        buildSessionCookieHeader(rotated.rawSessionToken, {
          maxAgeSeconds: authService.absoluteTimeoutSeconds,
          secure: isRequestHttps(req, config),
        })
      );
      sendOk(req, res, config.persistenceMode, rotated.payload);
    })
  );

  // --- POST /api/v1/auth/password/change ---
  router.post(
    '/auth/password/change',
    requireAuth,
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, new Set(['currentPassword', 'newPassword']));
      const currentPassword = assertNonEmptyString(body.currentPassword, 'currentPassword', 256);
      const newPassword = assertNonEmptyString(body.newPassword, 'newPassword', 256);

      const rotated = await authService.changePassword(req.authContext!, {
        currentPassword,
        newPassword,
        correlationId: req.requestId,
      });
      res.setHeader(
        'Set-Cookie',
        buildSessionCookieHeader(rotated.rawSessionToken, {
          maxAgeSeconds: authService.absoluteTimeoutSeconds,
          secure: isRequestHttps(req, config),
        })
      );
      sendOk(req, res, config.persistenceMode, {
        passwordUpdated: true,
        csrfToken: rotated.rawCsrfToken,
        revokedOtherSessionsCount: rotated.revokedOtherSessionsCount,
      });
    })
  );

  // --- GET /api/v1/auth/permissions ---
  router.get(
    '/auth/permissions',
    requireAuth,
    asyncRoute(async (req, res) => {
      const ctx = req.authContext!;
      sendOk(req, res, config.persistenceMode, {
        activeOrganizationId: ctx.activeOrganizationId,
        roleCode: ctx.activeMembership.roleCode,
        effectivePermissions: ctx.effectivePermissions,
      });
    })
  );

  // --- GET /api/v1/auth/mfa/status ---
  router.get(
    '/auth/mfa/status',
    requireAuth,
    asyncRoute(async (req, res) => {
      const status = authService.getMfaStatus(req.authContext!);
      sendOk(req, res, config.persistenceMode, status);
    })
  );

  // --- GET /api/v1/security/events ---
  router.get(
    '/security/events',
    requireAuth,
    requirePermission('audit.view'),
    asyncRoute(async (req, res) => {
      const rawLimit = Number(req.query.limit ?? 100);
      const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 100;
      const events = await authService.listSecurityEvents(req.authContext!, limit);
      sendOk(req, res, config.persistenceMode, events);
    })
  );

  // --- POST /api/v1/roles/custom ---
  router.post(
    '/roles/custom',
    requireAuth,
    requirePermission('permissions.manage'),
    asyncRoute(async (req, res) => {
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, new Set(['name', 'description', 'baseRoleCode', 'permissions']));
      const name = assertNonEmptyString(body.name, 'name', 120);
      const description = assertOptionalString(body.description, 'description', 400) ?? '';
      const baseRoleCode =
        typeof body.baseRoleCode === 'string' && VALID_ROLE_CODES.has(body.baseRoleCode)
          ? (body.baseRoleCode as RoleCode)
          : null;
      if (!baseRoleCode) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Papel base inválido.',
        });
      }
      if (!Array.isArray(body.permissions)) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Lista de permissões inválida.',
        });
      }
      const permissions = body.permissions.filter(
        (p): p is PermissionCode => typeof p === 'string' && VALID_PERMISSION_CODES.has(p)
      );
      if (permissions.length !== body.permissions.length) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Uma ou mais permissões informadas não existem no catálogo oficial.',
        });
      }

      const created = await authService.createCustomRole(req.authContext!, {
        name,
        description,
        baseRoleCode,
        permissions,
        correlationId: req.requestId,
      });
      sendOk(req, res, config.persistenceMode, created, 201);
    })
  );

  // --- PATCH /api/v1/memberships/:id/role ---
  router.patch(
    '/memberships/:id/role',
    requireAuth,
    requirePermission('permissions.manage'),
    asyncRoute(async (req, res) => {
      const id = assertUuidParam(req.params.id, 'id');
      const body = assertPlainObject(req.body);
      assertAllowedKeys(body, new Set(['roleCode', 'membershipStatus']));
      const roleCode =
        typeof body.roleCode === 'string' && VALID_ROLE_CODES.has(body.roleCode)
          ? (body.roleCode as RoleCode)
          : null;
      if (!roleCode) {
        throw new AppError({
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'Papel organizacional inválido.',
        });
      }
      const membershipStatus =
        body.membershipStatus === 'active' ||
        body.membershipStatus === 'suspended' ||
        body.membershipStatus === 'inactive'
          ? body.membershipStatus
          : undefined;

      const updated = await authService.updateMembershipRole(req.authContext!, id, {
        roleCode,
        membershipStatus,
        correlationId: req.requestId,
      });
      sendOk(req, res, config.persistenceMode, updated);
    })
  );

  return router;
}
