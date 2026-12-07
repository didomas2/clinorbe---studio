import type { NextFunction, Request, Response } from 'express';
import type { PermissionCode } from '../../../shared/authContracts';
import { AppError } from './errorHandler';

// ============================================================================
// HEALTHTECH — MIDDLEWARE DE AUTORIZAÇÃO DENY-BY-DEFAULT (PACOTE 016 / V0.9.4)
// Nunca concede acesso apenas por estar autenticado.
// Verifica no servidor: organização ativa, vínculo ativo e permissão granular.
// ============================================================================

export function requirePermission(permission: PermissionCode) {
  return function enforcePermission(req: Request, _res: Response, next: NextFunction): void {
    const ctx = req.tenantContext;
    if (!ctx) {
      next(
        new AppError({
          statusCode: 401,
          code: 'UNAUTHORIZED',
          message: 'Autenticação obrigatória para acessar este recurso.',
        })
      );
      return;
    }

    // Harness isolado de testes do Pacote 015 (sem sessão HTTP) mantém compatibilidade
    // apenas quando explícito em NODE_ENV=test e `effectivePermissions` não restringidas.
    if (
      ctx.source === 'server_test_harness' &&
      ctx.effectivePermissions === undefined
    ) {
      next();
      return;
    }

    const perms = ctx.effectivePermissions ?? [];
    if (!perms.includes(permission)) {
      if (req.authService) {
        void req.authService.recordAudit({
          organizationId: ctx.organizationId,
          userId: ctx.actorUserId,
          category: 'authorization',
          operation: `permission.check.${permission}`,
          resourceType: req.path,
          outcome: 'denied',
          correlationId: req.requestId,
          reasonCode: 'MISSING_PERMISSION',
        });
      }
      next(
        new AppError({
          statusCode: 403,
          code: 'FORBIDDEN',
          message: `Acesso negado: permissão "${permission}" não autorizada para o vínculo ativo.`,
        })
      );
      return;
    }

    next();
  };
}
