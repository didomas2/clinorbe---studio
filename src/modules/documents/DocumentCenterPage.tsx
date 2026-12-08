import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Copy,
  Eye,
  FilePlus2,
  FileSignature,
  FileText,
  Lock,
  Pencil,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { ModuleBackendUnavailableBanner } from '@/src/components/ui/ModuleBackendUnavailableBanner';
import {
  CLINICAL_DOCUMENT_TYPES,
  computeDocumentCenterSummary,
  DEFAULT_DOCUMENT_CENTER_FILTERS,
  filterAndSortClinicalDocuments,
  type DocumentCenterFilters,
  type DocumentCenterSortBy,
  type DocumentCenterStatusFilter,
  type DocumentCenterTypeFilter,
} from '@/src/domain/documentCenterRules';
import { formatDateTimePtBr } from '@/src/lib/date';
import { CLINICAL_DOCUMENT_TYPE_LABELS } from '@/src/lib/locale';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { clinicService } from '@/src/services/clinicService';
import { attachmentService } from '@/src/services/attachmentService';
import { documentCenterService } from '@/src/services/documentCenterService';
import { documentSignatureService } from '@/src/services/documentSignatureService';
import {
  DOCUMENT_CATEGORY_LABELS,
  DOCUMENT_SUBTYPE_LABELS,
  type Appointment,
  type ClinicalDocumentRecord,
  type ClinicDataSnapshot,
  type DocumentControlIndicatorsSummary,
  type EntityId,
  type Patient,
  type Professional,
  type SurgicalCase,
} from '@/src/types/models';
import { AttachmentsTab } from './AttachmentsTab';
import { ConsentComposerModal } from './ConsentComposerModal';
import { ConsentsAndAuthorizationsTab } from './ConsentsAndAuthorizationsTab';
import {
  DocumentDraftModal,
  type DocumentDraftSubmitValues,
} from './DocumentDraftModal';
import { DocumentTemplatesTab } from './DocumentTemplatesTab';
import { DocumentViewerModal } from './DocumentViewerModal';
import { PatientImageGalleryTab } from './PatientImageGalleryTab';
import { RevokeAuthorizationModal } from './RevokeAuthorizationModal';
import { ServiceAgreementModal } from './ServiceAgreementModal';
import { ServiceAgreementsTab } from './ServiceAgreementsTab';
import { SharingAndControlTab } from './SharingAndControlTab';
import { SignaturesTab } from './SignaturesTab';

type DocumentCenterTab =
  | 'todos'
  | 'rascunhos'
  | 'clinicos'
  | 'contratos'
  | 'consentimentos'
  | 'modelos'
  | 'finalizados'
  | 'cancelados'
  | 'arquivos'
  | 'galeria'
  | 'assinaturas'
  | 'controle';

const VALID_TABS: readonly DocumentCenterTab[] = [
  'todos',
  'rascunhos',
  'clinicos',
  'contratos',
  'consentimentos',
  'modelos',
  'finalizados',
  'cancelados',
  'arquivos',
  'galeria',
  'assinaturas',
  'controle',
];

const SORT_LABELS: Record<DocumentCenterSortBy, string> = {
  updated_desc: 'Atualizados recentemente',
  created_desc: 'Criados recentemente',
  title_asc: 'Título (A–Z)',
  patient_asc: 'Paciente (A–Z)',
};

export function DocumentCenterPage() {
  const { tab } = useParams<{ tab?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { activeProfessional, effectivePermissions, hasPermission } = useSession();

  const canViewClinicalDocs = hasPermission('documents.view');
  const canGenerate = hasPermission('documents.generate');
  const canFinalize = hasPermission('documents.finalize');
  const canManageTemplates = hasPermission('documents.templates.manage');
  const canManageContracts = hasPermission('documents.contracts.manage');
  const canManageConsents = hasPermission('documents.consents.manage');
  const canRevoke = hasPermission('documents.authorizations.revoke');
  const canManageAttachments = hasPermission('documents.attachments.manage');
  const canViewGallery = hasPermission('documents.gallery.view');
  const canManageSignatures = hasPermission('documents.signatures.manage');
  const canManageSharing = hasPermission('documents.share.manage');
  const canViewAudit = hasPermission('documents.audit.view');
  const canManageRetention = hasPermission('organization.manage') || canManageTemplates;

  const defaultTab: DocumentCenterTab = canViewClinicalDocs
    ? 'todos'
    : canManageContracts
      ? 'contratos'
      : canManageAttachments
        ? 'arquivos'
        : 'modelos';

  const activeTab: DocumentCenterTab =
    tab && VALID_TABS.includes(tab as DocumentCenterTab)
      ? (tab as DocumentCenterTab)
      : defaultTab;

  const [snapshot, setSnapshot] = useState<ClinicDataSnapshot | null>(null);
  const [controlIndicators, setControlIndicators] =
    useState<DocumentControlIndicatorsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const [filters, setFilters] = useState<DocumentCenterFilters>(() => ({
    ...DEFAULT_DOCUMENT_CENTER_FILTERS,
    patientId: searchParams.get('patientId') || 'all',
  }));

  const [draftModalOpen, setDraftModalOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<ClinicalDocumentRecord | null>(null);
  const [agreementModalOpen, setAgreementModalOpen] = useState(false);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [viewingDocId, setViewingDocId] = useState<EntityId | null>(null);
  const [revokingDoc, setRevokingDoc] = useState<ClinicalDocumentRecord | null>(null);
  const [confirmFinalizeDoc, setConfirmFinalizeDoc] = useState<ClinicalDocumentRecord | null>(
    null
  );
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<ClinicalDocumentRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const deepLinkBudgetId = searchParams.get('budgetId') || undefined;
  const deepLinkSurgicalCaseId = searchParams.get('surgicalCaseId') || undefined;

  // Synchronize status/category filters with active tab
  useEffect(() => {
    const nextStatus: DocumentCenterStatusFilter =
      activeTab === 'rascunhos'
        ? 'draft'
        : activeTab === 'finalizados'
          ? 'finalized'
          : activeTab === 'cancelados'
            ? 'canceled'
            : 'all';
    setFilters((prev) => ({
      ...prev,
      status: nextStatus,
      category: activeTab === 'clinicos' ? 'clinical_document' : 'all',
    }));
  }, [activeTab]);

  // Synchronize query params when deep-linked from Patient, Budget or Surgical Case
  useEffect(() => {
    const queryPatient = searchParams.get('patientId');
    if (queryPatient) {
      setFilters((prev) =>
        prev.patientId === queryPatient ? prev : { ...prev, patientId: queryPatient }
      );
    }
    if (activeTab === 'contratos' && deepLinkBudgetId && canManageContracts) {
      setAgreementModalOpen(true);
    }
    if (activeTab === 'consentimentos' && deepLinkSurgicalCaseId && canManageConsents) {
      setConsentModalOpen(true);
    }
  }, [searchParams, activeTab, deepLinkBudgetId, deepLinkSurgicalCaseId, canManageContracts, canManageConsents]);

  const loadSnapshot = useCallback(async () => {
    setLoadError(null);
    await attachmentService.ensureSeedAttachmentBinariesHydrated();
    const res = await clinicService.loadSnapshot();
    if (res.ok && res.data) {
      setSnapshot(res.data);
      const indRes = await documentSignatureService.getControlIndicatorsSummary();
      if (indRes.ok && indRes.data) {
        setControlIndicators(indRes.data);
      }
    } else {
      setLoadError(res.error ?? 'Não foi possível carregar os documentos demonstrativos.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isBackendPersistenceMode()) {
      setLoading(false);
      return;
    }
    void loadSnapshot();
  }, [loadSnapshot]);

  const patientMap = useMemo(() => {
    const map = new Map<EntityId, Patient>();
    for (const p of snapshot?.patients ?? []) {
      map.set(p.id, p);
    }
    return map;
  }, [snapshot?.patients]);

  const professionalMap = useMemo(() => {
    const map = new Map<EntityId, Professional>();
    for (const prof of snapshot?.professionals ?? []) {
      map.set(prof.id, prof);
    }
    return map;
  }, [snapshot?.professionals]);

  const appointmentMap = useMemo(() => {
    const map = new Map<EntityId, Appointment>();
    for (const appt of snapshot?.appointments ?? []) {
      map.set(appt.id, appt);
    }
    return map;
  }, [snapshot?.appointments]);

  const clinicalNoteMap = useMemo(() => {
    const map = new Map<EntityId, ClinicDataSnapshot['clinicalNotes'][number]>();
    for (const note of snapshot?.clinicalNotes ?? []) {
      map.set(note.id, note);
    }
    return map;
  }, [snapshot?.clinicalNotes]);

  const surgicalCaseMap = useMemo(() => {
    const map = new Map<EntityId, SurgicalCase>();
    for (const sc of snapshot?.surgicalCases ?? []) {
      map.set(sc.id, sc);
    }
    return map;
  }, [snapshot?.surgicalCases]);

  const allDocuments = useMemo(() => {
    const raw = snapshot?.clinicalDocuments ?? [];
    if (canViewClinicalDocs) return raw;
    // Papéis não-clínicos (ex.: financeiro/administrativo sem vínculo assistencial) acessam apenas contratos de serviço
    return canManageContracts ? raw.filter((d) => d.category === 'service_agreement') : [];
  }, [snapshot?.clinicalDocuments, canViewClinicalDocs, canManageContracts]);
  const allTemplates = snapshot?.documentTemplates ?? [];
  const allRevocations = snapshot?.documentRevocations ?? [];

  const serviceAgreementDocs = useMemo(
    () => allDocuments.filter((d) => d.category === 'service_agreement'),
    [allDocuments]
  );

  const consentAndAuthDocs = useMemo(
    () =>
      allDocuments.filter(
        (d) =>
          d.category === 'informed_consent' ||
          d.category === 'image_use_authorization' ||
          d.category === 'administrative_authorization' ||
          d.category === 'communication_preference' ||
          d.category === 'data_processing_authorization'
      ),
    [allDocuments]
  );

  const summary = useMemo(
    () => computeDocumentCenterSummary(allDocuments),
    [allDocuments]
  );

  const visibleDocuments = useMemo(
    () => filterAndSortClinicalDocuments(allDocuments, filters, patientMap, professionalMap),
    [allDocuments, filters, patientMap, professionalMap]
  );

  const viewingDocument = useMemo(
    () => (viewingDocId ? allDocuments.find((d) => d.id === viewingDocId) ?? null : null),
    [allDocuments, viewingDocId]
  );

  const viewingAmendments = useMemo(
    () =>
      viewingDocument
        ? allDocuments.filter((d) => d.amendedDocumentId === viewingDocument.id)
        : [],
    [allDocuments, viewingDocument]
  );

  const viewingRevocations = useMemo(
    () =>
      viewingDocument
        ? allRevocations.filter((r) => r.documentId === viewingDocument.id)
        : [],
    [allRevocations, viewingDocument]
  );

  const hasActiveSecondaryFilters =
    filters.query.trim().length > 0 ||
    filters.documentType !== 'all' ||
    filters.patientId !== 'all' ||
    filters.professionalId !== 'all';

  if (isBackendPersistenceMode()) {
    return (
      <div className="space-y-4">
        <ModuleBackendUnavailableBanner moduleName="Central de Documentos" />
      </div>
    );
  }

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const clinicName = snapshot?.clinic.tradeName || snapshot?.clinic.name || 'Clínica Demo';
  const defaultProfessionalId =
    activeProfessional?.id ?? snapshot?.professionals[0]?.id ?? '';

  const showFeedback = (text: string, isError = false) => {
    setFeedback({ text, isError });
  };

  const handleSelectTab = (nextTab: DocumentCenterTab) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('budgetId');
    nextParams.delete('surgicalCaseId');
    const queryString = nextParams.toString();
    const basePath = nextTab === 'todos' ? '/documentos' : `/documentos/${nextTab}`;
    navigate(queryString ? `${basePath}?${queryString}` : basePath);
  };

  const handleClearFilters = () => {
    setFilters({
      ...DEFAULT_DOCUMENT_CENTER_FILTERS,
      status:
        activeTab === 'rascunhos'
          ? 'draft'
          : activeTab === 'finalizados'
            ? 'finalized'
            : activeTab === 'cancelados'
              ? 'canceled'
              : 'all',
      category: activeTab === 'clinicos' ? 'clinical_document' : 'all',
    });
    if (searchParams.has('patientId')) {
      const next = new URLSearchParams(searchParams);
      next.delete('patientId');
      setSearchParams(next, { replace: true });
    }
  };

  const handleOpenNewDraft = () => {
    setEditingDraft(null);
    setDraftModalOpen(true);
  };

  const handleOpenEditDraft = (doc: ClinicalDocumentRecord) => {
    setViewingDocId(null);
    setEditingDraft(doc);
    setDraftModalOpen(true);
  };

  const handleSubmitDraft = async (values: DocumentDraftSubmitValues) => {
    setBusy(true);
    try {
      const res = editingDraft
        ? await documentCenterService.updateDraftDocument(editingDraft.id, {
            professionalId: values.professionalId,
            appointmentId: values.appointmentId,
            clinicalNoteId: values.clinicalNoteId,
            serviceLocationId: values.serviceLocationId,
            treatmentPlanId: values.treatmentPlanId,
            surgicalCaseId: values.surgicalCaseId,
            category: values.category,
            subtype: values.subtype,
            documentType: values.documentType,
            templateId: values.templateId,
            title: values.title,
            content: values.content,
            headerHtml: values.headerHtml,
            bodyHtml: values.bodyHtml,
            footerHtml: values.footerHtml,
            showOrganizationLogo: values.showOrganizationLogo,
            logoLabel: values.logoLabel,
            prescriptionItems: values.prescriptionItems,
            finalize: values.finalize,
            finalizedByName: activeProfessional?.name,
            effectivePermissions,
          })
        : await documentCenterService.createDocument({
            ...values,
            finalizedByName: activeProfessional?.name,
            effectivePermissions,
          });

      if (!res.ok) {
        showFeedback(res.error ?? 'Não foi possível salvar o documento demonstrativo.', true);
        return;
      }

      await loadSnapshot();
      setDraftModalOpen(false);
      setEditingDraft(null);
      showFeedback(
        values.finalize
          ? 'Documento demonstrativo finalizado com snapshot histórico congelado.'
          : editingDraft
            ? 'Rascunho atualizado com sucesso.'
            : 'Rascunho de documento salvo com sucesso.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmFinalize = async () => {
    if (!confirmFinalizeDoc) return;
    setBusy(true);
    try {
      const res = await documentCenterService.finalizeDraftDocument(
        confirmFinalizeDoc.id,
        activeProfessional?.name,
        effectivePermissions
      );
      if (!res.ok) {
        showFeedback(res.error ?? 'Não foi possível finalizar o rascunho.', true);
      } else {
        await loadSnapshot();
        showFeedback(
          `Documento "${confirmFinalizeDoc.title}" finalizado e congelado no histórico demonstrativo.`
        );
      }
      setConfirmFinalizeDoc(null);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteDraft = async () => {
    if (!confirmDeleteDoc) return;
    setBusy(true);
    try {
      const res = await documentCenterService.deleteDraftDocument(
        confirmDeleteDoc.id,
        effectivePermissions
      );
      if (!res.ok) {
        showFeedback(res.error ?? 'Não foi possível descartar o rascunho.', true);
      } else {
        if (viewingDocId === confirmDeleteDoc.id) {
          setViewingDocId(null);
        }
        await loadSnapshot();
        showFeedback(`Rascunho "${confirmDeleteDoc.title}" descartado.`);
      }
      setConfirmDeleteDoc(null);
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicateAsDraft = async (doc: ClinicalDocumentRecord) => {
    setBusy(true);
    try {
      const res = await documentCenterService.duplicateAsDraft(
        doc.id,
        defaultProfessionalId || undefined,
        effectivePermissions
      );
      if (!res.ok || !res.data) {
        showFeedback(res.error ?? 'Não foi possível duplicar o documento como rascunho.', true);
        return;
      }
      await loadSnapshot();
      setViewingDocId(null);
      setEditingDraft(res.data);
      setDraftModalOpen(true);
      showFeedback(
        `Novo rascunho criado a partir de "${doc.title}". O documento original permanece inalterado.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAmendment = async (doc: ClinicalDocumentRecord, reason: string) => {
    setBusy(true);
    try {
      const res = await documentCenterService.createAmendmentDocument(doc.id, {
        amendmentReason: reason,
        professionalId: defaultProfessionalId || undefined,
        finalize: false,
        effectivePermissions,
      });
      if (!res.ok || !res.data) {
        showFeedback(res.error ?? 'Não foi possível gerar o aditivo/nova versão.', true);
        return;
      }
      await loadSnapshot();
      setViewingDocId(res.data.id);
      showFeedback(
        `Rascunho de aditivo v${res.data.versionNumber} criado. O documento original permanece imutável.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCancelDocument = async (doc: ClinicalDocumentRecord, reason: string) => {
    setBusy(true);
    try {
      const res = await documentCenterService.cancelDocument(doc.id, {
        reason,
        canceledByName: activeProfessional?.name,
        effectivePermissions,
      });
      if (!res.ok) {
        showFeedback(res.error ?? 'Não foi possível cancelar o documento.', true);
        return;
      }
      await loadSnapshot();
      showFeedback(
        `Documento "${doc.title}" cancelado com preservação integral do conteúdo original no histórico.`
      );
    } finally {
      setBusy(false);
    }
  };

  const isTableListTab =
    activeTab === 'todos' ||
    activeTab === 'rascunhos' ||
    activeTab === 'clinicos' ||
    activeTab === 'finalizados' ||
    activeTab === 'cancelados';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
            Central de Documentos
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Editor visual sanitizado, modelos versionados, documentos clínicos, contratos
            ilustrativos e consentimentos com autorizações independentes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canGenerate && (
            <Button
              variant="primary"
              size="sm"
              onClick={handleOpenNewDraft}
              disabled={loading || !snapshot}
              icon={<FilePlus2 className="w-4 h-4" />}
            >
              Documento clínico
            </Button>
          )}
          {canManageContracts && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setAgreementModalOpen(true)}
              disabled={loading || !snapshot}
              icon={<FileSignature className="w-4 h-4" />}
            >
              Novo contrato
            </Button>
          )}
          {canManageConsents && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConsentModalOpen(true)}
              disabled={loading || !snapshot}
              icon={<ShieldCheck className="w-4 h-4" />}
            >
              Consentimento / Autorização
            </Button>
          )}
        </div>
      </div>

      {/* Quiet local demonstration notice */}
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-[#64748B] flex flex-wrap items-center justify-between gap-2">
        <span>
          Documentos demonstrativos em <span className="font-mono text-[#172B3A]">demo_local</span> —
          sem assinatura eletrônica real, sem validade jurídica/regulatória homologada e sem envio
          externo.
        </span>
        <span className="font-mono tabular-nums text-[11px] text-[#64748B]">
          Snapshots imutáveis · Aditivos vinculados · Revogação independente
        </span>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.isError ? 'alert' : 'status'}
          className={`px-4 py-2.5 rounded-lg text-xs border flex items-center justify-between gap-3 ${
            feedback.isError
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium underline cursor-pointer shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Load error */}
      {loadError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg text-xs border bg-red-50 border-red-200 text-red-800 flex items-center justify-between gap-3"
        >
          <span>{loadError}</span>
          <Button variant="secondary" size="sm" onClick={() => void loadSnapshot()}>
            Tentar novamente
          </Button>
        </div>
      )}

      {/* KPI Strip */}
      <section
        aria-label="Resumo da central de documentos"
        className="grid grid-cols-2 lg:grid-cols-5 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
      >
        <div className="p-4">
          <div className="text-xs text-[#64748B]">Total de documentos</div>
          <div className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1">
            {loading ? '—' : summary.totalCount}
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">
            {loading
              ? ''
              : `${summary.draftCount} rascunhos · ${summary.finalizedCount} finalizados · ${summary.canceledCount} cancelados`}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#64748B]">Contratos ilustrativos</div>
          <div className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1">
            {loading ? '—' : summary.contractsCount}
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">
            Sem criação automática de títulos
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#64748B]">Consentimentos e autoriz.</div>
          <div className="text-2xl font-semibold text-[#24677D] font-mono tabular-nums mt-1">
            {loading ? '—' : summary.consentsCount}
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">
            {loading ? '' : `${summary.revokedCount} revogado(s) no histórico`}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#64748B]">Modelos ativos</div>
          <div className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1">
            {loading ? '—' : allTemplates.filter((t) => t.active).length}
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">
            Versionados por especialidade
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#64748B]">Pacientes vinculados</div>
          <div className="text-2xl font-semibold text-[#142D40] font-mono tabular-nums mt-1">
            {loading ? '—' : summary.uniquePatientCount}
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">
            Isolados por paciente e unidade
          </div>
        </div>
      </section>

      {/* Dynamic Administrative Operational Alerts (Calculated live from store + IndexedDB) */}
      {controlIndicators && controlIndicators.alerts.length > 0 && (
        <section
          aria-label="Alertas operacionais da central de documentos"
          className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3"
        >
          {controlIndicators.alerts.map((al) => (
            <div
              key={al.code}
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                al.severity === 'danger'
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : al.severity === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-950'
                    : 'border-sky-200 bg-sky-50 text-sky-950'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>{al.title}</span>
                <span className="font-mono tabular-nums rounded bg-white/80 px-1.5 py-0.5 text-[11px]">
                  {al.count}
                </span>
              </div>
              <p className="mt-0.5 opacity-90">{al.detail}</p>
            </div>
          ))}
        </section>
      )}

      {/* Main Workspace Panel */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Segmented Navigation Tabs */}
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Seções da Central de Documentos"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F4F7FA] rounded-lg border border-slate-200"
          >
            {(
              [
                { id: 'todos', label: 'Todos', count: summary.totalCount },
                { id: 'rascunhos', label: 'Rascunhos', count: summary.draftCount },
                {
                  id: 'clinicos',
                  label: 'Clínicos',
                  count: allDocuments.filter(
                    (d) => !d.category || d.category === 'clinical_document'
                  ).length,
                },
                { id: 'contratos', label: 'Contratos', count: serviceAgreementDocs.length },
                {
                  id: 'consentimentos',
                  label: 'Consentimentos',
                  count: consentAndAuthDocs.length,
                },
                {
                  id: 'modelos',
                  label: 'Modelos',
                  count: allTemplates.filter((t) => t.active).length,
                },
                { id: 'finalizados', label: 'Finalizados', count: summary.finalizedCount },
                { id: 'cancelados', label: 'Cancelados', count: summary.canceledCount },
                {
                  id: 'arquivos',
                  label: 'Arquivos e Anexos',
                  count: (snapshot?.clinicalAttachments ?? []).filter(
                    (a) => a.status !== 'arquivado'
                  ).length,
                },
                ...(canViewGallery
                  ? [
                      {
                        id: 'galeria' as const,
                        label: 'Galeria de Imagens',
                        count: (snapshot?.clinicalAttachments ?? []).filter(
                          (a) =>
                            a.status !== 'arquivado' &&
                            (a.category === 'imagem' || a.mimeType?.startsWith('image/'))
                        ).length,
                      },
                    ]
                  : []),
                {
                  id: 'assinaturas',
                  label: 'Assinaturas (Demo)',
                  count: (snapshot?.signatureRequests ?? []).length,
                },
                {
                  id: 'controle',
                  label: 'Compartilhamento e Auditoria',
                  count: (snapshot?.documentShareRecords ?? []).length,
                },
              ] as Array<{ id: DocumentCenterTab; label: string; count: number }>
            ).map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectTab(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-[#142D40] text-white'
                      : 'text-[#64748B] hover:text-[#172B3A]'
                  }`}
                >
                  <span>{item.label}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      isActive ? 'text-slate-200' : 'text-[#64748B]'
                    }`}
                  >
                    {loading ? '·' : item.count}
                  </span>
                </button>
              );
            })}
          </div>

          {isTableListTab && (
            <div className="text-xs text-[#64748B] font-mono tabular-nums">
              {loading
                ? 'Carregando...'
                : `${visibleDocuments.length} de ${allDocuments.length} exibidos`}
            </div>
          )}
        </div>

        {/* Dedicated Sub-Tabs: Contratos, Consentimentos, Modelos, Arquivos, Galeria, Assinaturas, Controle */}
        {activeTab === 'contratos' && (
          <ServiceAgreementsTab
            agreements={serviceAgreementDocs}
            patientMap={patientMap}
            professionalMap={professionalMap}
            timezone={timezone}
            canManageContracts={canManageContracts}
            onOpenNewAgreement={() => setAgreementModalOpen(true)}
            onViewDocument={(docId) => setViewingDocId(docId)}
          />
        )}

        {activeTab === 'consentimentos' && (
          <ConsentsAndAuthorizationsTab
            documents={consentAndAuthDocs}
            patientMap={patientMap}
            professionalMap={professionalMap}
            surgicalCaseMap={surgicalCaseMap}
            timezone={timezone}
            canManageConsents={canManageConsents}
            canRevoke={canRevoke}
            onOpenNewConsent={() => setConsentModalOpen(true)}
            onViewDocument={(docId) => setViewingDocId(docId)}
            onRequestRevoke={(doc) => setRevokingDoc(doc)}
          />
        )}

        {activeTab === 'modelos' && (
          <DocumentTemplatesTab
            templates={allTemplates}
            professionals={snapshot?.professionals ?? []}
            organizationName={snapshot?.organization.name ?? clinicName}
            timezone={timezone}
            canManageTemplates={canManageTemplates}
            onRefresh={loadSnapshot}
            onFeedback={showFeedback}
          />
        )}

        {activeTab === 'arquivos' && snapshot && (
          <div className="p-4">
            <AttachmentsTab
              snapshot={snapshot}
              activeProfessional={activeProfessional}
              initialPatientId={filters.patientId}
              canManage={canManageAttachments}
              onRefresh={loadSnapshot}
              onFeedback={showFeedback}
            />
          </div>
        )}

        {activeTab === 'galeria' && snapshot && canViewGallery && (
          <div className="p-4">
            <PatientImageGalleryTab
              snapshot={snapshot}
              activeProfessional={activeProfessional}
              initialPatientId={filters.patientId}
              canManageAttachments={canManageAttachments}
              onRefresh={loadSnapshot}
              onFeedback={showFeedback}
            />
          </div>
        )}

        {activeTab === 'assinaturas' && snapshot && (
          <div className="p-4">
            <SignaturesTab
              snapshot={snapshot}
              activeProfessional={activeProfessional}
              initialPatientId={filters.patientId}
              canManage={canManageSignatures}
              onRefresh={loadSnapshot}
              onFeedback={showFeedback}
            />
          </div>
        )}

        {activeTab === 'controle' && snapshot && (
          <div className="p-4">
            <SharingAndControlTab
              snapshot={snapshot}
              activeProfessional={activeProfessional}
              initialPatientId={filters.patientId}
              canManageSharing={canManageSharing}
              canViewAudit={canViewAudit}
              canManageRetention={canManageRetention}
              onRefresh={loadSnapshot}
              onFeedback={showFeedback}
            />
          </div>
        )}

        {/* Standard Unified Document Listing (Todos / Rascunhos / Clínicos / Finalizados) */}
        {isTableListTab && (
          <>
            <div className="p-4 border-b border-slate-200 bg-[#F4F7FA]/60 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-4 relative">
                  <label htmlFor="doc-center-search" className="sr-only">
                    Pesquisar documentos
                  </label>
                  <Search
                    className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="doc-center-search"
                    type="search"
                    value={filters.query}
                    onChange={(e) => setFilters((prev) => ({ ...prev, query: e.target.value }))}
                    placeholder="Buscar título, conteúdo, paciente ou código..."
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-[#172B3A] placeholder:text-slate-400 focus:outline-none focus:border-[#24677D] focus:ring-2 focus:ring-[#24677D]/20"
                  />
                </div>

                <div className="md:col-span-2">
                  <label htmlFor="doc-center-type-filter" className="sr-only">
                    Filtrar por tipo de documento
                  </label>
                  <select
                    id="doc-center-type-filter"
                    value={filters.documentType}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        documentType: e.target.value as DocumentCenterTypeFilter,
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
                  >
                    <option value="all">Todos os tipos</option>
                    {CLINICAL_DOCUMENT_TYPES.map((typeKey) => (
                      <option key={typeKey} value={typeKey}>
                        {CLINICAL_DOCUMENT_TYPE_LABELS[typeKey]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label htmlFor="doc-center-patient-filter" className="sr-only">
                    Filtrar por paciente
                  </label>
                  <select
                    id="doc-center-patient-filter"
                    value={filters.patientId}
                    onChange={(e) => {
                      const nextPatientId = e.target.value;
                      setFilters((prev) => ({ ...prev, patientId: nextPatientId }));
                      if (searchParams.has('patientId') && nextPatientId === 'all') {
                        const next = new URLSearchParams(searchParams);
                        next.delete('patientId');
                        setSearchParams(next, { replace: true });
                      }
                    }}
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
                  >
                    <option value="all">Todos os pacientes</option>
                    {(snapshot?.patients ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.internalCode})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label htmlFor="doc-center-prof-filter" className="sr-only">
                    Filtrar por profissional
                  </label>
                  <select
                    id="doc-center-prof-filter"
                    value={filters.professionalId}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, professionalId: e.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
                  >
                    <option value="all">Todos os profissionais</option>
                    {(snapshot?.professionals ?? []).map((prof) => (
                      <option key={prof.id} value={prof.id}>
                        {prof.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label htmlFor="doc-center-sort" className="sr-only">
                    Ordenar documentos
                  </label>
                  <select
                    id="doc-center-sort"
                    value={filters.sortBy}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        sortBy: e.target.value as DocumentCenterSortBy,
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-[#172B3A]"
                  >
                    {(Object.entries(SORT_LABELS) as Array<[DocumentCenterSortBy, string]>).map(
                      ([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>

              {hasActiveSecondaryFilters && (
                <div className="flex items-center justify-between text-xs text-[#64748B]">
                  <span>Filtros ativos aplicados sobre os documentos da unidade.</span>
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="inline-flex items-center gap-1 font-medium text-[#24677D] hover:text-[#142D40] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Limpar filtros
                  </button>
                </div>
              )}
            </div>

            {loading ? (
              <div className="p-6 space-y-3" aria-busy="true" aria-label="Carregando documentos">
                {[1, 2, 3, 4].map((row) => (
                  <div key={row} className="h-10 rounded-lg bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : visibleDocuments.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<FileText className="w-5 h-5" />}
                  title={
                    allDocuments.length === 0
                      ? 'Nenhum documento demonstrativo cadastrado'
                      : 'Nenhum documento encontrado com os filtros atuais'
                  }
                  description={
                    allDocuments.length === 0
                      ? 'Crie o primeiro documento clínico, contrato ilustrativo ou consentimento vinculado a um paciente.'
                      : 'Ajuste os termos de pesquisa ou limpe os filtros.'
                  }
                  action={
                    hasActiveSecondaryFilters ? (
                      <Button variant="secondary" size="sm" onClick={handleClearFilters}>
                        Limpar filtros
                      </Button>
                    ) : canGenerate ? (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={handleOpenNewDraft}
                        icon={<FilePlus2 className="w-4 h-4" />}
                      >
                        Criar documento clínico
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F4F7FA]/40 text-[11px] font-semibold text-[#64748B]">
                      <th className="py-2.5 px-4">Documento</th>
                      <th className="py-2.5 px-4">Paciente</th>
                      <th className="py-2.5 px-4">Profissional</th>
                      <th className="py-2.5 px-4">Situação</th>
                      <th className="py-2.5 px-4 text-right">Atualizado em</th>
                      <th className="py-2.5 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {visibleDocuments.map((doc) => {
                      const patient = patientMap.get(doc.patientId);
                      const professional = professionalMap.get(doc.professionalId);
                      const isDraft = doc.status === 'draft';
                      const typeLabel = doc.subtype
                        ? DOCUMENT_SUBTYPE_LABELS[doc.subtype]
                        : doc.category
                          ? DOCUMENT_CATEGORY_LABELS[doc.category]
                          : CLINICAL_DOCUMENT_TYPE_LABELS[doc.documentType] ?? doc.documentType;

                      return (
                        <tr
                          key={doc.id}
                          className="hover:bg-[#F4F7FA]/70 transition-colors align-middle"
                        >
                          <td className="py-3 px-4 max-w-[340px]">
                            <button
                              type="button"
                              onClick={() => setViewingDocId(doc.id)}
                              className="text-left group cursor-pointer block w-full"
                            >
                              <div className="font-semibold text-[#142D40] group-hover:text-[#24677D] truncate">
                                {doc.title}
                              </div>
                              <div className="text-[11px] text-[#64748B] truncate mt-0.5">
                                {typeLabel}
                                {doc.isAmendment ? ` · Aditivo v${doc.versionNumber ?? 2}` : ''}
                              </div>
                            </button>
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap">
                            {patient ? (
                              <div>
                                <Link
                                  to={`/pacientes/${patient.id}`}
                                  className="font-medium text-[#172B3A] hover:text-[#24677D] hover:underline"
                                >
                                  {patient.fullName}
                                </Link>
                                <div className="text-[11px] text-[#64748B] font-mono tabular-nums">
                                  {patient.internalCode}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[#64748B]">Paciente removido</span>
                            )}
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap text-[#172B3A]">
                            <div>{professional?.name ?? 'Profissional'}</div>
                            {professional?.specialty && (
                              <div className="text-[11px] text-[#64748B]">
                                {professional.specialty}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap">
                            {doc.status === 'canceled' ? (
                              <span className="font-semibold text-red-700">Cancelado</span>
                            ) : doc.revokedAt ? (
                              <span className="font-semibold text-red-700">Revogado</span>
                            ) : (
                              <span
                                className={`font-medium ${
                                  isDraft ? 'text-amber-800' : 'text-[#24677D]'
                                }`}
                              >
                                {isDraft
                                  ? 'Rascunho'
                                  : `Finalizado v${doc.versionNumber ?? 1}`}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap text-right font-mono tabular-nums text-[#64748B]">
                            {formatDateTimePtBr(doc.updatedAt, timezone)}
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setViewingDocId(doc.id)}
                                title="Visualizar / Imprimir PDF"
                                aria-label={`Visualizar ${doc.title}`}
                                className="p-1.5 rounded-md text-[#64748B] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
                              >
                                <Eye className="w-4 h-4" />
                              </button>

                              {canGenerate && isDraft && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditDraft(doc)}
                                    title="Editar rascunho"
                                    aria-label={`Editar rascunho ${doc.title}`}
                                    className="p-1.5 rounded-md text-[#64748B] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  {canFinalize && (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmFinalizeDoc(doc)}
                                      title="Finalizar documento (Demo)"
                                      aria-label={`Finalizar ${doc.title}`}
                                      className="p-1.5 rounded-md text-[#24677D] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
                                    >
                                      <Lock className="w-4 h-4" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteDoc(doc)}
                                    title="Descartar rascunho"
                                    aria-label={`Descartar rascunho ${doc.title}`}
                                    className="p-1.5 rounded-md text-red-700 hover:bg-red-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </>
                              )}

                              {canGenerate && !isDraft && (
                                <button
                                  type="button"
                                  onClick={() => void handleDuplicateAsDraft(doc)}
                                  title="Duplicar como novo rascunho"
                                  aria-label={`Duplicar ${doc.title} como rascunho`}
                                  className="p-1.5 rounded-md text-[#64748B] hover:text-[#142D40] hover:bg-slate-100 cursor-pointer"
                                >
                                  <Copy className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {/* Clinical Document Composer Modal */}
      {snapshot && (
        <DocumentDraftModal
          open={draftModalOpen}
          onClose={() => {
            setDraftModalOpen(false);
            setEditingDraft(null);
          }}
          editingDraft={editingDraft}
          defaultPatientId={filters.patientId !== 'all' ? filters.patientId : undefined}
          defaultProfessionalId={defaultProfessionalId}
          organization={snapshot.organization}
          clinic={snapshot.clinic}
          clinicName={clinicName}
          timezone={timezone}
          patients={snapshot.patients}
          professionals={snapshot.professionals}
          appointments={snapshot.appointments}
          clinicalNotes={snapshot.clinicalNotes}
          serviceLocations={snapshot.serviceLocations ?? []}
          treatmentPlans={snapshot.treatmentPlans}
          surgicalCases={snapshot.surgicalCases ?? []}
          templates={allTemplates}
          canFinalize={canFinalize}
          submitting={busy}
          onSubmit={handleSubmitDraft}
        />
      )}

      {/* Service Agreement Composer Modal (v0.12.3) */}
      {snapshot && (
        <ServiceAgreementModal
          open={agreementModalOpen}
          onClose={() => setAgreementModalOpen(false)}
          defaultPatientId={filters.patientId !== 'all' ? filters.patientId : undefined}
          defaultBudgetId={deepLinkBudgetId}
          defaultProfessionalId={defaultProfessionalId}
          organization={snapshot.organization}
          clinic={snapshot.clinic}
          patients={snapshot.patients}
          professionals={snapshot.professionals}
          budgets={snapshot.budgets}
          treatmentPlans={snapshot.treatmentPlans}
          serviceLocations={snapshot.serviceLocations ?? []}
          templates={allTemplates}
          canFinalize={canFinalize}
          onCreated={async (msg) => {
            await loadSnapshot();
            showFeedback(msg);
          }}
        />
      )}

      {/* Informed Consent & Independent Authorizations Composer Modal (v0.12.4) */}
      {snapshot && (
        <ConsentComposerModal
          open={consentModalOpen}
          onClose={() => setConsentModalOpen(false)}
          defaultPatientId={filters.patientId !== 'all' ? filters.patientId : undefined}
          defaultSurgicalCaseId={deepLinkSurgicalCaseId}
          defaultProfessionalId={defaultProfessionalId}
          organization={snapshot.organization}
          clinic={snapshot.clinic}
          patients={snapshot.patients}
          professionals={snapshot.professionals}
          treatmentPlans={snapshot.treatmentPlans}
          surgicalCases={snapshot.surgicalCases ?? []}
          templates={allTemplates}
          canFinalize={canFinalize}
          onCreated={async (msg) => {
            await loadSnapshot();
            showFeedback(msg);
          }}
        />
      )}

      {/* Read-Only Printable Document Viewer Modal */}
      <DocumentViewerModal
        document={viewingDocument}
        onClose={() => setViewingDocId(null)}
        clinicName={clinicName}
        organizationName={snapshot?.organization.name}
        timezone={timezone}
        patient={viewingDocument ? patientMap.get(viewingDocument.patientId) : undefined}
        professional={
          viewingDocument ? professionalMap.get(viewingDocument.professionalId) : undefined
        }
        appointment={
          viewingDocument?.appointmentId
            ? appointmentMap.get(viewingDocument.appointmentId)
            : undefined
        }
        clinicalNote={
          viewingDocument?.clinicalNoteId
            ? clinicalNoteMap.get(viewingDocument.clinicalNoteId)
            : undefined
        }
        amendments={viewingAmendments}
        revocations={viewingRevocations}
        canGenerate={canGenerate}
        canFinalize={canFinalize}
        canRevoke={canRevoke}
        onEditDraft={handleOpenEditDraft}
        onRequestFinalize={(doc) => {
          setViewingDocId(null);
          setConfirmFinalizeDoc(doc);
        }}
        onRequestDeleteDraft={(doc) => {
          setViewingDocId(null);
          setConfirmDeleteDoc(doc);
        }}
        onDuplicateAsDraft={(doc) => void handleDuplicateAsDraft(doc)}
        onCreateAmendment={handleCreateAmendment}
        onCancelDocument={handleCancelDocument}
        onRequestRevoke={(doc) => {
          setViewingDocId(null);
          setRevokingDoc(doc);
        }}
        onSelectDocument={(id) => setViewingDocId(id)}
      />

      {/* Independent Revocation Modal (v0.12.4) */}
      <RevokeAuthorizationModal
        document={revokingDoc}
        defaultActorName={activeProfessional?.name ?? 'Profissional Demo'}
        onClose={() => setRevokingDoc(null)}
        onRevoked={async (msg) => {
          await loadSnapshot();
          showFeedback(msg);
        }}
      />

      {/* Confirm Finalize Draft */}
      <ConfirmDialog
        open={Boolean(confirmFinalizeDoc)}
        onClose={() => setConfirmFinalizeDoc(null)}
        onConfirm={() => void handleConfirmFinalize()}
        title="Finalizar documento demonstrativo?"
        description={
          confirmFinalizeDoc
            ? `Após finalizar "${confirmFinalizeDoc.title}", o conteúdo e os campos dinâmicos serão congelados de forma imutável no histórico demonstrativo. Alterações futuras exigirão um aditivo ou nova versão vinculada. Esta operação não constitui assinatura eletrônica ou validade jurídica.`
            : ''
        }
        confirmLabel="Finalizar (Demo)"
        loading={busy}
      />

      {/* Confirm Discard Draft */}
      <ConfirmDialog
        open={Boolean(confirmDeleteDoc)}
        onClose={() => setConfirmDeleteDoc(null)}
        onConfirm={() => void handleConfirmDeleteDraft()}
        title="Descartar rascunho demonstrativo?"
        description={
          confirmDeleteDoc
            ? `O rascunho "${confirmDeleteDoc.title}" será removido da base local demonstrativa. Rascunhos vinculados a casos cirúrgicos ou guias de convênio não podem ser descartados.`
            : ''
        }
        confirmLabel="Descartar rascunho"
        variant="danger"
        loading={busy}
      />
    </div>
  );
}
