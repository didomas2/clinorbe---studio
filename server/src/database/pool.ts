import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import type { ServerConfig } from '../config/env';
import type { StructuredLogger } from '../config/logger';
import { isValidUuid } from '../../../shared/deterministicUuid';

// ============================================================================
// HEALTHTECH — CONEXÃO POSTGRESQL E TRANSAÇÕES COM CONTEXTO DE TENANT (RLS)
// Estratégia única de acesso ao banco: SQL explícito e parametrizado via `pg`.
// Toda operação pertencente a um tenant define `app.current_organization_id`
// localmente na transação via `set_config(..., true)`, garantindo isolamento
// por Row-Level Security (RLS) quando conectada com role sem BYPASSRLS.
// ============================================================================

export type IsolationLevel = 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE';

export interface DatabaseHandle {
  readonly configured: boolean;
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
  withTenantTransaction<T>(
    organizationId: string,
    fn: (client: PoolClient) => Promise<T>,
    options?: { isolationLevel?: IsolationLevel; actorUserId?: string }
  ): Promise<T>;
  checkReadiness(): Promise<{ configured: boolean; connected: boolean }>;
  close(): Promise<void>;
}

export function createPostgresDatabaseHandle(
  config: Pick<
    ServerConfig,
    'databaseUrl' | 'databasePoolMax' | 'databaseStatementTimeoutMs' | 'databaseIdleTimeoutMs'
  > &
    Partial<Pick<ServerConfig, 'persistenceMode' | 'databaseConnectionAllowed'>>,
  logger: StructuredLogger
): DatabaseHandle {
  const connectionAllowed =
    config.persistenceMode !== 'demo_local' &&
    config.databaseConnectionAllowed !== false &&
    Boolean(config.databaseUrl);

  if (!connectionAllowed || !config.databaseUrl) {
    return {
      configured: false,
      async query() {
        throw new Error(
          config.persistenceMode === 'demo_local'
            ? 'Conexão PostgreSQL desativada no modo demonstrativo (demo_local).'
            : 'PostgreSQL não configurado (DATABASE_URL ausente).'
        );
      },
      async withTenantTransaction() {
        throw new Error(
          config.persistenceMode === 'demo_local'
            ? 'Conexão PostgreSQL desativada no modo demonstrativo (demo_local).'
            : 'PostgreSQL não configurado (DATABASE_URL ausente).'
        );
      },
      async checkReadiness() {
        return { configured: false, connected: false };
      },
      async close() {
        return;
      },
    };
  }

  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: config.databasePoolMax,
    idleTimeoutMillis: config.databaseIdleTimeoutMs,
    statement_timeout: config.databaseStatementTimeoutMs,
    application_name: 'healthtech-api',
  });

  pool.on('error', (err) => {
    logger.error('database.pool.error', {
      code: (err as { code?: string }).code ?? 'UNKNOWN',
    });
  });

  return {
    configured: true,

    async query<T extends QueryResultRow = QueryResultRow>(
      sql: string,
      params: unknown[] = []
    ): Promise<QueryResult<T>> {
      return pool.query<T>(sql, params);
    },

    async withTenantTransaction<T>(
      organizationId: string,
      fn: (client: PoolClient) => Promise<T>,
      options?: { isolationLevel?: IsolationLevel; actorUserId?: string }
    ): Promise<T> {
      if (!isValidUuid(organizationId)) {
        throw new Error('Contexto de organização inválido para transação relacional.');
      }

      const client = await pool.connect();
      const isolation = options?.isolationLevel ?? 'READ COMMITTED';

      try {
        await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
        // Define o tenant apenas para o escopo da transação atual (is_local = true)
        await client.query(`SELECT set_config('app.current_organization_id', $1, true)`, [
          organizationId,
        ]);
        if (options?.actorUserId && isValidUuid(options.actorUserId)) {
          await client.query(`SELECT set_config('app.current_actor_user_id', $1, true)`, [
            options.actorUserId,
          ]);
        }

        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          logger.error('database.transaction.rollback_failed', {
            code: (rollbackError as { code?: string }).code ?? 'UNKNOWN',
          });
        }
        throw error;
      } finally {
        client.release();
      }
    },

    async checkReadiness(): Promise<{ configured: boolean; connected: boolean }> {
      try {
        await pool.query('SELECT 1 AS ok');
        return { configured: true, connected: true };
      } catch {
        return { configured: true, connected: false };
      }
    },

    async close(): Promise<void> {
      await pool.end();
    },
  };
}
