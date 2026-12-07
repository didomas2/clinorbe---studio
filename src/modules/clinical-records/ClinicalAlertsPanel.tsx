import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  MinusCircle,
  Pencil,
  Save,
  ShieldAlert,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import {
  UnifiedClinicalAlertItem,
  buildUnifiedClinicalAlertsView,
  canEditClinicalAlerts,
  canViewClinicalAlerts,
} from '@/src/domain/anamnesisAndAlertsRules';
import { STANDARD_CLINICAL_ALERT_CATEGORIES } from '@/src/domain/clinicalTemplateRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatDateTimePtBr } from '@/src/lib/date';
import { CLINICAL_ALERT_CATEGORY_LABELS, CLINICAL_ALERT_STATUS_LABELS } from '@/src/lib/locale';
import { clinicService } from '@/src/services/clinicService';
import {
  ClinicalAlertStatus,
  Patient,
  PatientClinicalAlertEntry,
} from '@/src/types/models';

interface ClinicalAlertsPanelProps {
  patient: Patient;
  compact?: boolean;
}

export function ClinicalAlertsPanel({ patient, compact = false }: ClinicalAlertsPanelProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, effectivePermissions } = useSession();
  const { showToast } = useToast();

  const canView = canViewClinicalAlerts(effectivePermissions);
  const canEdit = canEditClinicalAlerts(effectivePermissions);

  const [expanded, setExpanded] = useState(!compact);
  const [editOpen, setEditOpen] = useState(false);
  const [draftEntries, setDraftEntries] = useState<PatientClinicalAlertEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  // Contradiction Review Modal state
  const [reviewingItem, setReviewingItem] = useState<UnifiedClinicalAlertItem | null>(null);
  const [reviewChosenStatus, setReviewChosenStatus] = useState<ClinicalAlertStatus>('present');
  const [reviewChosenDetails, setReviewChosenDetails] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [savingReview, setSavingReview] = useState(false);
  const reviewSubmittingRef = useRef(false);

  const alertsRecord = useMemo(() => {
    return snapshot?.patientClinicalAlerts.find((a) => a.patientId === patient.id);
  }, [snapshot, patient.id]);

  const legacyHistory = useMemo(() => {
    return snapshot?.medicalHistories.find((m) => m.patientId === patient.id);
  }, [snapshot, patient.id]);

  const patientFormRecords = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.clinicalFormRecords.filter((r) => r.patientId === patient.id);
  }, [snapshot, patient.id]);

  const unifiedAlerts = useMemo(() => {
    return buildUnifiedClinicalAlertsView({
      patientId: patient.id,
      alertsRecord,
      legacyMedicalHistory: legacyHistory,
      formRecords: patientFormRecords,
      professionals: snapshot?.professionals ?? [],
    });
  }, [patient.id, alertsRecord, legacyHistory, patientFormRecords, snapshot?.professionals]);

  useEffect(() => {
    setDraftEntries(
      unifiedAlerts.map((item) => ({
        category: item.category,
        status: item.status,
        details: item.details,
      }))
    );
  }, [unifiedAlerts, editOpen]);

  // Strict RBAC guard: unauthorized administrative/reception/financial users never see clinical alerts
  if (!snapshot || !canView) return null;

  const timezone = snapshot.clinic.timezone;
  const responsibleProf = alertsRecord
    ? snapshot.professionals.find((p) => p.id === alertsRecord.updatedByProfessionalId)
    : undefined;

  const handleStatusChange = (
    category: PatientClinicalAlertEntry['category'],
    status: ClinicalAlertStatus
  ) => {
    setDraftEntries((prev) =>
      prev.map((e) =>
        e.category === category
          ? { ...e, status, details: status === 'present' ? e.details : '' }
          : e
      )
    );
  };

  const handleDetailsChange = (
    category: PatientClinicalAlertEntry['category'],
    details: string
  ) => {
    setDraftEntries((prev) =>
      prev.map((e) => (e.category === category ? { ...e, details } : e))
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || !canEdit) return;
    const profId = activeProfessional?.id ?? snapshot.professionals[0]?.id;
    if (!profId) return;

    submittingRef.current = true;
    setSaving(true);
    try {
      const res = await clinicService.savePatientClinicalAlerts(patient.id, profId, draftEntries, {
        effectivePermissions: new Set(effectivePermissions),
      });

      if (!res.ok) {
        showToast({
          variant: 'error',
          title: 'Erro ao salvar alertas clínicos',
          description: res.error,
        });
        return;
      }

      await refresh();
      setEditOpen(false);
      showToast({
        variant: 'success',
        title: 'Alertas clínicos atualizados',
        description: `Registro direto de ${patient.fullName} salvo com sucesso.`,
      });
    } finally {
      setSaving(false);
      submittingRef.current = false;
    }
  };

  const openContradictionReview = (item: UnifiedClinicalAlertItem) => {
    const presentSrc = item.contradictionSources.find((s) => s.status === 'present');
    setReviewingItem(item);
    setReviewChosenStatus(presentSrc ? 'present' : item.status);
    setReviewChosenDetails(presentSrc?.details ?? item.details ?? '');
    setReviewNote('');
  };

  const handleSaveContradictionReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingItem || reviewSubmittingRef.current || !canEdit) return;
    const profId = activeProfessional?.id ?? snapshot.professionals[0]?.id;
    if (!profId) return;

    reviewSubmittingRef.current = true;
    setSavingReview(true);
    try {
      const res = await clinicService.resolveClinicalAlertContradiction({
        patientId: patient.id,
        professionalId: profId,
        category: reviewingItem.category,
        chosenStatus: reviewChosenStatus,
        chosenDetails: reviewChosenDetails,
        resolutionNote: reviewNote,
        sourceSignature: reviewingItem.contradictionSignature,
        effectivePermissions: new Set(effectivePermissions),
      });

      if (!res.ok) {
        showToast({
          variant: 'error',
          title: 'Não foi possível registrar a revisão',
          description: res.error,
        });
        return;
      }

      await refresh();
      setReviewingItem(null);
      showToast({
        variant: 'success',
        title: 'Divergência clínica revisada',
        description:
          'Decisão do profissional registrada preservando os registros anteriores sem sobrescrita silenciosa.',
      });
    } finally {
      setSavingReview(false);
      reviewSubmittingRef.current = false;
    }
  };

  const presentAlerts = unifiedAlerts.filter((a) => a.status === 'present');
  const unresolvedContradictions = unifiedAlerts.filter((a) => a.hasUnresolvedContradiction);

  const getBadgeProps = (status: ClinicalAlertStatus) => {
    switch (status) {
      case 'present':
        return {
          container: 'border-amber-300 bg-amber-50/90 text-amber-950',
          badge: 'bg-amber-100 border-amber-300 text-amber-950',
          icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-800 shrink-0" />,
        };
      case 'denied':
        return {
          container: 'border-emerald-200 bg-emerald-50/50 text-[#172B3A]',
          badge: 'bg-emerald-50 border-emerald-200 text-emerald-900',
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />,
        };
      case 'unknown':
        return {
          container: 'border-slate-200 bg-slate-50 text-[#172B3A]',
          badge: 'bg-white border-slate-300 text-[#64748B]',
          icon: <HelpCircle className="w-3.5 h-3.5 text-[#64748B] shrink-0" />,
        };
      case 'unfilled':
      default:
        return {
          container: 'border-dashed border-slate-200 bg-white text-[#64748B]',
          badge: 'bg-[#F4F7FA] border-slate-200 text-[#64748B]',
          icon: <MinusCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />,
        };
    }
  };

  return (
    <section
      data-testid="clinical-alerts-panel"
      aria-label="Alertas clínicos registrados"
      className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[#172B3A]">
              Alertas e Precauções Clínicas
            </h3>
            {presentAlerts.length > 0 && (
              <span className="px-2 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-950 text-[11px] font-semibold">
                {presentAlerts.length} alerta(s) ativo(s)
              </span>
            )}
            {unresolvedContradictions.length > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-red-300 bg-red-50 text-red-900 text-[11px] font-semibold">
                <ShieldAlert className="w-3 h-3 shrink-0" />
                <span>{unresolvedContradictions.length} divergência(s) para revisão</span>
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#64748B]">
            Consolidado da anamnese básica, fichas por especialidade e alertas dedicados. Campos não
            preenchidos não indicam ausência de risco.
            {alertsRecord && (
              <>
                {' '}
                · Revisão dedicada em{' '}
                <span className="font-mono tabular-nums">
                  {formatDateTimePtBr(alertsRecord.updatedAt, timezone)}
                </span>{' '}
                por {responsibleProf?.name ?? 'Profissional Demo'}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="clinical-alerts-toggle"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-[#172B3A] hover:bg-slate-50 transition-colors cursor-pointer"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5 text-[#64748B]" />
                <span>Recolher</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5 text-[#64748B]" />
                <span>Expandir detalhes</span>
              </>
            )}
          </button>

          {canEdit && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditOpen(true)}
              icon={<Pencil className="w-3.5 h-3.5" />}
            >
              Atualizar alertas
            </Button>
          )}
        </div>
      </div>

      {/* Compact summary strip when collapsed */}
      {!expanded && (
        <div className="space-y-2">
          {presentAlerts.length === 0 && unresolvedContradictions.length === 0 ? (
            <p className="text-xs text-[#64748B]">
              Nenhuma condição marcada como presente até o momento. Clique em &ldquo;Expandir
              detalhes&rdquo; para conferir itens negados, desconhecidos ou ainda não preenchidos.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {presentAlerts.map((item) => (
                <div
                  key={item.category}
                  className={`inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs ${
                    item.hasUnresolvedContradiction
                      ? 'border-red-300 bg-red-50/70 text-red-950'
                      : 'border-amber-300 bg-amber-50/90 text-amber-950'
                  }`}
                >
                  {item.hasUnresolvedContradiction ? (
                    <ShieldAlert className="w-3.5 h-3.5 text-red-700 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                  )}
                  <span className="font-semibold">{item.label}:</span>
                  <span>{item.details || item.statusLabel}</span>
                  <span className="text-[11px] opacity-75">({item.primarySourceLabel})</span>
                  {item.hasUnresolvedContradiction && canEdit && (
                    <button
                      type="button"
                      onClick={() => openContradictionReview(item)}
                      className="ml-1 underline font-semibold text-red-900 cursor-pointer"
                    >
                      Revisar
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Full expanded view */}
      {expanded && (
        <div
          className={`grid gap-2.5 ${
            compact ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1 md:grid-cols-2'
          }`}
        >
          {unifiedAlerts.map((item) => {
            const style = getBadgeProps(item.status);
            return (
              <div
                key={item.category}
                className={`p-3 rounded-lg border space-y-1.5 ${
                  item.hasUnresolvedContradiction
                    ? 'border-red-300 bg-red-50/40 text-[#172B3A]'
                    : style.container
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#172B3A]">{item.label}</span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium shrink-0 ${style.badge}`}
                  >
                    {style.icon}
                    <span>{item.statusLabel}</span>
                  </span>
                </div>

                {item.status === 'present' && item.details ? (
                  <p className="text-xs text-[#172B3A] leading-relaxed">{item.details}</p>
                ) : (
                  <p className="text-[11px] text-[#64748B]">
                    {item.status === 'denied'
                      ? 'Negativa informada explicitamente.'
                      : item.status === 'unknown'
                        ? 'Informação declarada como desconhecida.'
                        : 'Ainda não preenchido neste prontuário (não indica ausência de risco).'}
                  </p>
                )}

                <div className="pt-1 border-t border-slate-200/70 text-[11px] text-[#64748B] flex flex-wrap items-center justify-between gap-1">
                  <span>
                    Origem: <strong className="text-[#172B3A]">{item.primarySourceLabel}</strong>
                  </span>
                  {item.reviewDate && (
                    <span className="font-mono tabular-nums">
                      {formatDateTimePtBr(item.reviewDate, timezone)}
                    </span>
                  )}
                </div>

                {item.hasUnresolvedContradiction && (
                  <div className="mt-1.5 p-2 rounded-md border border-red-200 bg-red-50/90 text-[11px] text-red-950 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <ShieldAlert className="w-3.5 h-3.5 text-red-700 shrink-0" />
                      <span>Divergência detectada entre registros — requer revisão profissional</span>
                    </div>
                    <ul className="space-y-0.5 pl-4 list-disc text-red-900">
                      {item.contradictionSources.map((src) => (
                        <li key={src.sourceId}>
                          <strong>{src.sourceLabel}:</strong>{' '}
                          {CLINICAL_ALERT_STATUS_LABELS[src.status]}
                          {src.details ? ` (${src.details})` : ''}
                        </li>
                      ))}
                    </ul>
                    {canEdit && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => openContradictionReview(item)}
                      >
                        Revisar divergência
                      </Button>
                    )}
                  </div>
                )}

                {item.activeResolution && (
                  <div className="mt-1 p-2 rounded-md border border-teal-200 bg-teal-50/60 text-[11px] text-[#142D40]">
                    <strong>Revisado por {item.activeResolution.resolvedByName}:</strong>{' '}
                    {item.activeResolution.resolutionNote}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Update Dedicated Clinical Alerts */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Atualizar alertas clínicos registrados"
        subtitle={`Paciente: ${patient.fullName} (${patient.internalCode}) · Dados exclusivamente fictícios`}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="p-3 rounded-lg bg-[#F4F7FA] border border-slate-200 text-xs text-[#64748B]">
            Selecione o estado exato de cada categoria. Não há inferência automática nem cálculo de
            risco clínico automatizado.
          </div>

          <div className="space-y-3">
            {STANDARD_CLINICAL_ALERT_CATEGORIES.map((category) => {
              const entry = draftEntries.find((e) => e.category === category) ?? {
                category,
                status: 'unfilled' as ClinicalAlertStatus,
                details: '',
              };
              return (
                <div
                  key={category}
                  className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#172B3A]">
                      {CLINICAL_ALERT_CATEGORY_LABELS[category]}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {(
                        ['present', 'denied', 'unknown', 'unfilled'] as ClinicalAlertStatus[]
                      ).map((st) => {
                        const active = entry.status === st;
                        const shortLabel =
                          st === 'present'
                            ? 'Presente'
                            : st === 'denied'
                              ? 'Negada'
                              : st === 'unknown'
                                ? 'Desconhecida'
                                : 'Não preenchida';
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleStatusChange(category, st)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                              active
                                ? st === 'present'
                                  ? 'bg-amber-600 text-white border-amber-700'
                                  : st === 'denied'
                                    ? 'bg-emerald-700 text-white border-emerald-800'
                                    : 'bg-[#142D40] text-white border-[#142D40]'
                                : 'bg-[#F4F7FA] text-[#64748B] border-slate-200 hover:text-[#172B3A]'
                            }`}
                          >
                            {shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {entry.status === 'present' ? (
                    <div>
                      <textarea
                        rows={2}
                        required
                        aria-label={`Detalhes de ${CLINICAL_ALERT_CATEGORY_LABELS[category]}`}
                        placeholder={`Descreva ${CLINICAL_ALERT_CATEGORY_LABELS[category].toLowerCase()} (dados fictícios)...`}
                        value={entry.details}
                        onChange={(e) => handleDetailsChange(category, e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/25 focus:border-[#24677D]"
                      />
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#64748B]">
                      Estado selecionado: {CLINICAL_ALERT_STATUS_LABELS[entry.status]}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEditOpen(false)}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={saving}
              icon={<Save className="w-3.5 h-3.5" />}
            >
              {saving ? 'Salvando...' : 'Salvar alertas'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Explicit Clinician Review of Contradiction */}
      <Modal
        open={Boolean(reviewingItem)}
        onClose={() => setReviewingItem(null)}
        title={`Revisar divergência — ${reviewingItem?.label ?? ''}`}
        subtitle={`Paciente: ${patient.fullName} · Nenhuma fonte histórica será sobrescrita silenciosamente`}
      >
        {reviewingItem && (
          <form onSubmit={handleSaveContradictionReview} className="space-y-4">
            <div className="p-3 rounded-lg bg-red-50/70 border border-red-200 space-y-1.5 text-xs text-red-950">
              <p className="font-semibold">Registros conflitantes identificados:</p>
              <ul className="space-y-1 pl-4 list-disc">
                {reviewingItem.contradictionSources.map((src) => (
                  <li key={src.sourceId}>
                    <strong>{src.sourceLabel}:</strong> {CLINICAL_ALERT_STATUS_LABELS[src.status]}
                    {src.details ? ` — ${src.details}` : ''}
                    {src.recordedAt
                      ? ` (${formatDateTimePtBr(src.recordedAt, timezone)})`
                      : ''}
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#172B3A]">
                Situação confirmada após revisão profissional
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(['present', 'denied', 'unknown'] as ClinicalAlertStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setReviewChosenStatus(st);
                      if (st !== 'present') setReviewChosenDetails('');
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer ${
                      reviewChosenStatus === st
                        ? st === 'present'
                          ? 'bg-amber-600 text-white border-amber-700'
                          : st === 'denied'
                            ? 'bg-emerald-700 text-white border-emerald-800'
                            : 'bg-[#142D40] text-white border-[#142D40]'
                        : 'bg-[#F4F7FA] text-[#64748B] border-slate-200'
                    }`}
                  >
                    {CLINICAL_ALERT_STATUS_LABELS[st]}
                  </button>
                ))}
              </div>
            </div>

            {reviewChosenStatus === 'present' && (
              <TextareaField
                id="review-chosen-details"
                label="Detalhes confirmados pelo profissional"
                required
                rows={2}
                value={reviewChosenDetails}
                onChange={(e) => setReviewChosenDetails(e.target.value)}
                placeholder="Descreva a condição confirmada (dados fictícios)..."
              />
            )}

            <TextareaField
              id="review-resolution-note"
              label="Justificativa da revisão clínica"
              required
              rows={2}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="Ex.: Confirmado diretamente com o paciente na entrevista atual; registro anterior preservado no histórico."
            />

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setReviewingItem(null)}
                disabled={savingReview}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={savingReview}>
                {savingReview ? 'Registrando revisão...' : 'Confirmar revisão clínica'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
