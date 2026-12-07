import type { NextFunction, Request, Response } from 'express';
import type { ApiErrorCode, ApiErrorResponse, PersistenceMode } from '../../../shared/apiContracts';
import type { StructuredLogger } from '../config/logger';

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  readonly fieldErrors?: Record<string, string>;
  readonly retryable?: boolean;

  constructor(params: {
    statusCode: number;
    code: ApiErrorCode;
    message: string;
    fieldErrors?: Record<string, string>;
    retryable?: boolean;
  }) {
    super(params.message);
    this.name = 'AppError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.fieldErrors = params.fieldErrors;
    this.retryable = params.retryable;
  }
}

export function mapPgErrorToAppError(err: unknown): AppError | null {
  if (!err || typeof err !== 'object') return null;
  const pgCode = (err as { code?: string }).code;
  if (!pgCode) return null;

  switch (pgCode) {
    case '23505': // unique_violation
      return new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Registro ou operação duplicada rejeitada por restrição de unicidade.',
      });
    case '23503': // foreign_key_violation
      return new AppError({
        statusCode: 422,
        code: 'INTEGRITY_ERROR',
        message: 'Referência inválida ou pertencente a outra organização.',
      });
    case '23514': // check_violation
    case '22P02': // invalid_text_representation
      return new AppError({
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: 'Os dados informados violam restrições de integridade do esquema.',
      });
    case '40001': // serialization_failure
    case '40P01': // deadlock_detected
      return new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Conflito temporário de concorrência. Tente novamente.',
        retryable: true,
      });
    case '42501': // insufficient_privilege / RLS violation
      return new AppError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'Operação não autorizada para o contexto da organização.',
      });
    default:
      return null;
  }
}

export function createErrorHandlerMiddleware(
  logger: StructuredLogger,
  persistenceMode: PersistenceMode
) {
  return function errorHandler(
    err: unknown,
    req: Request,
    res: Response,
    _next: NextFunction
  ): void {
    const requestId = req.requestId || 'unknown';

    let appErr: AppError;
    if (err instanceof AppError) {
      appErr = err;
    } else if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      appErr = new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Corpo JSON malformado.',
      });
    } else {
      const mappedPg = mapPgErrorToAppError(err);
      if (mappedPg) {
        appErr = mappedPg;
      } else {
        appErr = new AppError({
          statusCode: 500,
          code: 'INTERNAL_ERROR',
          message: 'Erro interno ao processar a solicitação.',
        });
      }
    }

    if (appErr.statusCode >= 500) {
      logger.error('http.unhandled_error', {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: appErr.statusCode,
        code: appErr.code,
        pgCode:
          err && typeof err === 'object' && 'code' in err
            ? (err as { code?: string }).code
            : undefined,
      });
    } else {
      logger.warn('http.client_error', {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: appErr.statusCode,
        code: appErr.code,
      });
    }

    const body: ApiErrorResponse = {
      ok: false,
      error: {
        code: appErr.code,
        message: appErr.message,
        ...(appErr.fieldErrors ? { fieldErrors: appErr.fieldErrors } : {}),
        ...(appErr.retryable !== undefined ? { retryable: appErr.retryable } : {}),
      },
      meta: {
        requestId,
        timestamp: new Date().toISOString(),
        apiVersion: 'v1',
        persistenceMode,
      },
    };

    res.status(appErr.statusCode).json(body);
  };
}
