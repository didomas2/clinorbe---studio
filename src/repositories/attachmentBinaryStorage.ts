// ============================================================================
// HEALTHTECH — ARMAZENAMENTO BINÁRIO DEMONSTRATIVO EM INDEXEDDB (v0.12.5)
//
// Regra arquitetural:
// - Em demo_local no navegador, arquivos binários pequenos sintéticos são
//   armazenados em IndexedDB (`healthtech_demo_binaries_v1`) e NUNCA em LocalStorage.
// - Em ambiente Node.js (testes automatizados), utiliza mapa isolado em memória
//   sem gravar binários em LocalStorage.
// - Em produção futura, esta camada será substituída por Object Storage privado
//   compatível com `ObjectStorageProviderContract`.
// ============================================================================

export interface StoredBinaryEntry {
  storageKey: string;
  organizationId: string;
  mimeType: string;
  bytes: Uint8Array;
  sizeBytes: number;
  sha256: string;
  storedAt: string;
}

export interface BinaryPutResult {
  ok: boolean;
  storageKey?: string;
  sizeBytes?: number;
  sha256?: string;
  quotaExceeded?: boolean;
  storageFailure?: boolean;
  error?: string;
}

export interface BinaryGetResult {
  ok: boolean;
  entry?: StoredBinaryEntry;
  unavailable?: boolean;
  error?: string;
}

export interface BinaryExportBundle {
  ok: boolean;
  binaries: Record<string, { mimeType: string; base64: string; sha256: string; sizeBytes: number }>;
  totalBytes: number;
  includedCount: number;
  skippedKeys: string[];
  exceededLimit: boolean;
  error?: string;
}

export interface BinaryImportResult {
  ok: boolean;
  restoredCount: number;
  corruptedKeys: string[];
  failedKeys: string[];
  error?: string;
}

const IDB_NAME = 'healthtech_demo_binaries_v1';
const IDB_VERSION = 1;
const IDB_STORE = 'binaries';

// Fallback estritamente para execução Node.js (testes automatizados sem IndexedDB)
const memoryFallbackStore = new Map<string, StoredBinaryEntry>();

interface SimulatedStorageFault {
  quotaExceeded?: boolean;
  genericError?: string;
}

let simulatedFault: SimulatedStorageFault | null = null;

export function setSimulatedBinaryStorageFault(fault: SimulatedStorageFault | null): void {
  simulatedFault = fault;
}

export function clearSimulatedBinaryStorageFault(): void {
  simulatedFault = null;
}

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

/**
 * Calcula SHA-256 em hexadecimal (lowercase) utilizando Web Crypto API
 * (disponível nativamente em navegadores modernos e Node.js 22+).
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    // Copia para ArrayBuffer limpo para compatibilidade estrita com BufferSource
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return computeSha256FallbackHex(bytes);
}

/**
 * Implementação determinística pura de SHA-256 apenas caso `crypto.subtle`
 * não esteja disponível (ex.: contexto HTTP não seguro em rede local).
 */
function computeSha256FallbackHex(data: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3);
      const s1 = ((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H)
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        const store = db.createObjectStore(IDB_STORE, { keyPath: 'storageKey' });
        store.createIndex('organizationId', 'organizationId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Falha ao abrir IndexedDB demonstrativo.'));
  });
}

async function listAllRawEntries(): Promise<StoredBinaryEntry[]> {
  if (!isIndexedDbAvailable()) {
    return Array.from(memoryFallbackStore.values());
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      const rawList = (req.result as Array<Record<string, unknown>>) || [];
      const entries: StoredBinaryEntry[] = rawList.map((raw) => {
        const rawBytes = raw.bytes instanceof Uint8Array ? raw.bytes : new Uint8Array(raw.bytes as ArrayBuffer);
        return {
          storageKey: String(raw.storageKey),
          organizationId: String(raw.organizationId),
          mimeType: String(raw.mimeType),
          bytes: rawBytes,
          sizeBytes: Number(raw.sizeBytes ?? rawBytes.byteLength),
          sha256: String(raw.sha256 ?? ''),
          storedAt: String(raw.storedAt ?? ''),
        };
      });
      resolve(entries);
    };
    req.onerror = () => reject(req.error ?? new Error('Falha ao listar binários no IndexedDB.'));
    tx.oncomplete = () => db.close();
  });
}

export async function getTotalUsedBinaryBytes(organizationId?: string): Promise<number> {
  try {
    const entries = await listAllRawEntries();
    return entries
      .filter((entry) => !organizationId || entry.organizationId === organizationId)
      .reduce((acc, entry) => acc + entry.sizeBytes, 0);
  } catch {
    return 0;
  }
}

export async function putBinaryInDemoStore(input: {
  storageKey: string;
  organizationId: string;
  mimeType: string;
  bytes: Uint8Array;
  maxTotalBytes?: number;
}): Promise<BinaryPutResult> {
  if (simulatedFault?.quotaExceeded) {
    return {
      ok: false,
      quotaExceeded: true,
      storageFailure: true,
      error:
        'Cota de armazenamento local excedida (IndexedDB demonstrativo). O arquivo não foi salvo.',
    };
  }
  if (simulatedFault?.genericError) {
    return {
      ok: false,
      storageFailure: true,
      error: simulatedFault.genericError,
    };
  }

  const sizeBytes = input.bytes.byteLength;
  if (sizeBytes <= 0) {
    return {
      ok: false,
      storageFailure: true,
      error: 'Arquivo vazio não pode ser armazenado como anexo binário.',
    };
  }

  try {
    const existingEntries = await listAllRawEntries();
    const usedBytes = existingEntries
      .filter(
        (entry) =>
          entry.organizationId === input.organizationId && entry.storageKey !== input.storageKey
      )
      .reduce((acc, entry) => acc + entry.sizeBytes, 0);

    if (typeof input.maxTotalBytes === 'number' && usedBytes + sizeBytes > input.maxTotalBytes) {
      return {
        ok: false,
        quotaExceeded: true,
        storageFailure: true,
        error: `Limite total de armazenamento local excedido (${Math.round((usedBytes + sizeBytes) / 1024)} KB de ${Math.round(input.maxTotalBytes / 1024)} KB permitidos).`,
      };
    }

    const sha256 = await computeSha256Hex(input.bytes);
    const bytesCopy = new Uint8Array(input.bytes.byteLength);
    bytesCopy.set(input.bytes);

    const record: StoredBinaryEntry = {
      storageKey: input.storageKey,
      organizationId: input.organizationId,
      mimeType: input.mimeType,
      bytes: bytesCopy,
      sizeBytes,
      sha256,
      storedAt: new Date().toISOString(),
    };

    if (!isIndexedDbAvailable()) {
      memoryFallbackStore.set(input.storageKey, record);
      return { ok: true, storageKey: input.storageKey, sizeBytes, sha256 };
    }

    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        const err = tx.error;
        db.close();
        reject(err ?? new Error('Falha ao gravar binário no IndexedDB.'));
      };
      tx.onabort = () => {
        const err = tx.error;
        db.close();
        reject(err ?? new Error('Transação abortada no IndexedDB (possível cota excedida).'));
      };
    });

    return { ok: true, storageKey: input.storageKey, sizeBytes, sha256 };
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    const errMsg = err instanceof Error ? err.message : 'Erro desconhecido no IndexedDB.';
    const isQuota =
      errName === 'QuotaExceededError' ||
      errMsg.toLowerCase().includes('quota') ||
      errMsg.toLowerCase().includes('storage');
    return {
      ok: false,
      quotaExceeded: isQuota,
      storageFailure: true,
      error: isQuota
        ? `Cota de armazenamento local excedida no navegador (${errMsg}).`
        : `Falha ao persistir binário no IndexedDB: ${errMsg}`,
    };
  }
}

export async function getBinaryFromDemoStore(
  storageKey: string,
  organizationId?: string
): Promise<BinaryGetResult> {
  if (!storageKey) {
    return { ok: false, unavailable: true, error: 'Chave de armazenamento inválida.' };
  }
  try {
    let entry: StoredBinaryEntry | undefined;
    if (!isIndexedDbAvailable()) {
      entry = memoryFallbackStore.get(storageKey);
    } else {
      const db = await openDatabase();
      entry = await new Promise<StoredBinaryEntry | undefined>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(storageKey);
        req.onsuccess = () => {
          const raw = req.result as Record<string, unknown> | undefined;
          if (!raw) {
            resolve(undefined);
            return;
          }
          const rawBytes =
            raw.bytes instanceof Uint8Array ? raw.bytes : new Uint8Array(raw.bytes as ArrayBuffer);
          resolve({
            storageKey: String(raw.storageKey),
            organizationId: String(raw.organizationId),
            mimeType: String(raw.mimeType),
            bytes: rawBytes,
            sizeBytes: Number(raw.sizeBytes ?? rawBytes.byteLength),
            sha256: String(raw.sha256 ?? ''),
            storedAt: String(raw.storedAt ?? ''),
          });
        };
        req.onerror = () => reject(req.error ?? new Error('Falha ao ler binário no IndexedDB.'));
        tx.oncomplete = () => db.close();
      });
    }

    if (!entry) {
      return {
        ok: false,
        unavailable: true,
        error:
          'Arquivo binário indisponível no IndexedDB local (registro apenas em metadados ou binário removido/não incluído no backup).',
      };
    }

    if (organizationId && entry.organizationId !== organizationId) {
      return {
        ok: false,
        unavailable: true,
        error: 'Acesso negado ao binário: organização divergente.',
      };
    }

    return { ok: true, entry };
  } catch (err) {
    return {
      ok: false,
      unavailable: true,
      error: `Erro ao consultar binário no IndexedDB: ${err instanceof Error ? err.message : 'erro desconhecido'}.`,
    };
  }
}

export async function hasBinaryInDemoStore(
  storageKey: string,
  organizationId?: string
): Promise<boolean> {
  const res = await getBinaryFromDemoStore(storageKey, organizationId);
  return res.ok && Boolean(res.entry);
}

export async function deleteBinaryFromDemoStore(storageKey: string): Promise<void> {
  if (!isIndexedDbAvailable()) {
    memoryFallbackStore.delete(storageKey);
    return;
  }
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(storageKey);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Silencioso em limpeza de rollback
  }
}

export async function clearAllDemoBinaries(): Promise<void> {
  memoryFallbackStore.clear();
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Ignora caso IndexedDB não esteja inicializado
  }
}

export async function exportBinariesAsBase64(input: {
  organizationId: string;
  storageKeys: string[];
  maxTotalBytes: number;
}): Promise<BinaryExportBundle> {
  const binaries: BinaryExportBundle['binaries'] = {};
  const skippedKeys: string[] = [];
  let totalBytes = 0;
  let exceededLimit = false;

  for (const key of input.storageKeys) {
    const res = await getBinaryFromDemoStore(key, input.organizationId);
    if (!res.ok || !res.entry) {
      skippedKeys.push(key);
      continue;
    }
    if (totalBytes + res.entry.sizeBytes > input.maxTotalBytes) {
      exceededLimit = true;
      skippedKeys.push(key);
      continue;
    }
    binaries[key] = {
      mimeType: res.entry.mimeType,
      base64: bytesToBase64(res.entry.bytes),
      sha256: res.entry.sha256,
      sizeBytes: res.entry.sizeBytes,
    };
    totalBytes += res.entry.sizeBytes;
  }

  return {
    ok: true,
    binaries,
    totalBytes,
    includedCount: Object.keys(binaries).length,
    skippedKeys,
    exceededLimit,
  };
}

export async function importBinariesFromBase64(input: {
  organizationId: string;
  binaries: Record<string, { mimeType: string; base64: string; sha256?: string; sizeBytes?: number }>;
  expectedHashesByKey?: Record<string, string | undefined>;
  maxTotalBytes?: number;
}): Promise<BinaryImportResult> {
  let restoredCount = 0;
  const corruptedKeys: string[] = [];
  const failedKeys: string[] = [];

  for (const [storageKey, payload] of Object.entries(input.binaries)) {
    try {
      const bytes = base64ToBytes(payload.base64);
      const actualHash = await computeSha256Hex(bytes);
      const expectedHash = input.expectedHashesByKey?.[storageKey] ?? payload.sha256;
      if (expectedHash && actualHash !== expectedHash) {
        corruptedKeys.push(storageKey);
        continue;
      }
      const putRes = await putBinaryInDemoStore({
        storageKey,
        organizationId: input.organizationId,
        mimeType: payload.mimeType,
        bytes,
        maxTotalBytes: input.maxTotalBytes,
      });
      if (!putRes.ok) {
        failedKeys.push(storageKey);
      } else {
        restoredCount += 1;
      }
    } catch {
      corruptedKeys.push(storageKey);
    }
  }

  return {
    ok: corruptedKeys.length === 0 && failedKeys.length === 0,
    restoredCount,
    corruptedKeys,
    failedKeys,
    error:
      corruptedKeys.length > 0
        ? `Falha de integridade SHA-256 em ${corruptedKeys.length} anexo(s) do backup.`
        : failedKeys.length > 0
          ? `Falha ao restaurar ${failedKeys.length} anexo(s) no IndexedDB.`
          : undefined,
  };
}
