/**
 * Safe CSV generation and download utility (pt-BR Excel friendly with UTF-8 BOM and ';' delimiter).
 * Neutralizes CSV/spreadsheet formula injection characters (=, +, -, @, \t, \r).
 */

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const trimmedLeading = raw.replace(/^[\u0000-\u0020]+/, '');

  let safe = raw;
  if (FORMULA_PREFIX_RE.test(raw) || FORMULA_PREFIX_RE.test(trimmedLeading)) {
    safe = `'${raw}`;
  }

  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildSafeCsvContent(
  headers: string[],
  rows: Array<Array<unknown>>,
  delimiter = ';'
): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(delimiter);
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(delimiter));
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<unknown>>
): void {
  const content = buildSafeCsvContent(headers, rows, ';');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
