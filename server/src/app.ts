import express, { type Express } from 'express';
import { loadServerConfig, type ServerConfig } from './config/env';
import { createLogger, type StructuredLogger } from './config/logger';
import { createPostgresDatabaseHandle, type DatabaseHandle } from './database/pool';
import { AppError, createErrorHandlerMiddleware } from './middleware/errorHandler';
import { createRequestLoggerMiddleware } from './middleware/requestLogger';
import {
  createTenantContextMiddleware,
  type ServerTenantContextResolver,
} from './middleware/tenantContext';
import {
  InMemoryAuthStore,
  PostgresAuthStore,
  type AuthPersistenceStore,
} from './repositories/authStore';
import type { RelationalBackendAdapter } from './repositories/contracts';
import { createPostgresRelationalBackend } from './repositories/postgres/postgresRepositories';
import { createAuthRouter } from './routes/authRoutes';
import { createHealthRouter } from './routes/healthRoutes';
import { createV1DataRouter } from './routes/v1Routes';
import { createSecurityHeadersMiddleware } from './security/csrfAndCookies';
import {
  CloudflareTurnstileService,
  type TurnstileFetchFn,
  type TurnstileVerifier,
} from './security/turnstileService';
import {
  AuthService,
  type AuthSessionPolicyConfig,
  type EmailDeliveryAdapter,
} from './services/authService';

export interface CreateAppOptions {
  config?: ServerConfig;
  logger?: StructuredLogger;
  db?: DatabaseHandle;
  backend?: RelationalBackendAdapter;
  authStore?: AuthPersistenceStore;
  authService?: AuthService;
  authPolicy?: Partial<AuthSessionPolicyConfig>;
  emailAdapter?: EmailDeliveryAdapter;
  turnstileVerifier?: TurnstileVerifier;
  turnstileFetch?: TurnstileFetchFn;
  nowProvider?: () => Date;
  testContextResolver?: ServerTenantContextResolver;
}

export interface HealthTechBackendApp {
  app: Express;
  config: ServerConfig;
  logger: StructuredLogger;
  db: DatabaseHandle;
  authService?: AuthService;
}

export function createHealthTechApp(options: CreateAppOptions = {}): HealthTechBackendApp {
  const config = options.config ?? loadServerConfig();
  const logger = options.logger ?? createLogger(config.logLevel);
  const db = options.db ?? createPostgresDatabaseHandle(config, logger);
  const backend: RelationalBackendAdapter =
    options.backend ?? createPostgresRelationalBackend(db);

  // Resolve AuthService apenas quando há store explícito (testes) ou banco configurado
  let authService: AuthService | undefined = options.authService;
  if (!authService) {
    let resolvedAuthStore: AuthPersistenceStore | undefined = options.authStore;
    if (!resolvedAuthStore && db.configured) {
      resolvedAuthStore = new PostgresAuthStore(db);
    } else if (
      !resolvedAuthStore &&
      config.nodeEnv === 'test' &&
      backend.engine === 'in_memory_test_only'
    ) {
      resolvedAuthStore = new InMemoryAuthStore();
    }

    if (resolvedAuthStore) {
      const turnstileVerifier: TurnstileVerifier =
        options.turnstileVerifier ??
        new CloudflareTurnstileService({
          nodeEnv: config.nodeEnv,
          config: config.turnstile,
          replayStore: resolvedAuthStore,
          logger,
          fetchImpl: options.turnstileFetch,
          nowProvider: options.nowProvider,
        });

      authService = new AuthService({
        store: resolvedAuthStore,
        logger,
        policy: options.authPolicy,
        emailAdapter: options.emailAdapter,
        turnstileVerifier,
        nowProvider: options.nowProvider,
      });
    }
  }

  const app = express();
  app.disable('x-powered-by');

  // Cabeçalhos HTTP de segurança (nosniff, Referrer-Policy, CSP API, no-store em auth/security, HSTS em prod)
  app.use(createSecurityHeadersMiddleware(config));

  // CORS restrito a origens explicitamente configuradas (nunca wildcard '*'), com credenciais para cookie HttpOnly
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && config.corsAllowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type,If-Match,Idempotency-Key,X-Requested-With,X-CSRF-Token'
      );
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(createRequestLoggerMiddleware(logger));

  // Disponibiliza authService na requisição para registro de auditoria de autorização e acesso clínico
  if (authService) {
    const boundAuthService = authService;
    app.use((req, _res, next) => {
      req.authService = boundAuthService;
      next();
    });
  }

  const backendEngine =
    backend.engine === 'in_memory_test_only'
      ? 'in_memory_test_only'
      : db.configured
        ? 'postgresql'
        : 'unconfigured';

  // Endpoints de saúde e prontidão (sem dados clínicos ou PII)
  app.use('/api/v1', createHealthRouter(config, db, backendEngine));

  // Endpoints de autenticação, sessões, recuperação de senha, MFA e gestão de papéis/auditoria
  if (authService) {
    app.use('/api/v1', createAuthRouter(authService, config));
  }

  // Endpoints de dados protegidos por sessão autenticada + CSRF + contexto de tenant controlado no servidor + RBAC
  const tenantGuard = createTenantContextMiddleware(
    config,
    options.testContextResolver,
    authService
  );
  app.use('/api/v1', tenantGuard, createV1DataRouter(backend, config.persistenceMode));

  // Fallback 404 JSON padronizado
  app.use((_req, _res, next) => {
    next(
      new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Endpoint não encontrado.',
      })
    );
  });

  app.use(createErrorHandlerMiddleware(logger, config.persistenceMode));

  return { app, config, logger, db, authService };
}
