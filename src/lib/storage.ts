import { assertLocalStorageAllowed, isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { RepositoryResult } from '@/src/types/models';

export const APP_STORAGE_KEY = 'healthtech.demo.v0_1_0.store';
export const SESSION_STORAGE_KEY = 'healthtech.demo.v0_1_0.session';
export const MIGRATION_BACKUP_STORAGE_KEY = 'healthtech.demo.migration_backup';
export const CURRENT_SCHEMA_VERSION = '2.16.0' as const;

function assertKeyAllowedInActivePersistenceMode(key: string): void {
  assertLocalStorageAllowed();
  if (key === APP_STORAGE_KEY && isBackendPersistenceMode()) {
    throw new Error(
      'Operação bloqueada entre bases incompatíveis: o acesso à base demonstrativa LocalStorage é proibido quando o modo backend está ativo.'
    );
  }
}

export function safeReadLocalStorage<T>(key: string): RepositoryResult<T | null> {
  try {
    assertKeyAllowedInActivePersistenceMode(key);
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ok: false, error: 'Armazenamento local indisponível neste navegador.' };
    }
    const raw = window.localStorage.getItem(key);
    if (raw === null) {
      return { ok: true, data: null };
    }
    const parsed = JSON.parse(raw) as T;
    return { ok: true, data: parsed };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Erro desconhecido ao ler armazenamento local.';
    return {
      ok: false,
      error: `Falha ao ler dados locais (${message}).`,
    };
  }
}

export function safeWriteLocalStorage<T>(key: string, value: T): RepositoryResult<T> {
  try {
    assertKeyAllowedInActivePersistenceMode(key);
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ok: false, error: 'Armazenamento local indisponível neste navegador.' };
    }
    const serialized = JSON.stringify(value);
    window.localStorage.setItem(key, serialized);
    return { ok: true, data: value };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Erro desconhecido ao gravar armazenamento local.';
    return {
      ok: false,
      error: `Não foi possível salvar os dados localmente (${message}).`,
    };
  }
}

export function safeRemoveLocalStorage(key: string): RepositoryResult<void> {
  try {
    assertKeyAllowedInActivePersistenceMode(key);
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ok: false, error: 'Armazenamento local indisponível neste navegador.' };
    }
    window.localStorage.removeItem(key);
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido ao remover dados.';
    return { ok: false, error: message };
  }
}
