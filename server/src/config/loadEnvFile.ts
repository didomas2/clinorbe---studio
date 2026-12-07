import fs from 'node:fs';
import path from 'node:path';

// ============================================================================
// HEALTHTECH — CARREGAMENTO NATIVO E REPRODUZÍVEL DE ARQUIVOS .env (HT-TEC-006)
// Utiliza exclusivamente o recurso nativo do Node.js 22 (`process.loadEnvFile`),
// sem adicionar dependências externas.
// Regras:
// - Nunca lança erro se o arquivo não existir (preserva `demo_local` sem `.env`).
// - Nunca sobrescreve variáveis já exportadas no shell (comportamento nativo).
// - Separa `.env` (desenvolvimento local) de `.env.test` (testes PostgreSQL)
//   para evitar que o banco de desenvolvimento seja atingido por testes.
// ============================================================================

export interface LoadEnvFileResult {
  loaded: boolean;
  filePath: string;
}

export function loadEnvFileIfPresent(
  fileName: string,
  cwd: string = process.cwd()
): LoadEnvFileResult {
  const resolvedPath = path.resolve(cwd, fileName);
  if (!fs.existsSync(resolvedPath)) {
    return { loaded: false, filePath: resolvedPath };
  }

  const loadEnvFn = (process as NodeJS.Process & { loadEnvFile?: (p?: string) => void })
    .loadEnvFile;
  if (typeof loadEnvFn === 'function') {
    loadEnvFn(resolvedPath);
    return { loaded: true, filePath: resolvedPath };
  }

  // Fallback seguro para runtimes Node compatíveis sem process.loadEnvFile
  const raw = fs.readFileSync(resolvedPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
  return { loaded: true, filePath: resolvedPath };
}

/**
 * Carrega `.env` local para o backend e scripts administrativos (`dev:api`, `db:migrate`,
 * `db:seed`, `db:import-backup`). Nunca deve ser usado pela suíte `test:pg`.
 */
export function loadLocalEnvFile(cwd: string = process.cwd()): LoadEnvFileResult {
  return loadEnvFileIfPresent('.env', cwd);
}

/**
 * Carrega exclusivamente `.env.test` para a suíte real de testes PostgreSQL (`test:pg`),
 * impedindo que credenciais de desenvolvimento (`.env`) sejam reutilizadas em testes.
 */
export function loadTestEnvFile(cwd: string = process.cwd()): LoadEnvFileResult {
  return loadEnvFileIfPresent('.env.test', cwd);
}
