// ============================================================================
// HEALTHTECH — MAPEAMENTO DETERMINÍSTICO DE IDENTIFICADORES (UUID v5 / RFC 4122)
// Preserva UUIDs válidos existentes e mapeia identificadores legados legíveis
// (ex.: "org-demo-01", "pat-demo-001") para UUIDs determinísticos e reprodutíveis,
// garantindo preservação integral de referências durante a migração relacional.
// ============================================================================

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Namespace fixo exclusivo para mapeamento determinístico de IDs legados da HealthTech. */
export const HEALTHTECH_LEGACY_UUID_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

export function isValidUuid(value: string | undefined | null): value is string {
  if (typeof value !== 'string') return false;
  return UUID_REGEX.test(value.trim());
}

/**
 * Implementação pura e determinística de SHA-1 (RFC 3174) para geração de UUID v5
 * compatível tanto em Node.js quanto no navegador sem dependências externas.
 */
function sha1Bytes(input: Uint8Array): Uint8Array {
  const msgLen = input.length;
  const bitLenHi = Math.floor((msgLen * 8) / 0x100000000);
  const bitLenLo = (msgLen * 8) >>> 0;

  const paddedLen = Math.ceil((msgLen + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(input);
  padded[msgLen] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Uint32Array(80);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i += 1) {
      const n = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = ((n << 1) | (n >>> 31)) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i += 1) {
      let f = 0;
      let k = 0;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }

      const temp = ((((a << 5) | (a >>> 27)) >>> 0) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = ((b << 30) | (b >>> 2)) >>> 0;
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  return out;
}

function uuidToBytes(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, '');
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToUuid(bytes: Uint8Array): string {
  const hex = Array.from(bytes.slice(0, 16))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Gera um UUID v5 determinístico (RFC 4122) a partir de um namespace UUID e um nome.
 */
export function deterministicUuidV5(
  name: string,
  namespaceUuid: string = HEALTHTECH_LEGACY_UUID_NAMESPACE
): string {
  const nsBytes = uuidToBytes(namespaceUuid);
  const nameBytes = new TextEncoder().encode(name);
  const combined = new Uint8Array(nsBytes.length + nameBytes.length);
  combined.set(nsBytes, 0);
  combined.set(nameBytes, nsBytes.length);

  const hash = sha1Bytes(combined);
  // RFC 4122 version 5 (0101) & variant (10xx)
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  return bytesToUuid(hash);
}

export interface LegacyIdMappingRecord {
  entityType: string;
  legacyId: string;
  mappedUuid: string;
  wasAlreadyUuid: boolean;
}

/**
 * Preserva UUIDs válidos sem alteração; converte identificadores legados (ex.: "org-demo-01")
 * em UUID v5 determinístico e estável por (entityType, legacyId).
 */
export function mapLegacyIdToUuid(
  entityType: string,
  rawId: string
): LegacyIdMappingRecord {
  const trimmed = rawId.trim();
  if (isValidUuid(trimmed)) {
    return {
      entityType,
      legacyId: trimmed,
      mappedUuid: trimmed.toLowerCase(),
      wasAlreadyUuid: true,
    };
  }
  return {
    entityType,
    legacyId: trimmed,
    mappedUuid: deterministicUuidV5(`healthtech:${entityType}:${trimmed}`),
    wasAlreadyUuid: false,
  };
}
