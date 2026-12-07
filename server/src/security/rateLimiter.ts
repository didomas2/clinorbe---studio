// ============================================================================
// HEALTHTECH — LIMITADOR DE TENTATIVAS EM MEMÓRIA (PACOTE 016 / V0.9.2)
// Protege login e solicitação de recuperação de senha contra força bruta.
// LIMITAÇÃO DOCUMENTADA: estado em memória atende uma única instância Node.js;
// para implantação horizontal (múltiplas réplicas), substituir por backend
// distribuído (ex.: Redis com janela deslizante atômica).
// ============================================================================

export interface RateLimitConfig {
  maxAttempts: number;
  windowMs: number;
  blockDurationMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  remainingAttempts: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
  blockedUntilMs: number;
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly config: RateLimitConfig;

  constructor(config: RateLimitConfig) {
    this.config = config;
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

    return {
      allowed: true,
      remainingAttempts: Math.max(0, this.config.maxAttempts - entry.timestamps.length),
      retryAfterSeconds: 0,
    };
  }

  recordFailure(key: string, nowMs = Date.now()): RateLimitDecision {
    const entry = this.buckets.get(key) ?? { timestamps: [], blockedUntilMs: 0 };
    const cutoff = nowMs - this.config.windowMs;
    entry.timestamps = entry.timestamps.filter((t) => t > cutoff);
    entry.timestamps.push(nowMs);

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
