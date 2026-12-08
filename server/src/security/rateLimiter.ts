// ============================================================================
// CLINORBE — LIMITADOR DE TENTATIVAS EM MEMÓRIA E RESOLUÇÃO DE IP CONFIÁVEL
// Pacote 016 (V0.9.2) + Hardening HT-DEV-SEG-001 (V0.13.0)
//
// Protege login e recuperação de senha (solicitação e confirmação) contra
// força bruta e abuso ANTES de acionar verificações externas (Turnstile).
//
// LIMITAÇÃO DOCUMENTADA (instância única):
// - O estado de rate limiting em memória atende uma única instância Node.js.
// - Para implantação horizontal (múltiplas réplicas), substituir por backend
//   compartilhado/atômico (ex.: Redis com janela deslizante Lua/MULTI ou
//   controles equivalentes no gateway/proxy confiável).
// - O cabeçalho `X-Forwarded-For` é IGNORADO por padrão para evitar spoofing
//   e só é aceito quando `TRUST_PROXY_HOPS` / `TRUSTED_PROXY_IPS` forem
//   explicitamente configurados para um proxy reverso confiável.
// ============================================================================

export interface RateLimitConfig {
  maxAttempts: number;
  windowMs: number;
  blockDurationMs: number;
  maxBuckets?: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  remainingAttempts: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
  blockedUntilMs: number;
  lastSeenMs: number;
}

const DEFAULT_MAX_BUCKETS = 10_000;

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly config: RateLimitConfig;
  private readonly maxBuckets: number;

  constructor(config: RateLimitConfig) {
    this.config = config;
    this.maxBuckets = Math.max(100, config.maxBuckets ?? DEFAULT_MAX_BUCKETS);
  }

  private pruneIfNeeded(nowMs: number): void {
    if (this.buckets.size < this.maxBuckets) return;
    const cutoff = nowMs - this.config.windowMs;
    for (const [key, entry] of this.buckets.entries()) {
      if (entry.blockedUntilMs <= nowMs && entry.lastSeenMs <= cutoff) {
        this.buckets.delete(key);
      }
    }
    if (this.buckets.size >= this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }
  }

  check(key: string, nowMs = Date.now()): RateLimitDecision {
    const entry = this.buckets.get(key);
    if (!entry) {
      return {
        allowed: true,
        remainingAttempts: this.config.maxAttempts,
        retryAfterSeconds: 0,
      };
    }

    if (entry.blockedUntilMs > nowMs) {
      return {
        allowed: false,
        remainingAttempts: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.blockedUntilMs - nowMs) / 1000)),
      };
    }

    const cutoff = nowMs - this.config.windowMs;
    entry.timestamps = entry.timestamps.filter((t) => t > cutoff);
    if (entry.timestamps.length >= this.config.maxAttempts) {
      entry.blockedUntilMs = nowMs + this.config.blockDurationMs;
      return {
        allowed: false,
        remainingAttempts: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(this.config.blockDurationMs / 1000)),
      };
    }

    if (entry.timestamps.length === 0 && entry.blockedUntilMs <= nowMs) {
      this.buckets.delete(key);
    }

    return {
      allowed: true,
      remainingAttempts: Math.max(0, this.config.maxAttempts - entry.timestamps.length),
      retryAfterSeconds: 0,
    };
  }

  /**
   * Verifica e consome uma unidade da janela de forma síncrona (antes de qualquer `await`),
   * impedindo que rajadas concorrentes ultrapassem o limite antes de chamadas remotas.
   */
  consume(key: string, nowMs = Date.now()): RateLimitDecision {
    const current = this.check(key, nowMs);
    if (!current.allowed) {
      return current;
    }

    this.pruneIfNeeded(nowMs);
    const entry = this.buckets.get(key) ?? {
      timestamps: [],
      blockedUntilMs: 0,
      lastSeenMs: nowMs,
    };
    const cutoff = nowMs - this.config.windowMs;
    entry.timestamps = entry.timestamps.filter((t) => t > cutoff);
    entry.timestamps.push(nowMs);
    entry.lastSeenMs = nowMs;

    if (entry.timestamps.length >= this.config.maxAttempts) {
      entry.blockedUntilMs = nowMs + this.config.blockDurationMs;
    }

    this.buckets.set(key, entry);
    return {
      allowed: true,
      remainingAttempts: Math.max(0, this.config.maxAttempts - entry.timestamps.length),
      retryAfterSeconds: 0,
    };
  }

  recordFailure(key: string, nowMs = Date.now()): RateLimitDecision {
    this.pruneIfNeeded(nowMs);
    const entry = this.buckets.get(key) ?? {
      timestamps: [],
      blockedUntilMs: 0,
      lastSeenMs: nowMs,
    };
    const cutoff = nowMs - this.config.windowMs;
    entry.timestamps = entry.timestamps.filter((t) => t > cutoff);
    entry.timestamps.push(nowMs);
    entry.lastSeenMs = nowMs;

    if (entry.timestamps.length >= this.config.maxAttempts) {
      entry.blockedUntilMs = nowMs + this.config.blockDurationMs;
      this.buckets.set(key, entry);
      return {
        allowed: false,
        remainingAttempts: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(this.config.blockDurationMs / 1000)),
      };
    }

    this.buckets.set(key, entry);
    return {
      allowed: true,
      remainingAttempts: Math.max(0, this.config.maxAttempts - entry.timestamps.length),
      retryAfterSeconds: 0,
    };
  }

  recordSuccess(key: string): void {
    this.buckets.delete(key);
  }

  resetAll(): void {
    this.buckets.clear();
  }
}

export interface TrustedProxyPolicy {
  trustProxyHops: number;
  trustedProxyIps: string[];
}

function normalizeIpAddress(raw: string | undefined): string {
  if (!raw) return 'unknown';
  const trimmed = raw.trim();
  if (!trimmed) return 'unknown';
  return trimmed.replace(/^::ffff:/i, '').slice(0, 64);
}

/**
 * Extrai o IP real do cliente com proteção contra spoofing de `X-Forwarded-For`.
 * - Por padrão (`trustProxyHops === 0` e `trustedProxyIps` vazio), ignora
 *   completamente `X-Forwarded-For` e retorna `remoteAddress` do socket TCP.
 * - Quando `trustedProxyIps` é fornecido, somente aceita `X-Forwarded-For` se o
 *   peer direto (`remoteAddress`) constar na lista explícita de proxies confiáveis.
 * - Quando aceito, utiliza o salto mais à direita confiável (`chain.length - hops`),
 *   jamais confiando cegamente no primeiro item forjado pelo cliente.
 */
export function extractTrustedClientIp(
  input: {
    remoteAddress?: string;
    forwardedForHeader?: string | string[];
  },
  policy: TrustedProxyPolicy
): string {
  const peerIp = normalizeIpAddress(input.remoteAddress);
  const hops = Math.max(0, Math.floor(policy.trustProxyHops));
  const hasTrustedList = policy.trustedProxyIps.length > 0;

  if (hops === 0 && !hasTrustedList) {
    return peerIp;
  }

  if (hasTrustedList && !policy.trustedProxyIps.includes(peerIp)) {
    return peerIp;
  }

  const rawHeader = Array.isArray(input.forwardedForHeader)
    ? input.forwardedForHeader.join(',')
    : input.forwardedForHeader;

  if (!rawHeader || !rawHeader.trim()) {
    return peerIp;
  }

  const chain = rawHeader
    .split(',')
    .map((item) => normalizeIpAddress(item))
    .filter((item) => item !== 'unknown');

  if (chain.length === 0) {
    return peerIp;
  }

  const effectiveHops = Math.max(1, hops);
  const index = Math.max(0, chain.length - effectiveHops);
  return chain[index] || peerIp;
}
