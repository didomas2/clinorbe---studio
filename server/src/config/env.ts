import type { PersistenceMode } from '../../../shared/apiContracts';
import { APP_VERSION } from '../../../shared/version';
import {
  isOfficialTurnstileTestSecretKey,
  isOfficialTurnstileTestSiteKey,
  TURNSTILE_DEFAULT_REPLAY_TTL_SECONDS,
  TURNSTILE_DEFAULT_TIMEOUT_MS,
  type TurnstileConfig,
} from '../security/turnstileService';

// ============================================================================
// HEALTHTECH — CARREGAMENTO E VALIDAÇÃO DE CONFIGURAÇÕES DO SERVIDOR
// Separação rigorosa (HT-DEV-PRM-015-AD02 + HT-DEV-SEG-001):
// 1. Configurações públicas (VITE_*) vivem exclusivamente em `src/lib/persistenceMode.ts`.
// 2. Configurações internas não sensíveis possuem valores padrão seguros aqui.
// 3. Configurações opcionais de desenvolvimento local permanecem inativas por padrão.
// 4. Credenciais secretas (`DATABASE_URL`, `TURNSTILE_SECRET_KEY`) permanecem
//    exclusivamente no servidor e NUNCA são expostas em endpoints públicos.
// 5. No modo padrão `demo_local` (apenas fora de produção), NENHUMA variável de
//    banco ou Turnstile é exigida e NENHUMA conexão externa é inicializada.
// 6. Em `production`, `demo_local`, Turnstile desabilitado, chaves ausentes e
//    chaves de teste oficiais da Cloudflare são explicitamente rejeitados.
// ============================================================================

export type NodeEnv = 'development' | 'test' | 'production';

export const DEFAULT_SERVER_CONFIG_VALUES = {
  appVersion: APP_VERSION,
  nodeEnv: 'development' as NodeEnv,
  persistenceMode: 'demo_local' as PersistenceMode,
  apiHost: '127.0.0.1',
  apiPort: 3001,
  corsAllowedOrigins: ['http://localhost:3000', 'http://127.0.0.1:3000'] as const,
  logLevel: 'info' as const,
  enableLocalDevDataApi: false,
  databasePoolMax: 10,
  databaseStatementTimeoutMs: 10000,
  databaseIdleTimeoutMs: 30000,
  trustProxyHops: 0,
  turnstileVerifyTimeoutMs: TURNSTILE_DEFAULT_TIMEOUT_MS,
  turnstileReplayTtlSeconds: TURNSTILE_DEFAULT_REPLAY_TTL_SECONDS,
};

export interface ServerConfig {
  appVersion: string;
  nodeEnv: NodeEnv;
  persistenceMode: PersistenceMode;
  apiHost: string;
  apiPort: number;
  corsAllowedOrigins: string[];
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  dataApiEnabled: boolean;
  databaseConnectionAllowed: boolean;
  databaseUrl?: string;
  databasePoolMax: number;
  databaseStatementTimeoutMs: number;
  databaseIdleTimeoutMs: number;
  serverDevTenantOrgId?: string;
  serverDevTenantClinicId?: string;
  serverDevActorUserId?: string;
  trustProxyHops: number;
  trustedProxyIps: string[];
  turnstile: TurnstileConfig;
}

export interface LoadServerConfigOptions {
  /**
   * Permite que a suíte de testes unitários/API em loopback (`NODE_ENV=test`)
   * injete o adaptador em memória sem exigir `DATABASE_URL` no modo `backend_dev`.
   * Em `production`, `DATABASE_URL` e Turnstile continuam sempre obrigatórios.
   */
  allowUnconfiguredDbInTest?: boolean;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const VALID_HOSTNAME_RE =
  /^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}|(?:\d{1,3}\.){3}\d{1,3})$/i;

function parsePositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

function parseNonNegativeInt(raw: string | undefined, fallback: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) return fallback;
  return Math.min(parsed, max);
}

function parseNodeEnv(raw: string | undefined): NodeEnv {
  if (raw === 'production' || raw === 'test' || raw === 'development') {
    return raw;
  }
  return DEFAULT_SERVER_CONFIG_VALUES.nodeEnv;
}

function parsePersistenceMode(raw: string | undefined, nodeEnv: NodeEnv): PersistenceMode {
  if (raw === 'production' || raw === 'backend_dev' || raw === 'demo_local') {
    return raw;
  }
  if (nodeEnv === 'production') {
    return 'production';
  }
  return DEFAULT_SERVER_CONFIG_VALUES.persistenceMode;
}

function isValidPostgresUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:') &&
      Boolean(parsed.hostname) &&
      parsed.pathname.length > 1
    );
  } catch {
    return false;
  }
}

function parseHostnameList(raw: string | undefined): string[] {
  if (!raw) return [];
  const unique = new Set<string>();
  for (const part of raw.split(',')) {
    const cleaned = part.trim().toLowerCase().replace(/\.$/, '');
    if (!cleaned) continue;
    if (cleaned === '*' || cleaned.includes('://') || cleaned.includes('/') || !VALID_HOSTNAME_RE.test(cleaned)) {
      throw new Error(
        `Inicialização interrompida: hostname inválido em TURNSTILE_EXPECTED_HOSTNAMES ("${part.trim()}"). Informe apenas nomes de host sem protocolo ou wildcard.`
      );
    }
    unique.add(cleaned);
  }
  return Array.from(unique);
}

function parseIpList(raw: string | undefined): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((ip) => ip.trim().replace(/^::ffff:/i, ''))
        .filter(Boolean)
    )
  );
}

function parseTurnstileConfig(
  env: NodeJS.ProcessEnv,
  nodeEnv: NodeEnv,
  persistenceMode: PersistenceMode
): TurnstileConfig {
  const isProd = nodeEnv === 'production' || persistenceMode === 'production';
  const rawEnabled = env.TURNSTILE_ENABLED?.trim().toLowerCase();
  const siteKey = env.TURNSTILE_SITE_KEY?.trim() || undefined;
  const secretKey = env.TURNSTILE_SECRET_KEY?.trim() || undefined;
  const expectedHostnames = parseHostnameList(env.TURNSTILE_EXPECTED_HOSTNAMES);
  const allowOfficialTestKeys = env.TURNSTILE_ALLOW_TEST_KEYS?.trim().toLowerCase() === 'true';
  const verifyTimeoutMs = parsePositiveInt(
    env.TURNSTILE_VERIFY_TIMEOUT_MS,
    DEFAULT_SERVER_CONFIG_VALUES.turnstileVerifyTimeoutMs,
    15000
  );
  const replayRetentionSeconds = parsePositiveInt(
    env.TURNSTILE_REPLAY_TTL_SECONDS,
    DEFAULT_SERVER_CONFIG_VALUES.turnstileReplayTtlSeconds,
    3600
  );

  const hasOfficialTestKey =
    isOfficialTurnstileTestSiteKey(siteKey) || isOfficialTurnstileTestSecretKey(secretKey);

  if (isProd) {
    if (rawEnabled === 'false' || rawEnabled === '0' || rawEnabled === 'no') {
      throw new Error(
        'Inicialização interrompida: TURNSTILE_ENABLED=false não é permitido em produção. A proteção anti-bot Turnstile é obrigatória em produção.'
      );
    }
    if (rawEnabled !== 'true') {
      throw new Error(
        'Inicialização interrompida: o modo produção exige TURNSTILE_ENABLED=true explicitamente configurado.'
      );
    }
    if (!siteKey || !secretKey) {
      throw new Error(
        'Inicialização interrompida: o modo produção exige TURNSTILE_SITE_KEY e TURNSTILE_SECRET_KEY configurados.'
      );
    }
    if (expectedHostnames.length === 0) {
      throw new Error(
        'Inicialização interrompida: o modo produção exige TURNSTILE_EXPECTED_HOSTNAMES com ao menos um domínio autorizado.'
      );
    }
    if (allowOfficialTestKeys || hasOfficialTestKey) {
      throw new Error(
        'Inicialização interrompida: chaves de teste oficiais da Cloudflare Turnstile são proibidas em produção.'
      );
    }
    return {
      enabled: true,
      siteKey,
      secretKey,
      expectedHostnames,
      allowOfficialTestKeys: false,
      verifyTimeoutMs,
      replayRetentionSeconds,
    };
  }

  // Ambientes não produtivos (`development` / `test`):
  // Turnstile só ativa quando `TURNSTILE_ENABLED=true`.
  const enabled = rawEnabled === 'true';
  if (!enabled) {
    return {
      enabled: false,
      siteKey: undefined,
      secretKey: undefined,
      expectedHostnames,
      allowOfficialTestKeys: false,
      verifyTimeoutMs,
      replayRetentionSeconds,
    };
  }

  if (!siteKey || !secretKey) {
    throw new Error(
      'Inicialização interrompida: TURNSTILE_ENABLED=true exige TURNSTILE_SITE_KEY e TURNSTILE_SECRET_KEY configurados.'
    );
  }
  if (expectedHostnames.length === 0) {
    throw new Error(
      'Inicialização interrompida: TURNSTILE_ENABLED=true exige TURNSTILE_EXPECTED_HOSTNAMES configurado.'
    );
  }
  if (hasOfficialTestKey && !allowOfficialTestKeys) {
    throw new Error(
      'Inicialização interrompida: chaves de teste oficiais da Cloudflare Turnstile exigem TURNSTILE_ALLOW_TEST_KEYS=true em ambiente não produtivo.'
    );
  }

  return {
    enabled: true,
    siteKey,
    secretKey,
    expectedHostnames,
    allowOfficialTestKeys,
    verifyTimeoutMs,
    replayRetentionSeconds,
  };
}

export function loadServerConfig(
  env: NodeJS.ProcessEnv = process.env,
  options: LoadServerConfigOptions = {}
): ServerConfig {
  const nodeEnv = parseNodeEnv(env.NODE_ENV);
  const persistenceMode = parsePersistenceMode(env.APP_PERSISTENCE_MODE, nodeEnv);

  // Regra crítica HT-DEV-SEG-001: produção JAMAIS pode usar demo_local ou autenticação demonstrativa
  if (nodeEnv === 'production' && persistenceMode === 'demo_local') {
    throw new Error(
      'Inicialização interrompida: APP_PERSISTENCE_MODE=demo_local e autenticação demonstrativa são proibidos quando NODE_ENV=production.'
    );
  }

  const apiHost = (env.API_HOST || DEFAULT_SERVER_CONFIG_VALUES.apiHost).trim();
  const apiPort = parsePositiveInt(env.API_PORT, DEFAULT_SERVER_CONFIG_VALUES.apiPort, 65535);
  const trustProxyHops = parseNonNegativeInt(
    env.TRUST_PROXY_HOPS,
    DEFAULT_SERVER_CONFIG_VALUES.trustProxyHops,
    10
  );
  const trustedProxyIps = parseIpList(env.TRUSTED_PROXY_IPS);

  const corsRaw =
    env.CORS_ALLOWED_ORIGINS || DEFAULT_SERVER_CONFIG_VALUES.corsAllowedOrigins.join(',');
  const corsAllowedOrigins = corsRaw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0 && origin !== '*');

  const rawLogLevel = (
    env.LOG_LEVEL || (nodeEnv === 'test' ? 'error' : DEFAULT_SERVER_CONFIG_VALUES.logLevel)
  ).toLowerCase();
  const logLevel: ServerConfig['logLevel'] =
    rawLogLevel === 'debug' || rawLogLevel === 'warn' || rawLogLevel === 'error'
      ? rawLogLevel
      : 'info';

  // Guarda de segurança (HT-DEV-PRM-015-AD01 Seção 6 e AD02 Seções 3–4):
  // Endpoints de dados permanecem DESABILITADOS por padrão sem autenticação real (Pacote 016).
  // No modo `demo_local`, nunca habilita endpoints clínicos/dados do servidor.
  // Em `backend_dev`, exige ativação explícita + host loopback.
  const explicitDevFlag = env.ENABLE_LOCAL_DEV_DATA_API === 'true';
  const isLoopbackHost = LOOPBACK_HOSTS.has(apiHost);
  const dataApiEnabled =
    (nodeEnv === 'test' && persistenceMode !== 'demo_local' && persistenceMode !== 'production') ||
    (nodeEnv === 'development' &&
      persistenceMode === 'backend_dev' &&
      explicitDevFlag &&
      isLoopbackHost);

  const rawDatabaseUrl = env.DATABASE_URL?.trim() || undefined;

  // Modo demonstrativo (`demo_local`, apenas fora de produção):
  // - Não exige DATABASE_URL, DATABASE_ADMIN_URL, TEST_DATABASE_URL nem Turnstile.
  // - Não inicializa conexões com PostgreSQL mesmo se houver variável residual no ambiente.
  if (persistenceMode === 'demo_local') {
    return {
      appVersion: DEFAULT_SERVER_CONFIG_VALUES.appVersion,
      nodeEnv,
      persistenceMode,
      apiHost,
      apiPort,
      corsAllowedOrigins,
      logLevel,
      dataApiEnabled: false,
      databaseConnectionAllowed: false,
      databaseUrl: undefined,
      databasePoolMax: parsePositiveInt(
        env.DB_POOL_MAX,
        DEFAULT_SERVER_CONFIG_VALUES.databasePoolMax,
        50
      ),
      databaseStatementTimeoutMs: parsePositiveInt(
        env.DB_STATEMENT_TIMEOUT_MS,
        DEFAULT_SERVER_CONFIG_VALUES.databaseStatementTimeoutMs,
        60000
      ),
      databaseIdleTimeoutMs: parsePositiveInt(
        env.DB_IDLE_TIMEOUT_MS,
        DEFAULT_SERVER_CONFIG_VALUES.databaseIdleTimeoutMs,
        120000
      ),
      serverDevTenantOrgId: undefined,
      serverDevTenantClinicId: undefined,
      serverDevActorUserId: undefined,
      trustProxyHops,
      trustedProxyIps,
      turnstile: {
        enabled: false,
        siteKey: undefined,
        secretKey: undefined,
        expectedHostnames: [],
        allowOfficialTestKeys: false,
        verifyTimeoutMs: DEFAULT_SERVER_CONFIG_VALUES.turnstileVerifyTimeoutMs,
        replayRetentionSeconds: DEFAULT_SERVER_CONFIG_VALUES.turnstileReplayTtlSeconds,
      },
    };
  }

  // Modo `production`: exige DATABASE_URL válida em qualquer cenário e nunca usa LocalStorage.
  if (persistenceMode === 'production') {
    if (!rawDatabaseUrl) {
      throw new Error(
        'Inicialização interrompida: o modo production exige DATABASE_URL apontando para um PostgreSQL válido e proíbe fallback para LocalStorage.'
      );
    }
    if (!isValidPostgresUrl(rawDatabaseUrl)) {
      throw new Error(
        'Inicialização interrompida: DATABASE_URL inválida para o modo production. Utilize o formato postgres://usuario:senha@host:porta/banco.'
      );
    }
  }

  // Modo `backend_dev`: exige DATABASE_URL válida quando executado como servidor real.
  // Apenas testes automatizados isolados (`NODE_ENV=test` com `allowUnconfiguredDbInTest !== false`)
  // podem subir o servidor HTTP em loopback utilizando o adaptador em memória explícito.
  const allowMissingDbInTest =
    nodeEnv === 'test' && options.allowUnconfiguredDbInTest !== false;

  if (persistenceMode === 'backend_dev' && !allowMissingDbInTest) {
    if (!rawDatabaseUrl) {
      throw new Error(
        'Inicialização interrompida: o modo backend_dev exige DATABASE_URL configurada para um PostgreSQL local. Para usar o modo demonstrativo sem banco externo, utilize APP_PERSISTENCE_MODE=demo_local.'
      );
    }
    if (!isValidPostgresUrl(rawDatabaseUrl)) {
      throw new Error(
        'Inicialização interrompida: DATABASE_URL malformada no modo backend_dev. Utilize o formato postgres://usuario:senha@127.0.0.1:5432/healthtech_dev.'
      );
    }
  }

  const turnstile = parseTurnstileConfig(env, nodeEnv, persistenceMode);

  return {
    appVersion: DEFAULT_SERVER_CONFIG_VALUES.appVersion,
    nodeEnv,
    persistenceMode,
    apiHost,
    apiPort,
    corsAllowedOrigins,
    logLevel,
    dataApiEnabled,
    databaseConnectionAllowed: Boolean(rawDatabaseUrl),
    databaseUrl: rawDatabaseUrl,
    databasePoolMax: parsePositiveInt(
      env.DB_POOL_MAX,
      DEFAULT_SERVER_CONFIG_VALUES.databasePoolMax,
      50
    ),
    databaseStatementTimeoutMs: parsePositiveInt(
      env.DB_STATEMENT_TIMEOUT_MS,
      DEFAULT_SERVER_CONFIG_VALUES.databaseStatementTimeoutMs,
      60000
    ),
    databaseIdleTimeoutMs: parsePositiveInt(
      env.DB_IDLE_TIMEOUT_MS,
      DEFAULT_SERVER_CONFIG_VALUES.databaseIdleTimeoutMs,
      120000
    ),
    serverDevTenantOrgId: env.SERVER_DEV_TENANT_ORG_ID?.trim() || undefined,
    serverDevTenantClinicId: env.SERVER_DEV_TENANT_CLINIC_ID?.trim() || undefined,
    serverDevActorUserId: env.SERVER_DEV_ACTOR_USER_ID?.trim() || undefined,
    trustProxyHops,
    trustedProxyIps,
    turnstile,
  };
}
