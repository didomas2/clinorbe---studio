// ============================================================================
// HEALTHTECH — LOGGER ESTRUTURADO COM REDAÇÃO AUTOMÁTICA DE DADOS SENSÍVEIS
// Registra exclusivamente eventos técnicos; nunca registra dados clínicos,
// dados pessoais (PII), senhas, tokens ou strings de conexão.
// ============================================================================

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const REDACTED_KEYS = new Set([
  'password',
  'secret',
  'token',
  'authorization',
  'cookie',
  'set-cookie',
  'databaseurl',
  'database_url',
  'connectionstring',
  'cpf',
  'phone',
  'secondaryphone',
  'email',
  'fullname',
  'socialname',
  'birthdate',
  'address',
  'guardianname',
  'guardiancontact',
  'chiefcomplaint',
  'medicalhistory',
  'allergies',
  'medications',
  'notes',
  'administrativenotes',
  'clinicalnotes',
  'content',
  'subjective',
  'objective',
  'assessment',
  'plan',
  'description',
  'conduct',
  'guidance',
  'passwordhash',
  'sessiontoken',
  'sessiontokenhash',
  'csrftoken',
  'xcsrftoken',
  'resettoken',
  'recoverytoken',
  'recoverycode',
  'mfasecret',
]);

const REDACTED_SUBSTRINGS = [
  'password',
  'token',
  'secret',
  'cookie',
  'authorization',
  'csrf',
  'hash',
  'sessionid',
];

export function sanitizeLogMeta(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (/(ht_session=|bearer\s+|scrypt\$v\d+\$)/i.test(value)) {
      return '[REDACTED]';
    }
    if (value.length > 240) return `${value.slice(0, 240)}...[TRUNCATED]`;
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeLogMeta(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const normalized = k.toLowerCase().replace(/[_-]/g, '');
      const hasSensitiveSubstr = REDACTED_SUBSTRINGS.some((sub) => normalized.includes(sub));
      if (
        REDACTED_KEYS.has(normalized) ||
        REDACTED_KEYS.has(k.toLowerCase()) ||
        hasSensitiveSubstr
      ) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeLogMeta(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export interface StructuredLogger {
  debug(event: string, meta?: Record<string, unknown>): void;
  info(event: string, meta?: Record<string, unknown>): void;
  warn(event: string, meta?: Record<string, unknown>): void;
  error(event: string, meta?: Record<string, unknown>): void;
}

export function createLogger(minLevel: LogLevel = 'info'): StructuredLogger {
  const minPriority = LEVEL_PRIORITY[minLevel];

  const write = (level: LogLevel, event: string, meta?: Record<string, unknown>) => {
    if (LEVEL_PRIORITY[level] < minPriority) return;
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      service: 'healthtech-api',
      event,
      ...(meta ? { meta: sanitizeLogMeta(meta) } : {}),
    };
    const serialized = JSON.stringify(entry);
    if (level === 'error') {
      console.error(serialized);
    } else if (level === 'warn') {
      console.warn(serialized);
    } else {
      console.log(serialized);
    }
  };

  return {
    debug: (event, meta) => write('debug', event, meta),
    info: (event, meta) => write('info', event, meta),
    warn: (event, meta) => write('warn', event, meta),
    error: (event, meta) => write('error', event, meta),
  };
}
