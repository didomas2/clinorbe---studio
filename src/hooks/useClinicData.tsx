import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { APP_STORAGE_KEY } from '@/src/lib/storage';
import { ClinicDataSnapshot } from '@/src/repositories/contracts';
import { clinicService } from '@/src/services/clinicService';

interface ClinicDataContextValue {
  snapshot: ClinicDataSnapshot | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  resetDemoData: () => Promise<boolean>;
}

const ClinicDataContext = createContext<ClinicDataContextValue | undefined>(undefined);

export function ClinicDataProvider({
  children,
  initialSnapshot = null,
}: {
  children: React.ReactNode;
  initialSnapshot?: ClinicDataSnapshot | null;
}) {
  const [snapshot, setSnapshot] = useState<ClinicDataSnapshot | null>(initialSnapshot);
  const [loading, setLoading] = useState<boolean>(initialSnapshot === null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const res = await clinicService.loadSnapshot();
    if (res.ok && res.data) {
      setSnapshot(res.data);
      setError(null);
    } else {
      setError(res.error ?? 'Falha ao carregar os dados demonstrativos.');
    }
    setLoading(false);
  }, []);

  const resetDemoData = useCallback(async (): Promise<boolean> => {
    const res = await clinicService.resetDemoData();
    if (res.ok && res.data) {
      setSnapshot(res.data);
      setError(null);
      return true;
    }
    setError(res.error ?? 'Falha ao restaurar os dados demonstrativos.');
    return false;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (typeof window === 'undefined' || isBackendPersistenceMode()) return;
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key === APP_STORAGE_KEY) {
        void refresh();
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [refresh]);

  return (
    <ClinicDataContext.Provider value={{ snapshot, loading, error, refresh, resetDemoData }}>
      {children}
    </ClinicDataContext.Provider>
  );
}

export function useClinicData(): ClinicDataContextValue {
  const ctx = useContext(ClinicDataContext);
  if (!ctx) {
    throw new Error('useClinicData deve ser usado dentro de ClinicDataProvider.');
  }
  return ctx;
}
