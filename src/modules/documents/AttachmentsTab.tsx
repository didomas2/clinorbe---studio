import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Database,
  Download,
  FileCheck2,
  FilePlus2,
  FolderArchive,
  HardDrive,
  Search,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { Modal } from '@/src/components/ui/Modal';
import {
  defaultFutureObjectStorageProvider,
  formatBytesPtBr,
  inferExtendedCategoryFromLegacy,
} from '@/src/domain/attachmentValidationRules';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { attachmentService } from '@/src/services/attachmentService';
import {
  ATTACHMENT_CATEGORY_EXTENDED_LABELS,
  ATTACHMENT_COMPARISON_PHASE_LABELS,
  type AttachmentComparisonPhase,
  type ClinicalAttachmentCategoryExtended,
  type ClinicalAttachmentRecord,
  type ClinicDataSnapshot,
  type EntityId,
  type Professional,
} from '@/src/types/models';

interface AttachmentsTabProps {
  snapshot: ClinicDataSnapshot;
  activeProfessional: Professional | null;
  initialPatientId?: string;
  canManage: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (text: string, isError?: boolean) => void;
}

const ALL_CATEGORIES = Object.keys(
  ATTACHMENT_CATEGORY_EXTENDED_LABELS
) as ClinicalAttachmentCategoryExtended[];

export function AttachmentsTab({
  snapshot,
  activeProfessional,
  initialPatientId,
  canManage,
  onRefresh,
  onFeedback,
}: AttachmentsTabProps) {
  const [search, setSearch] = useState('');
  const [patientFilter, setPatientFilter] = useState<string>(initialPatientId || 'all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [storageFilter, setStorageFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);

  const [usage, setUsage] = useState({
    usedBytes: 0,
    limitBytes: 15 * 1024 * 1024,
    maxFileSizeBytes: 2 * 1024 * 1024,
    utilizationPercent: 0,
  });

  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [metaModalOpen, setMetaModalOpen] = useState(false);
  const [archivingAttachment, setArchivingAttachment] =
    useState<ClinicalAttachmentRecord | null>(null);
  const [busy, setBusy] = useState(false);

  // Form state — Binary upload
  const [uploadPatientId, setUploadPatientId] = useState<EntityId>(
    initialPatientId && initialPatientId !== 'all'
      ? initialPatientId
      : snapshot.patients[0]?.id ?? ''
  );
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] =
    useState<ClinicalAttachmentCategoryExtended>('fotografia_clinica');
  const [uploadExamDate, setUploadExamDate] = useState('');
  const [uploadRegion, setUploadRegion] = useState('');
  const [uploadPhase, setUploadPhase] = useState<AttachmentComparisonPhase | ''>('');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadTreatmentPlanId, setUploadTreatmentPlanId] = useState('');
  const [uploadSurgicalCaseId, setUploadSurgicalCaseId] = useState('');
  const [uploadDocumentId, setUploadDocumentId] = useState('');
  const [uploadProcedureId, setUploadProcedureId] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Form state — Metadata-only / DICOM reference
  const [metaPatientId, setMetaPatientId] = useState<EntityId>(
    initialPatientId && initialPatientId !== 'all'
      ? initialPatientId
      : snapshot.patients[0]?.id ?? ''
  );
  const [metaTitle, setMetaTitle] = useState('');
  const [metaCategory, setMetaCategory] =
    useState<ClinicalAttachmentCategoryExtended>('referencia_tomografia');
  const [metaFileName, setMetaFileName] = useState('');
  const [metaExamDate, setMetaExamDate] = useState('');
  const [metaRegion, setMetaRegion] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [metaDicomModality, setMetaDicomModality] = useState<'CT' | 'CBCT' | 'CR' | 'DX' | 'PX' | 'OT'>('CBCT');
  const [metaDicomStudyUid, setMetaDicomStudyUid] = useState('');
  const [metaDicomSeries, setMetaDicomSeries] = useState('');
  const [metaDicomSlices, setMetaDicomSlices] = useState('');
  const [metaExternalRef, setMetaExternalRef] = useState('');
  const [metaSurgicalCaseId, setMetaSurgicalCaseId] = useState('');
  const [metaError, setMetaError] = useState<string | null>(null);

  useEffect(() => {
    if (initialPatientId && initialPatientId !== 'all') {
      setPatientFilter(initialPatientId);
      setUploadPatientId(initialPatientId);
      setMetaPatientId(initialPatientId);
    }
  }, [initialPatientId]);

  const refreshUsage = async () => {
    const info = await attachmentService.getStorageUsageSummary();
    setUsage(info);
  };

  useEffect(() => {
    void refreshUsage();
  }, [snapshot.clinicalAttachments]);

  const patientMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of snapshot.patients) {
      map.set(p.id, `${p.fullName} (${p.internalCode})`);
    }
    return map;
  }, [snapshot.patients]);

  const filteredAttachments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (snapshot.clinicalAttachments ?? []).filter((att) => {
      if (!showArchived && att.status === 'arquivado') return false;
      if (patientFilter !== 'all' && att.patientId !== patientFilter) return false;
      const extCat = inferExtendedCategoryFromLegacy(att);
      if (categoryFilter !== 'all' && extCat !== categoryFilter) return false;
      const kind = att.storageKind ?? 'metadata_only';
      if (storageFilter !== 'all' && kind !== storageFilter) return false;
      if (q) {
        const hay = [
          att.title,
          att.originalFileName ?? att.fileNameDemo,
          att.description ?? '',
          att.anatomicalRegion ?? '',
          patientMap.get(att.patientId) ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    snapshot.clinicalAttachments,
    showArchived,
    patientFilter,
    categoryFilter,
    storageFilter,
    search,
    patientMap,
  ]);

  const patientPlansForUpload = useMemo(
    () => (snapshot.treatmentPlans ?? []).filter((tp) => tp.patientId === uploadPatientId),
    [snapshot.treatmentPlans, uploadPatientId]
  );
  const patientSurgeriesForUpload = useMemo(
    () => (snapshot.surgicalCases ?? []).filter((sc) => sc.patientId === uploadPatientId),
    [snapshot.surgicalCases, uploadPatientId]
  );
  const patientDocsForUpload = useMemo(
    () => (snapshot.clinicalDocuments ?? []).filter((d) => d.patientId === uploadPatientId),
    [snapshot.clinicalDocuments, uploadPatientId]
  );

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!selectedFile) {
      setFormError('Selecione um arquivo sintético (PNG, JPG, WEBP, GIF, PDF ou TXT).');
      return;
    }
    const profId = activeProfessional?.id ?? snapshot.professionals[0]?.id;
    if (!profId) {
      setFormError('Nenhum profissional demonstrativo disponível.');
      return;
    }

    setBusy(true);
    try {
      const arrayBuf = await selectedFile.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      const res = await attachmentService.uploadBinaryAttachment({
        patientId: uploadPatientId,
        professionalId: profId,
        title: uploadTitle.trim() || selectedFile.name,
        fileCategory: uploadCategory,
        fileName: selectedFile.name,
        mimeType: selectedFile.type || 'application/octet-stream',
        bytes,
        uploadedByName: activeProfessional?.name ?? 'Profissional Demonstrativo',
        examDate: uploadExamDate || undefined,
        anatomicalRegion: uploadRegion || undefined,
        comparisonPhase: uploadPhase || undefined,
        description: uploadDescription || undefined,
        treatmentPlanId: uploadTreatmentPlanId || undefined,
        surgicalCaseId: uploadSurgicalCaseId || undefined,
        documentId: uploadDocumentId || undefined,
        procedureId: uploadProcedureId || undefined,
      });

      if (!res.ok) {
        setFormError(res.error ?? 'Falha ao enviar anexo.');
        return;
      }

      setUploadModalOpen(false);
      setUploadTitle('');
      setUploadExamDate('');
      setUploadRegion('');
      setUploadPhase('');
      setUploadDescription('');
      setUploadTreatmentPlanId('');
      setUploadSurgicalCaseId('');
      setUploadDocumentId('');
      setUploadProcedureId('');
      setSelectedFile(null);
      await onRefresh();
      await refreshUsage();
      onFeedback('Arquivo clínico sintético armazenado no IndexedDB com hash SHA-256 verificado.');
    } finally {
      setBusy(false);
    }
  };

  const handleMetadataSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMetaError(null);
    const profId = activeProfessional?.id ?? snapshot.professionals[0]?.id;
    if (!profId) {
      setMetaError('Nenhum profissional demonstrativo disponível.');
      return;
    }

    setBusy(true);
    try {
      const isDicom = metaCategory === 'referencia_tomografia';
      const res = await attachmentService.registerMetadataOnlyAttachment({
        patientId: metaPatientId,
        professionalId: profId,
        title: metaTitle,
        fileCategory: metaCategory,
        originalFileName: metaFileName || 'referencia_exame_demo.dcm',
        mimeType: isDicom ? 'application/dicom' : 'application/pdf',
        uploadedByName: activeProfessional?.name ?? 'Profissional Demonstrativo',
        examDate: metaExamDate || undefined,
        anatomicalRegion: metaRegion || undefined,
        description: metaDescription || undefined,
        surgicalCaseId: metaSurgicalCaseId || undefined,
        dicomMetadata: isDicom
          ? {
              modality: metaDicomModality,
              studyInstanceUidDemo: metaDicomStudyUid.trim() || undefined,
              seriesDescription: metaDicomSeries.trim() || undefined,
              acquisitionDate: metaExamDate || undefined,
              anatomicalRegion: metaRegion.trim() || undefined,
              slicesCount: metaDicomSlices ? Number(metaDicomSlices) : undefined,
              externalArchiveReference: metaExternalRef.trim() || undefined,
            }
          : undefined,
      });

      if (!res.ok) {
        setMetaError(res.error ?? 'Falha ao registrar referência de metadados.');
        return;
      }

      setMetaModalOpen(false);
      setMetaTitle('');
      setMetaFileName('');
      setMetaExamDate('');
      setMetaRegion('');
      setMetaDescription('');
      setMetaDicomStudyUid('');
      setMetaDicomSeries('');
      setMetaDicomSlices('');
      setMetaExternalRef('');
      setMetaSurgicalCaseId('');
      await onRefresh();
      onFeedback('Referência em metadados registrada sem duplicação binária local.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (att: ClinicalAttachmentRecord) => {
    setBusy(true);
    try {
      const res = await attachmentService.getAttachmentBinary(att.id, {
        recordDownloadAudit: true,
        actorName: activeProfessional?.name ?? 'Profissional Demonstrativo',
      });
      if (!res.ok || !res.data) {
        onFeedback(res.error ?? 'Não foi possível baixar o arquivo binário.', true);
        return;
      }
      const copy = new Uint8Array(res.data.bytes.byteLength);
      copy.set(res.data.bytes);
      const blob = new Blob([copy.buffer], { type: res.data.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.originalFileName ?? att.fileNameDemo ?? 'anexo-demo';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      await onRefresh();
      onFeedback('Download autorizado concluído com integridade SHA-256 verificada.');
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveConfirm = async () => {
    if (!archivingAttachment) return;
    setBusy(true);
    try {
      const res = await attachmentService.archiveAttachment(
        archivingAttachment.id,
        activeProfessional?.name ?? 'Profissional Demonstrativo'
      );
      if (!res.ok) {
        onFeedback(res.error ?? 'Não foi possível arquivar o anexo.', true);
      } else {
        onFeedback('Anexo arquivado preservando o histórico clínico (sem exclusão física).');
        await onRefresh();
      }
    } finally {
      setArchivingAttachment(null);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Storage quota & security transparency banner */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
              <HardDrive className="h-4 w-4 text-[#24677D]" />
              Armazenamento local demonstrativo (IndexedDB)
            </div>
            <span className="text-xs font-medium text-slate-600">
              {formatBytesPtBr(usage.usedBytes)} / {formatBytesPtBr(usage.limitBytes)} (
              {usage.utilizationPercent.toFixed(1).replace('.', ',')}%)
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full transition-all ${
                usage.utilizationPercent >= 90
                  ? 'bg-red-600'
                  : usage.utilizationPercent >= 75
                    ? 'bg-amber-500'
                    : 'bg-[#24677D]'
              }`}
              style={{ width: `${Math.min(100, usage.utilizationPercent)}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Limite individual configurado: <strong>{formatBytesPtBr(usage.maxFileSizeBytes)}</strong>.
            Binários sintéticos ficam exclusivamente no IndexedDB (nunca em LocalStorage). Executáveis,
            HTML, SVG e assinaturas binárias incompatíveis são rejeitados automaticamente.
          </p>
        </div>

        <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900">
          <div className="flex items-center gap-1.5 font-semibold">
            <ShieldAlert className="h-4 w-4 text-amber-700" />
            Object Storage e Antimalware (Preparatório)
          </div>
          <p className="mt-1 leading-relaxed">
            Provedor externo:{' '}
            <strong>
              {defaultFutureObjectStorageProvider.configured ? 'Configurado' : 'Não configurado'}
            </strong>
            . Inspeção antimalware real:{' '}
            <strong>
              {defaultFutureObjectStorageProvider.malwareInspectionAvailable
                ? 'Ativa'
                : 'Não disponível em demo_local'}
            </strong>
            .
          </p>
        </div>
      </div>

      {/* Filters & actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar título, arquivo, região..."
              className="w-56 rounded-md border border-slate-200 py-1.5 pl-8 pr-3 text-sm text-[#172B3A] focus:border-[#24677D] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filtrar anexos por paciente"
            value={patientFilter}
            onChange={(e) => setPatientFilter(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-[#172B3A]"
          >
            <option value="all">Todos os pacientes</option>
            {snapshot.patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName} ({p.internalCode})
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar anexos por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-[#172B3A]"
          >
            <option value="all">Todas as categorias (11)</option>
            {ALL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {ATTACHMENT_CATEGORY_EXTENDED_LABELS[cat]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por tipo de armazenamento"
            value={storageFilter}
            onChange={(e) => setStorageFilter(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-[#172B3A]"
          >
            <option value="all">Binários e metadados</option>
            <option value="indexeddb_demo">Somente binários locais (IndexedDB)</option>
            <option value="metadata_only">Somente referências em metadados</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded border-slate-300"
            />
            Exibir arquivados
          </label>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setMetaError(null);
                setMetaModalOpen(true);
              }}
            >
              <Database className="mr-1.5 h-4 w-4" />
              Registrar metadados / TC
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setFormError(null);
                setUploadModalOpen(true);
              }}
            >
              <Upload className="mr-1.5 h-4 w-4" />
              Enviar arquivo sintético
            </Button>
          </div>
        )}
      </div>

      {/* List */}
      {filteredAttachments.length === 0 ? (
        <EmptyState
          icon={<FolderArchive className="h-6 w-6 text-slate-400" />}
          title="Nenhum arquivo clínico encontrado"
          description="Envie um arquivo sintético leve (PNG/JPG/PDF) para o IndexedDB demonstrativo ou registre uma referência de tomografia/exame somente em metadados."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-4 py-3">Arquivo / Categoria</th>
                <th className="px-4 py-3">Paciente</th>
                <th className="px-4 py-3">Armazenamento / Integridade</th>
                <th className="px-4 py-3">Data exame / Vínculos</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAttachments.map((att) => {
                const extCat = inferExtendedCategoryFromLegacy(att);
                const isMetadataOnly = !att.storageKind || att.storageKind === 'metadata_only';
                const isUnavailable =
                  att.status === 'binario_indisponivel' ||
                  (!isMetadataOnly && att.binaryAvailable === false);
                return (
                  <tr key={att.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-medium text-[#172B3A]">
                        {att.title}
                        {att.isDerivedVariant && (
                          <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            Cópia derivada v{att.versionNumber ?? 2}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>{ATTACHMENT_CATEGORY_EXTENDED_LABELS[extCat]}</span>
                        <span>•</span>
                        <span className="font-mono text-[11px]">
                          {att.originalFileName ?? att.fileNameDemo}
                        </span>
                        {att.comparisonPhase && (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800">
                            {ATTACHMENT_COMPARISON_PHASE_LABELS[att.comparisonPhase]}
                          </span>
                        )}
                      </div>
                      {att.description && (
                        <p className="mt-1 text-xs text-slate-500 line-clamp-1">{att.description}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {patientMap.get(att.patientId) ?? 'Paciente'}
                      {att.anatomicalRegion && (
                        <div className="mt-0.5 text-slate-500">Região: {att.anatomicalRegion}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {isMetadataOnly ? (
                        <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                          <Database className="h-3 w-3" />
                          Somente metadados
                        </span>
                      ) : isUnavailable ? (
                        <span className="inline-flex items-center gap-1 rounded bg-red-50 px-2 py-0.5 font-medium text-red-700">
                          <AlertTriangle className="h-3 w-3" />
                          Binário indisponível
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                          <FileCheck2 className="h-3 w-3" />
                          Binário local ({formatBytesPtBr(att.sizeBytes)})
                        </span>
                      )}
                      {att.integritySha256 && (
                        <div className="mt-1 font-mono text-[10px] text-slate-400">
                          SHA-256: {att.integritySha256.slice(0, 14)}…
                        </div>
                      )}
                      {att.dicomMetadata && (
                        <div className="mt-1 text-[11px] text-amber-800">
                          DICOM {att.dicomMetadata.modality ?? 'CBCT'} · Sem visualizador diagnóstico
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>
                        Exame: {att.examDate ? formatIsoDatePtBr(att.examDate) : 'Não informada'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {att.surgicalCaseId ? 'Caso cirúrgico · ' : ''}
                        {att.treatmentPlanId ? 'Plano de tratamento · ' : ''}
                        {att.documentId ? 'Documento · ' : ''}
                        {att.status === 'arquivado' ? 'Arquivado' : 'Ativo'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {!isMetadataOnly && !isUnavailable && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleDownload(att)}
                          >
                            <Download className="mr-1 h-3.5 w-3.5" />
                            Baixar
                          </Button>
                        )}
                        {canManage && att.status !== 'arquivado' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => setArchivingAttachment(att)}
                          >
                            <Archive className="mr-1 h-3.5 w-3.5" />
                            Arquivar
                          </Button>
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

      {/* Upload binary modal */}
      <Modal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        title="Enviar arquivo clínico sintético (IndexedDB)"
        size="lg"
      >
        <form onSubmit={handleUploadSubmit} className="space-y-4">
          <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
            Ambiente demonstrativo: envie apenas arquivos fictícios leves (PNG, JPG, WEBP, GIF, PDF
            ou TXT, máximo {formatBytesPtBr(usage.maxFileSizeBytes)}). Arquivos executáveis ou com
            assinatura binária incompatível são rejeitados.
          </div>

          {formError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Paciente *</label>
              <select
                required
                value={uploadPatientId}
                onChange={(e) => setUploadPatientId(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                {snapshot.patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.internalCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Categoria *</label>
              <select
                value={uploadCategory}
                onChange={(e) =>
                  setUploadCategory(e.target.value as ClinicalAttachmentCategoryExtended)
                }
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                {ALL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {ATTACHMENT_CATEGORY_EXTENDED_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Arquivo sintético *
              </label>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.txt"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                  if (file && !uploadTitle.trim()) {
                    setUploadTitle(file.name.replace(/\.[^.]+$/, ''));
                  }
                }}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Título *</label>
              <input
                type="text"
                required
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Ex.: Fotografia intraoral pré-operatória"
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Data do exame</label>
              <input
                type="date"
                value={uploadExamDate}
                onChange={(e) => setUploadExamDate(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Região anatômica
              </label>
              <input
                type="text"
                value={uploadRegion}
                onChange={(e) => setUploadRegion(e.target.value)}
                placeholder="Ex.: Maxila anterior / elemento 11"
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Etapa / Comparação visual
              </label>
              <select
                value={uploadPhase}
                onChange={(e) => setUploadPhase(e.target.value as AttachmentComparisonPhase | '')}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Não aplicável</option>
                {Object.entries(ATTACHMENT_COMPARISON_PHASE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Plano de tratamento (opcional)
              </label>
              <select
                value={uploadTreatmentPlanId}
                onChange={(e) => setUploadTreatmentPlanId(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo</option>
                {patientPlansForUpload.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    {tp.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Caso cirúrgico (opcional)
              </label>
              <select
                value={uploadSurgicalCaseId}
                onChange={(e) => setUploadSurgicalCaseId(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo</option>
                {patientSurgeriesForUpload.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.code} — {sc.primaryProcedureNameSnapshot}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Documento relacionado (opcional)
              </label>
              <select
                value={uploadDocumentId}
                onChange={(e) => setUploadDocumentId(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo</option>
                {patientDocsForUpload.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Procedimento (opcional)
              </label>
              <select
                value={uploadProcedureId}
                onChange={(e) => setUploadProcedureId(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo</option>
                {(snapshot.procedures ?? []).map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Descrição clínica / administrativa
              </label>
              <textarea
                rows={2}
                value={uploadDescription}
                onChange={(e) => setUploadDescription(e.target.value)}
                placeholder="Contexto clínico descritivo (sem diagnóstico automático)."
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button variant="secondary" type="button" onClick={() => setUploadModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={busy}>
              <FilePlus2 className="mr-1.5 h-4 w-4" />
              {busy ? 'Validando e salvando...' : 'Salvar anexo em IndexedDB'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Metadata-only / DICOM modal */}
      <Modal
        open={metaModalOpen}
        onClose={() => setMetaModalOpen(false)}
        title="Registrar referência somente em metadados (TC / DICOM / Externo)"
        size="lg"
      >
        <form onSubmit={handleMetadataSubmit} className="space-y-4">
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Registro estruturado sem upload binário local. Para estudos DICOM/tomografia, apenas os
            metadados e a referência de arquivamento são salvos — esta versão não inclui visualizador
            diagnóstico DICOM nem integração PACS.
          </div>

          {metaError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {metaError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Paciente *</label>
              <select
                required
                value={metaPatientId}
                onChange={(e) => setMetaPatientId(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                {snapshot.patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.internalCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Categoria *</label>
              <select
                value={metaCategory}
                onChange={(e) =>
                  setMetaCategory(e.target.value as ClinicalAttachmentCategoryExtended)
                }
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                {ALL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {ATTACHMENT_CATEGORY_EXTENDED_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Título *</label>
              <input
                type="text"
                required
                value={metaTitle}
                onChange={(e) => setMetaTitle(e.target.value)}
                placeholder="Ex.: Tomografia CBCT Maxila — Estudo externo"
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nome do arquivo / protocolo *
              </label>
              <input
                type="text"
                required
                value={metaFileName}
                onChange={(e) => setMetaFileName(e.target.value)}
                placeholder="Ex.: cbct_maxila_demo.dcm"
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Data do exame</label>
              <input
                type="date"
                value={metaExamDate}
                onChange={(e) => setMetaExamDate(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Região anatômica
              </label>
              <input
                type="text"
                value={metaRegion}
                onChange={(e) => setMetaRegion(e.target.value)}
                placeholder="Ex.: Mandíbula posterior"
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            {metaCategory === 'referencia_tomografia' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Modalidade DICOM
                  </label>
                  <select
                    value={metaDicomModality}
                    onChange={(e) =>
                      setMetaDicomModality(
                        e.target.value as 'CT' | 'CBCT' | 'CR' | 'DX' | 'PX' | 'OT'
                      )
                    }
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="CBCT">CBCT (Tomografia Cone Beam)</option>
                    <option value="CT">CT (Tomografia Computadorizada)</option>
                    <option value="PX">PX (Radiografia Panorâmica)</option>
                    <option value="DX">DX (Radiografia Digital)</option>
                    <option value="CR">CR (Radiografia Computadorizada)</option>
                    <option value="OT">OT (Outra modalidade)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Study Instance UID (sintético)
                  </label>
                  <input
                    type="text"
                    value={metaDicomStudyUid}
                    onChange={(e) => setMetaDicomStudyUid(e.target.value)}
                    placeholder="Ex.: 1.2.826.0.1.3680043.DEMO.001"
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Descrição da série / cortes
                  </label>
                  <input
                    type="text"
                    value={metaDicomSeries}
                    onChange={(e) => setMetaDicomSeries(e.target.value)}
                    placeholder="Ex.: FOV 8x8 alta resolução"
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Referência externa / nº de cortes
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={metaExternalRef}
                      onChange={(e) => setMetaExternalRef(e.target.value)}
                      placeholder="Protocolo centro de imagem"
                      className="w-2/3 rounded-md border border-slate-200 px-2.5 py-2 text-sm"
                    />
                    <input
                      type="number"
                      min={1}
                      value={metaDicomSlices}
                      onChange={(e) => setMetaDicomSlices(e.target.value)}
                      placeholder="Cortes"
                      className="w-1/3 rounded-md border border-slate-200 px-2.5 py-2 text-sm"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Caso cirúrgico (opcional)
              </label>
              <select
                value={metaSurgicalCaseId}
                onChange={(e) => setMetaSurgicalCaseId(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Sem vínculo</option>
                {(snapshot.surgicalCases ?? [])
                  .filter((sc) => sc.patientId === metaPatientId)
                  .map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.code} — {sc.primaryProcedureNameSnapshot}
                    </option>
                  ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Descrição</label>
              <textarea
                rows={2}
                value={metaDescription}
                onChange={(e) => setMetaDescription(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button variant="secondary" type="button" onClick={() => setMetaModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={busy}>
              {busy ? 'Registrando...' : 'Salvar referência em metadados'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(archivingAttachment)}
        title="Arquivar arquivo clínico?"
        description={`O arquivo "${archivingAttachment?.title ?? ''}" será marcado como arquivado, preservando seu histórico e integridade (sem exclusão física).`}
        confirmLabel="Confirmar arquivamento"
        onConfirm={() => void handleArchiveConfirm()}
        onClose={() => setArchivingAttachment(null)}
      />
    </div>
  );
}
