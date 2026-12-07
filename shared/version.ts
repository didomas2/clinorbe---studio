// ============================================================================
// HEALTHTECH — FONTE CENTRAL DE VERSIONAMENTO (HT-BUG-007 / V0.9.0+)
// Mantém separação explícita entre:
// - APP_VERSION: versão da aplicação (sincronizada com package.json)
// - DATA_SCHEMA_VERSION: versão do esquema de persistência local demonstrativa
// Nunca altere versões históricas armazenadas em registros/backups anteriores.
// ============================================================================

import packageJson from '../package.json';

export const APP_VERSION: string = packageJson.version;
export const APP_VERSION_LABEL = `V${APP_VERSION}`;
export const DATA_SCHEMA_VERSION = '2.16.0';
