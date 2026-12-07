import React, { useEffect, useMemo, useState } from 'react';
import {
  Columns2,
  CopyPlus,
  Database,
  Download,
  Eye,
  Grid,
  Images,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import {
  buildNonDestructiveImageFilterCss,
  clampImageAdjustments,
  inferExtendedCategoryFromLegacy,
  isGalleryEligibleAttachment,
} from '@/src/domain/attachmentValidationRules';
import { formatIsoDatePtBr } from '@/src/lib/date';
import { attachmentService } from '@/src/services/attachmentService';
import {
  ATTACHMENT_CATEGORY_EXTENDED_LABELS,
  ATTACHMENT_COMPARISON_PHASE_LABELS,
  type AttachmentComparisonPhase,
  type AttachmentImageAdjustments,
  type ClinicalAttachmentCategoryExtended,
  type ClinicalAttachmentRecord,
  type ClinicDataSnapshot,
  type EntityId,
  type Professional,
} from '@/src/types/models';

interface PatientImageGalleryTabProps {
  snapshot: ClinicDataSnapshot;
  activeProfessional: Professional | null;
  initialPatientId?: string;
  canManageAttachments: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (text: string, isError?: boolean) => void;
}

const DEFAULT_ADJUSTMENTS: AttachmentImageAdjustments = {
  brightnessPercent: 100,
  contrastPercent: 100,
  zoomPercent: 100,
  rotationDegrees: 0,
};

export function PatientImageGalleryTab({
  snapshot,
  activeProfessional,
  initialPatientId,
  canManageAttachments,
  onRefresh,
  onFeedback,
}: PatientImageGalleryTabProps) {
  const [patientFilter, setPatientFilter] = useState<string>(
    initialPatientId && initialPatientId !== 'all' ? initialPatientId : 'all'
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [regionFilter, setRegionFilter] = useState('');
  const [surgicalCaseFilter, setSurgicalCaseFilter] = useState<string>('all');
  const [procedureFilter, setProcedureFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showDerived, setShowDerived] = useState(true);

  const [viewMode, setViewMode] = useState<'grid' | 'individual' | 'compare'>('grid');
  const [selectedId, setSelectedId] = useState<EntityId | null>(null);
  const [compareIds, setCompareIds] = useState<EntityId[]>([]);
  const [compareLayout, setCompareLayout] = useState<'side_by_side' | 'slider'>('side_by_side');
  const [sliderPosition, setSliderPosition] = useState(50);

  const [adjustments, setAdjustments] = useState<AttachmentImageAdjustments>(DEFAULT_ADJUSTMENTS);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [savingDerived, setSavingDerived] = useState(false);

  useEffect(() => {
    if (initialPatientId && initialPatientId !== 'all') {
      setPatientFilter(initialPatientId);
    }
  }, [initialPatientId]);

  const galleryItems = useMemo(() => {
    const regionQ = regionFilter.trim().toLowerCase();
    return (snapshot.clinicalAttachments ?? []).filter((att) => {
      if (att.status === 'arquivado') return false;
      if (!isGalleryEligibleAttachment(att)) return false;
      if (!showDerived && att.isDerivedVariant) return false;
      if (patientFilter !== 'all' && att.patientId !== patientFilter) return false;
      const extCat = inferExtendedCategoryFromLegacy(att);
      if (categoryFilter !== 'all' && extCat !== categoryFilter) return false;
      if (phaseFilter !== 'all' && (att.comparisonPhase ?? '') !== phaseFilter) return false;
      if (surgicalCaseFilter !== 'all' && (att.surgicalCaseId ?? '') !== surgicalCaseFilter)
        return false;
      if (procedureFilter !== 'all' && (att.procedureId ?? '') !== procedureFilter) return false;
      if (regionQ && !(att.anatomicalRegion ?? '').toLowerCase().includes(regionQ)) return false;
      const refDate = att.examDate || att.recordedAt?.slice(0, 10) || '';
      if (dateFrom && refDate && refDate < dateFrom) return false;
      if (dateTo && refDate && refDate > dateTo) return false;
      return true;
    });
  }, [
    snapshot.clinicalAttachments,
    showDerived,
    patientFilter,
    categoryFilter,
    phaseFilter,
    surgicalCaseFilter,
    procedureFilter,
    regionFilter,
    dateFrom,
    dateTo,
  ]);

  // Carrega Object URLs seguros do IndexedDB para imagens binárias visíveis
  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];

    const loadPreviews = async () => {
      const nextMap: Record<string, string> = {};
      for (const item of galleryItems) {
        if (item.storageKind !== 'indexeddb_demo' || item.binaryAvailable === false) continue;
        const res = await attachmentService.getAttachmentBinary(item.id, {
          recordDownloadAudit: false,
        });
        if (cancelled) break;
        if (res.ok && res.data && res.data.mimeType.startsWith('image/')) {
          const copy = new Uint8Array(res.data.bytes.byteLength);
          copy.set(res.data.bytes);
          const blob = new Blob([copy.buffer], { type: res.data.mimeType });
          const url = URL.createObjectURL(blob);
          createdUrls.push(url);
          nextMap[item.id] = url;
        }
      }
      if (!cancelled) {
        setPreviewUrls(nextMap);
      }
    };

    void loadPreviews();

    return () => {
      cancelled = true;
      for (const u of createdUrls) {
        URL.revokeObjectURL(u);
      }
    };
  }, [galleryItems]);

  const selectedItem = useMemo(
    () => galleryItems.find((i) => i.id === selectedId) ?? galleryItems[0] ?? null,
    [galleryItems, selectedId]
  );

  const comparePair = useMemo(() => {
    const resolved = compareIds
      .map((id) => galleryItems.find((i) => i.id === id))
      .filter((x): x is ClinicalAttachmentRecord => Boolean(x));
    if (resolved.length >= 2) return [resolved[0], resolved[1]] as const;
    // Sugestão automática de par antes/depois caso existam
    const before = galleryItems.find((i) => i.comparisonPhase === 'antes' && previewUrls[i.id]);
    const after = galleryItems.find(
      (i) => i.comparisonPhase === 'depois' && previewUrls[i.id] && i.id !== before?.id
    );
    if (before && after) return [before, after] as const;
    return null;
  }, [compareIds, galleryItems, previewUrls]);

  const patientMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of snapshot.patients) {
      map.set(p.id, p.fullName);
    }
    return map;
  }, [snapshot.patients]);

  const toggleCompareSelection = (id: EntityId) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const handleOpenIndividual = (item: ClinicalAttachmentRecord) => {
    setSelectedId(item.id);
    setAdjustments(
      item.derivedAdjustments ? clampImageAdjustments(item.derivedAdjustments) : DEFAULT_ADJUSTMENTS
    );
    setViewMode('individual');
  };

  const handleDownloadOriginal = async (item: ClinicalAttachmentRecord) => {
    const targetId = item.isDerivedVariant && item.sourceAttachmentId ? item.sourceAttachmentId : item.id;
    const res = await attachmentService.getAttachmentBinary(targetId, {
      recordDownloadAudit: true,
      actorName: activeProfessional?.name ?? 'Profissional Demonstrativo',
    });
    if (!res.ok || !res.data) {
      onFeedback(res.error ?? 'Binário original indisponível para download.', true);
      return;
    }
    const copy = new Uint8Array(res.data.bytes.byteLength);
    copy.set(res.data.bytes);
    const blob = new Blob([copy.buffer], { type: res.data.mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.data.attachment.originalFileName ?? res.data.attachment.fileNameDemo;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    await onRefresh();
    onFeedback('Download do arquivo original concluído (original preservado intacto).');
  };

  const handleSaveDerivedVariant = async () => {
    if (!selectedItem) return;
    setSavingDerived(true);
    try {
      const sourceId =
        selectedItem.isDerivedVariant && selectedItem.sourceAttachmentId
          ? selectedItem.sourceAttachmentId
          : selectedItem.id;
      const res = await attachmentService.createDerivedImageVariant(sourceId, {
        adjustments,
        uploadedByName: activeProfessional?.name ?? 'Profissional Demonstrativo',
      });
      if (!res.ok) {
        onFeedback(res.error ?? 'Falha ao salvar cópia derivada.', true);
      } else {
        onFeedback(
          'Cópia derivada com ajustes não destrutivos salva separadamente. Imagem original preservada sem alteração.'
        );
        await onRefresh();
      }
    } finally {
      setSavingDerived(false);
    }
  };

  const galleryCategories: ClinicalAttachmentCategoryExtended[] = [
    'fotografia_clinica',
    'fotografia_intraoral',
    'fotografia_extraoral',
    'radiografia',
    'referencia_tomografia',
    'etiqueta_implante',
  ];

  return (
    <div className="space-y-4">
      {/* Clinical non-diagnostic banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            <strong>Galeria visual demonstrativa:</strong> não fornece diagnósticos automáticos, não
            interpreta imagens clinicamente e não realiza medições clínicas não validadas. Estudos
            DICOM exibem apenas metadados e referências (sem visualizador PACS).
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            variant={viewMode === 'grid' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setViewMode('grid')}
          >
            <Grid className="mr-1 h-3.5 w-3.5" />
            Grade
          </Button>
          <Button
            variant={viewMode === 'individual' ? 'primary' : 'secondary'}
            size="sm"
            disabled={!selectedItem}
            onClick={() => setViewMode('individual')}
          >
            <Eye className="mr-1 h-3.5 w-3.5" />
            Individual
          </Button>
          <Button
            variant={viewMode === 'compare' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setViewMode('compare')}
          >
            <Columns2 className="mr-1 h-3.5 w-3.5" />
            Comparar ({compareIds.length}/2)
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        <select
          aria-label="Filtrar galeria por paciente"
          value={patientFilter}
          onChange={(e) => setPatientFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-[#172B3A]"
        >
          <option value="all">Todos os pacientes</option>
          {snapshot.patients.map((p) => (
            <option key={p.id} value={p.id}>
              {p.fullName} ({p.internalCode})
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar galeria por categoria"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-[#172B3A]"
        >
          <option value="all">Todas as categorias de imagem</option>
          {galleryCategories.map((c) => (
            <option key={c} value={c}>
              {ATTACHMENT_CATEGORY_EXTENDED_LABELS[c]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar galeria por etapa"
          value={phaseFilter}
          onChange={(e) => setPhaseFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-[#172B3A]"
        >
          <option value="all">Todas as etapas (antes/depois)</option>
          {Object.entries(ATTACHMENT_COMPARISON_PHASE_LABELS).map(([k, lbl]) => (
            <option key={k} value={k}>
              {lbl}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={regionFilter}
          onChange={(e) => setRegionFilter(e.target.value)}
          placeholder="Região anatômica (ex.: mandíbula)"
          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-[#172B3A]"
        />

        <select
          aria-label="Filtrar galeria por caso cirúrgico"
          value={surgicalCaseFilter}
          onChange={(e) => setSurgicalCaseFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-[#172B3A]"
        >
          <option value="all">Todos os casos cirúrgicos</option>
          {(snapshot.surgicalCases ?? []).map((sc) => (
            <option key={sc.id} value={sc.id}>
              {sc.code} — {sc.primaryProcedureNameSnapshot}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar galeria por procedimento"
          value={procedureFilter}
          onChange={(e) => setProcedureFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-[#172B3A]"
        >
          <option value="all">Todos os procedimentos</option>
          {(snapshot.procedures ?? []).map((pr) => (
            <option key={pr.id} value={pr.id}>
              {pr.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5">
          <input
            type="date"
            aria-label="Data inicial"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-1/2 rounded-md border border-slate-200 px-2 py-1.5 text-xs"
          />
          <input
            type="date"
            aria-label="Data final"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-1/2 rounded-md border border-slate-200 px-2 py-1.5 text-xs"
          />
        </div>

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={showDerived}
            onChange={(e) => setShowDerived(e.target.checked)}
            className="rounded border-slate-300"
          />
          Mostrar cópias derivadas
        </label>
      </div>

      {galleryItems.length === 0 ? (
        <EmptyState
          icon={<Images className="h-6 w-6 text-slate-400" />}
          title="Nenhuma imagem clínica nos filtros selecionados"
          description="Envie fotografias ou radiografias sintéticas na aba Arquivos e Anexos para visualizar e comparar na galeria."
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {galleryItems.map((item) => {
            const url = previewUrls[item.id];
            const isSelectedCompare = compareIds.includes(item.id);
            const extCat = inferExtendedCategoryFromLegacy(item);
            const itemAdj = item.derivedAdjustments
              ? clampImageAdjustments(item.derivedAdjustments)
              : null;

            return (
              <div
                key={item.id}
                className={`flex flex-col overflow-hidden rounded-lg border bg-white transition-shadow hover:shadow-sm ${
                  isSelectedCompare ? 'border-[#24677D] ring-1 ring-[#24677D]' : 'border-slate-200'
                }`}
              >
                <div className="relative flex h-44 items-center justify-center overflow-hidden bg-slate-100">
                  {url ? (
                    <img
                      src={url}
                      alt={item.title}
                      className="h-full w-full object-contain"
                      style={
                        itemAdj
                          ? {
                              filter: buildNonDestructiveImageFilterCss(itemAdj),
                              transform: `rotate(${itemAdj.rotationDegrees ?? 0}deg)`,
                            }
                          : undefined
                      }
                    />
                  ) : item.dicomMetadata ? (
                    <div className="flex flex-col items-center justify-center p-4 text-center text-xs text-slate-600">
                      <Database className="mb-1.5 h-8 w-8 text-[#24677D]" />
                      <div className="font-semibold text-[#172B3A]">
                        Referência DICOM ({item.dicomMetadata.modality ?? 'CBCT'})
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {item.dicomMetadata.seriesDescription || 'Metadados de tomografia'}
                      </div>
                      <div className="mt-1 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900">
                        Somente referência · Sem visualizador diagnóstico
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 text-center text-xs text-slate-500">
                      Binário indisponível ou somente metadados
                    </div>
                  )}

                  {item.comparisonPhase && (
                    <span className="absolute left-2 top-2 rounded bg-[#142D40]/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                      {item.comparisonPhase}
                    </span>
                  )}
                  {item.isDerivedVariant && (
                    <span className="absolute right-2 top-2 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                      Derivada
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between p-3">
                  <div>
                    <div className="text-sm font-semibold text-[#172B3A]">{item.title}</div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {patientMap.get(item.patientId)} ·{' '}
                      {ATTACHMENT_CATEGORY_EXTENDED_LABELS[extCat]}
                    </div>
                    {item.anatomicalRegion && (
                      <div className="mt-1 text-xs text-slate-600">
                        Região: {item.anatomicalRegion}
                      </div>
                    )}
                    {item.examDate && (
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Data: {formatIsoDatePtBr(item.examDate)}
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={isSelectedCompare}
                        onChange={() => toggleCompareSelection(item.id)}
                        className="rounded border-slate-300"
                      />
                      Comparar
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenIndividual(item)}
                      >
                        <Eye className="mr-1 h-3.5 w-3.5" />
                        Abrir
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : viewMode === 'individual' && selectedItem ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-white p-4 lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-[#172B3A]">{selectedItem.title}</h3>
                <p className="text-xs text-slate-500">
                  {patientMap.get(selectedItem.patientId)} ·{' '}
                  {selectedItem.examDate ? formatIsoDatePtBr(selectedItem.examDate) : 'Sem data'}
                </p>
              </div>
              {selectedItem.storageKind === 'indexeddb_demo' && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleDownloadOriginal(selectedItem)}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  Baixar original
                </Button>
              )}
            </div>

            <div className="flex min-h-[340px] items-center justify-center overflow-auto rounded-lg border border-slate-200 bg-slate-900/5 p-4">
              {previewUrls[selectedItem.id] ? (
                <img
                  src={previewUrls[selectedItem.id]}
                  alt={selectedItem.title}
                  className="max-h-[420px] object-contain transition-transform"
                  style={{
                    filter: buildNonDestructiveImageFilterCss(adjustments),
                    transform: `scale(${adjustments.zoomPercent / 100}) rotate(${adjustments.rotationDegrees ?? 0}deg)`,
                  }}
                />
              ) : selectedItem.dicomMetadata ? (
                <div className="max-w-md space-y-2 rounded-lg border border-slate-200 bg-white p-5 text-xs text-slate-700">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
                    <Database className="h-4 w-4 text-[#24677D]" />
                    Metadados DICOM / Referência de Tomografia
                  </div>
                  <p className="rounded bg-amber-50 p-2 text-amber-900">
                    Esta versão preserva metadados e referência de arquivamento, sem visualizador
                    diagnóstico DICOM nem integração PACS.
                  </p>
                  <dl className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <dt className="text-slate-400">Modalidade</dt>
                      <dd className="font-medium">{selectedItem.dicomMetadata.modality ?? '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Cortes</dt>
                      <dd className="font-medium">
                        {selectedItem.dicomMetadata.slicesCount ?? '—'}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-slate-400">Study Instance UID (demo)</dt>
                      <dd className="font-mono text-[11px]">
                        {selectedItem.dicomMetadata.studyInstanceUidDemo ?? '—'}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-slate-400">Descrição da série</dt>
                      <dd className="font-medium">
                        {selectedItem.dicomMetadata.seriesDescription ?? '—'}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-slate-400">Referência de arquivo externo</dt>
                      <dd className="font-medium">
                        {selectedItem.dicomMetadata.externalArchiveReference ?? '—'}
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <div className="text-sm text-slate-500">
                  Binário indisponível no IndexedDB local para visualização.
                </div>
              )}
            </div>
          </div>

          {/* Non-destructive visual controls */}
          <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#172B3A]">
              <SlidersHorizontal className="h-4 w-4 text-[#24677D]" />
              Ajustes visuais não destrutivos
            </div>
            <p className="text-xs text-slate-500">
              Os controles abaixo alteram apenas a visualização atual. O arquivo original nunca é
              sobrescrito.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-slate-700">Zoom</span>
                  <span>{adjustments.zoomPercent}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Reduzir zoom"
                    onClick={() =>
                      setAdjustments((prev) =>
                        clampImageAdjustments({ ...prev, zoomPercent: prev.zoomPercent - 25 })
                      )
                    }
                    className="rounded border border-slate-200 p-1 hover:bg-slate-50"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="range"
                    min={50}
                    max={250}
                    value={adjustments.zoomPercent}
                    onChange={(e) =>
                      setAdjustments((prev) =>
                        clampImageAdjustments({ ...prev, zoomPercent: Number(e.target.value) })
                      )
                    }
                    className="w-full"
                  />
                  <button
                    type="button"
                    aria-label="Aumentar zoom"
                    onClick={() =>
                      setAdjustments((prev) =>
                        clampImageAdjustments({ ...prev, zoomPercent: prev.zoomPercent + 25 })
                      )
                    }
                    className="rounded border border-slate-200 p-1 hover:bg-slate-50"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-slate-700">Brilho</span>
                  <span>{adjustments.brightnessPercent}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={200}
                  value={adjustments.brightnessPercent}
                  onChange={(e) =>
                    setAdjustments((prev) =>
                      clampImageAdjustments({
                        ...prev,
                        brightnessPercent: Number(e.target.value),
                      })
                    )
                  }
                  className="w-full"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-slate-700">Contraste</span>
                  <span>{adjustments.contrastPercent}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={200}
                  value={adjustments.contrastPercent}
                  onChange={(e) =>
                    setAdjustments((prev) =>
                      clampImageAdjustments({
                        ...prev,
                        contrastPercent: Number(e.target.value),
                      })
                    )
                  }
                  className="w-full"
                />
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setAdjustments((prev) => ({
                      ...prev,
                      rotationDegrees: (((prev.rotationDegrees ?? 0) + 90) % 360) as
                        | 0
                        | 90
                        | 180
                        | 270,
                    }))
                  }
                >
                  <RotateCw className="mr-1 h-3.5 w-3.5" />
                  Girar 90°
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setAdjustments(DEFAULT_ADJUSTMENTS)}
                >
                  <RotateCcw className="mr-1 h-3.5 w-3.5" />
                  Restaurar padrão
                </Button>
              </div>
            </div>

            {canManageAttachments && previewUrls[selectedItem.id] && (
              <div className="border-t border-slate-100 pt-3">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={savingDerived}
                  onClick={() => void handleSaveDerivedVariant()}
                  className="w-full justify-center"
                >
                  <CopyPlus className="mr-1.5 h-4 w-4" />
                  {savingDerived
                    ? 'Salvando variante...'
                    : 'Salvar como cópia derivada (preserva original)'}
                </Button>
              </div>
            )}

            <div className="border-t border-slate-100 pt-3 text-xs text-slate-600">
              <div className="font-semibold text-[#172B3A]">Descrição clínica</div>
              <p className="mt-1">{selectedItem.description || 'Sem descrição registrada.'}</p>
              {selectedItem.anatomicalRegion && (
                <p className="mt-1 text-slate-500">
                  Região anatômica: <strong>{selectedItem.anatomicalRegion}</strong>
                </p>
              )}
              {selectedItem.integritySha256 && (
                <p className="mt-1 font-mono text-[10px] text-slate-400">
                  SHA-256: {selectedItem.integritySha256}
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Side-by-side & Before/After comparison */
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#172B3A]">
                Comparação visual (lado a lado e antes/depois)
              </h3>
              <p className="text-xs text-slate-500">
                Selecione 2 imagens na visualização em grade ou utilize o par antes/depois sugerido.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant={compareLayout === 'side_by_side' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setCompareLayout('side_by_side')}
              >
                Lado a lado
              </Button>
              <Button
                variant={compareLayout === 'slider' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setCompareLayout('slider')}
              >
                Controle antes / depois
              </Button>
            </div>
          </div>

          {!comparePair ? (
            <EmptyState
              icon={<Columns2 className="h-6 w-6 text-slate-400" />}
              title="Selecione 2 imagens para comparar"
              description="Volte à visualização em grade e marque a caixa 'Comparar' em duas imagens do paciente."
            />
          ) : compareLayout === 'side_by_side' ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {comparePair.map((imgItem, idx) => (
                <div key={imgItem.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#172B3A]">
                      {idx === 0 ? 'Imagem A' : 'Imagem B'}: {imgItem.title}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                      {imgItem.comparisonPhase ?? 'comparação'}
                    </span>
                  </div>
                  <div className="flex h-64 items-center justify-center rounded bg-slate-100">
                    {previewUrls[imgItem.id] ? (
                      <img
                        src={previewUrls[imgItem.id]}
                        alt={imgItem.title}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-slate-500">Sem visualização binária</span>
                    )}
                  </div>
                  <div className="mt-2 text-xs text-slate-500">
                    {imgItem.examDate ? formatIsoDatePtBr(imgItem.examDate) : 'Sem data'} ·{' '}
                    {imgItem.anatomicalRegion || 'Região não informada'}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative mx-auto flex h-80 max-w-2xl items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                {previewUrls[comparePair[1].id] && (
                  <img
                    src={previewUrls[comparePair[1].id]}
                    alt={comparePair[1].title}
                    className="h-full w-full object-contain"
                  />
                )}
                {previewUrls[comparePair[0].id] && (
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 ${100 - sliderPosition}% 0 0)` }}
                  >
                    <img
                      src={previewUrls[comparePair[0].id]}
                      alt={comparePair[0].title}
                      className="h-full w-full object-contain"
                    />
                  </div>
                )}
                <div
                  className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-[#142D40]"
                  style={{ left: `${sliderPosition}%` }}
                />
                <span className="absolute left-2 top-2 rounded bg-[#142D40]/85 px-2 py-0.5 text-[11px] font-medium text-white">
                  {comparePair[0].title}
                </span>
                <span className="absolute right-2 top-2 rounded bg-[#24677D]/90 px-2 py-0.5 text-[11px] font-medium text-white">
                  {comparePair[1].title}
                </span>
              </div>
              <div className="mx-auto max-w-2xl">
                <input
                  type="range"
                  aria-label="Deslizador de comparação antes e depois"
                  min={0}
                  max={100}
                  value={sliderPosition}
                  onChange={(e) => setSliderPosition(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
