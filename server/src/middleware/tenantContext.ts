import type { NextFunction, Request, Response } from 'express';
import type { PermissionCode, RoleCode } from '../../../shared/authContracts';
import { isValidUuid } from '../../../shared/deterministicUuid';
import type { ServerConfig } from '../config/env';
import {
  extractSessionTokenFromRequest,
  verifyCsrfForAuthenticatedSession,
} from '../security/csrfAndCookies';
import type { AuthService } from '../services/authService';
import { AppError } from './errorHandler';

// ============================================================================
// HEALTHTECH — CONTEXTO DE ORGANIZAÇÃO CONTROLADO PELO SERVIDOR (V0.9.5)
// Regras de segurança:
// 1. O servidor NUNCA aceita `organizationId` enviado pelo frontend no corpo,
//    query string ou header arbitrário como prova de autorização.
// 2. Quando há sessão autenticada (`ht_session` HttpOnly), o tenant é derivado
//    exclusivamente da sessão revogável e do vínculo ativo do usuário no banco,
//    com validação CSRF obrigatória em rotas mutáveis.
// 3. Em `production`, qualquer fallback de desenvolvimento ou harness de testes
//    é terminantemente bloqueado (exige sessão autenticada real).
// 4. Em `test` ou `backend_dev` local (127.0.0.1 com flag explícita), preserva
//    o harness controlado do servidor para regressão dos testes do Pacote 015.
// ============================================================================

export interface ServerTenantContext {
  organizationId: string;
  clinicId?: string;
  actorUserId?: string;
  membershipId?: string;
  roleCode?: RoleCode;
  effectivePermissions?: PermissionCode[];
  source: 'authenticated_session' | 'server_dev_env' | 'server_test_harness';
}

export type ServerTenantContextResolver = (req: Request) => ServerTenantContext | null;

export function createTenantContextMiddleware(
  config: ServerConfig,
  testContextResolver?: ServerTenantContextResolver,
  authService?: AuthService
) {
  return async function requireServerTenantContext(
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      let resolved: ServerTenantContext | null = null;
      const rawSessionToken = extractSessionTokenFromRequest(req);

      // 1. Caminho principal: sessão autenticada via cookie HttpOnly `ht_session`
      if (authService && rawSessionToken) {
        const authCtx = await authService.resolveSession(rawSessionToken);
        if (!authCtx) {
          next(
            new AppError({
              statusCode: 401,
              code: 'UNAUTHORIZED',
              message: 'Sessão inválida, expirada ou revogada.',
            })
          );
          return;
        }

        // Operações mutáveis autenticadas por cookie exigem proteção CSRF
        verifyCsrfForAuthenticatedSession(req, config, authCtx.session.csrfTokenHash);

        req.authContext = authCtx;
        resolved = {
          organizationId: authCtx.activeOrganizationId,
          clinicId: authCtx.activeMembership.clinicScopeIds[0],
          actorUserId: authCtx.user.id,
          membershipId: authCtx.activeMembership.id,
          roleCode: authCtx.activeMembership.roleCode,
          effectivePermissions: authCtx.effectivePermissions,
          source: 'authenticated_session',
        };
      }

      // 2. Em produção, NUNCA permite bypass de desenvolvimento ou harness de teste
      if (!resolved && config.nodeEnv === 'production') {
        next(
          new AppError({
            statusCode: 401,
            code: 'UNAUTHORIZED',
            message: 'Autenticação obrigatória para acessar este recurso.',
          })
        );
        return;
      }

      // 3. Sem sessão autenticada: se dataApiEnabled estiver desabilitado, retorna 503
      //    (preserva o comportamento seguro de bloqueio padrão fora de autenticação)
      if (!resolved && !config.dataApiEnabled) {
        next(
          new AppError({
            statusCode: 503,
            code: 'DATA_API_DISABLED_WITHOUT_AUTH',
            message:
              'Endpoints de dados exigem sessão autenticada ou habilitação local estrita (ENABLE_LOCAL_DEV_DATA_API=true em 127.0.0.1).',
          })
        );
        return;
      }

      // 4. Harness controlado de testes automatizados (exclusivamente NODE_ENV=test)
      if (!resolved && config.nodeEnv === 'test' && testContextResolver) {
        resolved = testContextResolver(req);
      }

      // 5. Desenvolvimento local explícito em 127.0.0.1 (nunca produção)
      if (
        !resolved &&
        config.nodeEnv === 'development' &&
        config.persistenceMode === 'backend_dev' &&
        config.serverDevTenantOrgId &&
        isValidUuid(config.serverDevTenantOrgId)
      ) {
        resolved = {
          organizationId: config.serverDevTenantOrgId,
          clinicId:
            config.serverDevTenantClinicId && isValidUuid(config.serverDevTenantClinicId)
              ? config.serverDevTenantClinicId
              : undefined,
          actorUserId:
            config.serverDevActorUserId && isValidUuid(config.serverDevActorUserId)
              ? config.serverDevActorUserId
              : undefined,
          source: 'server_dev_env',
        };
      }

      if (!resolved || !isValidUuid(resolved.organizationId)) {
        next(
          new AppError({
            statusCode: 401,
            code: 'UNAUTHORIZED',
            message: 'Sessão autenticada ou contexto de organização autorizado obrigatório.',
          })
        );
        return;
      }

      // 6. Bloqueia tentativa do cliente de forçar organizationId diferente do contexto autorizado
      if (
        req.body &&
        typeof req.body === 'object' &&
        'organizationId' in req.body &&
        req.body.organizationId !== undefined &&
        req.body.organizationId !== resolved.organizationId
      ) {
        if (authService) {
          void authService.recordAudit({
            organizationId: resolved.organizationId,
            userId: resolved.actorUserId,
            category: 'tenancy',
            operation: 'tenant.body_override_attempt',
            resourceType: req.path,
            outcome: 'denied',
            correlationId: req.requestId,
            reasonCode: 'TENANT_SPOOFING_BODY',
          });
        }
        next(
          new AppError({
            statusCode: 403,
            code: 'FORBIDDEN',
            message: 'Operação rejeitada: organização informada diverge do contexto autorizado.',
          })
        );
        return;
      }

      if (
        typeof req.query.organizationId === 'string' &&
        req.query.organizationId.trim().length > 0 &&
        req.query.organizationId.trim() !== resolved.organizationId
      ) {
        if (authService) {
          void authService.recordAudit({
            organizationId: resolved.organizationId,
            userId: resolved.actorUserId,
            category: 'tenancy',
            operation: 'tenant.query_override_attempt',
            resourceType: req.path,
            outcome: 'denied',
            correlationId: req.requestId,
            reasonCode: 'TENANT_SPOOFING_QUERY',
          });
        }
        next(
          new AppError({
            statusCode: 403,
            code: 'FORBIDDEN',
            message: 'Operação rejeitada: filtro de organização diverge do contexto autorizado.',
          })
        );
        return;
      }

      req.tenantContext = resolved;
      next();
    } catch (err) {
      next(err);
    }
  };
}
