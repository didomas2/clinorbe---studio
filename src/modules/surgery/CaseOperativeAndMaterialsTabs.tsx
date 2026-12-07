import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileCheck2,
  Lock,
  Package,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import {
  centsToInputValue,
  formatCentsBRL,
  parseCurrencyInputToCents,
} from '@/src/domain/financialMath';
import {
  deriveMovingWeightedAverageState,
} from '@/src/domain/inventory/stockLedgerRules';
import { suggestLotsFEFO } from '@/src/domain/inventory/lotAndTraceabilityRules';
import {
  calculateActualSurgeryDurationMinutes,
  compareSurgeryDurations,
  formatDurationMinutesLabel,
} from '@/src/domain/surgery/operativeRecordRules';
import {
  summarizeSurgicalMaterials,
  SURGICAL_MATERIAL_CATEGORY_LABELS,
  SURGICAL_MATERIAL_USAGE_LABELS,
} from '@/src/domain/surgery/traceabilityRules';
import { formatIsoDateBR, getTodayIsoDate } from '@/src/lib/date';
import { inventoryService } from '@/src/services/inventoryService';
import { surgeryService } from '@/src/services/surgeryService';
import type {
  Appointment,
  ClinicDataSnapshot,
  SurgicalCase,
  SurgicalMaterialCategory,
  SurgicalMaterialItem,
  SurgicalMaterialUsageStage,
  SurgicalOperativeRecord,
} from '@/src/types/models';

const MATERIAL_CATEGORIES = Object.keys(
  SURGICAL_MATERIAL_CATEGORY_LABELS
) as SurgicalMaterialCategory[];

export function CaseOperativeRecordTab({
  surgicalCase,
  operativeRecords,
  linkedAppointment,
  onRefresh,
}: {
  surgicalCase: SurgicalCase;
  operativeRecords: SurgicalOperativeRecord[];
  linkedAppointment?: Appointment;
  onRefresh: () => Promise<void>;
}) {
  const { activeProfessional } = useSession();
  const { showToast } = useToast();

  const defaultDate = surgicalCase.plannedDate || getTodayIsoDate();
  const defaultStart = `${defaultDate}T${surgicalCase.plannedStartTime || '09:00'}`;
  const defaultEnd = `${defaultDate}T10:30`;

  const [editingDraftId, setEditingDraftId] = useState<string | undefined>(undefined);
  const [startDateTimeIso, setStartDateTimeIso] = useState(defaultStart);
  const [endDateTimeIso, setEndDateTimeIso] = useState(defaultEnd);
  const [participatingTeamSnapshot, setParticipatingTeamSnapshot] = useState(
    surgicalCase.team.map((m) => m.name).join('; ')
  );
  const [locationNameSnapshot, setLocationNameSnapshot] = useState(
    surgicalCase.operatingRoom
      ? `${surgicalCase.locationName} — ${surgicalCase.operatingRoom}`
      : surgicalCase.locationName
  );
  const [proceduresPerformed, setProceduresPerformed] = useState(
    surgicalCase.primaryProcedureNameSnapshot
  );
  const [anatomicalRegion, setAnatomicalRegion] = useState(
    surgicalCase.planning.anatomicalRegion || ''
  );
  const [anesthesiaTypeRecorded, setAnesthesiaTypeRecorded] = useState(
    surgicalCase.planning.plannedAnesthesiaType || ''
  );
  const [surgicalDescription, setSurgicalDescription] = useState('');
  const [intraoperativeFindings, setIntraoperativeFindings] = useState('');
  const [materialsUsedSummary, setMaterialsUsedSummary] = useState('');
  const [complications, setComplications] = useState('');
  const [conductAdopted, setConductAdopted] = useState('');
  const [endCondition, setEndCondition] = useState('');
  const [postOpOrientations, setPostOpOrientations] = useState('');
  const [saving, setSaving] = useState(false);

  // Retificação vinculada para registro finalizado
  const [amendTargetId, setAmendTargetId] = useState<string | null>(null);
  const [amendReason, setAmendReason] = useState('');
  const [amendContent, setAmendContent] = useState('');

  const durations = compareSurgeryDurations({
    surgicalCase,
    linkedAppointment,
    operativeRecords,
  });

  const liveDuration = calculateActualSurgeryDurationMinutes(startDateTimeIso, endDateTimeIso);

  const loadDraftIntoForm = (rec: SurgicalOperativeRecord) => {
    setEditingDraftId(rec.id);
    setStartDateTimeIso(rec.startDateTimeIso);
    setEndDateTimeIso(rec.endDateTimeIso);
    setParticipatingTeamSnapshot(rec.participatingTeamSnapshot);
    setLocationNameSnapshot(rec.locationNameSnapshot);
    setProceduresPerformed(rec.proceduresPerformed);
    setAnatomicalRegion(rec.anatomicalRegion);
    setAnesthesiaTypeRecorded(rec.anesthesiaTypeRecorded);
    setSurgicalDescription(rec.surgicalDescription);
    setIntraoperativeFindings(rec.intraoperativeFindings);
    setMaterialsUsedSummary(rec.materialsUsedSummary);
    setComplications(rec.complications);
    setConductAdopted(rec.conductAdopted);
    setEndCondition(rec.endCondition);
    setPostOpOrientations(rec.postOpOrientations);
  };

  const resetForm = () => {
    setEditingDraftId(undefined);
    setSurgicalDescription('');
    setIntraoperativeFindings('');
    setMaterialsUsedSummary('');
    setComplications('');
    setConductAdopted('');
    setEndCondition('');
    setPostOpOrientations('');
  };

  const handleSaveRecord = async (finalize: boolean) => {
    if (!activeProfessional) return;
    setSaving(true);
    try {
      const res = await surgeryService.saveOperativeRecord(
        {
          surgicalCaseId: surgicalCase.id,
          responsibleProfessionalId: activeProfessional.id,
          participatingTeamSnapshot,
          locationNameSnapshot,
          startDateTimeIso,
          endDateTimeIso,
          proceduresPerformed,
          anatomicalRegion,
          anesthesiaTypeRecorded,
          surgicalDescription,
          intraoperativeFindings,
          materialsUsedSummary,
          complications,
          conductAdopted,
          endCondition,
          postOpOrientations,
          finalize,
        },
        editingDraftId
      );
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao salvar registro cirúrgico.');
        return;
      }
      resetForm();
      await onRefresh();
      showToast(
        'success',
        finalize
          ? 'Registro transoperatório finalizado (imutável) e integrado à linha do tempo do prontuário.'
          : 'Rascunho de registro cirúrgico salvo.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDraft = async (recordId: string) => {
    const res = await surgeryService.deleteOperativeDraft(recordId);
    if (!res.ok) {
      showToast('error', res.error ?? 'Não foi possível excluir o rascunho.');
      return;
    }
    if (editingDraftId === recordId) resetForm();
    await onRefresh();
    showToast('success', 'Rascunho cirúrgico excluído.');
  };

  const handleAddAmendment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amendTargetId || !activeProfessional) return;
    setSaving(true);
    try {
      const res = await surgeryService.addOperativeRecordAmendment({
        recordId: amendTargetId,
        authorProfessionalId: activeProfessional.id,
        reason: amendReason,
        content: amendContent,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao registrar retificação vinculada.');
        return;
      }
      setAmendTargetId(null);
      setAmendReason('');
      setAmendContent('');
      await onRefresh();
      showToast('success', 'Retificação vinculada registrada preservando o conteúdo original.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] p-3 text-xs text-[#172B3A] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#24677D]" />
          <span>
            <strong>Duração planejada:</strong> {formatDurationMinutesLabel(durations.plannedMinutes)} ·{' '}
            <strong>Agendada:</strong>{' '}
            {durations.scheduledMinutes !== null
              ? formatDurationMinutesLabel(durations.scheduledMinutes)
              : '—'}{' '}
            · <strong>Real registrada:</strong>{' '}
            {durations.actualMinutes !== null
              ? formatDurationMinutesLabel(durations.actualMinutes)
              : 'Sem registro'}
          </span>
        </div>
        <span className="text-[11px] text-[#64748B]">
          Prontuário demonstrativo — finalização sem assinatura digital jurídica.
        </span>
      </div>

      {/* Registros existentes */}
      {operativeRecords.length > 0 && (
        <div className="space-y-3">
          {operativeRecords.map((rec) => {
            const crossesMidnight =
              rec.startDateTimeIso.slice(0, 10) !== rec.endDateTimeIso.slice(0, 10);
            return (
              <div
                key={rec.id}
                className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        rec.status === 'finalizado'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {rec.status === 'finalizado' ? (
                        <>
                          <Lock className="w-3 h-3" /> Finalizado (imutável)
                        </>
                      ) : (
                        'Rascunho editável'
                      )}
                    </span>
                    <span className="text-xs font-semibold text-[#142D40]">
                      {formatIsoDateBR(rec.startDateTimeIso.slice(0, 10))}{' '}
                      {rec.startDateTimeIso.slice(11, 16)} →{' '}
                      {formatIsoDateBR(rec.endDateTimeIso.slice(0, 10))}{' '}
                      {rec.endDateTimeIso.slice(11, 16)} (
                      {formatDurationMinutesLabel(rec.actualDurationMinutes)})
                    </span>
                    {crossesMidnight && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-sky-50 text-[#142D40]">
                        Atravessa meia-noite
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {rec.status === 'rascunho' ? (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => loadDraftIntoForm(rec)}
                        >
                          Editar rascunho
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => handleDeleteDraft(rec.id)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setAmendTargetId(rec.id)}
                      >
                        Acrescentar retificação vinculada
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-[#172B3A]">
                  <p>
                    <strong className="text-[#64748B]">Responsável:</strong>{' '}
                    {rec.responsibleProfessionalNameSnapshot}
                  </p>
                  <p>
                    <strong className="text-[#64748B]">Local:</strong> {rec.locationNameSnapshot}
                  </p>
                  <p className="md:col-span-2">
                    <strong className="text-[#64748B]">Procedimentos realizados:</strong>{' '}
                    {rec.proceduresPerformed}
                  </p>
                  <p className="md:col-span-2 whitespace-pre-wrap">
                    <strong className="text-[#64748B]">Descrição cirúrgica:</strong>{' '}
                    {rec.surgicalDescription}
                  </p>
                  {rec.intraoperativeFindings && (
                    <p>
                      <strong className="text-[#64748B]">Achados transoperatórios:</strong>{' '}
                      {rec.intraoperativeFindings}
                    </p>
                  )}
                  {rec.complications && (
                    <p>
                      <strong className="text-[#64748B]">Intercorrências:</strong>{' '}
                      {rec.complications}
                    </p>
                  )}
                  {rec.materialsUsedSummary && (
                    <p className="md:col-span-2">
                      <strong className="text-[#64748B]">Materiais/implantes relatados:</strong>{' '}
                      {rec.materialsUsedSummary}
                    </p>
                  )}
                  {rec.postOpOrientations && (
                    <p className="md:col-span-2">
                      <strong className="text-[#64748B]">Orientações pós-operatórias:</strong>{' '}
                      {rec.postOpOrientations}
                    </p>
                  )}
                </div>

                {rec.amendments.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#142D40]">
                      Retificações vinculadas (conteúdo original preservado)
                    </p>
                    {rec.amendments.map((am) => (
                      <div
                        key={am.id}
                        className="rounded bg-slate-50 border border-slate-200 p-2 text-xs"
                      >
                        <p className="font-medium text-[#172B3A]">
                          {am.reason} ·{' '}
                          <span className="font-normal text-[#64748B]">
                            {am.authorNameSnapshot} em {formatIsoDateBR(am.createdAt.slice(0, 10))}
                          </span>
                        </p>
                        <p className="mt-0.5 text-[#172B3A]">{am.content}</p>
                      </div>
                    ))}
                  </div>
                )}

                {amendTargetId === rec.id && (
                  <form
                    onSubmit={handleAddAmendment}
                    className="mt-2 pt-3 border-t border-slate-200 space-y-2 bg-[#F4F7FA] p-3 rounded-lg"
                  >
                    <p className="text-xs font-semibold text-[#142D40]">
                      Nova retificação vinculada (não sobrescreve o registro original)
                    </p>
                    <input
                      type="text"
                      required
                      value={amendReason}
                      onChange={(e) => setAmendReason(e.target.value)}
                      placeholder="Motivo da retificação"
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <textarea
                      rows={2}
                      required
                      value={amendContent}
                      onChange={(e) => setAmendContent(e.target.value)}
                      placeholder="Conteúdo complementar ou corretivo..."
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setAmendTargetId(null)}
                      >
                        Cancelar
                      </Button>
                      <Button type="submit" size="sm" disabled={saving}>
                        Salvar retificação
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Formulário de novo registro / edição de rascunho */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div>
            <h3 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[#24677D]" />
              {editingDraftId
                ? 'Editar rascunho do registro transoperatório'
                : 'Novo registro transoperatório (prontuário demonstrativo)'}
            </h3>
            <p className="text-[11px] text-[#64748B]">
              Suporta data e hora completas (inclusive cirurgias que atravessam a meia-noite). Registros finalizados ficam vinculados à linha do tempo do paciente sem duplicar texto.
            </p>
          </div>
          {editingDraftId && (
            <Button size="sm" variant="secondary" onClick={resetForm}>
              Cancelar edição
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Início (data e hora) *
            </label>
            <input
              type="datetime-local"
              value={startDateTimeIso}
              onChange={(e) => setStartDateTimeIso(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Término (data e hora) *
            </label>
            <input
              type="datetime-local"
              value={endDateTimeIso}
              onChange={(e) => setEndDateTimeIso(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-[#172B3A]"
            />
          </div>
          <div className="flex flex-col justify-end">
            <div className="rounded-md border border-slate-200 bg-[#F4F7FA] px-3 py-1.5 text-xs">
              <span className="text-[#64748B]">Duração real calculada: </span>
              {liveDuration.valid ? (
                <strong className="text-[#142D40]">
                  {formatDurationMinutesLabel(liveDuration.durationMinutes)}
                  {liveDuration.crossesMidnight ? ' (virada de dia)' : ''}
                </strong>
              ) : (
                <span className="text-rose-700 font-medium">{liveDuration.error}</span>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Procedimentos realizados *
            </label>
            <input
              type="text"
              value={proceduresPerformed}
              onChange={(e) => setProceduresPerformed(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Local e sala registrados
            </label>
            <input
              type="text"
              value={locationNameSnapshot}
              onChange={(e) => setLocationNameSnapshot(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Equipe participante (registro)
            </label>
            <input
              type="text"
              value={participatingTeamSnapshot}
              onChange={(e) => setParticipatingTeamSnapshot(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Anestesia registrada
            </label>
            <input
              type="text"
              value={anesthesiaTypeRecorded}
              onChange={(e) => setAnesthesiaTypeRecorded(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-[#172B3A]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1">
            Descrição cirúrgica (redação exclusiva do profissional) *
          </label>
          <textarea
            rows={4}
            value={surgicalDescription}
            onChange={(e) => setSurgicalDescription(e.target.value)}
            placeholder="Descreva os passos do ato cirúrgico realizado..."
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-[#172B3A]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Achados transoperatórios
            </label>
            <textarea
              rows={2}
              value={intraoperativeFindings}
              onChange={(e) => setIntraoperativeFindings(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Intercorrências transoperatórias
            </label>
            <textarea
              rows={2}
              value={complications}
              onChange={(e) => setComplications(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Conduta adotada e condição ao término
            </label>
            <input
              type="text"
              value={conductAdopted}
              onChange={(e) => setConductAdopted(e.target.value)}
              placeholder="Conduta registrada"
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-[#172B3A]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">
              Orientações pós-operatórias registradas
            </label>
            <input
              type="text"
              value={postOpOrientations}
              onChange={(e) => setPostOpOrientations(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-[#172B3A]"
            />
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
          <Button
            type="button"
            variant="secondary"
            disabled={saving}
            onClick={() => handleSaveRecord(false)}
          >
            <Save className="w-3.5 h-3.5" />
            Salvar como rascunho
          </Button>
          <Button
            type="button"
            disabled={saving}
            onClick={() => handleSaveRecord(true)}
          >
            <Lock className="w-3.5 h-3.5" />
            Finalizar registro demonstrativo
          </Button>
        </div>
      </div>
    </div>
  );
}

export function CaseMaterialsTraceabilityTab({
  surgicalCase,
  materials,
  snapshot,
  onRefresh,
}: {
  surgicalCase: SurgicalCase;
  materials: SurgicalMaterialItem[];
  snapshot: ClinicDataSnapshot;
  onRefresh: () => Promise<void>;
}) {
  const { activeProfessional } = useSession();
  const { showToast } = useToast();

  const [category, setCategory] = useState<SurgicalMaterialCategory>('implante_dentario');
  const [usageStage, setUsageStage] = useState<SurgicalMaterialUsageStage>('utilizado');
  const [productName, setProductName] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [brandOrSystem, setBrandOrSystem] = useState('');
  const [lotNumber, setLotNumber] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [udiCode, setUdiCode] = useState('');
  const [sanitaryRegistry, setSanitaryRegistry] = useState('');
  const [diameter, setDiameter] = useState('');
  const [length, setLength] = useState('');
  const [toothFdi, setToothFdi] = useState('');
  const [unit, setUnit] = useState('un');
  const [quantityStr, setQuantityStr] = useState('1');
  const [unitCostStr, setUnitCostStr] = useState('');
  const [paidByPatientThirdParty, setPaidByPatientThirdParty] = useState(false);
  const [isExternalThirdPartyMaterial, setIsExternalThirdPartyMaterial] = useState(false);
  const [selectedInventoryProductId, setSelectedInventoryProductId] = useState('');
  const [selectedInventoryLotId, setSelectedInventoryLotId] = useState('');
  const [selectedInventoryLocationId, setSelectedInventoryLocationId] = useState(
    snapshot.inventoryLocations?.[0]?.id ?? ''
  );
  const [linkedAttachmentId, setLinkedAttachmentId] = useState('');
  const [saving, setSaving] = useState(false);

  const [odontogramConfirmItem, setOdontogramConfirmItem] = useState<SurgicalMaterialItem | null>(
    null
  );
  const [stockDeductConfirmItem, setStockDeductConfirmItem] =
    useState<SurgicalMaterialItem | null>(null);

  const summary = summarizeSurgicalMaterials(materials);
  const patientAttachments = snapshot.clinicalAttachments.filter(
    (a) => a.patientId === surgicalCase.patientId
  );
  const activeCatalogProducts = (snapshot.inventoryProducts ?? []).filter((p) => p.active);
  const activeLocations = (snapshot.inventoryLocations ?? []).filter((l) => l.active);
  const fefoLotsForSelected =
    selectedInventoryProductId && selectedInventoryLocationId
      ? suggestLotsFEFO({
          lots: snapshot.inventoryLots ?? [],
          movements: snapshot.inventoryMovements ?? [],
          reservations: snapshot.inventoryReservations ?? [],
          organizationId: snapshot.organization.id,
          productId: selectedInventoryProductId,
          locationId: selectedInventoryLocationId,
          referenceIsoDate: getTodayIsoDate(snapshot.clinic.timezone),
          thresholds: snapshot.inventorySettings?.expiryAlertDays,
        })
      : [];

  const handleSelectCatalogProduct = (prodId: string) => {
    setSelectedInventoryProductId(prodId);
    setSelectedInventoryLotId('');
    const prod = activeCatalogProducts.find((p) => p.id === prodId);
    if (!prod) return;
    setProductName(prod.name);
    if (prod.manufacturer) setManufacturer(prod.manufacturer);
    if (prod.brand) setBrandOrSystem(prod.brand);
    if (prod.udiCode) setUdiCode(prod.udiCode);
    setUnit(prod.consumptionUnit);
    const avgState = deriveMovingWeightedAverageState({
      movements: snapshot.inventoryMovements ?? [],
      organizationId: snapshot.organization.id,
      productId: prod.id,
    });
    const refCost = avgState.averageUnitCostCents || prod.referenceCostCents;
    if (refCost > 0) setUnitCostStr(centsToInputValue(refCost));
  };

  const handleSelectCatalogLot = (lotId: string) => {
    setSelectedInventoryLotId(lotId);
    const lot = (snapshot.inventoryLots ?? []).find((l) => l.id === lotId);
    if (lot) {
      setLotNumber(lot.lotNumber);
    }
  };

  const handleAddMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(quantityStr.replace(',', '.'));
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast('error', 'Informe uma quantidade válida (ex.: 1 ou 0,5).');
      return;
    }

    let unitCostCents: number | undefined;
    if (unitCostStr.trim()) {
      const parsed = parseCurrencyInputToCents(unitCostStr);
      if (parsed === null || parsed < 0) {
        showToast('error', 'Custo unitário inválido (utilize formato pt-BR, ex.: 420,00).');
        return;
      }
      unitCostCents = parsed;
    }

    setSaving(true);
    try {
      const res = await surgeryService.saveSurgicalMaterial({
        surgicalCaseId: surgicalCase.id,
        category,
        usageStage,
        productName,
        manufacturer: manufacturer || undefined,
        brandOrSystem: brandOrSystem || undefined,
        lotNumber: lotNumber || undefined,
        serialNumber: serialNumber || undefined,
        udiCode: udiCode || undefined,
        sanitaryRegistryUserReported: sanitaryRegistry || undefined,
        diameter: diameter || undefined,
        length: length || undefined,
        toothFdi: toothFdi || undefined,
        usageDate: usageStage === 'utilizado' ? getTodayIsoDate() : undefined,
        unit,
        quantity: qty,
        unitCostCents,
        paidDirectlyByPatientToThirdParty: paidByPatientThirdParty,
        isExternalThirdPartyMaterial: isExternalThirdPartyMaterial || paidByPatientThirdParty,
        inventoryProductId: selectedInventoryProductId || undefined,
        inventoryLotId: selectedInventoryLotId || undefined,
        inventoryLocationId: selectedInventoryLocationId || undefined,
        responsibleProfessionalId: activeProfessional?.id,
        linkedAttachmentId: linkedAttachmentId || undefined,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Erro ao salvar item de rastreabilidade.');
        return;
      }
      setProductName('');
      setManufacturer('');
      setBrandOrSystem('');
      setLotNumber('');
      setSerialNumber('');
      setUdiCode('');
      setSanitaryRegistry('');
      setDiameter('');
      setLength('');
      setToothFdi('');
      setQuantityStr('1');
      setUnitCostStr('');
      setPaidByPatientThirdParty(false);
      setIsExternalThirdPartyMaterial(false);
      setSelectedInventoryProductId('');
      setSelectedInventoryLotId('');
      await onRefresh();
      showToast(
        'success',
        'Material / implante registrado com sucesso (sem baixa automática de estoque — confirme manualmente quando aplicável).'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmStockDeduction = async () => {
    if (!stockDeductConfirmItem || !stockDeductConfirmItem.inventoryProductId) return;
    const locId =
      stockDeductConfirmItem.inventoryLocationId ??
      snapshot.inventoryLocations?.[0]?.id ??
      '';
    if (!locId) {
      showToast('error', 'Nenhum local de estoque configurado.');
      return;
    }
    setSaving(true);
    try {
      const res = await inventoryService.recordClinicalConsumption(
        {
          productId: stockDeductConfirmItem.inventoryProductId,
          variantId: stockDeductConfirmItem.inventoryVariantId,
          lotId: stockDeductConfirmItem.inventoryLotId,
          serialItemId: stockDeductConfirmItem.inventorySerialId,
          locationId: locId,
          ownership: 'clinica',
          quantity: stockDeductConfirmItem.quantity,
          movementDate: stockDeductConfirmItem.usageDate ?? getTodayIsoDate(snapshot.clinic.timezone),
          originType: 'cirurgia',
          patientId: surgicalCase.patientId,
          surgicalCaseId: surgicalCase.id,
          surgicalMaterialItemId: stockDeductConfirmItem.id,
          procedureId: surgicalCase.primaryProcedureId,
          explicitConfirmation: true,
          allowClinicalPendingOnIssue: true,
          justification: `Consumo confirmado na cirurgia ${surgicalCase.code} (${stockDeductConfirmItem.productName}).`,
        },
        {
          professionalId: activeProfessional?.id,
          name: activeProfessional?.name ?? 'Responsável Demo',
        }
      );
      if (!res.ok || !res.data) {
        showToast('error', res.error ?? 'Erro ao registrar baixa de estoque.');
        return;
      }
      setStockDeductConfirmItem(null);
      await onRefresh();
      if (res.data.mode === 'pending_reconciliation') {
        showToast(
          'info',
          'Saldo insuficiente ou lote restrito: registro clínico preservado e pendência administrativa criada no Estoque.'
        );
      } else {
        showToast('success', 'Baixa de consumo confirmada no estoque com custo histórico gravado.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmOdontogram = async () => {
    if (!odontogramConfirmItem || !activeProfessional) return;
    setSaving(true);
    try {
      const res = await surgeryService.registerImplantInOdontogram({
        materialId: odontogramConfirmItem.id,
        professionalId: activeProfessional.id,
        explicitUserConfirmed: true,
      });
      if (!res.ok) {
        showToast('error', res.error ?? 'Não foi possível vincular ao Odontograma.');
        return;
      }
      setOdontogramConfirmItem(null);
      await onRefresh();
      showToast(
        'success',
        'Implante registrado no Odontograma preservando todo o histórico odontológico anterior.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMaterial = async (id: string) => {
    const res = await surgeryService.removeSurgicalMaterial(id);
    if (!res.ok) {
      showToast('error', res.error ?? 'Não foi possível remover o item.');
      return;
    }
    await onRefresh();
    showToast('success', 'Item removido.');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-[#F4F7FA] p-3 text-xs text-[#172B3A] flex items-start gap-2">
        <ShieldAlert className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
        <p>
          <strong>Rastreabilidade integrada ao Estoque (demonstrativa):</strong> vincule opcionalmente itens do catálogo e lotes (FEFO). O planejamento nunca gera baixa automática — a saída de estoque próprio exige confirmação explícita. Materiais de terceiros/hospitalares preservam rastreabilidade sem reduzir estoque próprio.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-[#64748B]">Materiais planejados (próprios)</p>
          <p className="text-base font-bold text-[#142D40]">
            {formatCentsBRL(summary.plannedOwnCostCents)} ({summary.plannedCount} itens)
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-[#64748B]">Materiais utilizados (próprios)</p>
          <p className="text-base font-bold text-[#142D40]">
            {formatCentsBRL(summary.usedOwnCostCents)} ({summary.usedCount} itens)
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-[#64748B]">Pagos pelo paciente a terceiros (OPME)</p>
          <p className="text-base font-bold text-[#24677D]">
            {formatCentsBRL(
              summary.usedThirdPartyPatientPaidCents + summary.plannedThirdPartyPatientPaidCents
            )}
          </p>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-[#64748B]">
            <tr>
              <th className="px-3.5 py-2.5 font-semibold">Estágio</th>
              <th className="px-3.5 py-2.5 font-semibold">Produto / Categoria</th>
              <th className="px-3.5 py-2.5 font-semibold">Rastreabilidade (Lote / Série / UDI)</th>
              <th className="px-3.5 py-2.5 font-semibold">Qtd / FDI</th>
              <th className="px-3.5 py-2.5 font-semibold">Custo</th>
              <th className="px-3.5 py-2.5 font-semibold text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {materials.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-[#64748B]">
                  Nenhum material, implante ou biomaterial registrado neste caso.
                </td>
              </tr>
            ) : (
              materials.map((m) => (
                <tr key={m.id}>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                        m.usageStage === 'utilizado'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : m.usageStage === 'planejado'
                          ? 'bg-sky-50 text-[#142D40] border border-sky-200'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {SURGICAL_MATERIAL_USAGE_LABELS[m.usageStage]}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <p className="font-medium text-[#172B3A]">{m.productName}</p>
                    <p className="text-[11px] text-[#64748B]">
                      {SURGICAL_MATERIAL_CATEGORY_LABELS[m.category]}
                      {m.manufacturer ? ` · ${m.manufacturer}` : ''}
                      {m.diameter || m.length ? ` · ${m.diameter ?? ''} x ${m.length ?? ''}` : ''}
                    </p>
                  </td>
                  <td className="px-3.5 py-2.5 text-[11px] text-[#172B3A]">
                    {m.lotNumber && <p>Lote: {m.lotNumber}</p>}
                    {m.serialNumber && <p>Série: {m.serialNumber}</p>}
                    {m.udiCode && <p>UDI: {m.udiCode}</p>}
                    {m.sanitaryRegistryUserReported && (
                      <p className="text-[#64748B]">
                        Reg. sanitário (informado): {m.sanitaryRegistryUserReported}
                      </p>
                    )}
                    {!m.lotNumber && !m.serialNumber && !m.udiCode && (
                      <span className="text-[#64748B]">Não informado</span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <p className="font-medium text-[#172B3A]">
                      {String(m.quantity).replace('.', ',')} {m.unit}
                    </p>
                    {m.toothFdi && <p className="text-[11px] text-[#64748B]">FDI {m.toothFdi}</p>}
                  </td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <p className="font-medium text-[#172B3A]">
                      {m.totalCostCents !== undefined ? formatCentsBRL(m.totalCostCents) : '—'}
                    </p>
                    {m.paidDirectlyByPatientToThirdParty && (
                      <span className="text-[10px] text-[#24677D] font-medium">
                        Pago pelo paciente a 3º
                      </span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                    {m.usageStage === 'utilizado' &&
                      m.inventoryProductId &&
                      !m.inventoryMovementId &&
                      !m.inventoryPendingReconciliation &&
                      !m.isExternalThirdPartyMaterial &&
                      !m.paidDirectlyByPatientToThirdParty && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setStockDeductConfirmItem(m)}
                        >
                          Confirmar baixa no estoque
                        </Button>
                      )}
                    {m.inventoryMovementId && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium mr-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Baixado no estoque
                      </span>
                    )}
                    {m.inventoryPendingReconciliation && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-800 font-medium mr-1">
                        Pendência conciliação
                      </span>
                    )}
                    {(m.isExternalThirdPartyMaterial || m.paidDirectlyByPatientToThirdParty) && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#24677D] font-medium mr-1">
                        3º / sem baixa própria
                      </span>
                    )}
                    {m.category === 'implante_dentario' &&
                      m.usageStage === 'utilizado' &&
                      !m.linkedOdontogramRecordId && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setOdontogramConfirmItem(m)}
                        >
                          Registrar no Odontograma
                        </Button>
                      )}
                    {m.linkedOdontogramRecordId && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium mr-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> No Odontograma
                      </span>
                    )}
                    {!m.linkedOdontogramRecordId && !m.inventoryMovementId && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMaterial(m.id)}
                        className="text-rose-700 hover:text-rose-900 p-1 align-middle"
                        title="Remover item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Formulário de novo material / implante / biomaterial */}
      <form
        onSubmit={handleAddMaterial}
        className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
      >
        <h4 className="text-sm font-semibold text-[#142D40] flex items-center gap-2">
          <Package className="w-4 h-4 text-[#24677D]" />
          Registrar implante, biomaterial ou material cirúrgico
        </h4>

        {activeCatalogProducts.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-lg bg-[#F4F7FA] border border-slate-200 p-2.5">
            <div>
              <label className="block text-[11px] font-medium text-[#142D40] mb-1">
                Catálogo de Estoque (opcional)
              </label>
              <select
                value={selectedInventoryProductId}
                onChange={(e) => handleSelectCatalogProduct(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="">Entrada livre (sem vínculo ao estoque)</option>
                {activeCatalogProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.internalCode} · {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#142D40] mb-1">
                Local de estoque
              </label>
              <select
                value={selectedInventoryLocationId}
                onChange={(e) => setSelectedInventoryLocationId(e.target.value)}
                disabled={!selectedInventoryProductId}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
              >
                {activeLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#142D40] mb-1">
                Lote sugerido (FEFO)
              </label>
              <select
                value={selectedInventoryLotId}
                onChange={(e) => handleSelectCatalogLot(e.target.value)}
                disabled={!selectedInventoryProductId}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
              >
                <option value="">Selecionar lote...</option>
                {fefoLotsForSelected.map((s) => (
                  <option key={s.lot.id} value={s.lot.id}>
                    Lote {s.lot.lotNumber} · Val:{' '}
                    {s.lot.expirationDate ? formatIsoDateBR(s.lot.expirationDate) : 'N/A'} · Disp:{' '}
                    {s.availableQty}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <div>
            <label className="block text-[11px] font-medium text-[#172B3A] mb-1">Categoria *</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as SurgicalMaterialCategory)}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {MATERIAL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {SURGICAL_MATERIAL_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#172B3A] mb-1">Estágio *</label>
            <select
              value={usageStage}
              onChange={(e) => setUsageStage(e.target.value as SurgicalMaterialUsageStage)}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="planejado">Planejado</option>
              <option value="utilizado">Utilizado efetivamente</option>
              <option value="nao_utilizado">Não utilizado / devolvido</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-[#172B3A] mb-1">
              Nome do produto / implante / biomaterial *
            </label>
            <input
              type="text"
              required
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="Ex.: Implante Cone Morse Demo 3.75x11.5mm"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input
            type="text"
            value={manufacturer}
            onChange={(e) => setManufacturer(e.target.value)}
            placeholder="Fabricante (opcional)"
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={brandOrSystem}
            onChange={(e) => setBrandOrSystem(e.target.value)}
            placeholder="Marca / sistema (opcional)"
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={lotNumber}
            onChange={(e) => setLotNumber(e.target.value)}
            placeholder="Lote (opcional)"
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={serialNumber}
            onChange={(e) => setSerialNumber(e.target.value)}
            placeholder="Nº de série (opcional)"
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <input
            type="text"
            value={udiCode}
            onChange={(e) => setUdiCode(e.target.value)}
            placeholder="Código UDI (opcional)"
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={sanitaryRegistry}
            onChange={(e) => setSanitaryRegistry(e.target.value)}
            placeholder="Reg. sanitário (informado)"
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={diameter}
            onChange={(e) => setDiameter(e.target.value)}
            placeholder="Diâmetro (ex.: 3,75mm)"
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={length}
            onChange={(e) => setLength(e.target.value)}
            placeholder="Comprimento (ex.: 11,5mm)"
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            value={toothFdi}
            onChange={(e) => setToothFdi(e.target.value)}
            placeholder="Dente FDI (ex.: 36)"
            className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
          <div>
            <label className="block text-[11px] font-medium text-[#172B3A] mb-1">
              Quantidade (aceita 0,5) *
            </label>
            <input
              type="text"
              required
              value={quantityStr}
              onChange={(e) => setQuantityStr(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#172B3A] mb-1">Unidade *</label>
            <input
              type="text"
              required
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="un, g, ml, kit"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#172B3A] mb-1">
              Custo unitário (R$, opcional)
            </label>
            <input
              type="text"
              value={unitCostStr}
              onChange={(e) => setUnitCostStr(e.target.value)}
              placeholder="Ex.: 420,00"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#172B3A] mb-1">
              Anexo de etiqueta (opcional)
            </label>
            <select
              value={linkedAttachmentId}
              onChange={(e) => setLinkedAttachmentId(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Nenhum anexo</option>
              {patientAttachments.map((att) => (
                <option key={att.id} value={att.id}>
                  {att.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-col gap-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
              <input
                type="checkbox"
                checked={paidByPatientThirdParty}
                onChange={(e) => setPaidByPatientThirdParty(e.target.checked)}
              />
              Material / OPME pago diretamente pelo paciente a terceiros (não entra nos custos próprios)
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
              <input
                type="checkbox"
                checked={isExternalThirdPartyMaterial}
                onChange={(e) => setIsExternalThirdPartyMaterial(e.target.checked)}
              />
              Material externo / hospitalar / consignado de terceiros (rastreável sem baixar estoque próprio)
            </label>
          </div>
          <Button type="submit" size="sm" disabled={saving}>
            <Plus className="w-3.5 h-3.5" />
            Adicionar material
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={Boolean(odontogramConfirmItem)}
        onClose={() => setOdontogramConfirmItem(null)}
        onConfirm={handleConfirmOdontogram}
        title="Registrar implante no Odontograma"
        description={`Confirma a inclusão do implante "${odontogramConfirmItem?.productName ?? ''}" (dente FDI ${odontogramConfirmItem?.toothFdi ?? 'não informado'}) no Odontograma deste paciente? Todos os registros odontológicos anteriores do dente serão integralmente preservados.`}
        confirmLabel="Confirmar registro no Odontograma"
        loading={saving}
      />

      <ConfirmDialog
        open={Boolean(stockDeductConfirmItem)}
        onClose={() => setStockDeductConfirmItem(null)}
        onConfirm={handleConfirmStockDeduction}
        title="Confirmar baixa de consumo no estoque"
        description={`Confirma a baixa de ${stockDeductConfirmItem?.quantity ?? 0} ${stockDeductConfirmItem?.unit ?? ''} de "${stockDeductConfirmItem?.productName ?? ''}" no estoque próprio? Se não houver saldo suficiente ou o lote estiver bloqueado, o registro clínico será preservado e será criada uma pendência administrativa de conciliação sem gerar estoque negativo.`}
        confirmLabel="Confirmar baixa de consumo"
        loading={saving}
      />
    </div>
  );
}
