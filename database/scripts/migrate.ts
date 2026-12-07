import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { loadLocalEnvFile } from '../../server/src/config/loadEnvFile';

// ============================================================================
// HEALTHTECH — EXECUTOR VERSIONADO DE MIGRATIONS SQL (POSTGRESQL)
// Aplica arquivos `database/migrations/*.sql` em ordem lexical, valida checksum
// SHA-256 de migrations já aplicadas e executa cada arquivo em transação.
// Nunca executa drops ou truncates destrutivos automaticamente.
// ============================================================================

export interface MigrationExecutionResult {
  applied: string[];
  skipped: string[];
}

export async function runPostgresMigrations(connectionString: string): Promise<MigrationExecutionResult> {
  const migrationsDir = path.resolve(process.cwd(), 'database/migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const pool = new Pool({ connectionString });
  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        checksum_sha256 TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const existingRes = await pool.query<{ version: string; checksum_sha256: string }>(
      `SELECT version, checksum_sha256 FROM schema_migrations`
    );
    const existingMap = new Map(
      existingRes.rows.map((r) => [r.version, r.checksum_sha256])
    );

    for (const fileName of files) {
      const version = fileName.split('_')[0];
      const fullPath = path.resolve(migrationsDir, fileName);
      if (!fullPath.startsWith(migrationsDir + path.sep)) {
        throw new Error(`Caminho de migration inválido: ${fileName}`);
      }
      const sql = fs.readFileSync(fullPath, 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');

      const alreadyChecksum = existingMap.get(version);
      if (alreadyChecksum) {
        if (alreadyChecksum !== checksum) {
          throw new Error(
            `Checksum divergente para migration já aplicada (${fileName}). Não altere migrations históricas; crie uma nova migration incremental.`
          );
        }
        skipped.push(fileName);
        continue;
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query(
          `INSERT INTO schema_migrations (version, name, checksum_sha256) VALUES ($1, $2, $3)`,
          [version, fileName, checksum]
        );
        await client.query('COMMIT');
        applied.push(fileName);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end();
  }

  return { applied, skipped };
}

const isMain =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve('database/scripts/migrate.ts');

if (isMain) {
  loadLocalEnvFile();
  const url = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error('Erro: defina DATABASE_ADMIN_URL ou DATABASE_URL para executar migrations.');
    process.exit(1);
  }
  runPostgresMigrations(url)
    .then((res) => {
      console.log(JSON.stringify({ ok: true, ...res }, null, 2));
    })
    .catch((err) => {
      console.error('Falha ao executar migrations:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
