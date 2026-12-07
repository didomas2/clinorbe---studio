import fs from 'node:fs';
import path from 'node:path';
import { loadLocalEnvFile } from '../../server/src/config/loadEnvFile';
import { createLogger } from '../../server/src/config/logger';
import { createPostgresDatabaseHandle } from '../../server/src/database/pool';
import { runDemoBackupImportPipeline } from '../../server/src/services/backupImportService';

// ============================================================================
// HEALTHTECH — CLI DE IMPORTAÇÃO DE BACKUP DEMONSTRATIVO LOCAL (10 ETAPAS)
// Uso:
//   Dry-run (padrão seguro, sem escrita):
//     npx tsx database/scripts/importBackupCli.ts ./caminho/backup.json
//   Importação transacional confirmada (somente dados fictícios):
//     DATABASE_URL=postgres://... npx tsx database/scripts/importBackupCli.ts ./caminho/backup.json --confirm
// ============================================================================

async function main(): Promise<void> {
  loadLocalEnvFile();
  const args = process.argv.slice(2);
  const fileArg = args.find((a) => !a.startsWith('--'));
  const confirmImport = args.includes('--confirm');

  if (!fileArg) {
    console.error(
      'Uso: npx tsx database/scripts/importBackupCli.ts <arquivo-backup.json> [--confirm]'
    );
    process.exit(1);
  }

  const resolvedPath = path.resolve(process.cwd(), fileArg);
  if (!resolvedPath.startsWith(process.cwd() + path.sep)) {
    console.error('Erro: informe um caminho de arquivo dentro do diretório do projeto.');
    process.exit(1);
  }

  const rawPayload = fs.readFileSync(resolvedPath, 'utf8');
  const logger = createLogger('warn');
  const db = createPostgresDatabaseHandle(
    {
      databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
      databasePoolMax: 5,
      databaseStatementTimeoutMs: 30000,
      databaseIdleTimeoutMs: 10000,
    },
    logger
  );

  try {
    const report = await runDemoBackupImportPipeline({
      rawPayload,
      confirmImport,
      db: confirmImport ? db : undefined,
    });
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  } finally {
    await db.close();
  }
}

void main();
