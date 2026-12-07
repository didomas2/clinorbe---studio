import {
  MIGRATION_BACKUP_STORAGE_KEY,
  safeReadLocalStorage,
  safeRemoveLocalStorage,
  safeWriteLocalStorage,
} from '@/src/lib/storage';
import type {
  ClinicStoreRepository,
  SafetyBackupRepository,
  SafetyBackupSnapshotPayload,
  SessionRepository,
} from '@/src/repositories/contracts';
import {
  ACCEPTED_SCHEMA_VERSIONS,
  clinicStoreRepository as defaultLocalStoreRepository,
  sessionRepository as defaultLocalSessionRepository,
} from '@/src/repositories/localStorageRepository';
import type { DemoSession, RepositoryResult, StorageSchemaV1 } from '@/src/types/models';

// ============================================================================
// HEALTHTECH — ADAPTADOR CENTRAL DE PERSISTÊNCIA (INCREMENTO 014-A.5, V0.7.12)
// Ponto único de resolução de repositórios para os serviços de domínio e contextos.
// No protótipo atual delega ao LocalStorage; preparado para substituição futura
// por adaptadores HTTP/API e banco relacional sem acoplar serviços ao LocalStorage.
// ============================================================================

const defaultLocalSafetyBackupRepository: SafetyBackupRepository = {
  async writeSafetyBackup(
    payload: SafetyBackupSnapshotPayload
  ): Promise<RepositoryResult<SafetyBackupSnapshotPayload>> {
    return safeWriteLocalStorage(MIGRATION_BACKUP_STORAGE_KEY, payload);
  },
  async readSafetyBackup(): Promise<RepositoryResult<SafetyBackupSnapshotPayload | null>> {
    return safeReadLocalStorage<SafetyBackupSnapshotPayload>(MIGRATION_BACKUP_STORAGE_KEY);
  },
  async clearSafetyBackup(): Promise<RepositoryResult<void>> {
    return safeRemoveLocalStorage(MIGRATION_BACKUP_STORAGE_KEY);
  },
};

let activeStoreRepository: ClinicStoreRepository = defaultLocalStoreRepository;
let activeSessionRepository: SessionRepository = defaultLocalSessionRepository;
let activeSafetyBackupRepository: SafetyBackupRepository = defaultLocalSafetyBackupRepository;

export { ACCEPTED_SCHEMA_VERSIONS };

/**
 * Permite injetar implementações alternativas de repositório (ex.: futura API HTTP
 * autenticada ou dublê em memória em testes automatizados).
 */
export function configurePersistenceAdapters(adapters: {
  storeRepository?: ClinicStoreRepository;
  sessionRepository?: SessionRepository;
  safetyBackupRepository?: SafetyBackupRepository;
}): void {
  if (adapters.storeRepository) {
    activeStoreRepository = adapters.storeRepository;
  }
  if (adapters.sessionRepository) {
    activeSessionRepository = adapters.sessionRepository;
  }
  if (adapters.safetyBackupRepository) {
    activeSafetyBackupRepository = adapters.safetyBackupRepository;
  }
}

/**
 * Restaura os adaptadores padrão do protótipo (LocalStorage).
 */
export function resetPersistenceAdapters(): void {
  activeStoreRepository = defaultLocalStoreRepository;
  activeSessionRepository = defaultLocalSessionRepository;
  activeSafetyBackupRepository = defaultLocalSafetyBackupRepository;
}

export const clinicStoreRepository: ClinicStoreRepository = {
  initializeIfEmpty(): Promise<RepositoryResult<StorageSchemaV1>> {
    return activeStoreRepository.initializeIfEmpty();
  },
  getStore(): Promise<RepositoryResult<StorageSchemaV1>> {
    return activeStoreRepository.getStore();
  },
  saveStore(store: StorageSchemaV1): Promise<RepositoryResult<StorageSchemaV1>> {
    return activeStoreRepository.saveStore(store);
  },
  resetDemoStore(): Promise<RepositoryResult<StorageSchemaV1>> {
    return activeStoreRepository.resetDemoStore();
  },
};

export const sessionRepository: SessionRepository = {
  getSession(): Promise<RepositoryResult<DemoSession | null>> {
    return activeSessionRepository.getSession();
  },
  saveSession(session: DemoSession): Promise<RepositoryResult<DemoSession>> {
    return activeSessionRepository.saveSession(session);
  },
  clearSession(): Promise<RepositoryResult<void>> {
    return activeSessionRepository.clearSession();
  },
};

export const safetyBackupRepository: SafetyBackupRepository = {
  writeSafetyBackup(
    payload: SafetyBackupSnapshotPayload
  ): Promise<RepositoryResult<SafetyBackupSnapshotPayload>> {
    return activeSafetyBackupRepository.writeSafetyBackup(payload);
  },
  readSafetyBackup(): Promise<RepositoryResult<SafetyBackupSnapshotPayload | null>> {
    if (activeSafetyBackupRepository.readSafetyBackup) {
      return activeSafetyBackupRepository.readSafetyBackup();
    }
    return Promise.resolve({ ok: true, data: null });
  },
  clearSafetyBackup(): Promise<RepositoryResult<void>> {
    if (activeSafetyBackupRepository.clearSafetyBackup) {
      return activeSafetyBackupRepository.clearSafetyBackup();
    }
    return Promise.resolve({ ok: true });
  },
};
