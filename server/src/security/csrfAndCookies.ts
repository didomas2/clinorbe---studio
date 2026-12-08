import type { NextFunction, Request, Response } from 'express';
import type { ServerConfig } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import { sha256Hex, timingSafeEqualHex } from './passwordHash';

// ============================================================================
// HEALTHTECH — COOKIES DE SESSÃO, PROTEÇÃO CSRF E CABEÇALHOS HTTP (V0.9.3/0.9.6)
// - Cookie `ht_session`: HttpOnly, Path=/, SameSite apropriado, Secure em HTTPS.
// - Nunca armazena tokens em URLs nem exige LocalStorage para sessão real.
// - Proteção CSRF em rotas mutáveis autenticadas por cookie: verifica `Origin`
//   (quando presente) + cabeçalho `X-CSRF-Token` contra o hash associado à sessão.
// ============================================================================

export const SESSION_COOKIE_NAME = 'ht_session';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function extractSessionTokenFromRequest(req: Request): string | null {
  const cookies = parseCookieHeader(req.headers.cookie);
  const raw = cookies[SESSION_COOKIE_NAME];
  return raw && raw.length >= 16 ? raw : null;
}

export function buildSessionCookieHeader(
  token: string,
  options: { maxAgeSeconds: number; secure: boolean; crossSiteIframe?: boolean }
): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`,
  ];
  if (options.crossSiteIframe && options.secure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
    if (options.secure) {
      parts.push('Secure');
    }
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(options: {
  secure: boolean;
  crossSiteIframe?: boolean;
}): string {
  return buildSessionCookieHeader('', {
    maxAgeSeconds: 0,
    secure: options.secure,
    crossSiteIframe: options.crossSiteIframe,
  });
}

export function isRequestHttps(req: Request, config: ServerConfig): boolean {
  if (config.nodeEnv === 'production') return true;
  if (req.secure) return true;
  const proxyTrusted = config.trustProxyHops > 0 || config.trustedProxyIps.length > 0;
  if (!proxyTrusted) return false;
  const proto = req.headers['x-forwarded-proto'];
  return typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https';
}

export function createSecurityHeadersMiddleware(config: ServerConfig) {
  return function applySecurityHeaders(req: Request, res: Response, next: NextFunction): void {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");

    if (req.path.startsWith('/api/v1/auth') || req.path.startsWith('/api/v1/security')) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
    }

    if (config.nodeEnv === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    next();
  };
}

/**
 * Valida proteção contra CSRF em operações mutáveis autenticadas por cookie de sessão.
 */
export function verifyCsrfForAuthenticatedSession(
  req: Request,
  config: ServerConfig,
  expectedCsrfTokenHash: string
): void {
  if (SAFE_HTTP_METHODS.has(req.method.toUpperCase())) return;

  // 1. Verifica Origin quando presente contra lista explícita de origens autorizadas ou Host atual
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.trim().length > 0) {
    const cleanOrigin = origin.trim();
    const proxyTrusted = config.trustProxyHops > 0 || config.trustedProxyIps.length > 0;
    const host =
      (proxyTrusted ? (req.headers['x-forwarded-host'] as string | undefined) : undefined) ||
      req.headers.host ||
      '';
    const sameHostHttp = host ? `http://${host}` : '';
    const sameHostHttps = host ? `https://${host}` : '';
    const originAllowed =
      config.corsAllowedOrigins.includes(cleanOrigin) ||
      (sameHostHttp && cleanOrigin === sameHostHttp) ||
      (sameHostHttps && cleanOrigin === sameHostHttps);

    if (!originAllowed) {
      throw new AppError({
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'Requisição bloqueada pela proteção CSRF (origem não autorizada).',
      });
    }
  }

  // 2. Verifica cabeçalho X-CSRF-Token sincronizado com o hash da sessão autenticada
  const rawHeader = req.headers[CSRF_HEADER_NAME];
  const providedToken = typeof rawHeader === 'string' ? rawHeader.trim() : '';
  if (!providedToken) {
    throw new AppError({
      statusCode: 403,
      code: 'FORBIDDEN',
      message: 'Token CSRF ausente para operação mutável autenticada.',
    });
  }

  const providedHash = sha256Hex(providedToken);
  if (!timingSafeEqualHex(providedHash, expectedCsrfTokenHash)) {
    throw new AppError({
      statusCode: 403,
      code: 'FORBIDDEN',
      message: 'Token CSRF inválido ou expirado.',
    });
  }
}
