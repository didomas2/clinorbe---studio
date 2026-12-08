import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createHealthTechApp } from '../server/src/app';
import { loadServerConfig } from '../server/src/config/env';
import type { StructuredLogger } from '../server/src/config/logger';
import { InMemoryAuthStore } from '../server/src/repositories/authStore';
import { InMemoryRelationalBackend } from '../server/src/repositories/memory/inMemoryBackend';
import { hashPassword } from '../server/src/security/passwordHash';
import { extractTrustedClientIp } from '../server/src/security/rateLimiter';
import {
  CLOUDFLARE_TURNSTILE_PRIVACY_URL,
  CLOUDFLARE_TURNSTILE_SITEVERIFY_URL,
  CloudflareTurnstileService,
  TURNSTILE_MAX_TOKEN_LENGTH,
  type TurnstileFetchFn,
} from '../server/src/security/turnstileService';
import type { EmailDeliveryAdapter } from '../server/src/services/authService';
import { DATA_SCHEMA_VERSION } from '../shared/version';

// ============================================================================
// CLINORBE — SUÍTE DE HARDENING DE AUTENTICAÇÃO E CLOUDFLARE TURNSTILE
// Pacote: HT-DEV-SEG-001 (v0.13.0) — Requisito: HT-REQ-SEG-001
// ============================================================================

const ORG_ID = '91111111-1111-4111-8111-111111111111';
const CLINIC_ID = '91111111-1111-4111-8111-111111111112';
const USER_ID = '9aaa0001-1111-4111-8111-111111111111';
const MEMBERSHIP_ID = '9bbb0001-1111-4111-8111-111111111111';

const NON_PROD_SITE_KEY = '0x4AAAAAA_NONPROD_SITEKEY_DEMO_01';
const NON_PROD_SECRET_KEY = '0x4AAAAAA_NONPROD_SECRETKEY_DEMO_99_DO_NOT_LEAK';
const EXPECTED_HOSTNAME = 'app.clinorbe.example.com';

const OFFICIAL_TEST_SITE_KEY_PASS = '1x00000000000000000000AA';
const OFFICIAL_TEST_SECRET_KEY_PASS = '1x0000000000000000000000000000000AA';

function extractCookiePair(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/ht_session=[^;]+/);
  return match ? match[0] : '';
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('HT-DEV-SEG-001 — Cloudflare Turnstile, Proteção Anti-Replay e Hardening de Autenticação', () => {
  let server: http.Server;
  let baseUrl = '';
  let authStore: InMemoryAuthStore;
  let nowDate = new Date('2026-12-07T12:00:00.000Z');
  let capturedLogLines: string[] = [];
  let capturedResetTokens: Array<{ email: string; token: string }> = [];
  let siteverifyRequests: Array<{ url: string; body: string }> = [];
  let mockTurnstileHandler: (url: string, init?: RequestInit) => Promise<Response>;

  const testLogger: StructuredLogger = {
    debug: (m, meta) => capturedLogLines.push(JSON.stringify({ m, meta })),
    info: (m, meta) => capturedLogLines.push(JSON.stringify({ m, meta })),
    warn: (m, meta) => capturedLogLines.push(JSON.stringify({ m, meta })),
    error: (m, meta) => capturedLogLines.push(JSON.stringify({ m, meta })),
  };

  const captureEmailAdapter: EmailDeliveryAdapter = {
    mode: 'test_capture',
    async dispatchPasswordReset({ toEmail, rawToken }) {
      capturedResetTokens.push({ email: toEmail, token: rawToken });
    },
  };

  const mockFetch: TurnstileFetchFn = async (url, init) => {
    siteverifyRequests.push({
      url,
      body: typeof init?.body === 'string' ? init.body : '',
    });
    return mockTurnstileHandler(url, init);
  };

  async function apiFetch(
    routePath: string,
    init: {
      method?: string;
      cookie?: string;
      csrfToken?: string;
      headers?: Record<string, string>;
      body?: unknown;
    } = {}
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(init.headers ?? {}),
    };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.cookie) headers['Cookie'] = init.cookie;
    if (init.csrfToken) headers['X-CSRF-Token'] = init.csrfToken;

    const res = await fetch(`${baseUrl}/api/v1${routePath}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { res, json, cookie: extractCookiePair(res) };
  }

  before(async () => {
    const nowIso = nowDate.toISOString();
    const backend = new InMemoryRelationalBackend({
      organizations: [
        {
          id: ORG_ID,
          name: 'Clínica Segurança Demo',
          slug: 'clinica-seguranca-demo',
          status: 'active',
          rowVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      clinics: [
        {
          id: CLINIC_ID,
          organizationId: ORG_ID,
          name: 'Unidade Central Demo',
          tradeName: 'Clinorbe Demo',
          phone: '(82) 90000-0001',
          email: 'central@clinorbe-demo.example.com',
          address: 'Rua Fictícia, 100',
          businessHours: '08:00-18:00',
          timezone: 'America/Maceio',
          locale: 'pt-BR',
          currency: 'BRL',
          active: true,
          rowVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
    });

    authStore = new InMemoryAuthStore();
    authStore.seedOrganization({
      id: ORG_ID,
      name: 'Clínica Segurança Demo',
      slug: 'clinica-seguranca-demo',
      status: 'active',
    });
    authStore.seedUser({
      id: USER_ID,
      name: 'Dra. Demo Segurança',
      emailNormalized: 'seguranca@clinorbe-demo.example.com',
      authIdentifier: 'seguranca@clinorbe-demo.example.com',
      passwordHash: await hashPassword('ClinorbeSegura2026!'),
      accountStatus: 'active',
      emailVerified: true,
      mfaEnabled: false,
      mfaMethod: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    authStore.seedMembership({
      id: MEMBERSHIP_ID,
      organizationId: ORG_ID,
      organizationName: 'Clínica Segurança Demo',
      organizationSlug: 'clinica-seguranca-demo',
      userId: USER_ID,
      roleCode: 'org_admin',
      membershipStatus: 'active',
      hasClinicalCareLink: true,
      clinicScopeIds: [CLINIC_ID],
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    mockTurnstileHandler = async () =>
      jsonResponse({
        success: true,
        challenge_ts: nowDate.toISOString(),
        hostname: EXPECTED_HOSTNAME,
        action: 'login',
      });

    const config = loadServerConfig(
      {
        NODE_ENV: 'test',
        APP_PERSISTENCE_MODE: 'backend_dev',
        TURNSTILE_ENABLED: 'true',
        TURNSTILE_SITE_KEY: NON_PROD_SITE_KEY,
        TURNSTILE_SECRET_KEY: NON_PROD_SECRET_KEY,
        TURNSTILE_EXPECTED_HOSTNAMES: EXPECTED_HOSTNAME,
        TURNSTILE_VERIFY_TIMEOUT_MS: '600',
        TRUST_PROXY_HOPS: '0',
      },
      { allowUnconfiguredDbInTest: true }
    );

    const { app } = createHealthTechApp({
      config,
      logger: testLogger,
      backend,
      authStore,
      emailAdapter: captureEmailAdapter,
      turnstileFetch: mockFetch,
      nowProvider: () => nowDate,
      authPolicy: {
        loginRateLimitMaxAttempts: 5,
        loginIpRateLimitMaxAttempts: 40,
        resetRequestRateLimitMaxAttempts: 4,
        resetRequestIpRateLimitMaxAttempts: 12,
        resetConfirmRateLimitMaxAttempts: 12,
      },
    });

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Falha ao obter porta do servidor de teste Turnstile.');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('1. Endpoint público /auth/bot-protection expõe apenas siteKey e URL de privacidade (nunca secretKey)', async () => {
    const r = await apiFetch('/auth/bot-protection');
    assert.equal(r.res.status, 200);
    const data = r.json.data as Record<string, unknown>;
    assert.equal(data.enabled, true);
    assert.equal(data.provider, 'cloudflare_turnstile');
    assert.equal(data.mode, 'managed');
    assert.equal(data.siteKey, NON_PROD_SITE_KEY);
    assert.equal(data.privacyPolicyUrl, CLOUDFLARE_TURNSTILE_PRIVACY_URL);
    assert.equal(JSON.stringify(r.json).includes(NON_PROD_SECRET_KEY), false);
  });

  it('2. Rejeita tokens ausentes, acima de 2048 bytes e malformados antes de chamar siteverify ou criar sessão', async () => {
    siteverifyRequests = [];
    const sessionsBefore = authStore.sessions.size;

    const missingRes = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'token-check-1@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
      },
    });
    assert.equal(missingRes.res.status, 400);
    assert.equal(missingRes.cookie, '');

    const oversizedToken = 'a'.repeat(TURNSTILE_MAX_TOKEN_LENGTH + 1);
    const oversizedRes = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'token-check-2@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: oversizedToken,
      },
    });
    assert.equal(oversizedRes.res.status, 400);

    const malformedRes = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'token-check-3@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: 'token com espacos\ninvalido',
      },
    });
    assert.equal(malformedRes.res.status, 400);

    assert.equal(siteverifyRequests.length, 0, 'Tokens sintaticamente inválidos não devem acionar siteverify');
    assert.equal(authStore.sessions.size, sessionsBefore);
  });

  it('3. Login bem-sucedido após verificação Turnstile cria sessão, envia somente secret/response e bloqueia replay do mesmo token', async () => {
    siteverifyRequests = [];
    const token = 'tok_valid_single_use_login_001';
    mockTurnstileHandler = async () =>
      jsonResponse({
        success: true,
        challenge_ts: nowDate.toISOString(),
        hostname: EXPECTED_HOSTNAME,
        action: 'login',
      });

    const okLogin = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'seguranca@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: token,
      },
    });
    assert.equal(okLogin.res.status, 200);
    assert.ok(okLogin.cookie.startsWith('ht_session='));

    // Verifica privacidade mínima: somente secret e response no corpo enviado à Cloudflare
    assert.equal(siteverifyRequests.length, 1);
    assert.equal(siteverifyRequests[0].url, CLOUDFLARE_TURNSTILE_SITEVERIFY_URL);
    const sentParams = new URLSearchParams(siteverifyRequests[0].body);
    assert.deepEqual(Array.from(sentParams.keys()).sort(), ['response', 'secret']);
    assert.equal(sentParams.get('secret'), NON_PROD_SECRET_KEY);
    assert.equal(sentParams.get('response'), token);
    assert.equal(sentParams.has('remoteip'), false);

    // Sessão válida pode consultar /auth/me
    const meRes = await apiFetch('/auth/me', { cookie: okLogin.cookie });
    assert.equal(meRes.res.status, 200);

    // Tentativa de replay do mesmo token deve ser rejeitada sem nova chamada remota
    const sessionsBeforeReplay = authStore.sessions.size;
    const replayRes = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'seguranca@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: token,
      },
    });
    assert.equal(replayRes.res.status, 403);
    assert.equal(replayRes.cookie, '');
    assert.equal(siteverifyRequests.length, 1, 'Replay deve ser bloqueado localmente antes de novo siteverify');
    assert.equal(authStore.sessions.size, sessionsBeforeReplay);
  });

  it('4. Reuso concorrente do mesmo token permite no máximo 1 sessão e rejeita duplicatas atomicamente', async () => {
    siteverifyRequests = [];
    const sharedToken = 'tok_concurrent_race_login_002';
    const sessionsBefore = authStore.sessions.size;

    mockTurnstileHandler = async () => {
      await new Promise((r) => setTimeout(r, 40));
      return jsonResponse({
        success: true,
        challenge_ts: nowDate.toISOString(),
        hostname: EXPECTED_HOSTNAME,
        action: 'login',
      });
    };

    const [r1, r2, r3] = await Promise.all([
      apiFetch('/auth/login', {
        method: 'POST',
        body: {
          email: 'seguranca@clinorbe-demo.example.com',
          password: 'ClinorbeSegura2026!',
          turnstileToken: sharedToken,
        },
      }),
      apiFetch('/auth/login', {
        method: 'POST',
        body: {
          email: 'seguranca@clinorbe-demo.example.com',
          password: 'ClinorbeSegura2026!',
          turnstileToken: sharedToken,
        },
      }),
      apiFetch('/auth/login', {
        method: 'POST',
        body: {
          email: 'seguranca@clinorbe-demo.example.com',
          password: 'ClinorbeSegura2026!',
          turnstileToken: sharedToken,
        },
      }),
    ]);

    const statuses = [r1.res.status, r2.res.status, r3.res.status].sort();
    assert.deepEqual(statuses, [200, 403, 403]);
    assert.equal(siteverifyRequests.length, 1, 'Somente a primeira reserva atômica deve chamar siteverify');
    assert.equal(authStore.sessions.size, sessionsBefore + 1, 'Somente 1 sessão deve ser criada');
  });

  it('5. Rejeita token inválido, expirado, hostname divergente e action divergente sem criar sessão', async () => {
    const sessionsBefore = authStore.sessions.size;

    // 5a. Provider retorna success: false
    mockTurnstileHandler = async () =>
      jsonResponse({ success: false, 'error-codes': ['invalid-input-response'] });
    const invalidRes = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'seguranca@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: 'tok_provider_invalid_003',
      },
    });
    assert.equal(invalidRes.res.status, 403);
    assert.equal(invalidRes.cookie, '');

    // 5b. challenge_ts expirado (> 300s)
    mockTurnstileHandler = async () =>
      jsonResponse({
        success: true,
        challenge_ts: new Date(nowDate.getTime() - 360 * 1000).toISOString(),
        hostname: EXPECTED_HOSTNAME,
        action: 'login',
      });
    const expiredRes = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'seguranca@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: 'tok_expired_challenge_004',
      },
    });
    assert.equal(expiredRes.res.status, 403);

    // 5c. Hostname inesperado
    mockTurnstileHandler = async () =>
      jsonResponse({
        success: true,
        challenge_ts: nowDate.toISOString(),
        hostname: 'evil-phishing.example.net',
        action: 'login',
      });
    const badHostRes = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'seguranca@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: 'tok_bad_hostname_005',
      },
    });
    assert.equal(badHostRes.res.status, 403);

    // 5d. Action inesperada
    mockTurnstileHandler = async () =>
      jsonResponse({
        success: true,
        challenge_ts: nowDate.toISOString(),
        hostname: EXPECTED_HOSTNAME,
        action: 'password_reset_request',
      });
    const badActionRes = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'seguranca@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: 'tok_bad_action_006',
      },
    });
    assert.equal(badActionRes.res.status, 403);

    assert.equal(authStore.sessions.size, sessionsBefore, 'Nenhuma sessão deve ser criada após falha Turnstile');
  });

  it('6. Falha fechada (fail closed) em timeout de rede e HTTP 500 do provedor, exigindo novo token após falha', async () => {
    const sessionsBefore = authStore.sessions.size;

    // 6a. Timeout delimitado por AbortController
    mockTurnstileHandler = async (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });

    const timeoutToken = 'tok_network_timeout_007';
    const timeoutRes = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'timeout-user@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: timeoutToken,
      },
    });
    assert.equal(timeoutRes.res.status, 503);
    assert.equal(timeoutRes.cookie, '');

    // Mesmo que o provedor volte a responder 200, o token da tentativa ambígua não pode ser reutilizado
    mockTurnstileHandler = async () =>
      jsonResponse({
        success: true,
        challenge_ts: nowDate.toISOString(),
        hostname: EXPECTED_HOSTNAME,
        action: 'login',
      });
    const retrySameToken = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'seguranca@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: timeoutToken,
      },
    });
    assert.equal(retrySameToken.res.status, 403);

    // 6b. HTTP 500 do provedor
    mockTurnstileHandler = async () => new Response('Internal Error', { status: 500 });
    const provider500Res = await apiFetch('/auth/login', {
      method: 'POST',
      body: {
        email: 'provider-500@clinorbe-demo.example.com',
        password: 'ClinorbeSegura2026!',
        turnstileToken: 'tok_provider_500_008',
      },
    });
    assert.equal(provider500Res.res.status, 503);
    assert.equal(authStore.sessions.size, sessionsBefore);
  });

  it('7. Rate limit atua ANTES da verificação Turnstile e ignora X-Forwarded-For não confiável', async () => {
    const targetEmail = 'ratelimit-target@clinorbe-demo.example.com';
    mockTurnstileHandler = async () =>
      jsonResponse({
        success: true,
        challenge_ts: nowDate.toISOString(),
        hostname: EXPECTED_HOSTNAME,
        action: 'login',
      });

    // 5 tentativas falhas usando X-Forwarded-For forjados diferentes devem cair no mesmo bucket TCP (127.0.0.1)
    for (let i = 1; i <= 5; i += 1) {
      const r = await apiFetch('/auth/login', {
        method: 'POST',
        headers: { 'X-Forwarded-For': `203.0.113.${i}` },
        body: {
          email: targetEmail,
          password: 'SenhaInvalida999!',
          turnstileToken: `tok_rl_attempt_${i}`,
        },
      });
      assert.equal(r.res.status, 401);
    }

    // A 6ª tentativa (mesmo falsificando novo X-Forwarded-For) deve ser bloqueada por 429 ANTES do siteverify
    siteverifyRequests = [];
    const blocked = await apiFetch('/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.77' },
      body: {
        email: targetEmail,
        password: 'SenhaInvalida999!',
        turnstileToken: 'tok_rl_should_not_hit_cloudflare',
      },
    });
    assert.equal(blocked.res.status, 429);
    assert.equal(
      siteverifyRequests.length,
      0,
      'Requisição bloqueada por rate limit não deve disparar chamada externa ao Turnstile'
    );

    // Validação unitária do extrator de IP confiável
    assert.equal(
      extractTrustedClientIp(
        { remoteAddress: '::ffff:127.0.0.1', forwardedForHeader: '1.2.3.4' },
        { trustProxyHops: 0, trustedProxyIps: [] }
      ),
      '127.0.0.1'
    );
    assert.equal(
      extractTrustedClientIp(
        { remoteAddress: '10.0.0.99', forwardedForHeader: '1.2.3.4, 198.51.100.10' },
        { trustProxyHops: 1, trustedProxyIps: ['10.0.0.1'] }
      ),
      '10.0.0.99',
      'Peer fora da lista de proxies confiáveis não pode forjar X-Forwarded-For'
    );
    assert.equal(
      extractTrustedClientIp(
        { remoteAddress: '::ffff:10.0.0.1', forwardedForHeader: '6.6.6.6, 198.51.100.10' },
        { trustProxyHops: 1, trustedProxyIps: ['10.0.0.1'] }
      ),
      '198.51.100.10',
      'Proxy confiável com 1 salto deve extrair o salto mais à direita confiável, ignorando IP forjado à esquerda'
    );
  });

  it('8. Recuperação de senha (solicitação e confirmação) exige Turnstile com action própria, sem enumeração de conta', async () => {
    capturedResetTokens = [];

    // 8a. Solicitação sem token é rejeitada
    const reqMissing = await apiFetch('/auth/password-reset/request', {
      method: 'POST',
      body: { email: 'seguranca@clinorbe-demo.example.com' },
    });
    assert.equal(reqMissing.res.status, 400);
    assert.equal(capturedResetTokens.length, 0);

    // 8b. Solicitação com token válido e action = password_reset_request (conta inexistente retorna resposta genérica idêntica)
    mockTurnstileHandler = async () =>
      jsonResponse({
        success: true,
        challenge_ts: nowDate.toISOString(),
        hostname: EXPECTED_HOSTNAME,
        action: 'password_reset_request',
      });

    const reqNonExistent = await apiFetch('/auth/password-reset/request', {
      method: 'POST',
      body: {
        email: 'nao-existe@clinorbe-demo.example.com',
        turnstileToken: 'tok_reset_req_unknown_01',
      },
    });
    assert.equal(reqNonExistent.res.status, 200);

    const reqExisting = await apiFetch('/auth/password-reset/request', {
      method: 'POST',
      body: {
        email: 'seguranca@clinorbe-demo.example.com',
        turnstileToken: 'tok_reset_req_valid_02',
      },
    });
    assert.equal(reqExisting.res.status, 200);
    assert.deepEqual(reqNonExistent.json.data, reqExisting.json.data);
    assert.equal(capturedResetTokens.length, 1);

    const resetToken = capturedResetTokens[0].token;

    // 8c. Confirmação com action errada ('password_reset_request') é rejeitada antes de consumir token de reset
    const confirmWrongAction = await apiFetch('/auth/password-reset/confirm', {
      method: 'POST',
      body: {
        token: resetToken,
        newPassword: 'NovaSenhaForte2026!',
        turnstileToken: 'tok_reset_confirm_wrong_action_03',
      },
    });
    assert.equal(confirmWrongAction.res.status, 403);

    // 8d. Confirmação com action correta ('password_reset_confirm') redefine senha e revoga sessões anteriores
    mockTurnstileHandler = async () =>
      jsonResponse({
        success: true,
        challenge_ts: nowDate.toISOString(),
        hostname: EXPECTED_HOSTNAME,
        action: 'password_reset_confirm',
      });

    const confirmOk = await apiFetch('/auth/password-reset/confirm', {
      method: 'POST',
      body: {
        token: resetToken,
        newPassword: 'NovaSenhaForte2026!',
        turnstileToken: 'tok_reset_confirm_valid_04',
      },
    });
    assert.equal(confirmOk.res.status, 200);
    const confirmData = confirmOk.json.data as { passwordUpdated: boolean; revokedSessionsCount: number };
    assert.equal(confirmData.passwordUpdated, true);
    assert.ok(confirmData.revokedSessionsCount >= 1);
  });

  it('9. Validação de configuração de produção rejeita demo_local, Turnstile desabilitado, chaves ausentes e chaves de teste oficiais', () => {
    const validProdEnv: NodeJS.ProcessEnv = {
      NODE_ENV: 'production',
      APP_PERSISTENCE_MODE: 'production',
      DATABASE_URL: 'postgres://healthtech_app:senha_ficticia@127.0.0.1:5432/clinorbe_prod',
      TURNSTILE_ENABLED: 'true',
      TURNSTILE_SITE_KEY: '0x4AAAAAA_PROD_SITEKEY_EXAMPLE',
      TURNSTILE_SECRET_KEY: '0x4AAAAAA_PROD_SECRETKEY_EXAMPLE',
      TURNSTILE_EXPECTED_HOSTNAMES: 'app.clinorbe.example.com,clinica.clinorbe.example.com',
    };

    const okProd = loadServerConfig(validProdEnv);
    assert.equal(okProd.turnstile.enabled, true);
    assert.deepEqual(okProd.turnstile.expectedHostnames, [
      'app.clinorbe.example.com',
      'clinica.clinorbe.example.com',
    ]);

    // Produção rejeita demo_local
    assert.throws(
      () =>
        loadServerConfig({
          ...validProdEnv,
          APP_PERSISTENCE_MODE: 'demo_local',
        }),
      /demo_local/i
    );

    // Produção rejeita Turnstile desabilitado ou omitido
    assert.throws(
      () =>
        loadServerConfig({
          ...validProdEnv,
          TURNSTILE_ENABLED: 'false',
        }),
      /TURNSTILE_ENABLED/i
    );
    assert.throws(
      () =>
        loadServerConfig({
          ...validProdEnv,
          TURNSTILE_ENABLED: undefined,
        }),
      /TURNSTILE_ENABLED/i
    );

    // Produção rejeita chaves ou hostnames ausentes / wildcard
    assert.throws(
      () =>
        loadServerConfig({
          ...validProdEnv,
          TURNSTILE_SECRET_KEY: '',
        }),
      /TURNSTILE_SITE_KEY/i
    );
    assert.throws(
      () =>
        loadServerConfig({
          ...validProdEnv,
          TURNSTILE_EXPECTED_HOSTNAMES: '',
        }),
      /TURNSTILE_EXPECTED_HOSTNAMES/i
    );
    assert.throws(
      () =>
        loadServerConfig({
          ...validProdEnv,
          TURNSTILE_EXPECTED_HOSTNAMES: '*.clinorbe.example.com',
        }),
      /hostname inválido/i
    );

    // Produção rejeita chaves de teste oficiais da Cloudflare
    assert.throws(
      () =>
        loadServerConfig({
          ...validProdEnv,
          TURNSTILE_SITE_KEY: OFFICIAL_TEST_SITE_KEY_PASS,
        }),
      /chaves de teste oficiais/i
    );
    assert.throws(
      () =>
        loadServerConfig({
          ...validProdEnv,
          TURNSTILE_SECRET_KEY: OFFICIAL_TEST_SECRET_KEY_PASS,
        }),
      /chaves de teste oficiais/i
    );
    assert.throws(
      () =>
        loadServerConfig({
          ...validProdEnv,
          TURNSTILE_ALLOW_TEST_KEYS: 'true',
        }),
      /chaves de teste oficiais/i
    );
  });

  it('10. Chaves de teste oficiais da Cloudflare funcionam apenas com autorização explícita fora de produção sem enfraquecer validação produtiva', async () => {
    // Sem TURNSTILE_ALLOW_TEST_KEYS=true, chaves oficiais de teste são rejeitadas mesmo em dev/test
    assert.throws(
      () =>
        loadServerConfig(
          {
            NODE_ENV: 'test',
            APP_PERSISTENCE_MODE: 'backend_dev',
            TURNSTILE_ENABLED: 'true',
            TURNSTILE_SITE_KEY: OFFICIAL_TEST_SITE_KEY_PASS,
            TURNSTILE_SECRET_KEY: OFFICIAL_TEST_SECRET_KEY_PASS,
            TURNSTILE_EXPECTED_HOSTNAMES: 'localhost',
          },
          { allowUnconfiguredDbInTest: true }
        ),
      /TURNSTILE_ALLOW_TEST_KEYS=true/i
    );

    // Com TURNSTILE_ALLOW_TEST_KEYS=true em non-prod, aceita resposta oficial com example.com e action omitida
    const devTestConfig = loadServerConfig(
      {
        NODE_ENV: 'development',
        APP_PERSISTENCE_MODE: 'backend_dev',
        DATABASE_URL: 'postgres://healthtech_app:demo@127.0.0.1:5432/healthtech_dev',
        TURNSTILE_ENABLED: 'true',
        TURNSTILE_ALLOW_TEST_KEYS: 'true',
        TURNSTILE_SITE_KEY: OFFICIAL_TEST_SITE_KEY_PASS,
        TURNSTILE_SECRET_KEY: OFFICIAL_TEST_SECRET_KEY_PASS,
        TURNSTILE_EXPECTED_HOSTNAMES: 'localhost',
      }
    );

    const replayStore = new InMemoryAuthStore();
    const devService = new CloudflareTurnstileService({
      nodeEnv: 'development',
      config: devTestConfig.turnstile,
      replayStore,
      logger: testLogger,
      nowProvider: () => nowDate,
      fetchImpl: async () =>
        jsonResponse({
          success: true,
          challenge_ts: nowDate.toISOString(),
          hostname: 'example.com',
        }),
    });

    const devOk = await devService.verifyToken({
      token: 'XXXX.DUMMY.TOKEN.XXXX',
      expectedAction: 'login',
      correlationId: 'corr-dev-test-key',
    });
    assert.equal(devOk.ok, true);

    // Mas em modo produção, example.com e action omitida continuam estritamente rejeitados
    const prodService = new CloudflareTurnstileService({
      nodeEnv: 'production',
      config: {
        enabled: true,
        siteKey: '0x4AAAAAA_REAL_SITE',
        secretKey: '0x4AAAAAA_REAL_SECRET',
        expectedHostnames: [EXPECTED_HOSTNAME],
        allowOfficialTestKeys: false,
        verifyTimeoutMs: 2000,
        replayRetentionSeconds: 600,
      },
      replayStore: new InMemoryAuthStore(),
      logger: testLogger,
      nowProvider: () => nowDate,
      fetchImpl: async () =>
        jsonResponse({
          success: true,
          challenge_ts: nowDate.toISOString(),
          hostname: 'example.com',
        }),
    });
    const prodRejected = await prodService.verifyToken({
      token: 'tok_prod_dummy_host_01',
      expectedAction: 'login',
      correlationId: 'corr-prod-dummy',
    });
    assert.equal(prodRejected.ok, false);
    assert.equal(prodRejected.reasonCode, 'HOSTNAME_MISMATCH');
  });

  it('11. Logs estruturados e trilha de auditoria nunca expõem tokens brutos, segredos Turnstile ou senhas', () => {
    const allLogs = capturedLogLines.join('\n');
    const allAudit = JSON.stringify(authStore.securityEvents);
    const combined = `${allLogs}\n${allAudit}`;

    assert.equal(combined.includes(NON_PROD_SECRET_KEY), false);
    assert.equal(combined.includes('tok_valid_single_use_login_001'), false);
    assert.equal(combined.includes('tok_concurrent_race_login_002'), false);
    assert.equal(combined.includes('ClinorbeSegura2026!'), false);
    assert.equal(combined.includes('NovaSenhaForte2026!'), false);
  });

  it('12. Preserva compatibilidade do modo demo_local, DATA_SCHEMA_VERSION 2.16.0 e migração idempotente 024', () => {
    assert.equal(DATA_SCHEMA_VERSION, '2.16.0');

    const demoCfg = loadServerConfig({
      NODE_ENV: 'development',
      APP_PERSISTENCE_MODE: 'demo_local',
    });
    assert.equal(demoCfg.persistenceMode, 'demo_local');
    assert.equal(demoCfg.turnstile.enabled, false);
    assert.equal(demoCfg.databaseConnectionAllowed, false);

    const migration024Path = path.resolve(
      process.cwd(),
      'database/migrations/024_turnstile_replay_protection.sql'
    );
    assert.equal(fs.existsSync(migration024Path), true);
    const sql = fs.readFileSync(migration024Path, 'utf8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS turnstile_consumed_tokens/i);
    assert.match(sql, /token_digest TEXT PRIMARY KEY/i);
    assert.match(sql, /\^\[0-9a-f\]\{64\}\$/i);
    assert.match(sql, /PROCEDIMENTO DE ROLLBACK/i);
  });
});
