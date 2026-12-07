import { createHealthTechApp } from './app';
import { loadLocalEnvFile } from './config/loadEnvFile';

// ============================================================================
// HEALTHTECH — PONTO DE ENTRADA DO BACKEND LOCAL (NODE.JS + EXPRESS + PG)
// Carrega `.env` localmente via recurso nativo do Node.js 22 (se existir),
// sem exigir `.env` no modo demonstrativo (`demo_local`).
// Por padrão, escuta estritamente em 127.0.0.1:3001 com endpoints de dados
// desabilitados até configuração explícita de desenvolvimento local ou Pacote 016.
// ============================================================================

loadLocalEnvFile();
const { app, config, logger, db } = createHealthTechApp();

const server = app.listen(config.apiPort, config.apiHost, () => {
  logger.info('server.started', {
    host: config.apiHost,
    port: config.apiPort,
    nodeEnv: config.nodeEnv,
    persistenceMode: config.persistenceMode,
    dataApiEnabled: config.dataApiEnabled,
    databaseConfigured: db.configured,
  });
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('server.shutdown.initiated', { signal });

  server.close(async () => {
    try {
      await db.close();
      logger.info('server.shutdown.completed', { signal });
      process.exit(0);
    } catch {
      logger.error('server.shutdown.db_close_error', { signal });
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
