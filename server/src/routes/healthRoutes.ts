import { Router } from 'express';
import type {
  ApiSuccessResponse,
  BackendHealthStatus,
  BackendReadinessStatus,
} from '../../../shared/apiContracts';
import type { ServerConfig } from '../config/env';
import type { DatabaseHandle } from '../database/pool';

export function createHealthRouter(
  config: ServerConfig,
  db: DatabaseHandle,
  backendEngine: 'postgresql' | 'in_memory_test_only' | 'unconfigured'
): Router {
  const router = Router();

  router.get('/health', (req, res) => {
    const payload: ApiSuccessResponse<BackendHealthStatus> = {
      ok: true,
      data: {
        status: 'ok',
        appVersion: config.appVersion,
        apiVersion: 'v1',
        environment: config.nodeEnv,
        persistenceMode: config.persistenceMode,
        dataApiEnabled: config.dataApiEnabled,
        authMode: config.dataApiEnabled ? 'unauthenticated_dev_guard' : 'pending_package_016',
        timestamp: new Date().toISOString(),
      },
      meta: {
        requestId: req.requestId,
        timestamp: new Date().toISOString(),
        apiVersion: 'v1',
        persistenceMode: config.persistenceMode,
      },
    };
    res.status(200).json(payload);
  });

  router.get('/ready', async (req, res) => {
    const dbCheck =
      backendEngine === 'in_memory_test_only'
        ? { configured: true, connected: true }
        : await db.checkReadiness();

    const ready =
      backendEngine === 'in_memory_test_only'
        ? true
        : config.persistenceMode === 'demo_local'
          ? true
          : dbCheck.configured && dbCheck.connected;

    const payload: ApiSuccessResponse<BackendReadinessStatus> = {
      ok: true,
      data: {
        ready,
        database: {
          configured: dbCheck.configured,
          connected: dbCheck.connected,
          engine: backendEngine,
        },
        timestamp: new Date().toISOString(),
      },
      meta: {
        requestId: req.requestId,
        timestamp: new Date().toISOString(),
        apiVersion: 'v1',
        persistenceMode: config.persistenceMode,
      },
    };
    res.status(ready ? 200 : 503).json(payload);
  });

  return router;
}
