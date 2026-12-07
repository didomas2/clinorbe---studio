import type { ApiErrorCode, ApiErrorResponse, ApiSuccessResponse } from '@/shared/apiContracts';
import { getApiBaseUrl, getApiTimeoutMs } from '@/src/lib/persistenceMode';

// ============================================================================
// HEALTHTECH — CLIENTE HTTP CENTRALIZADO DA API REST V1 (INCREMENTO 015-G)
// Centraliza endereço, serialização, timeout, cancelamento (AbortController)
// e tratamento padronizado de erros sem expor credenciais ou apresentar
// sucesso falso em falhas de conexão.
// ============================================================================

export type ApiClientErrorCode = ApiErrorCode | 'NETWORK_ERROR' | 'TIMEOUT' | 'ABORTED';

export interface ApiClientResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: {
    code: ApiClientErrorCode;
    message: string;
    fieldErrors?: Record<string, string>;
    retryable: boolean;
  };
  requestId?: string;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  idempotencyKey?: string;
  ifMatchVersion?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

function buildUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${cleanBase}${cleanPath}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

// Token CSRF mantido exclusivamente em memória JavaScript (NUNCA em LocalStorage ou sessionStorage)
let inMemoryCsrfToken: string | null = null;

export function setInMemoryCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token && token.trim().length > 0 ? token.trim() : null;
}

export function getInMemoryCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

export function clearInMemoryCsrfToken(): void {
  inMemoryCsrfToken = null;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<ApiClientResult<T>> {
  const baseUrl = options.baseUrl ?? getApiBaseUrl();
  const timeoutMs = options.timeoutMs ?? getApiTimeoutMs();
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      return {
        ok: false,
        status: 0,
        error: {
          code: 'ABORTED',
          message: 'Solicitação cancelada antes do envio.',
          retryable: true,
        },
      };
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const method = (options.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'HealthTechClient',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  if (options.ifMatchVersion !== undefined) {
    headers['If-Match'] = `W/"${options.ifMatchVersion}"`;
  }
  if (!SAFE_METHODS.has(method) && inMemoryCsrfToken) {
    headers['X-CSRF-Token'] = inMemoryCsrfToken;
  }

  try {
    const response = await fetchFn(buildUrl(baseUrl, path, options.query), {
      method,
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const parsed = isJson ? ((await response.json()) as ApiSuccessResponse<T> | ApiErrorResponse) : null;

    if (response.ok && parsed && parsed.ok === true) {
      return {
        ok: true,
        status: response.status,
        data: parsed.data,
        requestId: parsed.meta?.requestId,
      };
    }

    if (parsed && parsed.ok === false && parsed.error) {
      return {
        ok: false,
        status: response.status,
        error: {
          code: parsed.error.code,
          message: parsed.error.message,
          fieldErrors: parsed.error.fieldErrors,
          retryable: Boolean(parsed.error.retryable || response.status >= 500),
        },
        requestId: parsed.meta?.requestId,
      };
    }

    return {
      ok: false,
      status: response.status,
      error: {
        code: response.status === 503 ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_ERROR',
        message: `O servidor respondeu com erro HTTP ${response.status}.`,
        retryable: response.status >= 500,
      },
    };
  } catch (err) {
    if (timedOut) {
      return {
        ok: false,
        status: 0,
        error: {
          code: 'TIMEOUT',
          message: 'Tempo limite excedido ao comunicar com o servidor. Nenhum dado foi confirmado.',
          retryable: true,
        },
      };
    }
    if (options.signal?.aborted) {
      return {
        ok: false,
        status: 0,
        error: {
          code: 'ABORTED',
          message: 'Solicitação cancelada.',
          retryable: true,
        },
      };
    }
    const isAbortErr = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      error: {
        code: isAbortErr ? 'ABORTED' : 'NETWORK_ERROR',
        message:
          'Falha de conexão com o servidor backend. Verifique se a API local está ativa; nenhuma alteração foi salva.',
        retryable: true,
      },
    };
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
