import React, { useMemo, useRef, useState } from 'react';
import { BRAND_CONFIG } from '@/shared/brand';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlertTriangle,
  Bold,
  Eye,
  FileCode2,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Pilcrow,
  SeparatorHorizontal,
  Table,
  Underline,
} from 'lucide-react';
import { hasUnsafeDocumentMarkup } from '@/src/domain/documentSanitizer';
import {
  DOCUMENT_DYNAMIC_FIELDS,
  type DynamicFieldDefinition,
  type DynamicFieldResolutionResult,
} from '@/src/domain/documentTemplateRules';
import type { DocumentDynamicFieldKey } from '@/src/types/models';
import { SafeDocumentRenderer } from './SafeDocumentRenderer';

interface RichDocumentEditorProps {
  headerHtml: string;
  bodyHtml: string;
  footerHtml: string;
  showOrganizationLogo: boolean;
  logoLabel: string;
  organizationName?: string;
  onChangeHeaderHtml: (val: string) => void;
  onChangeBodyHtml: (val: string) => void;
  onChangeFooterHtml: (val: string) => void;
  onChangeShowLogo: (val: boolean) => void;
  onChangeLogoLabel: (val: string) => void;
  resolvedPreview?: DynamicFieldResolutionResult;
  readOnly?: boolean;
}

const FIELD_GROUPS = Array.from(
  DOCUMENT_DYNAMIC_FIELDS.reduce((map, item) => {
    const arr = map.get(item.group) ?? [];
    arr.push(item);
    map.set(item.group, arr);
    return map;
  }, new Map<DynamicFieldDefinition['group'], DynamicFieldDefinition[]>())
);

export function RichDocumentEditor({
  headerHtml,
  bodyHtml,
  footerHtml,
  showOrganizationLogo,
  logoLabel,
  organizationName,
  onChangeHeaderHtml,
  onChangeBodyHtml,
  onChangeFooterHtml,
  onChangeShowLogo,
  onChangeLogoLabel,
  resolvedPreview,
  readOnly = false,
}: RichDocumentEditorProps) {
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [showHeaderFooter, setShowHeaderFooter] = useState(false);
  const [selectedFieldKey, setSelectedFieldKey] = useState<DocumentDynamicFieldKey>('paciente.nome');

  const unsafeDetected = useMemo(
    () =>
      hasUnsafeDocumentMarkup(headerHtml) ||
      hasUnsafeDocumentMarkup(bodyHtml) ||
      hasUnsafeDocumentMarkup(footerHtml),
    [headerHtml, bodyHtml, footerHtml]
  );

  const insertAroundSelection = (prefix: string, suffix: string, fallbackText = 'Texto') => {
    if (readOnly) return;
    const el = bodyTextareaRef.current;
    if (!el) {
      onChangeBodyHtml(`${bodyHtml}${prefix}${fallbackText}${suffix}`);
      return;
    }
    const start = el.selectionStart ?? bodyHtml.length;
    const end = el.selectionEnd ?? bodyHtml.length;
    const selected = bodyHtml.slice(start, end) || fallbackText;
    const next = `${bodyHtml.slice(0, start)}${prefix}${selected}${suffix}${bodyHtml.slice(end)}`;
    onChangeBodyHtml(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + prefix.length + selected.length + suffix.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const insertBlockSnippet = (snippet: string) => {
    if (readOnly) return;
    const el = bodyTextareaRef.current;
    if (!el) {
      onChangeBodyHtml(`${bodyHtml}\n${snippet}`);
      return;
    }
    const start = el.selectionStart ?? bodyHtml.length;
    const end = el.selectionEnd ?? bodyHtml.length;
    const next = `${bodyHtml.slice(0, start)}${snippet}${bodyHtml.slice(end)}`;
    onChangeBodyHtml(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + snippet.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const missingRequired = resolvedPreview?.missingRequiredFields ?? [];
  const missingReferenced = resolvedPreview?.missingReferencedFields ?? [];

  return (
    <div className="space-y-3">
      {/* Editor / Preview Mode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg border border-slate-200 bg-[#F4F7FA]">
          <button
            type="button"
            onClick={() => setMode('edit')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer ${
              mode === 'edit' ? 'bg-[#142D40] text-white' : 'text-[#64748B] hover:text-[#172B3A]'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Editor estruturado
          </button>
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md flex items-center gap-1.5 cursor-pointer ${
              mode === 'preview' ? 'bg-[#142D40] text-white' : 'text-[#64748B] hover:text-[#172B3A]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Prévia de impressão
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowHeaderFooter((v) => !v)}
          className="text-xs font-medium text-[#24677D] hover:text-[#142D40] cursor-pointer"
        >
          {showHeaderFooter
            ? 'Ocultar cabeçalho, rodapé e logotipo'
            : 'Configurar cabeçalho, rodapé e logotipo'}
        </button>
      </div>

      {/* Security Warning if unsafe markup was pasted */}
      {unsafeDetected && (
        <div
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>
            Conteúdo potencialmente executável ou referência externa detectada (ex.: script,
            iframe, SVG ou evento inline). Esses trechos são removidos automaticamente pela
            sanitização estrita ao visualizar ou salvar.
          </span>
        </div>
      )}

      {/* Missing Dynamic Fields Highlight */}
      {(missingRequired.length > 0 || missingReferenced.length > 0) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
            Campos dinâmicos sem preenchimento nos registros vinculados
          </div>
          {missingRequired.length > 0 && (
            <div>
              <span className="font-medium">Obrigatórios do modelo pendentes: </span>
              <span className="font-mono text-[11px]">
                {missingRequired.map((k) => `{{${k}}}`).join(', ')}
              </span>
            </div>
          )}
          {missingReferenced.length > 0 && (
            <div>
              <span className="font-medium">Marcadores no texto sem valor atual: </span>
              <span className="font-mono text-[11px]">
                {missingReferenced.map((k) => `{{${k}}}`).join(', ')}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Optional Header / Footer / Logo Settings */}
      {showHeaderFooter && (
        <div className="rounded-lg border border-slate-200 bg-[#F4F7FA]/70 p-3 space-y-3">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#172B3A] cursor-pointer">
              <input
                type="checkbox"
                checked={showOrganizationLogo}
                disabled={readOnly}
                onChange={(e) => onChangeShowLogo(e.target.checked)}
                className="rounded border-slate-300 text-[#142D40] focus:ring-[#24677D]"
              />
              Exibir identificação/logotipo da organização no cabeçalho
            </label>
            <input
              type="text"
              value={logoLabel}
              disabled={readOnly || !showOrganizationLogo}
              onChange={(e) => onChangeLogoLabel(e.target.value)}
              placeholder={`Rótulo do logotipo (ex.: ${BRAND_CONFIG.productName} Clínica Demo)`}
              className="h-8 flex-1 min-w-[200px] rounded-md border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#172B3A] mb-1">
                Cabeçalho personalizado (HTML sanitizado)
              </label>
              <textarea
                rows={3}
                value={headerHtml}
                disabled={readOnly}
                onChange={(e) => onChangeHeaderHtml(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-[#172B3A]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#172B3A] mb-1">
                Rodapé personalizado (HTML sanitizado)
              </label>
              <textarea
                rows={3}
                value={footerHtml}
                disabled={readOnly}
                onChange={(e) => onChangeFooterHtml(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-[#172B3A]"
              />
            </div>
          </div>
        </div>
      )}

      {mode === 'edit' ? (
        <div className="rounded-lg border border-slate-300 bg-white overflow-hidden">
          {/* Formatting Toolbar */}
          {!readOnly && (
            <div className="px-2.5 py-2 border-b border-slate-200 bg-[#F4F7FA] flex flex-wrap items-center gap-1">
              <ToolbarButton
                title="Título H1"
                onClick={() => insertAroundSelection('<h1>', '</h1>', 'Título principal')}
              >
                <Heading1 className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Subtítulo H2"
                onClick={() => insertAroundSelection('<h2>', '</h2>', 'Seção')}
              >
                <Heading2 className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Subtítulo H3"
                onClick={() => insertAroundSelection('<h3>', '</h3>', 'Subseção')}
              >
                <Heading3 className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Parágrafo"
                onClick={() => insertAroundSelection('<p>', '</p>', 'Parágrafo')}
              >
                <Pilcrow className="w-3.5 h-3.5" />
              </ToolbarButton>

              <span className="h-4 w-px bg-slate-300 mx-1" aria-hidden="true" />

              <ToolbarButton
                title="Negrito"
                onClick={() => insertAroundSelection('<strong>', '</strong>', 'texto em negrito')}
              >
                <Bold className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Itálico"
                onClick={() => insertAroundSelection('<em>', '</em>', 'texto em itálico')}
              >
                <Italic className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Sublinhado"
                onClick={() => insertAroundSelection('<u>', '</u>', 'texto sublinhado')}
              >
                <Underline className="w-3.5 h-3.5" />
              </ToolbarButton>

              <span className="h-4 w-px bg-slate-300 mx-1" aria-hidden="true" />

              <ToolbarButton
                title="Lista com marcadores"
                onClick={() => insertBlockSnippet('\n<ul>\n  <li>Item 1</li>\n  <li>Item 2</li>\n</ul>\n')}
              >
                <List className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Lista numerada"
                onClick={() => insertBlockSnippet('\n<ol>\n  <li>Etapa 1</li>\n  <li>Etapa 2</li>\n</ol>\n')}
              >
                <ListOrdered className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Inserir tabela"
                onClick={() =>
                  insertBlockSnippet(
                    '\n<table><thead><tr><th>Coluna 1</th><th>Coluna 2</th></tr></thead><tbody><tr><td>Dado 1</td><td>Dado 2</td></tr></tbody></table>\n'
                  )
                }
              >
                <Table className="w-3.5 h-3.5" />
              </ToolbarButton>

              <span className="h-4 w-px bg-slate-300 mx-1" aria-hidden="true" />

              <ToolbarButton
                title="Alinhar à esquerda"
                onClick={() => insertAroundSelection('<p data-align="left">', '</p>', 'Parágrafo')}
              >
                <AlignLeft className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Centralizar"
                onClick={() => insertAroundSelection('<p data-align="center">', '</p>', 'Texto centralizado')}
              >
                <AlignCenter className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Alinhar à direita"
                onClick={() => insertAroundSelection('<p data-align="right">', '</p>', 'Texto à direita')}
              >
                <AlignRight className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Justificar"
                onClick={() => insertAroundSelection('<p data-align="justify">', '</p>', 'Texto justificado')}
              >
                <AlignJustify className="w-3.5 h-3.5" />
              </ToolbarButton>
              <ToolbarButton
                title="Inserir quebra de página"
                onClick={() => insertBlockSnippet('\n<div data-page-break="true"></div>\n')}
              >
                <SeparatorHorizontal className="w-3.5 h-3.5" />
              </ToolbarButton>

              <span className="h-4 w-px bg-slate-300 mx-1" aria-hidden="true" />

              {/* Dynamic Field Inserter */}
              <div className="flex items-center gap-1 ml-auto">
                <select
                  aria-label="Selecionar campo dinâmico"
                  value={selectedFieldKey}
                  onChange={(e) => setSelectedFieldKey(e.target.value as DocumentDynamicFieldKey)}
                  className="h-7 rounded border border-slate-300 bg-white px-2 text-[11px] text-[#172B3A] max-w-[210px]"
                >
                  {FIELD_GROUPS.map(([group, fields]) => (
                    <optgroup key={group} label={group}>
                      {fields.map((field) => (
                        <option key={field.key} value={field.key}>
                          {field.label} ({`{{${field.key}}}`})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => insertBlockSnippet(`{{${selectedFieldKey}}}`)}
                  className="h-7 px-2.5 rounded bg-[#142D40] text-white text-[11px] font-medium hover:bg-[#24677D] cursor-pointer whitespace-nowrap"
                >
                  Inserir campo
                </button>
              </div>
            </div>
          )}

          <textarea
            ref={bodyTextareaRef}
            rows={11}
            readOnly={readOnly}
            value={bodyHtml}
            onChange={(e) => onChangeBodyHtml(e.target.value)}
            placeholder="Digite o conteúdo do documento utilizando a barra de formatação e campos dinâmicos..."
            className="w-full p-3 text-xs font-mono text-[#172B3A] leading-relaxed focus:outline-none resize-y"
          />

          <div className="px-3 py-1.5 border-t border-slate-200 bg-[#F4F7FA]/60 text-[11px] text-[#64748B] flex flex-wrap items-center justify-between gap-2">
            <span>
              Sanitização estrita ativa (sem scripts, iframes, SVGs ou referências externas).
            </span>
            <span className="font-mono tabular-nums">{bodyHtml.length} caracteres</span>
          </div>
        </div>
      ) : (
        <div className="bg-[#F4F7FA] p-4 rounded-lg border border-slate-200 max-h-[460px] overflow-y-auto">
          <SafeDocumentRenderer
            headerHtml={resolvedPreview?.resolvedHeaderHtml ?? headerHtml}
            bodyHtml={resolvedPreview?.resolvedBodyHtml ?? bodyHtml}
            footerHtml={resolvedPreview?.resolvedFooterHtml ?? footerHtml}
            showOrganizationLogo={showOrganizationLogo}
            logoLabel={logoLabel}
            organizationName={organizationName}
          />
        </div>
      )}
    </div>
  );
}

function ToolbarButton({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className="p-1.5 rounded text-[#172B3A] hover:bg-white hover:text-[#142D40] border border-transparent hover:border-slate-300 cursor-pointer"
    >
      {children}
    </button>
  );
}
