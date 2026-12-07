import crypto from 'node:crypto';

// ============================================================================
// HEALTHTECH — HASHING DE SENHAS E TOKENS OPACOS (PACOTE 016 / V0.9.2)
// Algoritmo: Node.js nativo `crypto.scrypt` com salt aleatório individual (16 bytes)
// e parâmetros calibrados (N=16384, r=8, p=1, keylen=64).
// - Nunca utiliza texto puro, MD5, SHA-1 ou SHA-256 simples para senhas.
// - Comparação sempre em tempo constante (`crypto.timingSafeEqual`).
// - Formato versionado (`scrypt$v1$N$r$p$saltHex$hashHex`) permitindo futura
//   evolução transparente de parâmetros via `needsPasswordRehash()`.
// ============================================================================

export const SCRYPT_PARAMS = {
  version: 'v1',
  N: 16384,
  r: 8,
  p: 1,
  keylen: 64,
  saltBytes: 16,
  maxmem: 64 * 1024 * 1024,
} as const;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 10) {
    return { valid: false, reason: 'A senha deve conter no mínimo 10 caracteres.' };
  }
  if (password.length > 128) {
    return { valid: false, reason: 'A senha excede o limite máximo de 128 caracteres.' };
  }
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  if (!hasLower || !hasUpper || !hasDigit) {
    return {
      valid: false,
      reason: 'A senha deve conter letras maiúsculas, letras minúsculas e números.',
    };
  }
  return { valid: true };
}

export async function hashPassword(plainPassword: string): Promise<string> {
  const salt = crypto.randomBytes(SCRYPT_PARAMS.saltBytes);
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      plainPassword,
      salt,
      SCRYPT_PARAMS.keylen,
      {
        N: SCRYPT_PARAMS.N,
        r: SCRYPT_PARAMS.r,
        p: SCRYPT_PARAMS.p,
        maxmem: SCRYPT_PARAMS.maxmem,
      },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });

  return [
    'scrypt',
    SCRYPT_PARAMS.version,
    String(SCRYPT_PARAMS.N),
    String(SCRYPT_PARAMS.r),
    String(SCRYPT_PARAMS.p),
    salt.toString('hex'),
    derived.toString('hex'),
  ].join('$');
}

export async function verifyPassword(plainPassword: string, storedHash: string): Promise<boolean> {
  if (!plainPassword || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 7 || parts[0] !== 'scrypt') return false;

  const [, , rawN, rawR, rawP, saltHex, hashHex] = parts;
  const N = Number(rawN);
  const r = Number(rawR);
  const p = Number(rawP);
  if (
    !Number.isInteger(N) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    N < 1024 ||
    r < 1 ||
    p < 1
  ) {
    return false;
  }

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(saltHex, 'hex');
    expected = Buffer.from(hashHex, 'hex');
  } catch {
    return false;
  }
  if (salt.length < 8 || expected.length < 32) return false;

  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      plainPassword,
      salt,
      expected.length,
      { N, r, p, maxmem: SCRYPT_PARAMS.maxmem },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });

  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function needsPasswordRehash(storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 7 || parts[0] !== 'scrypt') return true;
  const [, version, rawN, rawR, rawP] = parts;
  return (
    version !== SCRYPT_PARAMS.version ||
    Number(rawN) < SCRYPT_PARAMS.N ||
    Number(rawR) < SCRYPT_PARAMS.r ||
    Number(rawP) < SCRYPT_PARAMS.p
  );
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function timingSafeEqualHex(hexA: string, hexB: string): boolean {
  if (!hexA || !hexB || hexA.length !== hexB.length) return false;
  try {
    const bufA = Buffer.from(hexA, 'hex');
    const bufB = Buffer.from(hexB, 'hex');
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}
