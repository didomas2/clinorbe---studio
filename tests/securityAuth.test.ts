import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createHealthTechApp } from '../server/src/app';
import { loadServerConfig } from '../server/src/config/env';
import { createLogger, type StructuredLogger } from '../server/src/config/logger';
import { InMemoryAuthStore } from '../server/src/repositories/authStore';
import { InMemoryRelationalBackend } from '../server/src/repositories/memory/inMemoryBackend';
import { hashPassword, verifyPassword } from '../server/src/security/passwordHash';
import type { EmailDeliveryAdapter } from '../server/src/services/authService';
import { APP_VERSION, APP_VERSION_LABEL } from '../shared/version';

// ============================================================================
// HEALTHTECH — SUÍTE DE SEGURANÇA, AUTENTICAÇÃO, SESSÕES, RBAC E MULTI-TENANCY
// Pacote 016 (V0.9.0 – V0.9.7):
// 26 testes individuais cobrindo todos os 25 cenários obrigatórios de segurança
// + correções HT-BUG-007 e HT-TEC-007 (paginação/busca > 100 registros).
// ============================================================================

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const ORG_C = '33333333-3333-4333-8333-333333333333';
const CLINIC_A = '11111111-1111-4111-8111-111111111112';
const CLINIC_B = '22222222-2222-4222-8222-222222222212';
const PROF_A = 'cccc0001-1111-4111-8111-111111111111';
const PROF_B = 'cccc0002-2222-4222-8222-222222222222';

const USER_ADMIN_A = 'aaaa0001-1111-4111-8111-111111111111';
const USER_ADMIN_A2 = 'aaaa0002-1111-4111-8111-111111111111';
const USER_DOCTOR_MULTI = 'aaaa0003-1111-4111-8111-111111111111';
const USER_RECEPTIONIST = 'aaaa0004-1111-4111-8111-111111111111';
const USER_TECH_ADMIN = 'aaaa0005-1111-4111-8111-111111111111';
const USER_SUSPENDED = 'aaaa0006-1111-4111-8111-111111111111';
const USER_INACTIVE = 'aaaa0007-1111-4111-8111-111111111111';
const USER_PENDING = 'aaaa0008-1111-4111-8111-111111111111';
const USER_NO_ORG = 'aaaa0009-1111-4111-8111-111111111111';

const MEMB_ADMIN_A = 'bbbb0001-1111-4111-8111-111111111111';
const MEMB_ADMIN_A2 = 'bbbb0002-1111-4111-8111-111111111111';
const MEMB_DOCTOR_A = 'bbbb0003-1111-4111-8111-111111111111';
const MEMB_DOCTOR_B = 'bbbb0004-2222-4222-8222-222222222222';
const MEMB_RECEP_A = 'bbbb0005-1111-4111-8111-111111111111';
const MEMB_TECH_A = 'bbbb0006-1111-4111-8111-111111111111';

function extractCookiePair(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/ht_session=[^;]+/);
  return match ? match[0] : '';
}

describe('Pacote 016 — Segurança, Autenticação, Sessões, RBAC, Multi-Tenancy e Estabilidade (V0.9.7)', () => {
  let server: http.Server;
  let baseUrl = '';
  let backend: InMemoryRelationalBackend;
  let authStore: InMemoryAuthStore;
  let nowDate = new Date('2026-12-01T10:00:00.000Z');
  let capturedResetTokens: Array<{ email: string; token: string }> = [];
  let capturedLogLines: string[] = [];

  let patientAId = '';
  let patientBId = '';
  let clinicalNoteAId = '';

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

  async function apiFetch(
    routePath: string,
    init: {
      method?: string;
      cookie?: string;
      csrfToken?: string;
      origin?: string;
      body?: unknown;
    } = {}
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.cookie) headers['Cookie'] = init.cookie;
    if (init.csrfToken) headers['X-CSRF-Token'] = init.csrfToken;
    if (init.origin) headers['Origin'] = init.origin;

    const res = await fetch(`${baseUrl}/api/v1${routePath}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { res, json, cookie: extractCookiePair(res) };
  }

  async function loginAs(email: string, password: string) {
    const r = await apiFetch('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    assert.equal(r.res.status, 200, `Login esperado 200 para ${email}`);
    const data = r.json.data as { csrfToken: string; activeOrganizationId: string };
    return { cookie: r.cookie, csrfToken: data.csrfToken, data, rawHeaders: r.res.headers };
  }

  before(async () => {
    const nowIso = nowDate.toISOString();
    backend = new InMemoryRelationalBackend({
      organizations: [
        {
          id: ORG_A,
          name: 'Clínica Alpha Demo',
          slug: 'clinica-alpha-demo',
          status: 'active',
          rowVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: ORG_B,
          name: 'Clínica Beta Demo',
          slug: 'clinica-beta-demo',
          status: 'active',
          rowVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      clinics: [
        {
          id: CLINIC_A,
          organizationId: ORG_A,
          name: 'Unidade Alpha',
          tradeName: 'Alpha Centro',
          phone: '(82) 3000-0001',
          email: 'alpha@clinica.example.com',
          address: 'Rua Alpha, 10',
          businessHours: '08:00-18:00',
          timezone: 'America/Maceio',
          locale: 'pt-BR',
          currency: 'BRL',
          active: true,
          rowVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: CLINIC_B,
          organizationId: ORG_B,
          name: 'Unidade Beta',
          tradeName: 'Beta Sul',
          phone: '(82) 3000-0002',
          email: 'beta@clinica.example.com',
          address: 'Rua Beta, 20',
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
      professionals: [
        {
          id: PROF_A,
          organizationId: ORG_A,
          clinicId: CLINIC_A,
          name: 'Dra. Demo Alpha',
          category: 'Cirurgiã-Dentista',
          specialty: 'Implantodontia',
          council: 'CRO-AL',
          registrationNumber: '00001-DEMO',
          phone: '(82) 99999-0001',
          email: 'doctor@clinica.example.com',
          active: true,
          rowVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: PROF_B,
          organizationId: ORG_B,
          clinicId: CLINIC_B,
          name: 'Dr. Demo Beta',
          category: 'Médico',
          specialty: 'Pediatria',
          council: 'CRM-AL',
          registrationNumber: '00002-DEMO',
          phone: '(82) 99999-0002',
          email: 'doctor@clinica.example.com',
          active: true,
          rowVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
    });

    authStore = new InMemoryAuthStore();

    const patA = await backend.createPatient(
      { organizationId: ORG_A, clinicId: CLINIC_A },
      {
        fullName: 'Paciente Alpha Teste',
        birthDate: '1990-01-15',
        sex: 'feminino',
        phone: '(82) 99900-0001',
      }
    );
    patientAId = patA.id;

    const patB = await backend.createPatient(
      { organizationId: ORG_B, clinicId: CLINIC_B },
      {
        fullName: 'Paciente Beta Confidencial',
        birthDate: '1988-07-20',
        sex: 'masculino',
        phone: '(82) 99900-0002',
      }
    );
    patientBId = patB.id;

    const noteA = await backend.createClinicalNote(
      { organizationId: ORG_A, clinicId: CLINIC_A },
      {
        clinicId: CLINIC_A,
        patientId: patientAId,
        professionalId: PROF_A,
        recordedAt: nowIso,
        reason: 'Avaliação clínica',
        description: 'Evolução sigilosa de teste (nunca expor em logs).',
        conduct: 'Acompanhamento',
        guidance: 'Retorno em 15 dias',
        status: 'rascunho',
      }
    );
    clinicalNoteAId = noteA.id;

    const defaultPwdHash = await hashPassword('SenhaForte2026!');

    const users = [
      { id: USER_ADMIN_A, name: 'Admin Alpha 1', email: 'admin1@clinica.example.com', status: 'active' as const },
      { id: USER_ADMIN_A2, name: 'Admin Alpha 2', email: 'admin2@clinica.example.com', status: 'active' as const },
      { id: USER_DOCTOR_MULTI, name: 'Dra. Multi Org', email: 'doctor@clinica.example.com', status: 'active' as const },
      { id: USER_RECEPTIONIST, name: 'Recepção Alpha', email: 'recepcao@clinica.example.com', status: 'active' as const },
      { id: USER_TECH_ADMIN, name: 'Suporte Plataforma', email: 'suporte@plataforma.example.com', status: 'active' as const },
      { id: USER_SUSPENDED, name: 'Usuário Suspenso', email: 'suspenso@clinica.example.com', status: 'suspended' as const },
      { id: USER_INACTIVE, name: 'Usuário Inativo', email: 'inativo@clinica.example.com', status: 'inactive' as const },
      { id: USER_PENDING, name: 'Usuário Pendente', email: 'pendente@clinica.example.com', status: 'pending_invite' as const },
      { id: USER_NO_ORG, name: 'Sem Vínculo', email: 'semvinculo@clinica.example.com', status: 'active' as const },
    ];

    for (const u of users) {
      authStore.seedUser({
        id: u.id,
        name: u.name,
        emailNormalized: u.email,
        authIdentifier: u.email,
        passwordHash: defaultPwdHash,
        accountStatus: u.status,
        emailVerified: u.status === 'active',
        mfaEnabled: false,
        mfaMethod: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    authStore.seedMembership({
      id: MEMB_ADMIN_A,
      organizationId: ORG_A,
      organizationName: 'Clínica Alpha Demo',
      organizationSlug: 'clinica-alpha-demo',
      userId: USER_ADMIN_A,
      roleCode: 'org_admin',
      membershipStatus: 'active',
      hasClinicalCareLink: false,
      clinicScopeIds: [CLINIC_A],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    authStore.seedMembership({
      id: MEMB_ADMIN_A2,
      organizationId: ORG_A,
      organizationName: 'Clínica Alpha Demo',
      organizationSlug: 'clinica-alpha-demo',
      userId: USER_ADMIN_A2,
      roleCode: 'org_admin',
      membershipStatus: 'active',
      hasClinicalCareLink: false,
      clinicScopeIds: [CLINIC_A],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    authStore.seedMembership({
      id: MEMB_DOCTOR_A,
      organizationId: ORG_A,
      organizationName: 'Clínica Alpha Demo',
      organizationSlug: 'clinica-alpha-demo',
      userId: USER_DOCTOR_MULTI,
      roleCode: 'health_professional',
      membershipStatus: 'active',
      professionalId: PROF_A,
      hasClinicalCareLink: true,
      clinicScopeIds: [CLINIC_A],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    authStore.seedMembership({
      id: MEMB_DOCTOR_B,
      organizationId: ORG_B,
      organizationName: 'Clínica Beta Demo',
      organizationSlug: 'clinica-beta-demo',
      userId: USER_DOCTOR_MULTI,
      roleCode: 'health_professional',
      membershipStatus: 'active',
      hasClinicalCareLink: true,
      clinicScopeIds: [CLINIC_B],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    authStore.seedMembership({
      id: MEMB_RECEP_A,
      organizationId: ORG_A,
      organizationName: 'Clínica Alpha Demo',
      organizationSlug: 'clinica-alpha-demo',
      userId: USER_RECEPTIONIST,
      roleCode: 'receptionist',
      membershipStatus: 'active',
      hasClinicalCareLink: false,
      clinicScopeIds: [CLINIC_A],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    authStore.seedMembership({
      id: MEMB_TECH_A,
      organizationId: ORG_A,
      organizationName: 'Clínica Alpha Demo',
      organizationSlug: 'clinica-alpha-demo',
      userId: USER_TECH_ADMIN,
      roleCode: 'platform_tech_admin',
      membershipStatus: 'active',
      hasClinicalCareLink: true, // Mesmo sinalizado, platform_tech_admin NUNCA acessa prontuário!
      clinicScopeIds: [CLINIC_A],
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const config = loadServerConfig({
      NODE_ENV: 'test',
      APP_PERSISTENCE_MODE: 'backend_dev',
      CORS_ALLOWED_ORIGINS: 'http://localhost:3000',
    });

    const { app } = createHealthTechApp({
      config,
      logger: testLogger,
      backend,
      authStore,
      emailAdapter: captureEmailAdapter,
      nowProvider: () => nowDate,
      authPolicy: {
        idleTimeoutMinutes: 30,
        absoluteTimeoutMinutes: 120,
        passwordResetTtlMinutes: 30,
        loginRateLimitMaxAttempts: 5,
      },
    });

    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address();
    assert(addr && typeof addr !== 'string');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('01. gera hash de senha forte com scrypt e sal aleatório individual', async () => {
    const h1 = await hashPassword('SenhaSegura123');
    const h2 = await hashPassword('SenhaSegura123');
    assert.ok(h1.startsWith('scrypt$'));
    assert.notEqual(h1, h2);
    assert.equal(await verifyPassword('SenhaSegura123', h1), true);
    assert.equal(await verifyPassword('SenhaErrada123', h1), false);
  });

  it('02. login válido define cookie HttpOnly ht_session, retorna CSRF e nunca expõe passwordHash', async () => {
    const session = await loginAs('admin1@clinica.example.com', 'SenhaForte2026!');
    const setCookie = session.rawHeaders.get('set-cookie') || '';
    assert.ok(setCookie.includes('ht_session='));
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('SameSite=Lax'));
    assert.ok(session.csrfToken.length >= 24);
    assert.equal(JSON.stringify(session.data).includes('passwordHash'), false);
    assert.equal(JSON.stringify(session.data).includes('scrypt$'), false);
  });

  it('03. login com senha inválida retorna erro genérico 401', async () => {
    const badPwd = await apiFetch('/auth/login', {
      method: 'POST',
      body: { email: 'admin1@clinica.example.com', password: 'WrongPassword99' },
    });
    assert.equal(badPwd.res.status, 401);
    assert.equal((badPwd.json.error as { message: string }).message, 'E-mail ou senha inválidos.');
  });

  it('04. login com usuário inexistente retorna exatamente a mesma mensagem genérica 401 (anti-enumeração)', async () => {
    const unknownUser = await apiFetch('/auth/login', {
      method: 'POST',
      body: { email: 'naoexiste@clinica.example.com', password: 'WrongPassword99' },
    });
    assert.equal(unknownUser.res.status, 401);
    assert.equal((unknownUser.json.error as { message: string }).message, 'E-mail ou senha inválidos.');
  });

  it('05. bloqueia login de conta suspensa (403)', async () => {
    const r = await apiFetch('/auth/login', {
      method: 'POST',
      body: { email: 'suspenso@clinica.example.com', password: 'SenhaForte2026!' },
    });
    assert.equal(r.res.status, 403);
  });

  it('06. bloqueia login de contas inactive e pending_invite (403)', async () => {
    const r1 = await apiFetch('/auth/login', {
      method: 'POST',
      body: { email: 'inativo@clinica.example.com', password: 'SenhaForte2026!' },
    });
    const r2 = await apiFetch('/auth/login', {
      method: 'POST',
      body: { email: 'pendente@clinica.example.com', password: 'SenhaForte2026!' },
    });
    assert.equal(r1.res.status, 403);
    assert.equal(r2.res.status, 403);
  });

  it('07. bloqueia login de usuário sem vínculo organizacional ativo (403)', async () => {
    const r = await apiFetch('/auth/login', {
      method: 'POST',
      body: { email: 'semvinculo@clinica.example.com', password: 'SenhaForte2026!' },
    });
    assert.equal(r.res.status, 403);
  });

  it('08. aplica rate limiting (HTTP 429) após tentativas falhas excessivas no login', async () => {
    for (let i = 0; i < 5; i++) {
      const fail = await apiFetch('/auth/login', {
        method: 'POST',
        body: { email: 'ratelimit-target@clinica.example.com', password: 'wrong' },
      });
      assert.equal(fail.res.status, 401);
    }
    const blocked = await apiFetch('/auth/login', {
      method: 'POST',
      body: { email: 'ratelimit-target@clinica.example.com', password: 'wrong' },
    });
    assert.equal(blocked.res.status, 429);
  });

  it('09. permite acesso autenticado válido a /auth/me e /patients com cookie de sessão', async () => {
    const session = await loginAs('doctor@clinica.example.com', 'SenhaForte2026!');
    assert.equal((await apiFetch('/auth/me', { cookie: session.cookie })).res.status, 200);
    assert.equal((await apiFetch('/patients', { cookie: session.cookie })).res.status, 200);
  });

  it('10. rejeita acesso sem sessão em produção (401) bloqueando qualquer bypass de dev ou harness de teste', async () => {
    const prodConfig = loadServerConfig({
      NODE_ENV: 'production',
      APP_PERSISTENCE_MODE: 'production',
      DATABASE_URL: 'postgres://healthtech_app:demo@127.0.0.1:5432/healthtech_prod',
      ENABLE_LOCAL_DEV_DATA_API: 'true',
      SERVER_DEV_TENANT_ORG_ID: ORG_A,
      TURNSTILE_ENABLED: 'true',
      TURNSTILE_SITE_KEY: '0x4AAAAAA_PROD_SITEKEY_TEST10',
      TURNSTILE_SECRET_KEY: '0x4AAAAAA_PROD_SECRETKEY_TEST10',
      TURNSTILE_EXPECTED_HOSTNAMES: 'app.clinorbe.example.com',
    });
    const { app: prodApp } = createHealthTechApp({
      config: prodConfig,
      logger: createLogger('error'),
      backend,
      authStore,
      testContextResolver: () => ({ organizationId: ORG_A, source: 'server_test_harness' }),
    });
    const prodSrv = prodApp.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => prodSrv.once('listening', resolve));
    const addr = prodSrv.address();
    assert(addr && typeof addr !== 'string');
    try {
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/v1/patients`);
      assert.equal(res.status, 401);
      assert.ok(res.headers.get('strict-transport-security')?.includes('max-age='));
    } finally {
      await new Promise<void>((resolve) => prodSrv.close(() => resolve()));
    }
  });

  it('11. logout revoga imediatamente a sessão no servidor e invalida o cookie anterior', async () => {
    const session = await loginAs('admin1@clinica.example.com', 'SenhaForte2026!');
    const out = await apiFetch('/auth/logout', {
      method: 'POST',
      cookie: session.cookie,
      csrfToken: session.csrfToken,
    });
    assert.equal(out.res.status, 200);
    assert.equal((await apiFetch('/auth/me', { cookie: session.cookie })).res.status, 401);
  });

  it('12. expiração por inatividade (30 min) invalida sessão automaticamente', async () => {
    const baseTime = new Date('2026-12-02T10:00:00.000Z');
    nowDate = new Date(baseTime);
    const sIdle = await loginAs('admin1@clinica.example.com', 'SenhaForte2026!');
    nowDate = new Date(baseTime.getTime() + 31 * 60 * 1000);
    assert.equal((await apiFetch('/auth/me', { cookie: sIdle.cookie })).res.status, 401);
  });

  it('13. expiração absoluta (120 min) invalida sessão mesmo com atividade periódica contínua', async () => {
    const absStart = new Date('2026-12-02T12:00:00.000Z');
    nowDate = new Date(absStart);
    const sAbs = await loginAs('admin1@clinica.example.com', 'SenhaForte2026!');
    for (const mins of [20, 40, 60, 80, 100]) {
      nowDate = new Date(absStart.getTime() + mins * 60 * 1000);
      assert.equal((await apiFetch('/auth/me', { cookie: sAbs.cookie })).res.status, 200);
    }
    nowDate = new Date(absStart.getTime() + 121 * 60 * 1000);
    assert.equal((await apiFetch('/auth/me', { cookie: sAbs.cookie })).res.status, 401);
  });

  it('14. revogação de outras sessões preserva a sessão atual e invalida as demais', async () => {
    const s1 = await loginAs('admin2@clinica.example.com', 'SenhaForte2026!');
    const s2 = await loginAs('admin2@clinica.example.com', 'SenhaForte2026!');
    const rev = await apiFetch('/auth/sessions/revoke-others', {
      method: 'POST',
      cookie: s2.cookie,
      csrfToken: s2.csrfToken,
    });
    assert.equal(rev.res.status, 200);
    assert.equal((await apiFetch('/auth/me', { cookie: s1.cookie })).res.status, 401);
    assert.equal((await apiFetch('/auth/me', { cookie: s2.cookie })).res.status, 200);
  });

  it('15. proteção CSRF bloqueia mutações sem X-CSRF-Token ou Origin externo e aceita requisição legítima', async () => {
    const s = await loginAs('recepcao@clinica.example.com', 'SenhaForte2026!');
    const noCsrf = await apiFetch('/patients', {
      method: 'POST',
      cookie: s.cookie,
      body: { fullName: 'Sem CSRF', birthDate: '1990-01-01', sex: 'outro', phone: '(82) 99999-1000' },
    });
    assert.equal(noCsrf.res.status, 403);

    const badOrigin = await apiFetch('/patients', {
      method: 'POST',
      cookie: s.cookie,
      csrfToken: s.csrfToken,
      origin: 'https://evil-attacker.example.net',
      body: { fullName: 'Bad Origin', birthDate: '1990-01-01', sex: 'outro', phone: '(82) 99999-1001' },
    });
    assert.equal(badOrigin.res.status, 403);

    const ok = await apiFetch('/patients', {
      method: 'POST',
      cookie: s.cookie,
      csrfToken: s.csrfToken,
      origin: 'http://localhost:3000',
      body: { fullName: 'Paciente CSRF OK', birthDate: '1990-01-01', sex: 'outro', phone: '(82) 99999-1002' },
    });
    assert.equal(ok.res.status, 201);
  });

  it('16. recuperação de senha usa resposta genérica, token de uso único e revoga sessões anteriores', async () => {
    capturedResetTokens = [];
    const oldSession = await loginAs('admin2@clinica.example.com', 'SenhaForte2026!');

    const reqExisting = await apiFetch('/auth/password-reset/request', {
      method: 'POST',
      body: { email: 'admin2@clinica.example.com' },
    });
    const reqMissing = await apiFetch('/auth/password-reset/request', {
      method: 'POST',
      body: { email: 'naoexiste-reset@clinica.example.com' },
    });
    assert.equal(reqExisting.res.status, 200);
    assert.equal(reqMissing.res.status, 200);
    assert.equal(
      (reqExisting.json.data as { message: string }).message,
      (reqMissing.json.data as { message: string }).message
    );
    assert.equal(capturedResetTokens.length, 1);

    const token = capturedResetTokens[0].token;
    const confirm = await apiFetch('/auth/password-reset/confirm', {
      method: 'POST',
      body: { token, newPassword: 'NovaSenhaSuperForte2026' },
    });
    assert.equal(confirm.res.status, 200);

    // Sessão antiga revogada + reuso do token rejeitado + nova senha válida
    assert.equal((await apiFetch('/auth/me', { cookie: oldSession.cookie })).res.status, 401);
    const reuse = await apiFetch('/auth/password-reset/confirm', {
      method: 'POST',
      body: { token, newPassword: 'OutraSenhaForte2026' },
    });
    assert.equal(reuse.res.status, 400);
    const relogin = await loginAs('admin2@clinica.example.com', 'NovaSenhaSuperForte2026');
    assert.ok(relogin.cookie.includes('ht_session='));
  });

  it('17. RBAC deny-by-default: recepcionista acessa pacientes (200) mas é bloqueado em prontuário e financeiro (403)', async () => {
    const recep = await loginAs('recepcao@clinica.example.com', 'SenhaForte2026!');
    assert.equal((await apiFetch('/patients', { cookie: recep.cookie })).res.status, 200);
    assert.equal(
      (await apiFetch(`/clinical-records/notes/${clinicalNoteAId}`, { cookie: recep.cookie })).res.status,
      403
    );
    assert.equal((await apiFetch('/finance/accounts', { cookie: recep.cookie })).res.status, 403);
  });

  it('18. isolamento clínico: platform_tech_admin e org_admin sem vínculo assistencial recebem 403 no prontuário; profissional de saúde recebe 200', async () => {
    const tech = await loginAs('suporte@plataforma.example.com', 'SenhaForte2026!');
    const admin = await loginAs('admin1@clinica.example.com', 'SenhaForte2026!');
    const doc = await loginAs('doctor@clinica.example.com', 'SenhaForte2026!');

    assert.equal(
      (await apiFetch(`/clinical-records/notes/${clinicalNoteAId}`, { cookie: tech.cookie })).res.status,
      403
    );
    assert.equal(
      (await apiFetch(`/clinical-records/notes/${clinicalNoteAId}`, { cookie: admin.cookie })).res.status,
      403
    );
    assert.equal(
      (await apiFetch(`/clinical-records/notes/${clinicalNoteAId}`, { cookie: doc.cookie })).res.status,
      200
    );
  });

  it('19. bloqueia escalonamento de privilégios ao criar perfil personalizado acima das próprias permissões', async () => {
    const admin = await loginAs('admin1@clinica.example.com', 'SenhaForte2026!');
    const escalate = await apiFetch('/roles/custom', {
      method: 'POST',
      cookie: admin.cookie,
      csrfToken: admin.csrfToken,
      body: {
        name: 'Perfil Escalonado Ilegal',
        description: 'Tentativa de obter permissão clínica sem possuí-la',
        baseRoleCode: 'receptionist',
        permissions: ['patients.view', 'clinical_records.view'],
      },
    });
    assert.equal(escalate.res.status, 403);

    const validCustom = await apiFetch('/roles/custom', {
      method: 'POST',
      cookie: admin.cookie,
      csrfToken: admin.csrfToken,
      body: {
        name: 'Recepção Sênior',
        description: 'Subconjunto autorizado',
        baseRoleCode: 'receptionist',
        permissions: ['patients.view', 'patients.create', 'agenda.view'],
      },
    });
    assert.equal(validCustom.res.status, 201);
  });

  it('20. protege o último administrador organizacional ativo contra rebaixamento ou suspensão (409)', async () => {
    const admin1 = await loginAs('admin1@clinica.example.com', 'SenhaForte2026!');
    const demoteSecond = await apiFetch(`/memberships/${MEMB_ADMIN_A2}/role`, {
      method: 'PATCH',
      cookie: admin1.cookie,
      csrfToken: admin1.csrfToken,
      body: { roleCode: 'manager' },
    });
    assert.equal(demoteSecond.res.status, 200);

    const demoteLast = await apiFetch(`/memberships/${MEMB_ADMIN_A}/role`, {
      method: 'PATCH',
      cookie: admin1.cookie,
      csrfToken: admin1.csrfToken,
      body: { roleCode: 'manager' },
    });
    assert.equal(demoteLast.res.status, 409);

    const suspendLast = await apiFetch(`/memberships/${MEMB_ADMIN_A}/role`, {
      method: 'PATCH',
      cookie: admin1.cookie,
      csrfToken: admin1.csrfToken,
      body: { roleCode: 'org_admin', membershipStatus: 'suspended' },
    });
    assert.equal(suspendLast.res.status, 409);
  });

  it('21. troca de organização autorizada rotaciona sessão e bloqueia organização não vinculada (403)', async () => {
    const doc = await loginAs('doctor@clinica.example.com', 'SenhaForte2026!');

    const badSwitch = await apiFetch('/auth/switch-organization', {
      method: 'POST',
      cookie: doc.cookie,
      csrfToken: doc.csrfToken,
      body: { organizationId: ORG_C },
    });
    assert.equal(badSwitch.res.status, 403);

    const goodSwitch = await apiFetch('/auth/switch-organization', {
      method: 'POST',
      cookie: doc.cookie,
      csrfToken: doc.csrfToken,
      body: { organizationId: ORG_B },
    });
    assert.equal(goodSwitch.res.status, 200);
    assert.ok(goodSwitch.cookie && goodSwitch.cookie !== doc.cookie);
    assert.equal((await apiFetch('/auth/me', { cookie: doc.cookie })).res.status, 401);
    assert.equal((await apiFetch(`/patients/${patientBId}`, { cookie: goodSwitch.cookie })).res.status, 200);
    assert.equal((await apiFetch(`/patients/${patientAId}`, { cookie: goodSwitch.cookie })).res.status, 404);
  });

  it('22. bloqueia spoofing de organizationId via query string ou body (403)', async () => {
    const doc = await loginAs('doctor@clinica.example.com', 'SenhaForte2026!');
    const spoofQuery = await apiFetch(`/patients?organizationId=${ORG_B}`, { cookie: doc.cookie });
    assert.equal(spoofQuery.res.status, 403);

    const spoofBody = await apiFetch('/patients', {
      method: 'POST',
      cookie: doc.cookie,
      csrfToken: doc.csrfToken,
      body: {
        organizationId: ORG_B,
        fullName: 'Spoof Tenant',
        birthDate: '1990-01-01',
        sex: 'outro',
        phone: '(82) 99999-0000',
      },
    });
    assert.equal(spoofBody.res.status, 403);
  });

  it('23. autorização por objeto cross-tenant retorna 404 para ID pertencente a outra organização', async () => {
    const doc = await loginAs('doctor@clinica.example.com', 'SenhaForte2026!');
    const crossRead = await apiFetch(`/patients/${patientBId}`, { cookie: doc.cookie });
    assert.equal(crossRead.res.status, 404);
  });

  it('24. trilha de auditoria registra eventos críticos sem vazar senhas, hashes, cookies ou corpo clínico', async () => {
    const admin = await loginAs('admin1@clinica.example.com', 'SenhaForte2026!');
    const evRes = await apiFetch('/security/events', { cookie: admin.cookie });
    assert.equal(evRes.res.status, 200);
    const events = evRes.json.data as Array<{ category: string; operation: string; outcome: string }>;
    assert.ok(events.some((e) => e.category === 'authentication'));
    assert.ok(events.some((e) => e.category === 'authorization' && e.outcome === 'denied'));
    assert.ok(events.some((e) => e.category === 'clinical'));
    assert.ok(events.some((e) => e.category === 'tenancy' && e.outcome === 'denied'));

    const serializedAudit = JSON.stringify(events);
    const serializedLogs = capturedLogLines.join('\n');
    for (const secret of [
      'SenhaForte2026!',
      'NovaSenhaSuperForte2026',
      'scrypt$',
      'ht_session=',
      'Evolução sigilosa de teste',
    ]) {
      assert.equal(serializedAudit.includes(secret), false, `Auditoria vazou: ${secret}`);
      assert.equal(serializedLogs.includes(secret), false, `Logs vazaram: ${secret}`);
    }
  });

  it('25. higiene de segredos, cabeçalhos HTTP de segurança e zero variáveis obrigatórias em demo_local', async () => {
    const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
    const activeLines = envExample
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));
    assert.equal(activeLines.length, 0);
    assert.equal(/VITE_.*(SECRET|PASSWORD|DATABASE_URL|TOKEN)/i.test(envExample), false);

    const demoCfg = loadServerConfig({});
    assert.equal(demoCfg.persistenceMode, 'demo_local');
    assert.equal(demoCfg.databaseConnectionAllowed, false);

    const admin = await loginAs('admin1@clinica.example.com', 'SenhaForte2026!');
    const me = await apiFetch('/auth/me', { cookie: admin.cookie });
    assert.equal(me.res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(me.res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(me.res.headers.get('cache-control'), 'no-store');
  });

  it('26. HT-BUG-007 (versão centralizada) e HT-TEC-007 (paginação/busca >100 pacientes e >100 agendamentos por período)', async () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { version: string };
    assert.equal(APP_VERSION, pkg.version);
    assert.equal(APP_VERSION_LABEL, `V${pkg.version}`);

    const admin = await loginAs('admin1@clinica.example.com', 'SenhaForte2026!');
    for (let i = 1; i <= 115; i++) {
      await backend.createPatient(
        { organizationId: ORG_A, clinicId: CLINIC_A },
        {
          fullName: `Paciente Paginacao ${String(i).padStart(3, '0')}`,
          birthDate: '1995-03-10',
          sex: 'nao_informar',
          phone: `(82) 98800-${String(i).padStart(4, '0')}`,
        }
      );
    }
    const page1 = await apiFetch('/patients?page=1&pageSize=25', { cookie: admin.cookie });
    const page5 = await apiFetch('/patients?page=5&pageSize=25', { cookie: admin.cookie });
    const search112 = await apiFetch('/patients?search=Paginacao%20112&page=1&pageSize=10', {
      cookie: admin.cookie,
    });
    assert.equal(page1.res.status, 200);
    assert.equal((page1.json.data as { items: unknown[]; totalItems: number }).items.length, 25);
    assert.ok((page1.json.data as { totalItems: number }).totalItems >= 116);
    assert.ok((page5.json.data as { items: unknown[] }).items.length >= 16);
    assert.equal((search112.json.data as { totalItems: number }).totalItems, 1);

    for (let dayOffset = 0; dayOffset < 22; dayOffset++) {
      const dateStr = `2026-11-${String(dayOffset + 1).padStart(2, '0')}`;
      for (let slot = 0; slot < 5; slot++) {
        const startHour = String(8 + slot).padStart(2, '0');
        await backend.createAppointment(
          { organizationId: ORG_A, clinicId: CLINIC_A },
          {
            patientId: patientAId,
            professionalId: PROF_A,
            date: dateStr,
            startTime: `${startHour}:00`,
            endTime: `${startHour}:30`,
            type: 'consulta',
          }
        );
      }
    }
    const weekRange = await apiFetch(
      '/appointments?dateFrom=2026-11-15&dateTo=2026-11-21&page=1&pageSize=50',
      { cookie: admin.cookie }
    );
    assert.equal(weekRange.res.status, 200);
    assert.equal((weekRange.json.data as { totalItems: number }).totalItems, 35);
    assert.equal((weekRange.json.data as { items: unknown[] }).items.length, 35);
  });
});
