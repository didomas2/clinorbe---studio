import type { PersistenceMode } from '@/shared/apiContracts';

// ============================================================================
// HEALTHTECH — CONFIGURAÇÃO EXPLÍCITA DE MODO DE PERSISTÊNCIA (015-A / 015-G)
// Regras invioláveis:
// 1. Diferencia explicitamente `demo_local`, `backend_dev` e `production`.
// 2. Modo `production` NUNCA utiliza LocalStorage como fallback silencioso.
// 3. Nenhuma operação mistura dados de LocalStorage e Backend na mesma transação.
// ============================================================================

export type ModulePersistenceTarget = 'local_storage_demo' | 'backend_api_v1' | 'blocked_requires_backend';

export interface ModulePersistenceEntry {
  moduleKey: string;
  label: string;
  targetInDemoLocal: ModulePersistenceTarget;
  targetInBackendDev: ModulePersistenceTarget;
  targetInProduction: ModulePersistenceTarget;
}

export const MODULE_PERSISTENCE_MATRIX: readonly ModulePersistenceEntry[] = [
  {
    moduleKey: 'organizations_clinics_professionals',
    label: 'Organizações, Clínicas e Profissionais',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'backend_api_v1',
    targetInProduction: 'backend_api_v1',
  },
  {
    moduleKey: 'patients',
    label: 'Pacientes (Fluxo Vertical)',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'backend_api_v1',
    targetInProduction: 'backend_api_v1',
  },
  {
    moduleKey: 'appointments_availabilities',
    label: 'Agenda e Disponibilidade (Fluxo Vertical)',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'backend_api_v1',
    targetInProduction: 'backend_api_v1',
  },
  {
    moduleKey: 'clinical_records',
    label: 'Prontuário Clínico Demonstrativo',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'local_storage_demo',
    targetInProduction: 'blocked_requires_backend',
  },
  {
    moduleKey: 'treatment_plans',
    label: 'Planos de Tratamento e Procedimentos',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'local_storage_demo',
    targetInProduction: 'blocked_requires_backend',
  },
  {
    moduleKey: 'finance',
    label: 'Gestão Financeira',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'local_storage_demo',
    targetInProduction: 'blocked_requires_backend',
  },
  {
    moduleKey: 'pricing',
    label: 'Precificação, Custos e Rentabilidade',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'local_storage_demo',
    targetInProduction: 'blocked_requires_backend',
  },
  {
    moduleKey: 'surgeries',
    label: 'Gestão Cirúrgica e Pós-Operatório',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'local_storage_demo',
    targetInProduction: 'blocked_requires_backend',
  },
  {
    moduleKey: 'inventory',
    label: 'Estoque, Compras e Fornecedores',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'local_storage_demo',
    targetInProduction: 'blocked_requires_backend',
  },
  {
    moduleKey: 'crm',
    label: 'CRM e Gestão Comercial',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'local_storage_demo',
    targetInProduction: 'blocked_requires_backend',
  },
  {
    moduleKey: 'analytics',
    label: 'Inteligência Gerencial e Relatórios',
    targetInDemoLocal: 'local_storage_demo',
    targetInBackendDev: 'local_storage_demo',
    targetInProduction: 'blocked_requires_backend',
  },
];

export const PUBLIC_FRONTEND_DEFAULTS = {
  persistenceMode: 'demo_local' as PersistenceMode,
  apiBaseUrl: 'http://127.0.0.1:3001/api/v1',
  apiTimeoutMs: 10000,
} as const;

let overrideModeForTests: PersistenceMode | null = null;

export function setPersistenceModeOverrideForTests(mode: PersistenceMode | null): void {
  overrideModeForTests = mode;
}

export function getPersistenceMode(): PersistenceMode {
  if (overrideModeForTests) {
    return overrideModeForTests;
  }
  const envMode =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_APP_PERSISTENCE_MODE as string | undefined)
      : undefined;

  if (envMode === 'backend_dev' || envMode === 'production' || envMode === 'demo_local') {
    return envMode;
  }
  return PUBLIC_FRONTEND_DEFAULTS.persistenceMode;
}

export function getApiBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;
  return (raw && raw.trim()) || PUBLIC_FRONTEND_DEFAULTS.apiBaseUrl;
}

export function getApiTimeoutMs(): number {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? Number(import.meta.env.VITE_API_TIMEOUT_MS)
      : NaN;
  return Number.isInteger(raw) && raw >= 500 && raw <= 60000
    ? raw
    : PUBLIC_FRONTEND_DEFAULTS.apiTimeoutMs;
}

export function isBackendPersistenceMode(mode: PersistenceMode = getPersistenceMode()): boolean {
  return mode === 'backend_dev' || mode === 'production';
}

export function isProductionPersistenceMode(mode: PersistenceMode = getPersistenceMode()): boolean {
  return mode === 'production';
}

/**
 * Garante que:
 * 1. O modo `production` jamais recorra silenciosamente ao LocalStorage.
 * 2. No modo `backend_dev`, módulos explicitamente direcionados à API v1
 *    jamais façam fallback silencioso para LocalStorage.
 */
export function assertLocalStorageAllowed(moduleKey?: string): void {
  const mode = getPersistenceMode();
  if (mode === 'production') {
    throw new Error(
      'Acesso ao LocalStorage bloqueado: o modo production proíbe substituir o banco relacional por armazenamento local.'
    );
  }
  if (mode === 'backend_dev' && moduleKey) {
    const entry = MODULE_PERSISTENCE_MATRIX.find((item) => item.moduleKey === moduleKey);
    if (entry && entry.targetInBackendDev === 'backend_api_v1') {
      throw new Error(
        `Fallback silencioso para LocalStorage bloqueado: o módulo "${entry.label}" exige backend ativo no modo backend_dev.`
      );
    }
  }
}

/**
 * HT-TEC-004: Bloqueia operações de gravação de módulos ainda não migrados
 * quando o modo backend (`backend_dev` ou `production`) está ativo, impedindo
 * criar registros locais vinculados a pacientes/agendamentos remotos de forma
 * inconsistente ou misturar bases distintas.
 */
export function getIncompatibleCrossModuleWriteError(moduleKey: string): string | null {
  const mode = getPersistenceMode();
  if (mode === 'demo_local') {
    return null;
  }
  const entry = MODULE_PERSISTENCE_MATRIX.find((item) => item.moduleKey === moduleKey);
  const label = entry?.label ?? moduleKey;
  if (mode === 'production') {
    return `Operação bloqueada no modo production: o módulo "${label}" ainda não está migrado para o backend relacional e não pode gravar em LocalStorage.`;
  }
  if (!entry || entry.targetInBackendDev !== 'backend_api_v1') {
    return `Operação bloqueada entre bases incompatíveis: no modo backend_dev, o módulo "${label}" ainda é local e não pode criar ou alterar registros vinculados a pacientes, profissionais ou agendamentos do backend remoto.`;
  }
  return null;
}

export function getPersistenceModeLabel(mode: PersistenceMode = getPersistenceMode()): string {
  if (mode === 'backend_dev') return 'Desenvolvimento com Backend Local (API REST v1)';
  if (mode === 'production') return 'Produção (Backend Obrigatório — LocalStorage bloqueado)';
  return 'Modo Demonstrativo Local (LocalStorage)';
}
