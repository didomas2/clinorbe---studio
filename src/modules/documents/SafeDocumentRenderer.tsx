import React, { useMemo } from 'react';
import { BRAND_CONFIG } from '@/shared/brand';
import {
  parseSanitizedHtmlToNodes,
  type SafeDocumentNode,
  type SafeTextAlign,
} from '@/src/domain/documentSanitizer';
import {
  DEMO_DOCUMENT_DISCLAIMER,
  type ClinicalDocumentStatus,
  type ProfessionalDocumentIdentificationSnapshot,
} from '@/src/types/models';

interface SafeDocumentRendererProps {
  headerHtml?: string;
  bodyHtml?: string;
  footerHtml?: string;
  /** Quando presente (ex.: documento finalizado), renderiza diretamente o snapshot congelado. */
  combinedHtmlSnapshot?: string;
  showOrganizationLogo?: boolean;
  logoLabel?: string;
  organizationName?: string;
  disclaimerLabel?: string;
  isPrintSheet?: boolean;
  documentStatus?: ClinicalDocumentStatus;
  cancellationReason?: string;
  professionalIdentification?: ProfessionalDocumentIdentificationSnapshot;
}

function alignClass(align?: SafeTextAlign): string {
  switch (align) {
    case 'center':
      return 'text-center';
    case 'right':
      return 'text-right';
    case 'justify':
      return 'text-justify';
    case 'left':
    default:
      return '';
  }
}

function renderSafeNode(node: SafeDocumentNode, key: string): React.ReactNode {
  if (node.kind === 'text') {
    return node.text;
  }

  if (node.pageBreak) {
    return (
      <div
        key={key}
        data-page-break="true"
        className="ht-page-break my-5 flex items-center gap-3 text-[11px] font-mono text-[#64748B] select-none"
      >
        <span className="h-px flex-1 border-t border-dashed border-slate-300" />
        <span>Quebra de página</span>
        <span className="h-px flex-1 border-t border-dashed border-slate-300" />
      </div>
    );
  }

  const children = node.children.map((child, idx) => renderSafeNode(child, `${key}-${idx}`));
  const alignCls = alignClass(node.align);

  switch (node.tag) {
    case 'h1':
      return (
        <h1
          key={key}
          className={`text-lg font-semibold text-[#142D40] mt-3 mb-2 leading-snug ${alignCls}`}
        >
          {children}
        </h1>
      );
    case 'h2':
      return (
        <h2
          key={key}
          className={`text-base font-semibold text-[#142D40] mt-4 mb-1.5 leading-snug ${alignCls}`}
        >
          {children}
        </h2>
      );
    case 'h3':
      return (
        <h3
          key={key}
          className={`text-sm font-semibold text-[#172B3A] mt-3 mb-1 leading-snug ${alignCls}`}
        >
          {children}
        </h3>
      );
    case 'p':
      return (
        <p key={key} className={`text-sm text-[#172B3A] leading-relaxed mb-2 ${alignCls}`}>
          {children}
        </p>
      );
    case 'strong':
      return (
        <strong key={key} className="font-semibold text-[#142D40]">
          {children}
        </strong>
      );
    case 'em':
      return (
        <em key={key} className="italic text-[#475569]">
          {children}
        </em>
      );
    case 'u':
      return (
        <u key={key} className="underline underline-offset-2">
          {children}
        </u>
      );
    case 'ul':
      return (
        <ul key={key} className="list-disc pl-5 space-y-1 text-sm text-[#172B3A] mb-2.5">
          {children}
        </ul>
      );
    case 'ol':
      return (
        <ol key={key} className="list-decimal pl-5 space-y-1 text-sm text-[#172B3A] mb-2.5">
          {children}
        </ol>
      );
    case 'li':
      return (
        <li key={key} className="leading-relaxed">
          {children}
        </li>
      );
    case 'table':
      return (
        <div key={key} className="overflow-x-auto my-3">
          <table className="w-full border-collapse border border-slate-300 text-xs text-left">
            {children}
          </table>
        </div>
      );
    case 'thead':
      return (
        <thead key={key} className="bg-[#F4F7FA] text-[#142D40] font-semibold">
          {children}
        </thead>
      );
    case 'tbody':
      return (
        <tbody key={key} className="divide-y divide-slate-200">
          {children}
        </tbody>
      );
    case 'tr':
      return (
        <tr key={key} className="border-b border-slate-200">
          {children}
        </tr>
      );
    case 'th':
      return (
        <th key={key} className="border border-slate-300 px-2.5 py-1.5 font-semibold align-top">
          {children}
        </th>
      );
    case 'td':
      return (
        <td key={key} className="border border-slate-300 px-2.5 py-1.5 align-top">
          {children}
        </td>
      );
    case 'blockquote':
      return (
        <blockquote
          key={key}
          className="border-l-2 border-[#24677D] pl-3 my-2 text-sm text-[#475569] italic"
        >
          {children}
        </blockquote>
      );
    case 'hr':
      return <hr key={key} className="my-3 border-slate-200" />;
    case 'br':
      return <br key={key} />;
    case 'span':
      return (
        <span key={key} className={alignCls}>
          {children}
        </span>
      );
    case 'div':
    default:
      return (
        <div key={key} className={alignCls}>
          {children}
        </div>
      );
  }
}

/**
 * Renderizador React 100% seguro de documentos sanitizados (sem `dangerouslySetInnerHTML`).
 */
export function SafeDocumentRenderer({
  headerHtml,
  bodyHtml,
  footerHtml,
  combinedHtmlSnapshot,
  showOrganizationLogo = true,
  logoLabel,
  organizationName,
  disclaimerLabel,
  isPrintSheet = true,
  documentStatus,
  cancellationReason,
  professionalIdentification,
}: SafeDocumentRendererProps) {
  const snapshotNodes = useMemo(
    () => (combinedHtmlSnapshot ? parseSanitizedHtmlToNodes(combinedHtmlSnapshot) : null),
    [combinedHtmlSnapshot]
  );
  const headerNodes = useMemo(
    () => (!combinedHtmlSnapshot && headerHtml ? parseSanitizedHtmlToNodes(headerHtml) : []),
    [combinedHtmlSnapshot, headerHtml]
  );
  const bodyNodes = useMemo(
    () => (!combinedHtmlSnapshot && bodyHtml ? parseSanitizedHtmlToNodes(bodyHtml) : []),
    [combinedHtmlSnapshot, bodyHtml]
  );
  const footerNodes = useMemo(
    () => (!combinedHtmlSnapshot && footerHtml ? parseSanitizedHtmlToNodes(footerHtml) : []),
    [combinedHtmlSnapshot, footerHtml]
  );

  return (
    <article
      className={
        isPrintSheet
          ? 'ht-document-print-sheet mx-auto max-w-[210mm] bg-white border border-slate-300 rounded-lg shadow-xs px-6 py-7 sm:px-9 sm:py-9 text-[#172B3A]'
          : 'bg-white text-[#172B3A]'
      }
    >
      {documentStatus === 'canceled' && (
        <div
          role="status"
          className="mb-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900"
        >
          <strong>DOCUMENTO CANCELADO (REGISTRO HISTÓRICO PRESERVADO)</strong>
          {cancellationReason ? ` — Motivo: ${cancellationReason}` : ''}
        </div>
      )}

      {showOrganizationLogo && (
        <div className="flex items-center justify-between gap-3 pb-3 mb-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div
              aria-hidden="true"
              className="w-8 h-8 rounded-md bg-[#142D40] text-white font-semibold text-xs flex items-center justify-center tracking-tight"
            >
              {BRAND_CONFIG.monogram}
            </div>
            <div>
              <div className="text-xs font-semibold text-[#142D40]">
                {logoLabel?.trim() || organizationName || BRAND_CONFIG.demoLabel}
              </div>
              <div className="text-[11px] text-[#64748B]">
                {BRAND_CONFIG.productName} · Central de Documentos · Layout A4
              </div>
            </div>
          </div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-amber-800 border border-amber-300 bg-amber-50 px-2 py-0.5 rounded">
            Demonstrativo
          </span>
        </div>
      )}

      {professionalIdentification && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 text-[11px] text-[#475569]">
          <span>
            <strong className="text-[#142D40]">{professionalIdentification.name}</strong>
            {' · '}
            {professionalIdentification.council} {professionalIdentification.registrationNumber}
            {professionalIdentification.specialty ? ` · ${professionalIdentification.specialty}` : ''}
          </span>
          {professionalIdentification.serviceLocationName && (
            <span>Local: {professionalIdentification.serviceLocationName}</span>
          )}
        </div>
      )}

      {snapshotNodes ? (
        <div>{snapshotNodes.map((n, idx) => renderSafeNode(n, `snap-${idx}`))}</div>
      ) : (
        <>
          {headerNodes.length > 0 && (
            <header className="mb-4">{headerNodes.map((n, idx) => renderSafeNode(n, `hdr-${idx}`))}</header>
          )}
          <div className="min-h-[120px]">
            {bodyNodes.length > 0 ? (
              bodyNodes.map((n, idx) => renderSafeNode(n, `body-${idx}`))
            ) : (
              <p className="text-sm text-[#64748B] italic">Sem conteúdo formatado.</p>
            )}
          </div>
          {footerNodes.length > 0 && (
            <footer className="mt-6 pt-3 border-t border-slate-200">
              {footerNodes.map((n, idx) => renderSafeNode(n, `ftr-${idx}`))}
            </footer>
          )}
        </>
      )}

      <div className="mt-6 pt-2.5 border-t border-dashed border-slate-200 text-[11px] text-[#64748B]">
        {disclaimerLabel || DEMO_DOCUMENT_DISCLAIMER}
      </div>
    </article>
  );
}
