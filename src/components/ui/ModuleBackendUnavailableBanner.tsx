import React from 'react';
import { ServerOff } from 'lucide-react';
import { getPersistenceMode, isBackendPersistenceMode } from '@/src/lib/persistenceMode';

interface ModuleBackendUnavailableBannerProps {
  moduleName: string;
}

/**
 * Aviso estrutural (HT-TEC-008) exibido em módulos que ainda não foram migrados
 * para a API REST v1 quando o aplicativo opera em modo backend_dev ou production.
 * Garante transparência absoluta: nenhuma gravação recorre silenciosamente ao
 * LocalStorage e nenhum registro local é misturado com pacientes remotos.
 */
export function ModuleBackendUnavailableBanner({
  moduleName,
}: ModuleBackendUnavailableBannerProps) {
  const mode = getPersistenceMode();
  if (!isBackendPersistenceMode(mode)) return null;

  return (
    <div
      role="alert"
      className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-start gap-3 text-xs text-amber-950"
    >
      <ServerOff className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
      <div className="space-y-1">
        <p className="font-semibold">
          Módulo {moduleName} indisponível no modo {mode}
        </p>
        <p className="text-amber-900 leading-relaxed">
          Este módulo ainda não foi migrado para a API REST v1 / PostgreSQL. Operações de gravação
          estão explicitamente bloqueadas para evitar mistura entre registros locais e pacientes
          remotos, sem fallback silencioso para LocalStorage. Utilize o modo demonstrativo
          (demo_local) para explorar este módulo com dados fictícios.
        </p>
      </div>
    </div>
  );
}
