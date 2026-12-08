import type { BotProtectionPublicConfig, TurnstileAction } from '../../../shared/authContracts';
import type { NodeEnv } from '../config/env';
import type { StructuredLogger } from '../config/logger';
import { sha256Hex } from './passwordHash';

// ============================================================================
// CLINORBE — VERIFICAÇÃO SERVER-SIDE CLOUDFLARE TURNSTILE (HT-DEV-SEG-001)
// Requisito: HT-REQ-SEG-001 (v0.13.0)
//
// Garantias de segurança e privacidade:
// - Endpoint oficial: https://challenges.cloudflare.com/turnstile/v0/siteverify
// - Valida tokens ANTES de consultar credenciais ou emitir sessão.
// - Rejeita tokens ausentes, acima de 2048 bytes, malformados, inválidos,
//   expirados, com hostname/action divergentes ou já consumidos.
// - Proteção atômica contra replay via digest SHA-256 reservado ANTES da
//   chamada remota (impede corrida concorrente com o mesmo token).
// - Falha fechada (fail closed) em produção, timeout delimitado (AbortController)
//   e rejeição de chaves de teste oficiais da Cloudflare em produção.
// - Privacidade mínima: envia apenas `secret` e `response` (omite `remoteip`,
//   e-mail, senha, dados clínicos e identificadores desnecessários).
// - Nunca registra token bruto, segredo ou credenciais em logs/auditoria.
// ============================================================================

export const CLOUDFLARE_TURNSTILE_SITEVERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export const CLOUDFLARE_TURNSTILE_PRIVACY_URL =
  'https://www.cloudflare.com/pt-br/turnstile-privacy-policy/';

export const TURNSTILE_MAX_TOKEN_LENGTH = 2048;
export const TURNSTILE_MAX_CHALLENGE_AGE_SECONDS = 300;
export const TURNSTILE_CLOCK_SKEW_TOLERANCE_SECONDS = 60;
export const TURNSTILE_DEFAULT_TIMEOUT_MS = 5000;
export const TURNSTILE_DEFAULT_REPLAY_TTL_SECONDS = 600;

/**
 * Chaves de teste oficiais documentadas pela Cloudflare Turnstile.
 * Permitidas EXCLUSIVAMENTE em ambientes não produtivos explicitamente autorizados.
 */
export const OFFICIAL_CLOUDFLARE_TEST_SITE_KEYS = new Set<string>([
  '1x00000000000000000000AA', // Always passes (visible)
  '2x00000000000000000000AB', // Always blocks (visible)
  '1x00000000000000000000BB', // Always passes (invisible)
  '2x00000000000000000000BB', // Always blocks (invisible)
  '3x00000000000000000000FF', // Forces interactive challenge
]);

export const OFFICIAL_CLOUDFLARE_TEST_SECRET_KEYS = new Set<string>([
  '1x0000000000000000000000000000000AA', // Always passes
  '2x0000000000000000000000000000000AA', // Always fails
  '3x0000000000000000000000000000000AA', // Yields token-already-spent error
]);

const TURNSTILE_TEST_DUMMY_HOSTNAME = 'example.com';
const VALID_TOKEN_CHARSET = /^[\x21-\x7E]+$/;

export function isOfficialTurnstileTestSiteKey(siteKey: string | undefined): boolean {
  return Boolean(siteKey && OFFICIAL_CLOUDFLARE_TEST_SITE_KEYS.has(siteKey.trim()));
}

export function isOfficialTurnstileTestSecretKey(secretKey: string | undefined): boolean {
  return Boolean(secretKey && OFFICIAL_CLOUDFLARE_TEST_SECRET_KEYS.has(secretKey.trim()));
}

export interface TurnstileConfig {
  enabled: boolean;
  siteKey?: string;
  secretKey?: string;
  expectedHostnames: string[];
  allowOfficialTestKeys: boolean;
  verifyTimeoutMs: number;
  replayRetentionSeconds: number;
}

export interface TurnstileReplayStore {
  reserveTurnstileTokenDigest(input: {
    tokenDigest: string;
    action: TurnstileAction;
    reservedAt: string;
    expiresAt: string;
  }): Promise<boolean>;
  pruneExpiredTurnstileTokens(nowIso: string): Promise<number>;
}

export type TurnstileFetchFn = (
  input: string,
  init?: RequestInit
) => Promise<Response>;

export type TurnstileFailureReason =
  | 'TURNSTILE_MISCONFIGURED'
  | 'TOKEN_MISSING'
  | 'TOKEN_OVERSIZED'
  | 'TOKEN_MALFORMED'
  | 'TOKEN_REPLAYED'
  | 'TOKEN_EXPIRED'
  | 'HOSTNAME_MISMATCH'
  | 'ACTION_MISMATCH'
  | 'PROVIDER_REJECTED'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_ERROR'
  | 'REPLAY_STORE_UNAVAILABLE';

export interface TurnstileVerificationResult {
  ok: boolean;
  reasonCode?: TurnstileFailureReason;
  userMessage?: string;
  httpStatus?: number;
  providerErrorCodes?: string[];
  /** Indica quando a verificação não estava habilitada (apenas em ambientes não produtivos). */
  bypassedInNonProd?: boolean;
}

export interface TurnstileVerifier {
  readonly enabled: boolean;
  getPublicConfig(): BotProtectionPublicConfig;
  verifyToken(input: {
    token: unknown;
    expectedAction: TurnstileAction;
    correlationId: string;
  }): Promise<TurnstileVerificationResult>;
}

interface CloudflareSiteVerifyResponse {
  success?: unknown;
  challenge_ts?: unknown;
  hostname?: unknown;
  action?: unknown;
  cdata?: unknown;
  'error-codes'?: unknown;
}

export interface TurnstileServiceOptions {
  nodeEnv: NodeEnv;
  config: TurnstileConfig;
  replayStore: TurnstileReplayStore;
  logger: StructuredLogger;
  fetchImpl?: TurnstileFetchFn;
  nowProvider?: () => Date;
}

function normalizeHostname(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.$/, '');
}

export class CloudflareTurnstileService implements TurnstileVerifier {
  private readonly nodeEnv: NodeEnv;
  private readonly config: TurnstileConfig;
  private readonly replayStore: TurnstileReplayStore;
  private readonly logger: StructuredLogger;
  private readonly fetchImpl: TurnstileFetchFn;
  private readonly nowProvider: () => Date;
  private readonly expectedHostnameSet: Set<string>;
  private lastPruneAtMs = 0;

  constructor(options: TurnstileServiceOptions) {
    this.nodeEnv = options.nodeEnv;
    this.config = options.config;
    this.replayStore = options.replayStore;
    this.logger = options.logger;
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.nowProvider = options.nowProvider ?? (() => new Date());
    this.expectedHostnameSet = new Set(
      options.config.expectedHostnames.map(normalizeHostname).filter(Boolean)
    );
  }

  get enabled(): boolean {
    if (this.nodeEnv === 'production') {
      return true;
    }
    return this.config.enabled;
  }

  private isAuthorizedOfficialTestMode(): boolean {
    if (this.nodeEnv === 'production') return false;
    if (!this.config.allowOfficialTestKeys) return false;
    return (
      isOfficialTurnstileTestSecretKey(this.config.secretKey) ||
      isOfficialTurnstileTestSiteKey(this.config.siteKey)
    );
  }

  getPublicConfig(): BotProtectionPublicConfig {
    const active = this.enabled;
    return {
      enabled: active,
      provider: 'cloudflare_turnstile',
      mode: 'managed',
      siteKey: active ? this.config.siteKey : undefined,
      actions: {
        login: 'login',
        passwordResetRequest: 'password_reset_request',
        passwordResetConfirm: 'password_reset_confirm',
      },
      privacyPolicyUrl: CLOUDFLARE_TURNSTILE_PRIVACY_URL,
      usingOfficialTestKeys:
        active && this.nodeEnv !== 'production' && isOfficialTurnstileTestSiteKey(this.config.siteKey),
    };
  }

  private fail(
    reasonCode: TurnstileFailureReason,
    userMessage: string,
    httpStatus = 403,
    providerErrorCodes?: string[]
  ): TurnstileVerificationResult {
    return {
      ok: false,
      reasonCode,
      userMessage,
      httpStatus,
      providerErrorCodes,
    };
  }

  async verifyToken(input: {
    token: unknown;
    expectedAction: TurnstileAction;
    correlationId: string;
  }): Promise<TurnstileVerificationResult> {
    // Em ambientes não produtivos com Turnstile explicitamente desabilitado
    if (!this.enabled) {
      return { ok: true, bypassedInNonProd: true };
    }

    // Fail-closed defensivo caso configuração obrigatória esteja ausente ou chaves de teste cheguem em produção
    const secretKey = this.config.secretKey?.trim();
    const siteKey = this.config.siteKey?.trim();
    if (!secretKey || !siteKey || this.expectedHostnameSet.size === 0) {
      this.logger.error('turnstile.misconfigured', {
        correlationId: input.correlationId,
        action: input.expectedAction,
        nodeEnv: this.nodeEnv,
      });
      return this.fail(
        'TURNSTILE_MISCONFIGURED',
        'A verificação de segurança anti-bot está indisponível no momento. Tente novamente mais tarde.',
        503
      );
    }

    if (
      this.nodeEnv === 'production' &&
      (isOfficialTurnstileTestSecretKey(secretKey) || isOfficialTurnstileTestSiteKey(siteKey))
    ) {
      this.logger.error('turnstile.test_keys_blocked_in_production', {
        correlationId: input.correlationId,
        action: input.expectedAction,
      });
      return this.fail(
        'TURNSTILE_MISCONFIGURED',
        'A verificação de segurança anti-bot está indisponível por configuração inválida.',
        503
      );
    }

    if (
      this.nodeEnv !== 'production' &&
      !this.config.allowOfficialTestKeys &&
      (isOfficialTurnstileTestSecretKey(secretKey) || isOfficialTurnstileTestSiteKey(siteKey))
    ) {
      return this.fail(
        'TURNSTILE_MISCONFIGURED',
        'Chaves de teste Turnstile exigem autorização explícita em ambiente não produtivo.',
        503
      );
    }

    // 1. Validação sintática estrita do token antes de qualquer I/O
    if (typeof input.token !== 'string' || input.token.trim().length === 0) {
      return this.fail(
        'TOKEN_MISSING',
        'Conclua a verificação de segurança antes de continuar.',
        400
      );
    }

    const token = input.token;
    if (token.length > TURNSTILE_MAX_TOKEN_LENGTH || Buffer.byteLength(token, 'utf8') > TURNSTILE_MAX_TOKEN_LENGTH) {
      return this.fail(
        'TOKEN_OVERSIZED',
        'Token de verificação inválido. Refaça a verificação de segurança e tente novamente.',
        400
      );
    }

    if (token !== token.trim() || !VALID_TOKEN_CHARSET.test(token)) {
      return this.fail(
        'TOKEN_MALFORMED',
        'Token de verificação malformado. Refaça a verificação de segurança e tente novamente.',
        400
      );
    }

    // 2. Proteção atômica contra replay (reserva digest SHA-256 ANTES de chamar siteverify)
    // Garante que duas requisições concorrentes com o mesmo token jamais prossigam juntas.
    const nowDate = this.nowProvider();
    const nowMs = nowDate.getTime();
    const nowIso = nowDate.toISOString();
    const expiresAtIso = new Date(
      nowMs + this.config.replayRetentionSeconds * 1000
    ).toISOString();
    const tokenDigest = sha256Hex(token);

    let reserved = false;
    try {
      reserved = await this.replayStore.reserveTurnstileTokenDigest({
        tokenDigest,
        action: input.expectedAction,
        reservedAt: nowIso,
        expiresAt: expiresAtIso,
      });
    } catch (err) {
      this.logger.error('turnstile.replay_store_error', {
        correlationId: input.correlationId,
        action: input.expectedAction,
        errorName: err instanceof Error ? err.name : 'UnknownError',
      });
      return this.fail(
        'REPLAY_STORE_UNAVAILABLE',
        'Não foi possível concluir a verificação de segurança no momento. Tente novamente em instantes.',
        503
      );
    }

    if (!reserved) {
      this.logger.warn('turnstile.token_replayed', {
        correlationId: input.correlationId,
        action: input.expectedAction,
      });
      return this.fail(
        'TOKEN_REPLAYED',
        'Esta verificação de segurança já foi utilizada. Gere uma nova verificação e tente novamente.',
        403
      );
    }

    // Limpeza periódica e delimitada de digests expirados (sem bloquear a resposta principal)
    if (nowMs - this.lastPruneAtMs >= 60_000) {
      this.lastPruneAtMs = nowMs;
      void this.replayStore.pruneExpiredTurnstileTokens(nowIso).catch(() => {
        // Falha de limpeza oportunista não compromete a validação atual
      });
    }

    // 3. Chamada remota delimitada ao endpoint oficial Cloudflare Turnstile siteverify
    // Privacidade: envia exclusivamente `secret` e `response` (sem `remoteip` nem PII).
    const body = new URLSearchParams();
    body.set('secret', secretKey);
    body.set('response', token);

    const controller = new AbortController();
    const timeoutMs = Math.max(500, Math.min(this.config.verifyTimeoutMs, 15000));
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(CLOUDFLARE_TURNSTILE_SITEVERIFY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const isAbort =
        err instanceof Error &&
        (err.name === 'AbortError' || err.message.toLowerCase().includes('abort'));
      this.logger.warn(isAbort ? 'turnstile.provider_timeout' : 'turnstile.provider_network_error', {
        correlationId: input.correlationId,
        action: input.expectedAction,
        timeoutMs,
        errorName: err instanceof Error ? err.name : 'UnknownError',
      });
      return this.fail(
        isAbort ? 'PROVIDER_TIMEOUT' : 'PROVIDER_ERROR',
        'A verificação de segurança excedeu o tempo limite ou falhou na comunicação. Refaça a verificação e tente novamente.',
        503
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      this.logger.warn('turnstile.provider_http_error', {
        correlationId: input.correlationId,
        action: input.expectedAction,
        httpStatus: response.status,
      });
      return this.fail(
        'PROVIDER_ERROR',
        'Não foi possível validar a verificação de segurança no momento. Refaça a verificação e tente novamente.',
        503
      );
    }

    let parsed: CloudflareSiteVerifyResponse;
    try {
      const rawJson: unknown = await response.json();
      if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
        throw new Error('Invalid JSON payload');
      }
      parsed = rawJson as CloudflareSiteVerifyResponse;
    } catch {
      this.logger.warn('turnstile.provider_malformed_json', {
        correlationId: input.correlationId,
        action: input.expectedAction,
      });
      return this.fail(
        'PROVIDER_ERROR',
        'Resposta inválida do serviço de verificação de segurança. Refaça a verificação e tente novamente.',
        503
      );
    }

    const providerErrorCodes = Array.isArray(parsed['error-codes'])
      ? parsed['error-codes'].filter((c): c is string => typeof c === 'string')
      : [];

    if (parsed.success !== true) {
      const isTimeoutOrDuplicate = providerErrorCodes.includes('timeout-or-duplicate');
      this.logger.warn('turnstile.provider_rejected', {
        correlationId: input.correlationId,
        action: input.expectedAction,
        providerErrorCodes,
      });
      return this.fail(
        isTimeoutOrDuplicate ? 'TOKEN_EXPIRED' : 'PROVIDER_REJECTED',
        isTimeoutOrDuplicate
          ? 'A verificação de segurança expirou ou já foi utilizada. Refaça a verificação e tente novamente.'
          : 'Não foi possível validar a verificação de segurança. Refaça a verificação e tente novamente.',
        403,
        providerErrorCodes
      );
    }

    // 4. Validação de frescor do timestamp (`challenge_ts`)
    if (typeof parsed.challenge_ts === 'string' && parsed.challenge_ts.trim().length > 0) {
      const challengeMs = Date.parse(parsed.challenge_ts);
      if (Number.isNaN(challengeMs)) {
        return this.fail(
          'TOKEN_EXPIRED',
          'A verificação de segurança retornou um carimbo de data inválido. Refaça a verificação e tente novamente.',
          403
        );
      }
      const ageSeconds = (nowMs - challengeMs) / 1000;
      if (
        ageSeconds > TURNSTILE_MAX_CHALLENGE_AGE_SECONDS ||
        ageSeconds < -TURNSTILE_CLOCK_SKEW_TOLERANCE_SECONDS
      ) {
        this.logger.warn('turnstile.challenge_ts_expired', {
          correlationId: input.correlationId,
          action: input.expectedAction,
        });
        return this.fail(
          'TOKEN_EXPIRED',
          'A verificação de segurança expirou. Refaça a verificação e tente novamente.',
          403
        );
      }
    }

    const officialTestMode = this.isAuthorizedOfficialTestMode();

    // 5. Validação de hostname esperado (controlado exclusivamente no servidor)
    const responseHostname =
      typeof parsed.hostname === 'string' ? normalizeHostname(parsed.hostname) : '';
    const hostnameAllowed =
      Boolean(responseHostname) &&
      (this.expectedHostnameSet.has(responseHostname) ||
        (officialTestMode && responseHostname === TURNSTILE_TEST_DUMMY_HOSTNAME));

    if (!hostnameAllowed) {
      this.logger.warn('turnstile.hostname_mismatch', {
        correlationId: input.correlationId,
        action: input.expectedAction,
        receivedHostname: responseHostname || 'missing',
      });
      return this.fail(
        'HOSTNAME_MISMATCH',
        'A verificação de segurança não corresponde a este domínio. Recarregue a página e tente novamente.',
        403
      );
    }

    // 6. Validação de action esperada (controlada exclusivamente no servidor)
    // Nota: em chaves de teste oficiais da Cloudflare em ambiente não produtivo,
    // o siteverify pode omitir `action`; se `action` vier preenchida, ainda deve coincidir.
    const responseAction = typeof parsed.action === 'string' ? parsed.action.trim() : '';
    const actionAllowed =
      responseAction === input.expectedAction ||
      (officialTestMode && responseAction === '');

    if (!actionAllowed) {
      this.logger.warn('turnstile.action_mismatch', {
        correlationId: input.correlationId,
        expectedAction: input.expectedAction,
        receivedAction: responseAction || 'missing',
      });
      return this.fail(
        'ACTION_MISMATCH',
        'A verificação de segurança não corresponde à ação solicitada. Refaça a verificação e tente novamente.',
        403
      );
    }

    return { ok: true };
  }
}
