// ============================================================================
// CONFIGURAÇÃO GLOBAL DE MARCA — CLINORBE (HT-DEV-CZ-I001 / V0.12.10)
// Fonte única de verdade para a identidade de marca exibida nas interfaces,
// título do navegador, documentos demonstrativos, relatórios e mensagens
// institucionais. Preserva identificadores internos, chaves de armazenamento,
// esquemas de banco e registros históricos.
// ============================================================================

export const BRAND_CONFIG = Object.freeze({
  productName: 'Clinorbe',
  descriptor: 'Sistema de Gestão em Saúde',
  tagline: 'Gerencie melhor. Cuide mais.',
  slug: 'clinorbe',
  monogram: 'CL',
  demoLabel: 'Clinorbe Demo',
  documentTitle: 'Clinorbe — Sistema de Gestão em Saúde',
  fullDescription:
    'Clinorbe — Sistema de Gestão em Saúde. Gerencie melhor. Cuide mais. Ambiente demonstrativo com dados sintéticos.',
} as const);

export function formatBrandBrowserTitle(versionLabel?: string): string {
  return versionLabel
    ? `${BRAND_CONFIG.productName} ${versionLabel} — ${BRAND_CONFIG.descriptor}`
    : `${BRAND_CONFIG.productName} — ${BRAND_CONFIG.descriptor}`;
}

export function buildBrandExportFilename(suffix: string, extension: string): string {
  const cleanSuffix = suffix.replace(/^[-_]+|[-_]+$/g, '');
  const cleanExt = extension.replace(/^\.+/, '');
  return `${BRAND_CONFIG.slug}-${cleanSuffix}.${cleanExt}`;
}
