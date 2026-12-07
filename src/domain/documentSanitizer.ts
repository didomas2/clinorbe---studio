// ============================================================================
// HEALTHTECH — SANITIZADOR ESTRITO E PARSER AST SEGURO PARA DOCUMENTOS (v0.12.1)
// Regras de segurança:
// - Permite apenas tags estruturais seguras (h1, h2, h3, p, strong, em, u,
//   ul, ol, li, table, thead, tbody, tr, th, td, br, hr, div, span, blockquote).
// - Remove completamente <script>, <style>, <iframe>, <object>, <embed>, <svg>,
//   <form>, <input>, <link>, <meta>, <img src="http..."> e qualquer manipulador
//   de evento (on*), javascript:, vbscript:, data:, ou referência externa http(s)://.
// - Nunca requer dangerouslySetInnerHTML: expõe parser AST seguro para React.
// ============================================================================

export type SafeDocumentTag =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'p'
  | 'strong'
  | 'em'
  | 'u'
  | 'ul'
  | 'ol'
  | 'li'
  | 'table'
  | 'thead'
  | 'tbody'
  | 'tr'
  | 'th'
  | 'td'
  | 'br'
  | 'hr'
  | 'div'
  | 'span'
  | 'blockquote';

export type SafeTextAlign = 'left' | 'center' | 'right' | 'justify';

export interface SafeDocumentTextNode {
  kind: 'text';
  text: string;
}

export interface SafeDocumentElementNode {
  kind: 'element';
  tag: SafeDocumentTag;
  align?: SafeTextAlign;
  pageBreak?: boolean;
  children: SafeDocumentNode[];
}

export type SafeDocumentNode = SafeDocumentTextNode | SafeDocumentElementNode;

const ALLOWED_TAGS = new Set<string>([
  'h1',
  'h2',
  'h3',
  'p',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'br',
  'hr',
  'div',
  'span',
  'blockquote',
]);

const VOID_TAGS = new Set<string>(['br', 'hr']);

const DANGEROUS_BLOCK_TAG_REGEX =
  /<\s*(script|style|iframe|object|embed|svg|math|noscript|template|form|applet|head)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;

const DANGEROUS_SINGLE_TAG_REGEX =
  /<\s*\/?\s*(script|style|iframe|object|embed|svg|math|noscript|template|form|input|button|textarea|select|option|link|meta|base|img|video|audio|source|track|canvas|frame|frameset|applet)\b[^>]*\/?\s*>/gi;

const SAFE_ALIGN_VALUES = new Set<SafeTextAlign>(['left', 'center', 'right', 'justify']);

const TAG_NORMALIZATION: Record<string, SafeDocumentTag> = {
  b: 'strong',
  i: 'em',
  h1: 'h1',
  h2: 'h2',
  h3: 'h3',
  p: 'p',
  strong: 'strong',
  em: 'em',
  u: 'u',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  table: 'table',
  thead: 'thead',
  tbody: 'tbody',
  tr: 'tr',
  th: 'th',
  td: 'td',
  br: 'br',
  hr: 'hr',
  div: 'div',
  span: 'span',
  blockquote: 'blockquote',
};

export function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&');
}

/**
 * Detecta conteúdo potencialmente executável ou referências externas inseguras
 * antes da sanitização (útil para alertas, auditoria e testes).
 */
export function hasUnsafeDocumentMarkup(rawHtml: string): boolean {
  if (!rawHtml) return false;
  if (/<\s*(script|iframe|object|embed|svg|style|form|img|link|meta)\b/i.test(rawHtml)) {
    return true;
  }
  if (/\bon[a-z]+\s*=/i.test(rawHtml)) {
    return true;
  }
  if (/(javascript|vbscript|data)\s*:/i.test(rawHtml)) {
    return true;
  }
  if (/(src|href|action|xlink:href)\s*=\s*['"]?\s*(https?:|\/\/)/i.test(rawHtml)) {
    return true;
  }
  return false;
}

function extractSafeAttributes(attrChunk: string): {
  align?: SafeTextAlign;
  pageBreak?: boolean;
} {
  if (!attrChunk) return {};
  const result: { align?: SafeTextAlign; pageBreak?: boolean } = {};

  // Alinhamento seguro via data-align, style="text-align: ..." ou align="..."
  const dataAlignMatch = attrChunk.match(/\bdata-align\s*=\s*["']?(left|center|right|justify)["']?/i);
  if (dataAlignMatch) {
    const candidate = dataAlignMatch[1].toLowerCase() as SafeTextAlign;
    if (SAFE_ALIGN_VALUES.has(candidate)) {
      result.align = candidate;
    }
  } else {
    const styleAlignMatch = attrChunk.match(
      /\bstyle\s*=\s*["'][^"']*text-align\s*:\s*(left|center|right|justify)/i
    );
    const htmlAlignMatch = !styleAlignMatch
      ? attrChunk.match(/\balign\s*=\s*["']?(left|center|right|justify)["']?/i)
      : null;
    const matched = styleAlignMatch?.[1] ?? htmlAlignMatch?.[1];
    if (matched) {
      const candidate = matched.toLowerCase() as SafeTextAlign;
      if (SAFE_ALIGN_VALUES.has(candidate)) {
        result.align = candidate;
      }
    }
  }

  if (/\bdata-page-break\s*=\s*["']?true["']?/i.test(attrChunk)) {
    result.pageBreak = true;
  }

  return result;
}

/**
 * Sanitiza HTML de documento mantendo exclusivamente tags estruturais permitidas,
 * atributos seguros (`data-align`, `data-page-break`) e texto escapado.
 * Remove totalmente scripts, iframes, SVGs, event handlers e URLs externas/executáveis.
 */
export function sanitizeDocumentHtml(rawHtml: string): string {
  if (!rawHtml || !rawHtml.trim()) return '';

  // 1. Remove blocos perigosos inteiros (<script>...</script>, <style>...</style>, <svg>...</svg>, etc.)
  let cleaned = rawHtml
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(DANGEROUS_BLOCK_TAG_REGEX, '')
    .replace(DANGEROUS_SINGLE_TAG_REGEX, '');

  // 2. Neutraliza protocolos executáveis em texto/atributos remanescentes
  cleaned = cleaned.replace(/(javascript|vbscript)\s*:/gi, '');

  // 3. Reconstroi apenas tags permitidas via tokenização segura
  const nodes = parseCleanTokensToAst(cleaned);
  return serializeSafeAstToHtml(nodes);
}

/**
 * Converte texto simples em parágrafos HTML sanitizados.
 */
export function plainTextToSanitizedHtml(plainText: string): string {
  if (!plainText || !plainText.trim()) return '';
  const paragraphs = plainText
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return '';
  return paragraphs
    .map((block) => `<p>${escapeHtmlText(block).replace(/\n/g, '<br />')}</p>`)
    .join('');
}

/**
 * Extrai texto plano legível a partir de HTML sanitizado (para snapshots, busca e retrocompatibilidade).
 */
export function extractPlainTextFromHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  const sanitized = sanitizeDocumentHtml(rawHtml);
  const withLineBreaks = sanitized
    .replace(/<div[^>]*data-page-break="true"[^>]*>[\s\S]*?<\/div>/gi, '\n--- Quebra de página ---\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h1|h2|h3|li|tr|div|blockquote)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<hr\s*\/?>/gi, '\n---\n')
    .replace(/<[^>]+>/g, '');

  return decodeBasicEntities(withLineBreaks)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Converte HTML (bruto ou já sanitizado) em uma árvore AST 100% segura
 * para renderização nativa em componentes React sem `dangerouslySetInnerHTML`.
 */
export function parseSanitizedHtmlToNodes(rawHtml: string): SafeDocumentNode[] {
  if (!rawHtml || !rawHtml.trim()) return [];
  const sanitized = sanitizeDocumentHtml(rawHtml);
  return parseCleanTokensToAst(sanitized);
}

function parseCleanTokensToAst(input: string): SafeDocumentNode[] {
  const root: SafeDocumentElementNode = {
    kind: 'element',
    tag: 'div',
    children: [],
  };
  const stack: SafeDocumentElementNode[] = [root];

  const tokenRegex = /(<\/?[a-zA-Z0-9]+(?:\s+[^<>]*)?\/?>)|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(input)) !== null) {
    const tagToken = match[1];
    const textToken = match[2];

    if (textToken !== undefined) {
      const decoded = decodeBasicEntities(textToken);
      if (decoded.length > 0) {
        stack[stack.length - 1].children.push({
          kind: 'text',
          text: decoded,
        });
      }
      continue;
    }

    if (!tagToken) continue;

    const tagMatch = tagToken.match(/^<\s*(\/?)\s*([a-zA-Z0-9]+)([\s\S]*?)(\/?)\s*>$/);
    if (!tagMatch) continue;

    const isClosing = tagMatch[1] === '/';
    const rawName = tagMatch[2].toLowerCase();
    const attrChunk = tagMatch[3] ?? '';
    const isSelfClosing = tagMatch[4] === '/';

    if (!ALLOWED_TAGS.has(rawName)) {
      // Tag desconhecida ou insegura: ignora o marcador sem injetar HTML
      continue;
    }

    const normalizedTag = TAG_NORMALIZATION[rawName];

    if (isClosing) {
      // Fecha até o ancestral correspondente na pilha (se existir)
      for (let idx = stack.length - 1; idx >= 1; idx -= 1) {
        if (stack[idx].tag === normalizedTag) {
          stack.splice(idx);
          break;
        }
      }
      continue;
    }

    const attrs = extractSafeAttributes(attrChunk);
    const node: SafeDocumentElementNode = {
      kind: 'element',
      tag: normalizedTag,
      ...(attrs.align ? { align: attrs.align } : {}),
      ...(attrs.pageBreak ? { pageBreak: true } : {}),
      children: [],
    };

    stack[stack.length - 1].children.push(node);

    if (!isSelfClosing && !VOID_TAGS.has(normalizedTag)) {
      stack.push(node);
    }
  }

  return root.children;
}

function serializeSafeAstToHtml(nodes: SafeDocumentNode[]): string {
  return nodes
    .map((node) => {
      if (node.kind === 'text') {
        return escapeHtmlText(node.text);
      }

      const attrParts: string[] = [];
      if (node.align) {
        attrParts.push(`data-align="${node.align}"`);
      }
      if (node.pageBreak) {
        attrParts.push('data-page-break="true"');
      }
      const attrSuffix = attrParts.length > 0 ? ` ${attrParts.join(' ')}` : '';

      if (VOID_TAGS.has(node.tag)) {
        return `<${node.tag}${attrSuffix} />`;
      }

      const inner = serializeSafeAstToHtml(node.children);
      return `<${node.tag}${attrSuffix}>${inner}</${node.tag}>`;
    })
    .join('');
}
