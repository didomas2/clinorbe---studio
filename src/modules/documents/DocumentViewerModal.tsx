import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertOctagon,
  Ban,
  Copy,
  ExternalLink,
  GitBranchPlus,
  Lock,
  Pencil,
  Printer,
  Trash2,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Modal } from '@/src/components/ui/Modal';
import { plainTextToSanitizedHtml } from '@/src/domain/documentSanitizer';
import { formatDateTimePtBr, formatIsoDatePtBr } from '@/src/lib/date';
import { CLINICAL_DOCUMENT_TYPE_LABELS } from '@/src/lib/locale';
import {
  AUTHORIZATION_SCOPE_LABELS,
  DEMO_DOCUMENT_DISCLAIMER,
  DEMO_SIGNATURE_DISCLAIMER,
  DOCUMENT_CATEGORY_LABELS,
  DOCUMENT_SUBTYPE_LABELS,
  type Appointment,
  type ClinicalDocumentRecord,
  type ClinicalNote,
  type DocumentAuthorizationRevocation,
  type Patient,
  type Professional,
} from '@/src/types/models';
import { SafeDocumentRenderer } from './SafeDocumentRenderer';

interface DocumentViewerModalProps {
  document: ClinicalDocumentRecord | null;
  onClose: () => void;
  clinicName: string;
  organizationName?: string;
  timezone: string;
  patient?: Patient;
  professional?: Professional;
  appointment?: Appointment;
  clinicalNote?: ClinicalNote;
  amendments?: readonly ClinicalDocumentRecord[];
  revocations?: readonly DocumentAuthorizationRevocation[];
  canGenerate: boolean;
  canFinalize?: boolean;
  canRevoke?: boolean;
  onEditDraft: (doc: ClinicalDocumentRecord) => void;
  onRequestFinalize: (doc: ClinicalDocumentRecord) => void;
  onRequestDeleteDraft: (doc: ClinicalDocumentRecord) => void;
  onDuplicateAsDraft: (doc: ClinicalDocumentRecord) => void;
  onCreateAmendment?: (doc: ClinicalDocumentRecord, reason: string) => Promise<void>;
  onCancelDocument?: (doc: ClinicalDocumentRecord, reason: string) => Promise<void>;
  onRequestRevoke?: (doc: ClinicalDocumentRecord) => void;
  onSelectDocument?: (docId: string) => void;
}

export function DocumentViewerModal({
  document: doc,
  onClose,
  clinicName,
  organizationName,
  timezone,
  patient,
  professional,
  appointment,
  clinicalNote,
  amendments = [],
  revocations = [],
  canGenerate,
  canFinalize = true,
  canRevoke = false,
  onEditDraft,
  onRequestFinalize,
  onRequestDeleteDraft,
  onDuplicateAsDraft,
  onCreateAmendment,
  onCancelDocument,
  onRequestRevoke,
  onSelectDocument,
}: DocumentViewerModalProps) {
  const [amendmentBoxOpen, setAmendmentBoxOpen] = useState(false);
  const [amendmentReason, setAmendmentReason] = useState('');
  const [creatingAmendment, setCreatingAmendment] = useState(false);
  const [cancelBoxOpen, setCancelBoxOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelingDoc, setCancelingDoc] = useState(false);

  const canBeRevoked = useMemo(() => {
    if (!doc || doc.status !== 'finalized' || doc.revokedAt) return false;
    return (
      doc.category === 'informed_consent' ||
      doc.category === 'image_use_authorization' ||
      doc.category === 'administrative_authorization' ||
      doc.category === 'communication_preference' ||
      doc.category === 'data_processing_authorization'
    );
  }, [doc]);

  if (!doc) return null;

  const isDraft = doc.status === 'draft';
  const isFinalized = doc.status === 'finalized';
  const isCanceled = doc.status === 'canceled';
  const categoryLabel = doc.category
    ? DOCUMENT_CATEGORY_LABELS[doc.category]
    : CLINICAL_DOCUMENT_TYPE_LABELS[doc.documentType] ?? doc.documentType;
  const subtypeLabel = doc.subtype ? DOCUMENT_SUBTYPE_LABELS[doc.subtype] : null;

  const handlePrintPdf = () => {
    window.print();
  };

  const handleSubmitAmendment = async () => {
    if (!onCreateAmendment || !amendmentReason.trim()) return;
    setCreatingAmendment(true);
    try {
      await onCreateAmendment(doc, amendmentReason.trim());
      setAmendmentReason('');
      setAmendmentBoxOpen(false);
    } finally {
      setCreatingAmendment(false);
    }
  };

  const handleSubmitCancel = async () => {
    if (!onCancelDocument || !cancelReason.trim()) return;
    setCancelingDoc(true);
    try {
      await onCancelDocument(doc, cancelReason.trim());
      setCancelReason('');
      setCancelBoxOpen(false);
    } finally {
      setCancelingDoc(false);
    }
  };

  return (
    <Modal
      open={Boolean(doc)}
      onClose={onClose}
      size="xl"
      title={doc.title}
      subtitle={`${categoryLabel}${subtypeLabel ? ` · ${subtypeLabel}` : ''} · ${
        isDraft
          ? 'Rascunho em edição'
          : isCanceled
            ? `Cancelado v${doc.versionNumber ?? 1} (Histórico preservado)`
            : `Finalizado v${doc.versionNumber ?? 1} (Demo)`
      }`}
    >
      <div className="space-y-5">
        <div className="ht-print-hidden rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-900">
          {doc.disclaimerLabel || DEMO_DOCUMENT_DISCLAIMER} · {DEMO_SIGNATURE_DISCLAIMER}
        </div>

        {isCanceled && (
          <div
            role="status"
            className="ht-print-hidden rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 space-y-1"
          >
            <div className="font-semibold flex items-center gap-1.5">
              <Ban className="w-4 h-4 text-red-700" />
              Documento cancelado em {doc.canceledAt ? formatDateTimePtBr(doc.canceledAt, timezone) : '—'}
            </div>
            <div className="text-[11px] text-red-800">
              Motivo: {doc.cancellationReason || 'Não especificado'} · Registrado por:{' '}
              {doc.canceledByName || 'Profissional Demo'}
            </div>
            <div className="text-[11px] text-red-700">
              O conteúdo original permanece preservado em modo somente leitura para auditoria histórica.
            </div>
          </div>
        )}

        {doc.isAdministrativeDeclaration && (
          <div className="ht-print-hidden rounded-lg border border-slate-200 bg-[#F4F7FA] px-3.5 py-2 text-xs text-[#172B3A]">
            <strong>Declaração administrativa:</strong> documento exclusivamente comprobatório de
            comparecimento (distinto de atestado clínico; não contém diagnóstico).
          </div>
        )}

        {doc.revokedAt && (
          <div
            role="status"
            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 space-y-1"
          >
            <div className="font-semibold flex items-center gap-1.5">
              <AlertOctagon className="w-4 h-4 text-red-700" />
              Autorização / consentimento revogado em {formatDateTimePtBr(doc.revokedAt, timezone)}
            </div>
            {revocations.map((rev) => (
              <div key={rev.id} className="text-[11px] text-red-800">
                Escopo: {AUTHORIZATION_SCOPE_LABELS[rev.authorizationScope]} · Motivo: {rev.reason}{' '}
                · Registrado por: {rev.revokedByName}
              </div>
            ))}
            <div className="text-[11px] text-red-700">
              O documento original permanece preservado integralmente no histórico sem sobrescrita.
            </div>
          </div>
        )}

        {/* Structured metadata grid */}
        <dl className="ht-print-hidden grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-2.5 text-xs border-b border-slate-200 pb-4">
          <div>
            <dt className="text-[#64748B]">Paciente</dt>
            <dd className="text-[#172B3A] font-medium mt-0.5">
              {patient?.fullName ?? 'Paciente não localizado'}{' '}
              {patient && (
                <span className="font-mono tabular-nums text-[#64748B] font-normal">
                  ({patient.internalCode})
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B]">Profissional responsável</dt>
            <dd className="text-[#172B3A] font-medium mt-0.5">
              {doc.professionalIdentificationSnapshot?.name ?? professional?.name ?? 'Profissional não localizado'}
              {(doc.professionalIdentificationSnapshot?.council || professional?.council) && (
                <span className="text-[#64748B] font-normal">
                  {' · '}
                  {doc.professionalIdentificationSnapshot?.council ?? professional?.council}{' '}
                  {doc.professionalIdentificationSnapshot?.registrationNumber ?? professional?.registrationNumber}
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B]">Unidade / Local de atendimento</dt>
            <dd className="text-[#172B3A] font-medium mt-0.5">
              {doc.professionalIdentificationSnapshot?.serviceLocationName ?? clinicName}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B]">Situação e versão</dt>
            <dd
              className={`font-semibold mt-0.5 ${
                isCanceled ? 'text-red-700' : isDraft ? 'text-amber-800' : 'text-[#24677D]'
              }`}
            >
              {isCanceled
                ? `Cancelado v${doc.versionNumber ?? 1} (histórico)`
                : isDraft
                  ? `Rascunho v${doc.versionNumber ?? 1} (editável)`
                  : `Finalizado v${doc.versionNumber ?? 1} (imutável)`}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B]">Criado em</dt>
            <dd className="text-[#172B3A] font-mono tabular-nums mt-0.5">
              {formatDateTimePtBr(doc.createdAt, timezone)}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B]">Emissão / Finalização</dt>
            <dd className="text-[#172B3A] font-mono tabular-nums mt-0.5">
              {formatDateTimePtBr(doc.issuedAt ?? doc.finalizedAt ?? doc.updatedAt, timezone)}
            </dd>
          </div>
          {doc.templateNameSnapshot && (
            <div className="sm:col-span-3">
              <dt className="text-[#64748B]">Modelo de origem (congelado no registro)</dt>
              <dd className="text-[#172B3A] mt-0.5">
                {doc.templateNameSnapshot} (v{doc.templateVersionSnapshot ?? 1})
              </dd>
            </div>
          )}
          {doc.isAmendment && doc.amendmentReason && (
            <div className="sm:col-span-3">
              <dt className="text-[#64748B]">Motivo do aditivo / nova versão</dt>
              <dd className="text-[#172B3A] mt-0.5">{doc.amendmentReason}</dd>
            </div>
          )}
          {appointment && (
            <div className="sm:col-span-3">
              <dt className="text-[#64748B]">Atendimento vinculado</dt>
              <dd className="text-[#172B3A] font-mono tabular-nums mt-0.5">
                {formatIsoDatePtBr(appointment.date)} · {appointment.startTime}–{appointment.endTime}{' '}
                ({appointment.type})
              </dd>
            </div>
          )}
          {clinicalNote && (
            <div className="sm:col-span-3">
              <dt className="text-[#64748B]">Registro clínico vinculado (evolução)</dt>
              <dd className="text-[#172B3A] mt-0.5">
                {clinicalNote.reason} ·{' '}
                <span className="font-mono tabular-nums text-[#64748B]">
                  {formatDateTimePtBr(clinicalNote.dateTime, timezone)}
                </span>
              </dd>
            </div>
          )}
        </dl>

        {/* Printable Document Sheet A4 (Zero dangerouslySetInnerHTML) */}
        <div className="bg-[#F4F7FA] p-3 sm:p-4 rounded-lg border border-slate-200 max-h-[480px] overflow-y-auto">
          <SafeDocumentRenderer
            combinedHtmlSnapshot={doc.renderedHtmlSnapshot}
            headerHtml={doc.headerHtml}
            bodyHtml={doc.bodyHtml ?? plainTextToSanitizedHtml(doc.content)}
            footerHtml={doc.footerHtml}
            showOrganizationLogo={doc.showOrganizationLogo ?? true}
            logoLabel={doc.logoLabel ?? clinicName}
            organizationName={organizationName ?? clinicName}
            disclaimerLabel={doc.disclaimerLabel}
            documentStatus={doc.status}
            cancellationReason={doc.cancellationReason}
            professionalIdentification={doc.professionalIdentificationSnapshot}
          />
        </div>

        {/* Linked Amendments History */}
        {amendments.length > 0 && (
          <div className="ht-print-hidden rounded-lg border border-slate-200 bg-white p-3 space-y-2">
            <div className="text-xs font-semibold text-[#142D40]">
              Aditivos e versões vinculadas ({amendments.length})
            </div>
            <ul className="divide-y divide-slate-100 text-xs">
              {amendments.map((item) => (
                <li key={item.id} className="py-1.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-medium text-[#172B3A]">{item.title}</span>
                    {item.amendmentReason && (
                      <span className="text-[#64748B]"> — {item.amendmentReason}</span>
                    )}
                  </div>
                  {onSelectDocument && (
                    <button
                      type="button"
                      onClick={() => onSelectDocument(item.id)}
                      className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer shrink-0"
                    >
                      Abrir v{item.versionNumber ?? 2}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Inline Amendment Composer */}
        {amendmentBoxOpen && isFinalized && onCreateAmendment && (
          <div className="ht-print-hidden rounded-lg border border-slate-300 bg-[#F4F7FA] p-3.5 space-y-2.5">
            <div className="text-xs font-semibold text-[#142D40]">
              Criar aditivo / nova versão vinculada (preserva o documento original imutável)
            </div>
            <input
              type="text"
              value={amendmentReason}
              onChange={(e) => setAmendmentReason(e.target.value)}
              placeholder="Informe o motivo da correção ou aditivo (ex.: ajuste de prazo ou complemento de orientação)"
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs text-[#172B3A]"
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAmendmentBoxOpen(false)}
                disabled={creatingAmendment}
              >
                Cancelar
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={creatingAmendment || !amendmentReason.trim()}
                onClick={() => void handleSubmitAmendment()}
              >
                Gerar rascunho de aditivo
              </Button>
            </div>
          </div>
        )}

        {/* Inline Cancel Document Composer */}
        {cancelBoxOpen && !isCanceled && onCancelDocument && (
          <div className="ht-print-hidden rounded-lg border border-red-200 bg-red-50/70 p-3.5 space-y-2.5">
            <div className="text-xs font-semibold text-red-900">
              Cancelar documento (preserva o conteúdo original no histórico sem exclusão física)
            </div>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Informe o motivo do cancelamento (obrigatório para trilha histórica)"
              className="h-9 w-full rounded-md border border-red-300 bg-white px-3 text-xs text-[#172B3A]"
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setCancelBoxOpen(false)}
                disabled={cancelingDoc}
              >
                Voltar
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={cancelingDoc || !cancelReason.trim()}
                onClick={() => void handleSubmitCancel()}
              >
                Confirmar cancelamento
              </Button>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="ht-print-hidden flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            {patient && (
              <Link to={`/pacientes/${patient.id}`}>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<ExternalLink className="w-3.5 h-3.5" />}
                >
                  Perfil do paciente
                </Button>
              </Link>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={handlePrintPdf}
              icon={<Printer className="w-3.5 h-3.5" />}
            >
              Imprimir A4 / Exportar PDF
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canGenerate && isFinalized && onCreateAmendment && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setCancelBoxOpen(false);
                  setAmendmentBoxOpen((v) => !v);
                }}
                icon={<GitBranchPlus className="w-3.5 h-3.5" />}
              >
                Criar aditivo / nova versão
              </Button>
            )}

            {canGenerate && !isCanceled && onCancelDocument && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setAmendmentBoxOpen(false);
                  setCancelBoxOpen((v) => !v);
                }}
                icon={<Ban className="w-3.5 h-3.5" />}
              >
                Cancelar documento
              </Button>
            )}

            {canRevoke && canBeRevoked && onRequestRevoke && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => onRequestRevoke(doc)}
                icon={<AlertOctagon className="w-3.5 h-3.5" />}
              >
                Registrar revogação
              </Button>
            )}

            {canGenerate && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onDuplicateAsDraft(doc)}
                icon={<Copy className="w-3.5 h-3.5" />}
              >
                Duplicar
              </Button>
            )}

            {canGenerate && isDraft && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onEditDraft(doc)}
                  icon={<Pencil className="w-3.5 h-3.5" />}
                >
                  Editar
                </Button>
                {canFinalize && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onRequestFinalize(doc)}
                    icon={<Lock className="w-3.5 h-3.5" />}
                  >
                    Finalizar (Demo)
                  </Button>
                )}
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => onRequestDeleteDraft(doc)}
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                >
                  Descartar
                </Button>
              </>
            )}

            <Button variant="secondary" size="sm" onClick={onClose}>
              Fechar
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
