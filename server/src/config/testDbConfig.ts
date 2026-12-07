// ============================================================================
// HEALTHTECH — ISOLAMENTO ESTRITO DO BANCO DE TESTES POSTGRESQL (HT-TEC-005)
// Garante que a suíte real contra PostgreSQL:
// 1. Utilize `TEST_DATABASE_ADMIN_URL` (migrations/seeds) e `TEST_DATABASE_URL`
//    (conexão de aplicação sem SUPERUSER e sem BYPASSRLS), nunca `DATABASE_ADMIN_URL`.
// 2. Aponte exclusivamente para um banco dedicado de testes (`*_test`, ex. `healthtech_test`).
// 3. Rejeite qualquer configuração que aponte para produção, desenvolvimento ou bancos distintos.
// ============================================================================

export interface ValidatedPostgresTestConfig {
  status: 'ready';
  testAppUrl: string;
  testAdminUrl: string;
  databaseName: string;
  host: string;
  port: string;
}

export interface SkippedPostgresTestConfig {
  status: 'skip';
  reason: string;
}

export type PostgresTestConfigResult = ValidatedPostgresTestConfig | SkippedPostgresTestConfig;

const LOOPBACK_TEST_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', 'postgres']);

function parsePgConnectionUrl(rawUrl: string, varName: string): {
  url: string;
  host: string;
  port: string;
  databaseName: string;
  username: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${varName} malformada. Utilize postgres://usuario:senha@127.0.0.1:5432/healthtech_test.`);
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(`${varName} deve usar protocolo postgres:// ou postgresql://.`);
  }

  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!parsed.hostname || !databaseName) {
    throw new Error(`${varName} deve informar host e nome do banco (ex.: healthtech_test).`);
  }

  return {
    url: rawUrl,
    host: parsed.hostname.toLowerCase(),
    port: parsed.port || '5432',
    databaseName,
    username: decodeURIComponent(parsed.username || ''),
  };
}

function isProductionLikeName(value: string): boolean {
  return /(^|[-_.])(prod|production|prd|live|clinica_real)($|[-_.])/i.test(value);
}

/**
 * Valida rigorosamente a separação entre banco de desenvolvimento, produção e testes.
 * - Retorna `{ status: 'skip' }` SOMENTE quando nenhuma variável de teste foi informada.
 * - Lança erro explícito quando há configuração parcial, insegura ou apontando para dev/prod.
 */
export function validatePostgresTestConfig(
  env: NodeJS.ProcessEnv = process.env
): PostgresTestConfigResult {
  const rawTestApp = env.TEST_DATABASE_URL?.trim();
  const rawTestAdmin = env.TEST_DATABASE_ADMIN_URL?.trim();

  if (!rawTestApp && !rawTestAdmin) {
    return {
      status: 'skip',
      reason:
        'PostgreSQL local de testes não configurado (defina TEST_DATABASE_URL e TEST_DATABASE_ADMIN_URL apontando para healthtech_test em .env.test ou no shell).',
    };
  }

  if (env.NODE_ENV === 'production') {
    throw new Error(
      'Bloqueio de segurança (HT-TEC-005): a suíte de testes PostgreSQL é proibida com NODE_ENV=production.'
    );
  }

  if (!rawTestApp) {
    throw new Error(
      'Configuração incompleta (HT-TEC-005): TEST_DATABASE_URL (role de aplicação sem SUPERUSER/BYPASSRLS) é obrigatória quando TEST_DATABASE_ADMIN_URL está definida.'
    );
  }

  if (!rawTestAdmin) {
    throw new Error(
      'Configuração incompleta (HT-TEC-005): TEST_DATABASE_ADMIN_URL dedicada ao banco de testes é obrigatória; a suíte recusa reutilizar DATABASE_ADMIN_URL de desenvolvimento.'
    );
  }

  const appConn = parsePgConnectionUrl(rawTestApp, 'TEST_DATABASE_URL');
  const adminConn = parsePgConnectionUrl(rawTestAdmin, 'TEST_DATABASE_ADMIN_URL');

  // Rejeita bancos ou hosts com indicativo de produção
  if (
    isProductionLikeName(appConn.databaseName) ||
    isProductionLikeName(appConn.host) ||
    isProductionLikeName(adminConn.databaseName) ||
    isProductionLikeName(adminConn.host)
  ) {
    throw new Error(
      'Bloqueio de segurança (HT-TEC-005): configuração de teste rejeitada por apontar para ambiente com identificador de produção.'
    );
  }

  // Exige host estritamente local (nenhum banco remoto permitido nesta fase)
  if (!LOOPBACK_TEST_HOSTS.has(appConn.host) || !LOOPBACK_TEST_HOSTS.has(adminConn.host)) {
    throw new Error(
      `Bloqueio de segurança (HT-TEC-005): testes devem executar apenas contra PostgreSQL local (${Array.from(LOOPBACK_TEST_HOSTS).join(', ')}). Recebido: ${appConn.host} / ${adminConn.host}.`
    );
  }

  // Exige sufixo `_test` no nome do banco (ex.: healthtech_test)
  if (!appConn.databaseName.toLowerCase().endsWith('_test')) {
    throw new Error(
      `Bloqueio de segurança (HT-TEC-005): TEST_DATABASE_URL deve apontar para um banco exclusivo de testes terminado em "_test" (ex.: healthtech_test). Recebido: "${appConn.databaseName}".`
    );
  }

  // Exige que ambas as URLs apontem exatamente para o mesmo banco e endpoint local
  if (
    appConn.databaseName !== adminConn.databaseName ||
    appConn.host !== adminConn.host ||
    appConn.port !== adminConn.port
  ) {
    throw new Error(
      `Configuração incompatível (HT-TEC-005): TEST_DATABASE_URL (${appConn.host}:${appConn.port}/${appConn.databaseName}) e TEST_DATABASE_ADMIN_URL (${adminConn.host}:${adminConn.port}/${adminConn.databaseName}) devem apontar para o mesmo banco de testes.`
    );
  }

  // Garante isolamento explícito em relação às URLs de desenvolvimento, caso presentes no ambiente
  const devUrls = [env.DATABASE_URL?.trim(), env.DATABASE_ADMIN_URL?.trim()].filter(
    (u): u is string => Boolean(u)
  );
  for (const devUrl of devUrls) {
    try {
      const devConn = parsePgConnectionUrl(devUrl, 'DATABASE_URL');
      const sameTarget =
        devConn.host === appConn.host &&
        devConn.port === appConn.port &&
        devConn.databaseName === appConn.databaseName;
      if (sameTarget) {
        throw new Error(
          `Bloqueio de segurança (HT-TEC-005): o banco de testes ("${appConn.databaseName}") coincide com o banco de desenvolvimento configurado. Utilize um banco separado (ex.: healthtech_test).`
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('HT-TEC-005')) {
        throw err;
      }
    }
  }

  return {
    status: 'ready',
    testAppUrl: appConn.url,
    testAdminUrl: adminConn.url,
    databaseName: appConn.databaseName,
    host: appConn.host,
    port: appConn.port,
  };
}
