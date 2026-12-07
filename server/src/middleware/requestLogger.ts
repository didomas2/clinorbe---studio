import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { StructuredLogger } from '../config/logger';

import type { PermissionCode, RoleCode } from '../../../shared/authContracts';
import type { AuthService, ResolvedAuthenticatedContext } from '../services/authService';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
      authService?: AuthService;
      authContext?: ResolvedAuthenticatedContext;
      tenantContext?: {
        organizationId: string;
        clinicId?: string;
        actorUserId?: string;
        membershipId?: string;
        roleCode?: RoleCode;
        effectivePermissions?: PermissionCode[];
        source: 'authenticated_session' | 'server_dev_env' | 'server_test_harness';
      };
    }
  }
}

export function createRequestLoggerMiddleware(logger: StructuredLogger) {
  return function requestLogger(req: Request, res: Response, next: NextFunction): void {
    const start = Date.now();
    req.requestId = crypto.randomUUID();
    res.setHeader('X-Request-Id', req.requestId);

    res.on('finish', () => {
      logger.info('http.request.completed', {
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: Date.now() - start,
      });
    });

    next();
  };
}
