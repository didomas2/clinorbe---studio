// ============================================================================
// HEALTHTECH — VALIDAÇÃO DE ANEXOS CLÍNICOS, ASSINATURAS BINÁRIAS (MAGIC BYTES),
// AJUSTES VISUAIS NÃO DESTRUTIVOS E CONTRATO FUTURO DE OBJECT STORAGE (v0.12.5–v0.12.6)
// ============================================================================

import type {
  AttachmentImageAdjustments,
  AttachmentMalwareScanStatus,
  AttachmentStorageLimitsConfig,
  ClinicalAttachmentCategoryExtended,
  ClinicalAttachmentRecord,
  DicomReferenceMetadata,
  ObjectStorageProviderContract,
} from '@/src/types/models';
import { DEFAULT_ATTACHMENT_STORAGE_LIMITS } from '@/src/types/models';

export const ALLOWED_ATTACHMENT_EXTENSIONS = new Set<string>([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.pdf',
  '.dcm',
  '.txt',
]);

export const BLOCKED_EXECUTABLE_EXTENSIONS = new Set<string>([
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
  '.msi',
  '.com',
  '.scr',
  '.vbs',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.tsx',
  '.html',
  '.htm',
  '.xhtml',
  '.svg',
  '.php',
  '.py',
  '.rb',
  '.pl',
  '.jar',
  '.war',
  '.app',
  '.dmg',
  '.apk',
  '.iso',
]);

export const ALLOWED_MIME_BY_EXTENSION: Record<string, readonly string[]> = {
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'],
  '.gif': ['image/gif'],
  '.pdf': ['application/pdf'],
  '.dcm': ['application/dicom', 'application/octet-stream'],
  '.txt': ['text/plain'],
};

export const BLOCKED_MIME_TYPES = new Set<string>([
  'application/x-msdownload',
  'application/x-dosexec',
  'application/x-executable',
  'application/x-sh',
  'application/x-bat',
  'application/javascript',
  'text/javascript',
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'application/x-httpd-php',
  'application/java-archive',
]);

export type DetectedSignatureKind =
  | 'png'
  | 'jpeg'
  | 'webp'
  | 'gif'
  | 'pdf'
  | 'dicom'
  | 'text'
  | 'executable_or_script'
  | 'unknown';

export interface AttachmentValidationResult {
  valid: boolean;
  extension: string;
  detectedSignature: DetectedSignatureKind;
  error?: string;
}

export function extractFileExtension(fileName: string): string {
  const trimmed = fileName.trim().toLowerCase();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot < 0 || lastDot === trimmed.length - 1) return '';
  return trimmed.slice(lastDot);
}

/**
 * Inspeciona bytes iniciais (magic bytes) para detectar executáveis disfarçados
 * (PE/MZ, ELF, Mach-O, shebang, HTML/script/SVG) e validar formatos clínicos aceitos.
 */
export function detectMagicBytesSignature(bytes: Uint8Array): DetectedSignatureKind {
  if (!bytes || bytes.length === 0) return 'unknown';

  // 1) Bloqueio imediato de executáveis binários conhecidos
  // PE/Windows (.exe/.dll): "MZ" (0x4D 0x5A)
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    return 'executable_or_script';
  }
  // ELF Linux: 0x7F 'E' 'L' 'F'
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    return 'executable_or_script';
  }
  // Mach-O / Java class: FEEDFACE / FEEDFACF / CAFEBABE
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && (bytes[3] === 0xce || bytes[3] === 0xcf)) ||
      (bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
      (bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe))
  ) {
    return 'executable_or_script';
  }
  // Shebang script: "#!"
  if (bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21) {
    return 'executable_or_script';
  }

  // 2) Assinaturas de formatos permitidos
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  // GIF: "GIF87a" ou "GIF89a"
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'gif';
  }
  // PDF: "%PDF-"
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'pdf';
  }
  // DICOM: "DICM" no offset 128
  if (
    bytes.length >= 132 &&
    bytes[128] === 0x44 &&
    bytes[129] === 0x49 &&
    bytes[130] === 0x43 &&
    bytes[131] === 0x4d
  ) {
    return 'dicom';
  }

  // 3) Inspeção textual para bloquear HTML/SVG/scripts embutidos
  const headSlice = bytes.subarray(0, Math.min(bytes.length, 512));
  let printableCount = 0;
  let asciiHead = '';
  for (let i = 0; i < headSlice.length; i += 1) {
    const b = headSlice[i];
    if (b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b <= 0x7e) || b >= 0xc0) {
      printableCount += 1;
    }
    if (b >= 0x20 && b <= 0x7e) {
      asciiHead += String.fromCharCode(b);
    }
  }
  const lowerHead = asciiHead.toLowerCase();
  if (
    lowerHead.includes('<script') ||
    lowerHead.includes('<!doctype html') ||
    lowerHead.includes('<html') ||
    lowerHead.includes('<svg') ||
    lowerHead.includes('<?php') ||
    lowerHead.includes('javascript:')
  ) {
    return 'executable_or_script';
  }

  if (headSlice.length > 0 && printableCount / headSlice.length >= 0.92) {
    return 'text';
  }

  return 'unknown';
}

function signatureMatchesExtension(extension: string, signature: DetectedSignatureKind): boolean {
  switch (extension) {
    case '.png':
      return signature === 'png';
    case '.jpg':
    case '.jpeg':
      return signature === 'jpeg';
    case '.webp':
      return signature === 'webp';
    case '.gif':
      return signature === 'gif';
    case '.pdf':
      return signature === 'pdf';
    case '.dcm':
      return signature === 'dicom';
    case '.txt':
      return signature === 'text';
    default:
      return false;
  }
}

export function validateAttachmentUpload(input: {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  currentOrgUsedBytes: number;
  limits?: AttachmentStorageLimitsConfig;
}): AttachmentValidationResult {
  const limits = input.limits ?? DEFAULT_ATTACHMENT_STORAGE_LIMITS;
  const trimmedName = input.fileName.trim();
  if (!trimmedName || trimmedName.length > 180) {
    return {
      valid: false,
      extension: '',
      detectedSignature: 'unknown',
      error: 'Nome de arquivo inválido ou vazio.',
    };
  }

  // Bloqueia dupla extensão executável (ex.: "laudo.pdf.exe")
  const extension = extractFileExtension(trimmedName);
  const lowerMime = input.mimeType.trim().toLowerCase();

  if (BLOCKED_EXECUTABLE_EXTENSIONS.has(extension) || BLOCKED_MIME_TYPES.has(lowerMime)) {
    return {
      valid: false,
      extension,
      detectedSignature: 'executable_or_script',
      error: `Arquivo rejeitado por segurança: conteúdo executável ou script (${extension || lowerMime}) não é permitido.`,
    };
  }

  if (!ALLOWED_ATTACHMENT_EXTENSIONS.has(extension)) {
    return {
      valid: false,
      extension,
      detectedSignature: 'unknown',
      error: `Extensão de arquivo não permitida (${extension || 'sem extensão'}). Utilize PNG, JPG, WEBP, GIF, PDF, TXT ou referência DCM.`,
    };
  }

  const allowedMimes = ALLOWED_MIME_BY_EXTENSION[extension] ?? [];
  if (!allowedMimes.includes(lowerMime)) {
    return {
      valid: false,
      extension,
      detectedSignature: 'unknown',
      error: `Tipo MIME (${lowerMime || 'vazio'}) incompatível com a extensão ${extension}.`,
    };
  }

  if (!input.bytes || input.bytes.byteLength === 0) {
    return {
      valid: false,
      extension,
      detectedSignature: 'unknown',
      error: 'Arquivo vazio (0 bytes) não pode ser anexado.',
    };
  }

  if (input.bytes.byteLength > limits.maxFileSizeBytes) {
    return {
      valid: false,
      extension,
      detectedSignature: 'unknown',
      error: `Arquivo excede o limite individual configurado (${formatBytesPtBr(input.bytes.byteLength)} > ${formatBytesPtBr(limits.maxFileSizeBytes)}).`,
    };
  }

  if (input.currentOrgUsedBytes + input.bytes.byteLength > limits.maxTotalStorageBytes) {
    return {
      valid: false,
      extension,
      detectedSignature: 'unknown',
      error: `Cota total de armazenamento local excedida (${formatBytesPtBr(input.currentOrgUsedBytes + input.bytes.byteLength)} > ${formatBytesPtBr(limits.maxTotalStorageBytes)}).`,
    };
  }

  const detectedSignature = detectMagicBytesSignature(input.bytes);
  if (detectedSignature === 'executable_or_script') {
    return {
      valid: false,
      extension,
      detectedSignature,
      error:
        'Conteúdo rejeitado: assinatura binária de executável ou script detectada mesmo com extensão renomeada.',
    };
  }

  if (!signatureMatchesExtension(extension, detectedSignature)) {
    return {
      valid: false,
      extension,
      detectedSignature,
      error: `Assinatura binária incompatível com a extensão ${extension} (detectado: ${detectedSignature}). Arquivo rejeitado.`,
    };
  }

  return {
    valid: true,
    extension,
    detectedSignature,
  };
}

export function mapExtendedCategoryToLegacyCategory(
  fileCategory: ClinicalAttachmentCategoryExtended
): ClinicalAttachmentRecord['category'] {
  switch (fileCategory) {
    case 'fotografia_clinica':
    case 'fotografia_intraoral':
    case 'fotografia_extraoral':
    case 'radiografia':
    case 'referencia_tomografia':
      return 'imagem';
    case 'exame_laboratorial':
      return 'exame_laboratorial';
    case 'laudo_exame':
      return 'laudo';
    default:
      return 'outro';
  }
}

export function inferExtendedCategoryFromLegacy(
  record: Pick<ClinicalAttachmentRecord, 'category' | 'fileCategory'>
): ClinicalAttachmentCategoryExtended {
  if (record.fileCategory) return record.fileCategory;
  switch (record.category) {
    case 'imagem':
      return 'fotografia_clinica';
    case 'exame_laboratorial':
      return 'exame_laboratorial';
    case 'laudo':
      return 'laudo_exame';
    case 'encaminhamento':
      return 'documento_pdf';
    default:
      return 'anexo_administrativo';
  }
}

export function isImageMimeType(mimeType?: string): boolean {
  if (!mimeType) return false;
  return ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mimeType.toLowerCase());
}

export function isGalleryEligibleAttachment(record: ClinicalAttachmentRecord): boolean {
  const cat = inferExtendedCategoryFromLegacy(record);
  const imageCats: ClinicalAttachmentCategoryExtended[] = [
    'fotografia_clinica',
    'fotografia_intraoral',
    'fotografia_extraoral',
    'radiografia',
    'referencia_tomografia',
    'etiqueta_implante',
  ];
  return imageCats.includes(cat) || isImageMimeType(record.mimeType);
}

export function clampImageAdjustments(
  input?: Partial<AttachmentImageAdjustments>
): AttachmentImageAdjustments {
  const clamp = (val: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Math.round(val)));
  const rot = input?.rotationDegrees;
  const rotationDegrees: 0 | 90 | 180 | 270 =
    rot === 90 || rot === 180 || rot === 270 ? rot : 0;
  return {
    brightnessPercent: clamp(input?.brightnessPercent ?? 100, 50, 200),
    contrastPercent: clamp(input?.contrastPercent ?? 100, 50, 200),
    zoomPercent: clamp(input?.zoomPercent ?? 100, 50, 250),
    rotationDegrees,
  };
}

export function buildNonDestructiveImageFilterCss(adj: AttachmentImageAdjustments): string {
  const safe = clampImageAdjustments(adj);
  return `brightness(${safe.brightnessPercent}%) contrast(${safe.contrastPercent}%)`;
}

export function buildDicomReferenceMetadata(
  input: Omit<DicomReferenceMetadata, 'diagnosticViewerAvailable'>
): DicomReferenceMetadata {
  return {
    ...input,
    diagnosticViewerAvailable: false,
  };
}

export function formatBytesPtBr(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

/**
 * Implementação padrão do contrato futuro de Object Storage privado.
 * Não possui provedor externo conectado em demo_local e declara explicitamente
 * ausência de inspeção antimalware real.
 */
export class UnconfiguredObjectStorageProvider implements ObjectStorageProviderContract {
  readonly providerId = 'unconfigured_demo_local';
  readonly configured = false;
  readonly malwareInspectionAvailable = false;

  async putObject(): Promise<{ ok: boolean; error: string }> {
    return {
      ok: false,
      error:
        'Object Storage privado não configurado neste ambiente demonstrativo (custo adicional R$ 0,00).',
    };
  }

  async getObjectBytes(): Promise<{ ok: boolean; error: string }> {
    return {
      ok: false,
      error: 'Object Storage privado não configurado neste ambiente demonstrativo.',
    };
  }

  async createAuthorizedTemporaryDownloadUrl(): Promise<{ ok: boolean; error: string }> {
    return {
      ok: false,
      error:
        'URLs temporárias assinadas exigem Object Storage privado configurado no backend de produção.',
    };
  }

  async verifyObjectIntegrity(): Promise<{ ok: boolean; matches: boolean; error: string }> {
    return {
      ok: false,
      matches: false,
      error: 'Verificação remota em Object Storage não configurada no modo demo_local.',
    };
  }

  async requestMalwareScan(): Promise<{
    ok: boolean;
    status: AttachmentMalwareScanStatus;
    note: string;
  }> {
    return {
      ok: false,
      status: 'nao_executado_demo',
      note: 'Inspeção antimalware real não está configurada em demo_local. Em produção, integrar scanner assíncrono em bucket de quarentena antes da liberação.',
    };
  }
}

export const defaultFutureObjectStorageProvider = new UnconfiguredObjectStorageProvider();

// ============================================================================
// GERADORES DE ARQUIVOS SINTÉTICOS VÁLIDOS PARA SEED DEMONSTRATIVO (PNG / PDF)
// Produzem assinaturas binárias reais e válidas sem dependências externas.
// ============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crcInput = chunk.subarray(4, 8 + data.length);
  view.setUint32(8 + data.length, crc32(crcInput), false);
  return chunk;
}

/**
 * Gera um PNG válido (RGBA 32x24) com padrão geométrico sintético simples
 * para demonstração da galeria de imagens e comparação antes/depois sem fotos reais.
 */
export function createSyntheticDemoPngBytes(palette: {
  bgRgb: [number, number, number];
  accentRgb: [number, number, number];
  stripeStep?: number;
}): Uint8Array {
  const width = 32;
  const height = 24;
  const stride = 1 + width * 4;
  const rawScanlines = new Uint8Array(stride * height);
  const step = palette.stripeStep ?? 6;

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    rawScanlines[rowStart] = 0; // filter None
    for (let x = 0; x < width; x += 1) {
      const idx = rowStart + 1 + x * 4;
      const isAccent =
        (x >= 6 && x <= 25 && y >= 6 && y <= 17 && (x + y) % step < 2) ||
        x === 0 ||
        x === width - 1 ||
        y === 0 ||
        y === height - 1;
      const rgb = isAccent ? palette.accentRgb : palette.bgRgb;
      rawScanlines[idx] = rgb[0];
      rawScanlines[idx + 1] = rgb[1];
      rawScanlines[idx + 2] = rgb[2];
      rawScanlines[idx + 3] = 255;
    }
  }

  // Encapsula zlib com bloco DEFLATE não comprimido (BTYPE=00)
  const len = rawScanlines.length;
  const nlen = (~len) & 0xffff;
  const zlib = new Uint8Array(2 + 5 + len + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  zlib[2] = 0x01; // BFINAL=1, BTYPE=00
  zlib[3] = len & 0xff;
  zlib[4] = (len >>> 8) & 0xff;
  zlib[5] = nlen & 0xff;
  zlib[6] = (nlen >>> 8) & 0xff;
  zlib.set(rawScanlines, 7);
  const adler = adler32(rawScanlines);
  const zlibView = new DataView(zlib.buffer);
  zlibView.setUint32(7 + len, adler, false);

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const idatChunk = makePngChunk('IDAT', zlib);
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(sig.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let pos = 0;
  out.set(sig, pos);
  pos += sig.length;
  out.set(ihdrChunk, pos);
  pos += ihdrChunk.length;
  out.set(idatChunk, pos);
  pos += idatChunk.length;
  out.set(iendChunk, pos);
  return out;
}

/**
 * Gera um arquivo PDF sintético mínimo (%PDF-1.4) válido para demonstração.
 */
export function createSyntheticDemoPdfBytes(titleAscii: string): Uint8Array {
  const safe = titleAscii.replace(/[()\\]/g, ' ').slice(0, 80);
  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R >> endobj
4 0 obj << /Length ${safe.length + 34} >> stream
BT /F1 12 Tf 20 80 Td (${safe} - DEMO) Tj ET
endstream endobj
xref
0 5
0000000000 65535 f 
trailer << /Root 1 0 R /Size 5 >>
startxref
0
%%EOF
`;
  return new TextEncoder().encode(pdf);
}
