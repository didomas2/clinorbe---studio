import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  ClipboardPlus,
  CornerDownRight,
  FileEdit,
  Layers,
  Lock,
  Pencil,
  Plus,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  ALL_ODONTOGRAM_KINDS,
  ALL_TOOTH_SURFACES,
  ODONTOGRAM_LIFECYCLE_LABELS,
  OdontogramLifecycleState,
  OdontogramRecordInput,
  ToothSummary,
  classifyOdontogramRecordState,
  getDefaultCategoryForKind,
  getOdontogramLifecycleCounts,
  getVisibleOdontogramTeeth,
  isAnteriorToothFdi,
  summarizeToothRecords,
  validateOdontogramRecordInput,
} from '@/src/domain/odontogramRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatDateTimePtBr, getNowLocalDateTimeInput } from '@/src/lib/date';
import {
  ODONTOGRAM_CATEGORY_LABELS,
  ODONTOGRAM_DENTITION_LABELS,
  ODONTOGRAM_ENTRY_KIND_LABELS,
  ODONTOGRAM_ENTRY_KIND_META,
  TOOTH_SURFACE_LABELS,
  TOOTH_SURFACE_SHORT_LABELS,
} from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import {
  DentitionMode,
  OdontogramEntryKind,
  OdontogramRecord,
  Patient,
  ToothSurface,
} from '@/src/types/models';

interface InteractiveOdontogramProps {
  patient: Patient;
}

interface ToothGlyphProps {
  toothNumber: string;
  isRightSide: boolean;
  isUpper: boolean;
  isDeciduous?: boolean;
  selected: boolean;
  summary: ToothSummary;
  onClick: () => void;
}

function ToothGlyph({
  toothNumber,
  isRightSide,
  isUpper,
  isDeciduous = false,
  selected,
  summary,
  onClick,
}: ToothGlyphProps) {
  // Anatomical mesial/distal orientation facing patient:
  // On patient's right side (left half of screen), Mesial is toward midline (right side of glyph), Distal is left.
  // On patient's left side (right half of screen), Mesial is toward midline (left side of glyph), Distal is right.
  const leftSurface: Exclude<ToothSurface, 'whole'> = isRightSide ? 'D' : 'M';
  const rightSurface: Exclude<ToothSurface, 'whole'> = isRightSide ? 'M' : 'D';
  // Upper arch: Vestibular top, Palatal/Lingual bottom; Lower arch: Lingual top, Vestibular bottom
  const topSurface: Exclude<ToothSurface, 'whole'> = isUpper ? 'V' : 'L';
  const bottomSurface: Exclude<ToothSurface, 'whole'> = isUpper ? 'L' : 'V';

  const defaultBg = summary.wholeColor ? summary.wholeColor : '#FFFFFF';
  const fillOf = (sf: Exclude<ToothSurface, 'whole'>) =>
    summary.surfaceColors[sf] ?? defaultBg;

  const isAnterior = isAnteriorToothFdi(toothNumber);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      title={`Dente FDI ${toothNumber}${summary.latestRecord ? ` · ${ODONTOGRAM_ENTRY_KIND_LABELS[summary.latestRecord.kind]}` : ''}`}
      className={`group flex flex-col items-center p-1 rounded-lg border transition-colors cursor-pointer select-none ${
        selected
          ? 'bg-[#142D40]/10 border-[#142D40] ring-1 ring-[#142D40]'
          : 'bg-white border-slate-200 hover:border-[#24677D] hover:bg-slate-50'
      } ${isDeciduous ? 'min-w-[40px]' : 'min-w-[42px]'}`}
    >
      {isUpper && (
        <span
          className={`text-[11px] font-mono tabular-nums font-semibold mb-0.5 ${
            selected ? 'text-[#142D40]' : 'text-[#172B3A]'
          }`}
        >
          {toothNumber}
        </span>
      )}

      <div className="relative w-9 h-9">
        <svg viewBox="0 0 40 40" className="w-9 h-9" aria-hidden="true">
          {/* Top face */}
          <polygon
            points="4,4 36,4 28,12 12,12"
            fill={fillOf(topSurface)}
            fillOpacity={summary.wholeColor && !summary.surfaceColors[topSurface] ? 0.3 : 0.85}
            stroke="#64748B"
            strokeWidth="1.1"
          />
          {/* Bottom face */}
          <polygon
            points="12,28 28,28 36,36 4,36"
            fill={fillOf(bottomSurface)}
            fillOpacity={summary.wholeColor && !summary.surfaceColors[bottomSurface] ? 0.3 : 0.85}
            stroke="#64748B"
            strokeWidth="1.1"
          />
          {/* Left face */}
          <polygon
            points="4,4 12,12 12,28 4,36"
            fill={fillOf(leftSurface)}
            fillOpacity={summary.wholeColor && !summary.surfaceColors[leftSurface] ? 0.3 : 0.85}
            stroke="#64748B"
            strokeWidth="1.1"
          />
          {/* Right face */}
          <polygon
            points="36,4 36,36 28,28 28,12"
            fill={fillOf(rightSurface)}
            fillOpacity={summary.wholeColor && !summary.surfaceColors[rightSurface] ? 0.3 : 0.85}
            stroke="#64748B"
            strokeWidth="1.1"
          />
          {/* Center Occlusal / Incisal */}
          {isAnterior ? (
            <rect
              x="12"
              y="15"
              width="16"
              height="10"
              fill={fillOf('O')}
              fillOpacity={summary.wholeColor && !summary.surfaceColors['O'] ? 0.35 : 0.9}
              stroke="#64748B"
              strokeWidth="1.1"
            />
          ) : (
            <rect
              x="12"
              y="12"
              width="16"
              height="16"
              fill={fillOf('O')}
              fillOpacity={summary.wholeColor && !summary.surfaceColors['O'] ? 0.35 : 0.9}
              stroke="#64748B"
              strokeWidth="1.1"
            />
          )}

          {/* Absent cross marker */}
          {summary.isAbsent && (
            <g stroke="#334155" strokeWidth="2.2" strokeLinecap="round">
              <line x1="6" y1="6" x2="34" y2="34" />
              <line x1="34" y1="6" x2="6" y2="34" />
            </g>
          )}

          {/* Implant inner indicator */}
          {summary.hasImplant && !summary.isAbsent && (
            <circle cx="20" cy="20" r="4" fill="#0D9488" stroke="#FFFFFF" strokeWidth="1" />
          )}
        </svg>

        {summary.records.length > 0 && (
          <span
            className="absolute -top-1 -right-1 px-1 rounded bg-[#142D40] text-white text-[9px] font-mono leading-tight"
            title={`${summary.records.length} registro(s) neste elemento`}
          >
            {summary.records.length}
          </span>
        )}
      </div>

      {/* Text code below/above so meaning never relies only on color */}
      <div className="min-h-[14px] flex items-center justify-center mt-0.5">
        {summary.primaryBadgeCode ? (
          <span
            className={`px-1 py-0 rounded border text-[9px] font-mono font-semibold leading-tight ${
              ODONTOGRAM_ENTRY_KIND_META[summary.latestRecord!.kind]?.badgeClass ??
              'bg-slate-100 text-slate-700 border-slate-300'
            }`}
          >
            {summary.primaryBadgeCode}
            {summary.hasMultipleFindings ? '+' : ''}
          </span>
        ) : (
          <span className="text-[9px] text-slate-400 font-mono">—</span>
        )}
      </div>

      {!isUpper && (
        <span
          className={`text-[11px] font-mono tabular-nums font-semibold mt-0.5 ${
            selected ? 'text-[#142D40]' : 'text-[#172B3A]'
          }`}
        >
          {toothNumber}
        </span>
      )}
    </button>
  );
}

export function InteractiveOdontogram({ patient }: InteractiveOdontogramProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, effectivePermissions } = useSession();
  const { showToast } = useToast();

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';

  const patientRecords = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.odontogramRecords
      .filter((r) => r.patientId === patient.id)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }, [snapshot, patient.id]);

  // Initial dentition mode defaults to permanent, never auto-altered by patient age
  const [dentitionMode, setDentitionMode] = useState<DentitionMode>('permanent');
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedTeeth, setSelectedTeeth] = useState<string[]>(['16']);

  // Record Modal state
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<OdontogramRecord | null>(null);
  const [rectifyingParent, setRectifyingParent] = useState<OdontogramRecord | null>(null);
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [savingRecord, setSavingRecord] = useState(false);
  const [recordErrors, setRecordErrors] = useState<Record<string, string>>({});

  const [recordForm, setRecordForm] = useState<OdontogramRecordInput>({
    patientId: patient.id,
    dentitionMode: 'permanent',
    teeth: ['16'],
    surfaces: ['whole'],
    kind: 'carie',
    category: 'condicao',
    description: '',
    professionalId: activeProfessional?.id ?? '',
    recordedAt: getNowLocalDateTimeInput(timezone),
    procedureId: '',
  });

  const [lifecycleFilter, setLifecycleFilter] = useState<'all' | OdontogramLifecycleState>('all');

  // Plan stage modal state
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [savingPlanStage, setSavingPlanStage] = useState(false);
  const [planSourceFinding, setPlanSourceFinding] = useState<OdontogramRecord | null>(null);
  const [planProcId, setPlanProcId] = useState('');
  const [planCustomTitle, setPlanCustomTitle] = useState('');
  const [planTargetMode, setPlanTargetMode] = useState<'existing' | 'new'>('existing');
  const [planExistingId, setPlanExistingId] = useState('');
  const [planAlternativeId, setPlanAlternativeId] = useState('');
  const [planPhaseName, setPlanPhaseName] = useState('');
  const [planPhaseOrder, setPlanPhaseOrder] = useState('');
  const [planAnatomicalRegion, setPlanAnatomicalRegion] = useState('');
  const [planNewTitle, setPlanNewTitle] = useState('');
  const [planSurfaces, setPlanSurfaces] = useState<ToothSurface[]>(['whole']);
  const [planDescription, setPlanDescription] = useState('');
  const [planFinalizeRecord, setPlanFinalizeRecord] = useState(false);

  const arch = useMemo(() => getVisibleOdontogramTeeth(dentitionMode), [dentitionMode]);

  const toothSummaryMap = useMemo(() => {
    const map = new Map<string, ToothSummary>();
    const allDisplayed = [
      ...arch.upperRightPermanent,
      ...arch.upperLeftPermanent,
      ...arch.lowerRightPermanent,
      ...arch.lowerLeftPermanent,
      ...arch.upperRightDeciduous,
      ...arch.upperLeftDeciduous,
      ...arch.lowerRightDeciduous,
      ...arch.lowerLeftDeciduous,
    ];
    allDisplayed.forEach((tooth) => {
      map.set(tooth, summarizeToothRecords(tooth, patientRecords));
    });
    return map;
  }, [arch, patientRecords]);

  const lifecycleCounts = useMemo(
    () => getOdontogramLifecycleCounts(patientRecords),
    [patientRecords]
  );

  if (!snapshot) return null;

  const profMap = new Map(snapshot.professionals.map((p) => [p.id, p]));
  const planMap = new Map(snapshot.treatmentPlans.map((tp) => [tp.id, tp]));
  const patientPlans = snapshot.treatmentPlans.filter((tp) => tp.patientId === patient.id);
  const activeProcedures = snapshot.procedures.filter((p) => p.active);

  const selectedRecords = patientRecords.filter((rec) => {
    if (!rec.teeth.some((t) => selectedTeeth.includes(t))) return false;
    if (lifecycleFilter === 'all') return true;
    return classifyOdontogramRecordState(rec, patientRecords) === lifecycleFilter;
  });

  const handleToothClick = (tooth: string) => {
    if (multiSelectMode) {
      setSelectedTeeth((prev) =>
        prev.includes(tooth)
          ? prev.length > 1
            ? prev.filter((t) => t !== tooth)
            : prev
          : [...prev, tooth]
      );
    } else {
      setSelectedTeeth([tooth]);
    }
  };

  const toggleSurfaceInList = (
    current: ToothSurface[],
    target: ToothSurface
  ): ToothSurface[] => {
    if (target === 'whole') {
      return current.includes('whole') ? [] : ['whole'];
    }
    const withoutWhole = current.filter((s) => s !== 'whole');
    return withoutWhole.includes(target)
      ? withoutWhole.filter((s) => s !== target)
      : [...withoutWhole, target];
  };

  const openNewRecordModal = (parentToRectify?: OdontogramRecord) => {
    setEditingDraft(null);
    setRectifyingParent(parentToRectify ?? null);
    setRecordErrors({});
    const initialKind: OdontogramEntryKind = parentToRectify ? parentToRectify.kind : 'carie';
    setRecordForm({
      patientId: patient.id,
      dentitionMode: parentToRectify ? parentToRectify.dentitionMode : dentitionMode,
      teeth: parentToRectify ? [...parentToRectify.teeth] : [...selectedTeeth],
      surfaces: parentToRectify ? [...parentToRectify.surfaces] : ['whole'],
      kind: initialKind,
      category: parentToRectify
        ? parentToRectify.category
        : getDefaultCategoryForKind(initialKind),
      description: parentToRectify ? `Retificação: ` : '',
      professionalId: activeProfessional?.id ?? snapshot.professionals[0]?.id ?? '',
      recordedAt: getNowLocalDateTimeInput(timezone),
      procedureId: parentToRectify?.procedureId ?? '',
      anatomicalRegion: parentToRectify?.anatomicalRegion ?? '',
    });
    setRecordModalOpen(true);
  };

  const openEditDraftModal = (rec: OdontogramRecord) => {
    if (rec.status === 'finalized') return;
    setEditingDraft(rec);
    setRectifyingParent(null);
    setRecordErrors({});
    setRecordForm({
      patientId: rec.patientId,
      dentitionMode: rec.dentitionMode,
      teeth: [...rec.teeth],
      surfaces: [...rec.surfaces],
      kind: rec.kind,
      category: rec.category,
      description: rec.description,
      professionalId: rec.professionalId,
      recordedAt: rec.recordedAt.slice(0, 16),
      appointmentId: rec.appointmentId,
      treatmentPlanId: rec.treatmentPlanId,
      treatmentStageId: rec.treatmentStageId,
      procedureId: rec.procedureId ?? '',
      anatomicalRegion: rec.anatomicalRegion ?? '',
    });
    setRecordModalOpen(true);
  };

  const persistRecord = async (finalize: boolean) => {
    const errors = validateOdontogramRecordInput(recordForm, finalize);
    if (Object.keys(errors).length > 0) {
      setRecordErrors(errors);
      setConfirmFinalizeOpen(false);
      return;
    }

    setSavingRecord(true);
    const res = await clinicService.saveOdontogramRecord({
      recordId: editingDraft?.id,
      input: recordForm,
      finalize,
      parentRecordId: rectifyingParent?.id,
      effectivePermissions,
    });
    setSavingRecord(false);
    setConfirmFinalizeOpen(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao salvar no odontograma',
        description: res.error,
      });
      return;
    }

    await refresh();
    setRecordModalOpen(false);
    showToast({
      variant: 'success',
      title: finalize ? 'Registro do odontograma finalizado' : 'Rascunho salvo no odontograma',
      description: finalize
        ? 'O registro foi preservado como finalizado e permanece imutável na interface.'
        : 'Rascunho salvo localmente para complementação.',
    });
  };

  const openPlanModal = (sourceFinding?: OdontogramRecord) => {
    const firstActivePlan = patientPlans.find(
      (p) => p.status !== 'cancelado' && p.status !== 'concluido'
    );
    setPlanSourceFinding(sourceFinding ?? null);
    setPlanTargetMode(firstActivePlan ? 'existing' : 'new');
    setPlanExistingId(firstActivePlan?.id ?? '');
    setPlanAlternativeId(firstActivePlan?.alternatives?.[0]?.id ?? '');
    setPlanPhaseName('');
    setPlanPhaseOrder('');
    setPlanAnatomicalRegion(sourceFinding?.anatomicalRegion ?? '');
    setPlanNewTitle('');
    setPlanProcId(sourceFinding?.procedureId ?? activeProcedures[0]?.id ?? '');
    setPlanCustomTitle('');
    setPlanSurfaces(sourceFinding ? [...sourceFinding.surfaces] : ['whole']);
    setPlanDescription(sourceFinding?.description ?? '');
    setPlanFinalizeRecord(false);
    setPlanModalOpen(true);
  };

  const handleSavePlanStage = async (e: React.FormEvent) => {
    e.preventDefault();
    const profId = activeProfessional?.id ?? snapshot.professionals[0]?.id ?? '';
    if (!profId) return;

    const parsedPhaseOrder = planPhaseOrder.trim() ? Number(planPhaseOrder) : undefined;
    setSavingPlanStage(true);
    const res = planSourceFinding
      ? await clinicService.createTreatmentStageFromOdontogramFinding({
          sourceOdontogramRecordId: planSourceFinding.id,
          professionalId: profId,
          procedureId: planProcId || undefined,
          customTitle: planCustomTitle || undefined,
          existingPlanId: planTargetMode === 'existing' ? planExistingId : undefined,
          newPlanTitle: planTargetMode === 'new' ? planNewTitle : undefined,
          alternativeId:
            planTargetMode === 'existing' ? planAlternativeId || undefined : undefined,
          phaseName: planPhaseName || undefined,
          phaseOrder: parsedPhaseOrder,
          anatomicalRegion: planAnatomicalRegion || undefined,
          description: planDescription,
          recordedAt: getNowLocalDateTimeInput(timezone),
          finalizePlannedRecord: planFinalizeRecord,
          effectivePermissions,
        })
      : await clinicService.addProcedureStageFromOdontogram({
          patientId: patient.id,
          professionalId: profId,
          dentitionMode,
          teeth: selectedTeeth,
          surfaces: planSurfaces,
          procedureId: planProcId || undefined,
          customTitle: planCustomTitle,
          existingPlanId: planTargetMode === 'existing' ? planExistingId : undefined,
          newPlanTitle: planTargetMode === 'new' ? planNewTitle : undefined,
          alternativeId:
            planTargetMode === 'existing' ? planAlternativeId || undefined : undefined,
          phaseName: planPhaseName || undefined,
          phaseOrder: parsedPhaseOrder,
          anatomicalRegion: planAnatomicalRegion || undefined,
          description: planDescription,
          recordedAt: getNowLocalDateTimeInput(timezone),
          finalizeRecord: planFinalizeRecord,
          effectivePermissions,
        });
    setSavingPlanStage(false);

    if (!res.ok || !res.data) {
      showToast({
        variant: 'error',
        title: 'Não foi possível planejar etapa',
        description: res.error,
      });
      return;
    }

    await refresh();
    setPlanModalOpen(false);
    showToast({
      variant: 'success',
      title: 'Procedimento planejado no plano e no odontograma',
      description: `Etapa adicionada ao plano "${res.data.plan.title}" como planejada (indicação clínica independente de aceite comercial, consentimento e execução).`,
    });
  };

  const renderQuadrantRow = (
    rightTeeth: readonly string[],
    leftTeeth: readonly string[],
    isUpper: boolean,
    isDeciduous = false
  ) => (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-center">
      <div className="flex flex-wrap items-center justify-end gap-1 lg:border-r lg:border-slate-300 lg:pr-3">
        {rightTeeth.map((tooth) => (
          <ToothGlyph
            key={tooth}
            toothNumber={tooth}
            isRightSide={true}
            isUpper={isUpper}
            isDeciduous={isDeciduous}
            selected={selectedTeeth.includes(tooth)}
            summary={toothSummaryMap.get(tooth) ?? summarizeToothRecords(tooth, [])}
            onClick={() => handleToothClick(tooth)}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-start gap-1 lg:pl-1">
        {leftTeeth.map((tooth) => (
          <ToothGlyph
            key={tooth}
            toothNumber={tooth}
            isRightSide={false}
            isUpper={isUpper}
            isDeciduous={isDeciduous}
            selected={selectedTeeth.includes(tooth)}
            summary={toothSummaryMap.get(tooth) ?? summarizeToothRecords(tooth, [])}
            onClick={() => handleToothClick(tooth)}
          />
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Odontograma Interativo Demonstrativo (Notação FDI)
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Alterne livremente entre dentição permanente, decídua ou mista. A troca de visualização
              não apaga registros nem presume presença/ausência dentária pela idade.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMultiSelectMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                multiSelectMode
                  ? 'bg-[#142D40] text-white border-[#142D40]'
                  : 'bg-white text-[#172B3A] border-slate-300 hover:bg-slate-50'
              }`}
            >
              {multiSelectMode ? (
                <CheckSquare className="w-3.5 h-3.5" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
              <span>{multiSelectMode ? 'Seleção múltipla ativa' : 'Selecionar múltiplos'}</span>
            </button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => openPlanModal()}
              icon={<ClipboardPlus className="w-4 h-4" />}
            >
              Planejar no plano
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={() => openNewRecordModal()}
              icon={<Plus className="w-4 h-4" />}
            >
              Registrar achado / ação
            </Button>
          </div>
        </div>

        {/* Dentition Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#F4F7FA] border border-slate-200">
            {(['permanent', 'deciduous', 'mixed'] as DentitionMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setDentitionMode(mode)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  dentitionMode === mode
                    ? 'bg-[#142D40] text-white'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                {ODONTOGRAM_DENTITION_LABELS[mode]}
              </button>
            ))}
          </div>

          <div className="text-xs text-[#64748B] font-mono tabular-nums">
            Selecionado(s):{' '}
            <strong className="text-[#142D40]">{selectedTeeth.join(', ')}</strong> · Registros do
            paciente: <strong className="text-[#142D40]">{patientRecords.length}</strong>
          </div>
        </div>
      </div>

      {/* Arch Diagram */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 overflow-x-auto">
        <div className="grid grid-cols-2 gap-3 text-[11px] font-semibold uppercase tracking-wide text-[#64748B] border-b border-slate-200 pb-2">
          <div className="text-right pr-3">Lado Direito do Paciente (Q1 / Q4 / Q5 / Q8)</div>
          <div className="text-left pl-1">Lado Esquerdo do Paciente (Q2 / Q3 / Q6 / Q7)</div>
        </div>

        <div className="space-y-4">
          {arch.showPermanent && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#64748B] text-center">
                Arcada Superior Permanente (Q1 / Q2)
              </div>
              {renderQuadrantRow(arch.upperRightPermanent, arch.upperLeftPermanent, true, false)}
            </div>
          )}

          {arch.showDeciduous && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#24677D] text-center">
                Arcada Superior Decídua (Q5 / Q6)
              </div>
              {renderQuadrantRow(arch.upperRightDeciduous, arch.upperLeftDeciduous, true, true)}
            </div>
          )}

          <div className="border-t border-dashed border-slate-300 my-1" />

          {arch.showDeciduous && (
            <div className="space-y-1.5">
              {renderQuadrantRow(arch.lowerRightDeciduous, arch.lowerLeftDeciduous, false, true)}
              <div className="text-[11px] font-medium text-[#24677D] text-center">
                Arcada Inferior Decídua (Q8 / Q7)
              </div>
            </div>
          )}

          {arch.showPermanent && (
            <div className="space-y-1.5">
              {renderQuadrantRow(arch.lowerRightPermanent, arch.lowerLeftPermanent, false, false)}
              <div className="text-[11px] font-medium text-[#64748B] text-center">
                Arcada Inferior Permanente (Q4 / Q3)
              </div>
            </div>
          )}
        </div>

        {/* Accessible Text + Color Legend */}
        <div className="pt-3 border-t border-slate-200 space-y-2">
          <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
            Legenda (código textual + identificação visual)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_ODONTOGRAM_KINDS.map((kind) => {
              const meta = ODONTOGRAM_ENTRY_KIND_META[kind];
              return (
                <span
                  key={kind}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] ${meta.badgeClass}`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-sm border border-black/15 shrink-0"
                    style={{ backgroundColor: meta.fillHex }}
                    aria-hidden="true"
                  />
                  <span className="font-mono font-semibold">{meta.code}</span>
                  <span>{meta.label}</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* Selected Tooth / Region History & Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h4 className="text-sm font-semibold text-[#172B3A]">
              Registros do(s) elemento(s):{' '}
              <span className="font-mono text-[#24677D]">{selectedTeeth.join(', ')}</span>
            </h4>
            <p className="text-xs text-[#64748B]">
              Um mesmo dente pode acumular múltiplos achados e procedimentos simultâneos. Registros
              finalizados permanecem imutáveis pela interface.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => openNewRecordModal()}
            icon={<Plus className="w-3.5 h-3.5" />}
          >
            Adicionar registro em {selectedTeeth.join(', ')}
          </Button>
        </div>

        {/* Lifecycle distinction filter */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', `Todos (${patientRecords.length})`],
              ['current_finding', `Achados atuais (${lifecycleCounts.current_finding})`],
              ['planned_procedure', `Planejados (${lifecycleCounts.planned_procedure})`],
              ['completed_treatment', `Realizados (${lifecycleCounts.completed_treatment})`],
              ['historical_record', `Histórico (${lifecycleCounts.historical_record})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setLifecycleFilter(key)}
              className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer transition-colors ${
                lifecycleFilter === key
                  ? 'bg-[#142D40] text-white border-[#142D40]'
                  : 'bg-white text-[#64748B] border-slate-200 hover:text-[#172B3A]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {selectedRecords.length === 0 ? (
          <EmptyState
            icon={<Layers className="w-5 h-5" />}
            title="Nenhum registro neste(s) elemento(s)"
            description={`Clique em "Registrar achado / ação" ou "Planejar no plano" para adicionar informações ao(s) dente(s) ${selectedTeeth.join(', ')}.`}
          />
        ) : (
          <div className="space-y-3">
            {selectedRecords.map((rec) => {
              const meta = ODONTOGRAM_ENTRY_KIND_META[rec.kind];
              const prof = profMap.get(rec.professionalId);
              const linkedPlan = rec.treatmentPlanId ? planMap.get(rec.treatmentPlanId) : undefined;
              const isFinalized = rec.status === 'finalized';
              const lifecycleState = classifyOdontogramRecordState(rec, patientRecords);

              return (
                <article
                  key={rec.id}
                  className="border border-slate-200 rounded-xl p-4 space-y-2.5 bg-[#F4F7FA]/40"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs font-medium ${
                          meta?.badgeClass ?? 'bg-slate-100 text-slate-700 border-slate-300'
                        }`}
                      >
                        <span className="font-mono font-semibold">{meta?.code}</span>
                        <span>{ODONTOGRAM_ENTRY_KIND_LABELS[rec.kind] ?? rec.kind}</span>
                      </span>

                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-medium text-[#172B3A]">
                        {ODONTOGRAM_LIFECYCLE_LABELS[lifecycleState]} ·{' '}
                        {ODONTOGRAM_CATEGORY_LABELS[rec.category]}
                      </span>

                      {isFinalized ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-[#24677D] text-[11px] font-medium">
                          <Lock className="w-3 h-3" />
                          <span>Finalizado (Demo)</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                          <FileEdit className="w-3 h-3" />
                          <span>Rascunho</span>
                        </span>
                      )}

                      {rec.isRectification && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#142D40]">
                          <CornerDownRight className="w-3 h-3 text-[#24677D]" />
                          <span>Retificação vinculada</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isFinalized ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openEditDraftModal(rec)}
                          icon={<Pencil className="w-3 h-3" />}
                        >
                          Editar rascunho
                        </Button>
                      ) : (
                        <>
                          {lifecycleState === 'current_finding' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openPlanModal(rec)}
                              icon={<ClipboardPlus className="w-3 h-3" />}
                            >
                              Criar etapa no plano
                            </Button>
                          )}
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openNewRecordModal(rec)}
                            icon={<CornerDownRight className="w-3 h-3" />}
                          >
                            Retificar
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-[#172B3A] space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[#64748B]">Elemento(s) FDI:</span>
                      <span className="font-mono font-semibold text-[#142D40]">
                        {rec.teeth.join(', ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#64748B]">Faces:</span>
                      <span className="font-mono font-medium">
                        {rec.surfaces.map((s) => TOOTH_SURFACE_SHORT_LABELS[s] ?? s).join(', ')}
                      </span>
                    </div>

                    {rec.procedureNameSnapshot && (
                      <div>
                        <span className="text-[#64748B]">Procedimento: </span>
                        <span className="font-medium">{rec.procedureNameSnapshot}</span>
                      </div>
                    )}

                    {linkedPlan && (
                      <div className="text-[#24677D]">
                        Vinculado ao plano de tratamento: <strong>{linkedPlan.title}</strong>
                      </div>
                    )}

                    {rec.description && (
                      <p className="text-[#172B3A] pt-0.5 leading-relaxed">{rec.description}</p>
                    )}
                  </div>

                  <div className="text-[11px] text-[#64748B] flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70">
                    <span className="font-mono tabular-nums">
                      {formatDateTimePtBr(rec.recordedAt, timezone)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{prof?.name ?? 'Profissional'}</span>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* General chronological list if patient also has records on other teeth */}
        {patientRecords.length > selectedRecords.length && (
          <div className="pt-3 border-t border-slate-200">
            <p className="text-xs text-[#64748B]">
              Este paciente possui ainda{' '}
              <strong className="text-[#172B3A]">
                {patientRecords.length - selectedRecords.length}
              </strong>{' '}
              registro(s) em outros elementos dentários. Clique em qualquer dente destacado acima
              para visualizar.
            </p>
          </div>
        )}
      </div>

      {/* Modal: Register / Edit / Rectify Odontogram Record */}
      <Modal
        open={recordModalOpen}
        onClose={() => setRecordModalOpen(false)}
        title={
          rectifyingParent
            ? 'Nova retificação vinculada no odontograma'
            : editingDraft
              ? 'Editar rascunho no odontograma'
              : 'Novo registro no odontograma'
        }
        subtitle={`Paciente: ${patient.fullName} · Elementos FDI: ${recordForm.teeth.join(', ')}`}
      >
        <div className="space-y-4">
          {rectifyingParent && (
            <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#172B3A] flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
              <span>
                Retificação vinculada ao registro original de{' '}
                <strong className="font-mono">
                  {formatDateTimePtBr(rectifyingParent.recordedAt, timezone)}
                </strong>
                . O registro finalizado original permanecerá preservado.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SelectField
              id="odo-professional"
              label="Profissional responsável"
              required
              value={recordForm.professionalId}
              onChange={(e) => setRecordForm({ ...recordForm, professionalId: e.target.value })}
              error={recordErrors.professionalId}
            >
              <option value="">Selecione...</option>
              {snapshot.professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.council})
                </option>
              ))}
            </SelectField>

            <InputField
              id="odo-recordedAt"
              label="Data e horário"
              type="datetime-local"
              required
              value={recordForm.recordedAt}
              onChange={(e) => setRecordForm({ ...recordForm, recordedAt: e.target.value })}
              error={recordErrors.recordedAt}
            />

            <SelectField
              id="odo-kind"
              label="Achado clínico / procedimento"
              required
              value={recordForm.kind}
              onChange={(e) => {
                const nextKind = e.target.value as OdontogramEntryKind;
                setRecordForm({
                  ...recordForm,
                  kind: nextKind,
                  category: getDefaultCategoryForKind(nextKind),
                });
              }}
              error={recordErrors.kind}
            >
              {ALL_ODONTOGRAM_KINDS.map((k) => (
                <option key={k} value={k}>
                  [{ODONTOGRAM_ENTRY_KIND_META[k].code}] {ODONTOGRAM_ENTRY_KIND_LABELS[k]}
                </option>
              ))}
            </SelectField>

            <SelectField
              id="odo-procedure"
              label="Procedimento do catálogo (opcional)"
              value={recordForm.procedureId ?? ''}
              onChange={(e) => setRecordForm({ ...recordForm, procedureId: e.target.value })}
            >
              <option value="">Nenhum procedimento vinculado</option>
              {activeProcedures.map((proc) => (
                <option key={proc.id} value={proc.id}>
                  {proc.code ? `${proc.code} · ` : ''}
                  {proc.name}
                </option>
              ))}
            </SelectField>
          </div>

          {/* Interactive 5-face selector + Whole element */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#172B3A]">
              Faces dentárias / abrangência <span className="text-red-600">*</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {ALL_TOOTH_SURFACES.map((sf) => {
                const active = recordForm.surfaces.includes(sf);
                return (
                  <button
                    key={sf}
                    type="button"
                    onClick={() =>
                      setRecordForm({
                        ...recordForm,
                        surfaces: toggleSurfaceInList(recordForm.surfaces, sf),
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#142D40] text-white border-[#142D40]'
                        : 'bg-white text-[#172B3A] border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {TOOTH_SURFACE_LABELS[sf]}
                  </button>
                );
              })}
            </div>
            {recordErrors.surfaces && (
              <p className="text-xs text-red-700">{recordErrors.surfaces}</p>
            )}
          </div>

          <InputField
            id="odo-region"
            label="Região anatômica (opcional)"
            placeholder="Ex.: Quadrante superior direito / Molar"
            value={recordForm.anatomicalRegion ?? ''}
            onChange={(e) => setRecordForm({ ...recordForm, anatomicalRegion: e.target.value })}
            error={recordErrors.anatomicalRegion}
          />

          <TextareaField
            id="odo-description"
            label="Descrição clínica / observação"
            rows={3}
            placeholder="Descreva os achados ou detalhes clínicos (somente dados fictícios)..."
            value={recordForm.description}
            onChange={(e) => setRecordForm({ ...recordForm, description: e.target.value })}
            error={recordErrors.description}
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-slate-200">
            <Button
              variant="secondary"
              onClick={() => setRecordModalOpen(false)}
              disabled={savingRecord}
            >
              Cancelar
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => void persistRecord(false)}
                disabled={savingRecord}
              >
                Salvar rascunho
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const errs = validateOdontogramRecordInput(recordForm, true);
                  if (Object.keys(errs).length > 0) {
                    setRecordErrors(errs);
                    return;
                  }
                  setConfirmFinalizeOpen(true);
                }}
                disabled={savingRecord}
                icon={<Lock className="w-3.5 h-3.5" />}
              >
                Finalizar registro
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Confirm Finalize Odontogram Record */}
      <ConfirmDialog
        open={confirmFinalizeOpen}
        onClose={() => setConfirmFinalizeOpen(false)}
        onConfirm={() => void persistRecord(true)}
        title="Finalizar registro no odontograma?"
        description="Após finalizado, o registro não poderá mais ser alterado ou excluído pela interface (apenas complementado por retificação vinculada). Registro demonstrativo sem assinatura digital."
        confirmLabel="Confirmar finalização"
        loading={savingRecord}
      />

      {/* Modal: Plan Procedure from Odontogram -> TreatmentPlan */}
      <Modal
        open={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        title="Planejar procedimento no Plano de Tratamento"
        subtitle={`Elemento(s) selecionado(s): ${selectedTeeth.join(', ')}`}
      >
        <form onSubmit={handleSavePlanStage} className="space-y-4">
          <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#64748B]">
            Esta ação cria uma etapa com status <strong className="text-[#172B3A]">Planejada</strong>{' '}
            no plano de tratamento e registra um procedimento planejado no odontograma. Nenhuma
            etapa é marcada como realizada automaticamente.
          </div>

          <SelectField
            id="plan-odo-proc"
            label="Procedimento do catálogo"
            value={planProcId}
            onChange={(e) => setPlanProcId(e.target.value)}
          >
            <option value="">Informar título manualmente abaixo</option>
            {activeProcedures.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code ? `${p.code} · ` : ''}
                {p.name} ({p.defaultDurationMinutes} min)
              </option>
            ))}
          </SelectField>

          {!planProcId && (
            <InputField
              id="plan-odo-custom-title"
              label="Título da etapa"
              required
              placeholder="Ex.: Restauração em resina composta"
              value={planCustomTitle}
              onChange={(e) => setPlanCustomTitle(e.target.value)}
            />
          )}

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#172B3A]">
              Faces / abrangência planejada
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_TOOTH_SURFACES.map((sf) => {
                const active = planSurfaces.includes(sf);
                return (
                  <button
                    key={sf}
                    type="button"
                    onClick={() => setPlanSurfaces((prev) => toggleSurfaceInList(prev, sf))}
                    className={`px-2.5 py-1 rounded border text-xs font-medium cursor-pointer ${
                      active
                        ? 'bg-[#142D40] text-white border-[#142D40]'
                        : 'bg-white text-[#172B3A] border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {TOOTH_SURFACE_LABELS[sf]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#172B3A]">Destino do plano</label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={patientPlans.length === 0}
                onClick={() => setPlanTargetMode('existing')}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50 ${
                  planTargetMode === 'existing'
                    ? 'bg-[#142D40] text-white border-[#142D40]'
                    : 'bg-white text-[#172B3A] border-slate-300'
                }`}
              >
                Adicionar a plano existente ({patientPlans.length})
              </button>
              <button
                type="button"
                onClick={() => setPlanTargetMode('new')}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  planTargetMode === 'new'
                    ? 'bg-[#142D40] text-white border-[#142D40]'
                    : 'bg-white text-[#172B3A] border-slate-300'
                }`}
              >
                Criar novo plano de tratamento
              </button>
            </div>
          </div>

          {planTargetMode === 'existing' ? (
            <div className="space-y-3">
              <SelectField
                id="plan-odo-existing"
                label="Plano de tratamento"
                required
                value={planExistingId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setPlanExistingId(nextId);
                  const nextPlan = patientPlans.find((tp) => tp.id === nextId);
                  setPlanAlternativeId(nextPlan?.alternatives?.[0]?.id ?? '');
                }}
              >
                <option value="">Selecione...</option>
                {patientPlans.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    {tp.title} ({tp.stages.length} etapa(s))
                  </option>
                ))}
              </SelectField>
              {(() => {
                const chosenPlan = patientPlans.find((tp) => tp.id === planExistingId);
                if (!chosenPlan?.alternatives?.length) return null;
                return (
                  <SelectField
                    id="plan-odo-alternative"
                    label="Alternativa terapêutica (opcional)"
                    value={planAlternativeId}
                    onChange={(e) => setPlanAlternativeId(e.target.value)}
                  >
                    <option value="">Comum / sem alternativa específica</option>
                    {chosenPlan.alternatives.map((alt) => (
                      <option key={alt.id} value={alt.id}>
                        {alt.label}
                      </option>
                    ))}
                  </SelectField>
                );
              })()}
            </div>
          ) : (
            <InputField
              id="plan-odo-new-title"
              label="Nome do novo plano"
              placeholder="Plano Odontológico (via Odontograma)"
              value={planNewTitle}
              onChange={(e) => setPlanNewTitle(e.target.value)}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <InputField
                id="plan-odo-phase"
                label="Fase do tratamento (opcional)"
                placeholder="Ex.: Fase 1 — Adequação do meio"
                value={planPhaseName}
                onChange={(e) => setPlanPhaseName(e.target.value)}
              />
            </div>
            <InputField
              id="plan-odo-phase-order"
              label="Ordem da fase"
              type="number"
              min={1}
              max={99}
              value={planPhaseOrder}
              onChange={(e) => setPlanPhaseOrder(e.target.value)}
            />
          </div>

          <InputField
            id="plan-odo-region"
            label="Região anatômica (opcional)"
            placeholder="Ex.: Quadrante superior direito"
            value={planAnatomicalRegion}
            onChange={(e) => setPlanAnatomicalRegion(e.target.value)}
          />

          <TextareaField
            id="plan-odo-desc"
            label="Observações clínicas do planejamento"
            rows={2}
            value={planDescription}
            onChange={(e) => setPlanDescription(e.target.value)}
          />

          <label className="flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
            <input
              type="checkbox"
              checked={planFinalizeRecord}
              onChange={(e) => setPlanFinalizeRecord(e.target.checked)}
              className="rounded border-slate-300 text-[#142D40]"
            />
            <span>Já finalizar o registro correspondente no odontograma (imutável na interface)</span>
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setPlanModalOpen(false)}
              disabled={savingPlanStage}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingPlanStage}>
              {savingPlanStage ? 'Planejando...' : 'Confirmar planejamento'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
