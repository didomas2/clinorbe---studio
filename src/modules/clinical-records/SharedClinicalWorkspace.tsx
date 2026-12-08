import React, { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  FileCheck2,
  FileHeart,
  FilePlus2,
  FileText,
  History,
  Lock,
  MapPin,
  Paperclip,
  Pencil,
  Pill,
  ShieldAlert,
  Stethoscope,
  Video,
  Copy,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { AppointmentStatusIndicator } from '@/src/components/ui/StatusText';
import { resolveAppointmentLocationName } from '@/src/domain/agendaPreferencesRules';
import {
  buildUnifiedClinicalAlertsView,
  canViewClinicalAlerts,
} from '@/src/domain/anamnesisAndAlertsRules';
import { formatClinicalResponseValue } from '@/src/domain/clinicalTemplateRules';
import {
  evaluateEncounterDocumentationCompleteness,
  resolveEncounterPermissions,
} from '@/src/domain/encounterWorkflowRules';
import { classifyPatientAge } from '@/src/domain/patientValidation';
import {
  TELECONSULTATION_HTTPS_TRUST_NOTICE,
  TELECONSULTATION_LINK_OPEN_NOTICE,
  buildTeleconsultationCopyText,
  inspectSafeTeleconsultationUrl,
  isTeleconsultationAppointment,
} from '@/src/domain/teleconsultationRules';
import { computeTreatmentPlanProgress } from '@/src/domain/treatmentPlanRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import {
  addMinutesToTime24h,
  formatDateTimePtBr,
  formatIsoDatePtBr,
  getTodayIsoDate,
} from '@/src/lib/date';
import {
  APPOINTMENT_TYPE_LABELS,
  CLINICAL_ATTACHMENT_CATEGORY_LABELS,
  CLINICAL_DOCUMENT_TYPE_LABELS,
  CLINICAL_FIELD_STATUS_LABELS,
  TREATMENT_PLAN_STATUS_LABELS,
} from '@/src/lib/locale';
import { AppointmentFormModal } from '@/src/modules/appointments/AppointmentFormModal';
import { TreatmentPlanDetailModal } from '@/src/modules/treatment-plans/TreatmentPlanDetailModal';
import { TreatmentPlanFormModal } from '@/src/modules/treatment-plans/TreatmentPlanFormModal';
import { clinicService } from '@/src/services/clinicService';
import {
  Appointment,
  ClinicalAttachmentRecord,
  ClinicalDocumentRecord,
  Patient,
  TreatmentPlan,
  TreatmentPlanStage,
} from '@/src/types/models';
import { AnamnesisPanel } from './AnamnesisPanel';
import { ClinicalAlertsPanel } from './ClinicalAlertsPanel';
import { ClinicalNotesPanel } from './ClinicalNotesPanel';
import { InteractiveOdontogram } from './InteractiveOdontogram';
import { TemplateAnamnesisPanel } from './TemplateAnamnesisPanel';
import { VitalSignsPanel } from './VitalSignsPanel';

export type ClinicalWorkspaceArea =
  | 'resumo'
  | 'anamnese'
  | 'atendimentos'
  | 'exame_clinico'
  | 'odontograma'
  | 'evolucoes'
  | 'condicoes'
  | 'medicamentos'
  | 'alergias'
  | 'planos'
  | 'documentos'
  | 'anexos'
  | 'historico';

interface SharedClinicalWorkspaceProps {
  patient: Patient;
  initialArea?: ClinicalWorkspaceArea;
  activeArea?: ClinicalWorkspaceArea;
  onAreaChange?: (area: ClinicalWorkspaceArea) => void;
  hideResumoHeaderAlerts?: boolean;
  encounterAppointment?: Appointment | null;
  returnToAgendaUrl?: string;
}

const CLINICAL_AREAS: Array<{
  id: ClinicalWorkspaceArea;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'resumo', label: 'Resumo clínico', icon: FileHeart },
  { id: 'anamnese', label: 'Anamnese', icon: FileCheck2 },
  { id: 'atendimentos', label: 'Consultas e atendimentos', icon: CalendarDays },
  { id: 'exame_clinico', label: 'Exame clínico', icon: Stethoscope },
  { id: 'odontograma', label: 'Odontograma', icon: ClipboardList },
  { id: 'evolucoes', label: 'Evoluções', icon: FilePlus2 },
  { id: 'condicoes', label: 'Condições clínicas', icon: Activity },
  { id: 'medicamentos', label: 'Medicamentos em uso', icon: Pill },
  { id: 'alergias', label: 'Alergias', icon: AlertTriangle },
  { id: 'planos', label: 'Planos de tratamento', icon: ClipboardList },
  { id: 'documentos', label: 'Documentos', icon: FileText },
  { id: 'anexos', label: 'Anexos', icon: Paperclip },
  { id: 'historico', label: 'Histórico clínico', icon: History },
];

export function SharedClinicalWorkspace({
  patient,
  initialArea = 'resumo',
  activeArea: controlledArea,
  onAreaChange,
  encounterAppointment = null,
  returnToAgendaUrl,
}: SharedClinicalWorkspaceProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, session, effectivePermissions } = useSession();
  const { showToast } = useToast();

  const [internalArea, setInternalArea] = useState<ClinicalWorkspaceArea>(initialArea);
  const currentArea = controlledArea ?? internalArea;

  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);
  const [completingEncounter, setCompletingEncounter] = useState(false);
  const completeEncounterRef = useRef(false);

  const setArea = (area: ClinicalWorkspaceArea) => {
    if (onAreaChange) {
      onAreaChange(area);
    } else {
      setInternalArea(area);
    }
  };

  const [anamnesisSubMode, setAnamnesisSubMode] = useState<'modelos' | 'basica'>('modelos');
  const [exameSubMode, setExameSubMode] = useState<'sinais_vitais' | 'fichas'>('sinais_vitais');
  const [apptModalOpen, setApptModalOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<Appointment | null>(null);
  const [planFormOpen, setPlanFormOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<TreatmentPlan | null>(null);
  const [detailPlan, setDetailPlan] = useState<TreatmentPlan | null>(null);
  const [scheduleStageTarget, setScheduleStageTarget] = useState<{
    plan: TreatmentPlan;
    stage: TreatmentPlanStage;
  } | null>(null);

  // Documents Modal
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] =
    useState<ClinicalDocumentRecord['documentType']>('declaracao_demo');
  const [docContent, setDocContent] = useState('');
  const [savingDoc, setSavingDoc] = useState(false);

  // Attachments Modal
  const [attModalOpen, setAttModalOpen] = useState(false);
  const [attTitle, setAttTitle] = useState('');
  const [attCategory, setAttCategory] =
    useState<ClinicalAttachmentRecord['category']>('imagem');
  const [attFileName, setAttFileName] = useState('');
  const [attDate, setAttDate] = useState('');
  const [attNotes, setAttNotes] = useState('');
  const [savingAtt, setSavingAtt] = useState(false);

  const timezone = snapshot?.clinic.timezone ?? 'America/Maceio';
  const todayIso = getTodayIsoDate(timezone);

  const patientAppointments = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.appointments
      .filter((a) => a.patientId === patient.id)
      .sort((a, b) => {
        const d = b.date.localeCompare(a.date);
        return d !== 0 ? d : b.startTime.localeCompare(a.startTime);
      });
  }, [snapshot, patient.id]);

  const patientNotes = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.clinicalNotes
      .filter((n) => n.patientId === patient.id)
      .sort((a, b) => b.dateTime.localeCompare(a.dateTime));
  }, [snapshot, patient.id]);

  const patientFormRecords = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.clinicalFormRecords
      .filter((r) => r.patientId === patient.id)
      .sort((a, b) => b.attendedAt.localeCompare(a.attendedAt));
  }, [snapshot, patient.id]);

  const patientLegacyAnamnesis = useMemo(() => {
    if (!snapshot) return undefined;
    return snapshot.medicalHistories.find((m) => m.patientId === patient.id);
  }, [snapshot, patient.id]);

  const patientAlertsRecord = useMemo(() => {
    if (!snapshot) return undefined;
    return snapshot.patientClinicalAlerts.find((a) => a.patientId === patient.id);
  }, [snapshot, patient.id]);

  const resolvedAlerts = useMemo(() => {
    return buildUnifiedClinicalAlertsView({
      patientId: patient.id,
      alertsRecord: patientAlertsRecord,
      legacyMedicalHistory: patientLegacyAnamnesis,
      formRecords: patientFormRecords,
      professionals: snapshot?.professionals ?? [],
    });
  }, [patient.id, patientAlertsRecord, patientLegacyAnamnesis, patientFormRecords, snapshot?.professionals]);

  const patientPlans = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.treatmentPlans
      .filter((tp) => tp.patientId === patient.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [snapshot, patient.id]);

  const patientDocuments = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.clinicalDocuments
      .filter((d) => d.patientId === patient.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [snapshot, patient.id]);

  const patientAttachments = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.clinicalAttachments
      .filter((a) => a.patientId === patient.id)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }, [snapshot, patient.id]);

  const patientOdontogramRecords = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.odontogramRecords
      .filter((o) => o.patientId === patient.id)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }, [snapshot, patient.id]);

  const patientVitalSigns = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.vitalSignsRecords
      .filter((v) => v.patientId === patient.id)
      .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt));
  }, [snapshot, patient.id]);

  const patientOperativeRecords = useMemo(() => {
    if (!snapshot) return [];
    return (snapshot.surgicalOperativeRecords ?? [])
      .filter((op) => op.patientId === patient.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [snapshot, patient.id]);

  const surgicalCaseMap = useMemo(() => {
    return new Map((snapshot?.surgicalCases ?? []).map((sc) => [sc.id, sc]));
  }, [snapshot]);

  const unifiedTimeline = useMemo(() => {
    const items: Array<{
      id: string;
      sortKey: string;
      kind: string;
      title: string;
      subtitle: string;
      statusLabel?: string;
      linkTo?: string;
      linkLabel?: string;
    }> = [];

    patientFormRecords.forEach((rec) => {
      items.push({
        id: `form-${rec.id}`,
        sortKey: rec.attendedAt,
        kind: 'Ficha clínica',
        title: `${rec.templateNameSnapshot} (v${rec.templateVersion})`,
        subtitle: rec.generalNotes || `${rec.responses.length} campo(s) registrado(s)`,
        statusLabel: rec.status === 'finalized' ? 'Finalizado' : 'Rascunho',
      });
    });

    patientNotes.forEach((note) => {
      items.push({
        id: `note-${note.id}`,
        sortKey: note.dateTime,
        kind: 'Evolução clínica',
        title: note.reason,
        subtitle: note.evolutionDescription || note.conduct || 'Sem descrição adicional',
        statusLabel: note.status === 'finalized' ? 'Finalizado' : 'Rascunho',
      });
    });

    patientAppointments.forEach((appt) => {
      items.push({
        id: `appt-${appt.id}`,
        sortKey: `${appt.date}T${appt.startTime}`,
        kind: 'Atendimento',
        title:
          appt.procedureNameSnapshot ||
          APPOINTMENT_TYPE_LABELS[appt.type] ||
          appt.type,
        subtitle: appt.notes || `Horário ${appt.startTime}–${appt.endTime}`,
        statusLabel: appt.status,
      });
    });

    patientDocuments.forEach((doc) => {
      items.push({
        id: `doc-${doc.id}`,
        sortKey: doc.createdAt.slice(0, 16),
        kind: 'Documento (Demo)',
        title: doc.title,
        subtitle: CLINICAL_DOCUMENT_TYPE_LABELS[doc.documentType] ?? doc.documentType,
        statusLabel: doc.status === 'finalized' ? 'Finalizado' : 'Rascunho',
      });
    });

    patientAttachments.forEach((att) => {
      items.push({
        id: `att-${att.id}`,
        sortKey: `${att.recordedAt}T00:00`,
        kind: 'Anexo referencial',
        title: att.title,
        subtitle: `${CLINICAL_ATTACHMENT_CATEGORY_LABELS[att.category]} · ${att.fileNameDemo}`,
      });
    });

    patientOdontogramRecords.forEach((odo) => {
      items.push({
        id: `odo-${odo.id}`,
        sortKey: odo.recordedAt,
        kind: 'Odontograma',
        title: `Elemento(s) ${odo.teeth.join(', ')} · ${odo.kind}`,
        subtitle: odo.description || odo.procedureNameSnapshot || 'Registro odontológico',
        statusLabel: odo.status === 'finalized' ? 'Finalizado' : 'Rascunho',
      });
    });

    patientVitalSigns.forEach((vs) => {
      const summaryParts: string[] = [];
      if (vs.systolicMmHg !== undefined && vs.diastolicMmHg !== undefined) {
        summaryParts.push(`PA ${vs.systolicMmHg}/${vs.diastolicMmHg} mmHg`);
      }
      if (vs.heartRateBpm !== undefined) summaryParts.push(`FC ${vs.heartRateBpm} bpm`);
      if (vs.temperatureC !== undefined) summaryParts.push(`Temp ${vs.temperatureC.toFixed(1)} °C`);
      if (vs.weightKg !== undefined) summaryParts.push(`Peso ${vs.weightKg} kg`);
      if (vs.bmiKgM2 !== undefined) summaryParts.push(`IMC ${vs.bmiKgM2.toFixed(1)} kg/m²`);
      items.push({
        id: `vs-${vs.id}`,
        sortKey: vs.measuredAt,
        kind: 'Sinais vitais',
        title: summaryParts.join(' · ') || 'Aferição clínica / antropométrica',
        subtitle: vs.notes || 'Registro numérico preservado conforme informado',
      });
    });

    patientOperativeRecords.forEach((op) => {
      const linkedCase = surgicalCaseMap.get(op.surgicalCaseId);
      const sortKey =
        op.startDateTimeIso || op.finalizedAt?.slice(0, 16) || op.updatedAt.slice(0, 16);
      items.push({
        id: `op-${op.id}`,
        sortKey,
        kind: 'Registro cirúrgico (ref.)',
        title: linkedCase
          ? `${linkedCase.code} · ${linkedCase.primaryProcedureNameSnapshot}`
          : 'Registro transoperatório vinculado',
        subtitle: `Vinculado por referência ao prontuário cirúrgico (sem duplicação de texto clínico) · Duração real: ${op.actualDurationMinutes} min`,
        statusLabel: op.status === 'finalizado' ? 'Finalizado (Demo)' : 'Rascunho',
        linkTo: `/cirurgias/caso/${op.surgicalCaseId}`,
        linkLabel: 'Abrir caso cirúrgico',
      });
    });

    return items.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  }, [
    patientFormRecords,
    patientNotes,
    patientAppointments,
    patientDocuments,
    patientAttachments,
    patientOdontogramRecords,
    patientVitalSigns,
    patientOperativeRecords,
    surgicalCaseMap,
  ]);

  if (!snapshot) return null;

  const profMap = new Map(snapshot.professionals.map((p) => [p.id, p]));

  const handleSaveDocument = async (finalize: boolean) => {
    const profId = activeProfessional?.id ?? snapshot.professionals[0]?.id;
    if (!profId) return;
    setSavingDoc(true);
    const res = await clinicService.createClinicalDocument({
      patientId: patient.id,
      professionalId: profId,
      title: docTitle,
      documentType: docType,
      content: docContent,
      finalize,
    });
    setSavingDoc(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao registrar documento',
        description: res.error,
      });
      return;
    }

    await refresh();
    setDocModalOpen(false);
    setDocTitle('');
    setDocContent('');
    showToast({
      variant: 'success',
      title: 'Documento demonstrativo salvo',
      description: 'Registro armazenado exclusivamente no navegador.',
    });
  };

  const handleSaveAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    const profId = activeProfessional?.id ?? snapshot.professionals[0]?.id;
    if (!profId) return;
    setSavingAtt(true);
    const res = await clinicService.createClinicalAttachment({
      patientId: patient.id,
      professionalId: profId,
      title: attTitle,
      category: attCategory,
      fileNameDemo: attFileName,
      recordedAt: attDate || todayIso,
      notes: attNotes,
    });
    setSavingAtt(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao registrar anexo',
        description: res.error,
      });
      return;
    }

    await refresh();
    setAttModalOpen(false);
    setAttTitle('');
    setAttFileName('');
    setAttNotes('');
    showToast({
      variant: 'success',
      title: 'Referência de anexo registrada',
      description: 'Metadados salvos localmente no prontuário demonstrativo.',
    });
  };

  const renderRelevantFormResponses = (keywords: string[]) => {
    const matches: Array<{
      recordId: string;
      templateName: string;
      templateVersion: number;
      attendedAt: string;
      label: string;
      answer: string;
    }> = [];

    patientFormRecords.forEach((rec) => {
      rec.responses.forEach((resp) => {
        const hay = `${resp.fieldKey} ${resp.fieldLabelSnapshot}`.toLowerCase();
        if (keywords.some((kw) => hay.includes(kw))) {
          matches.push({
            recordId: rec.id,
            templateName: rec.templateNameSnapshot,
            templateVersion: rec.templateVersion,
            attendedAt: rec.attendedAt,
            label: resp.fieldLabelSnapshot,
            answer: `${formatClinicalResponseValue(resp)}${resp.details ? ` — ${resp.details}` : ''}`,
          });
        }
      });
    });

    if (matches.length === 0) return null;
    return (
      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-[#64748B] uppercase tracking-wide">
          Registros encontrados em fichas clínicas
        </h4>
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
          {matches.map((m, i) => (
            <div key={`${m.recordId}-${i}`} className="p-3.5 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#172B3A]">{m.label}</span>
                <span className="font-mono text-[11px] text-[#64748B]">
                  {m.templateName} (v{m.templateVersion}) ·{' '}
                  {formatDateTimePtBr(m.attendedAt, timezone)}
                </span>
              </div>
              <p className="text-[#172B3A]">{m.answer}</p>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const encounterPerms = resolveEncounterPermissions(effectivePermissions);

  const verifiedEncounterAppointment = useMemo(() => {
    if (!encounterAppointment) return null;
    if (
      encounterAppointment.patientId !== patient.id ||
      encounterAppointment.organizationId !== snapshot.selectedOrganizationId ||
      encounterAppointment.clinicId !== snapshot.selectedClinicId ||
      encounterAppointment.status === 'cancelado'
    ) {
      return null;
    }
    return (
      snapshot.appointments.find((a) => a.id === encounterAppointment.id) ?? encounterAppointment
    );
  }, [encounterAppointment, patient.id, snapshot]);

  const encounterDocSummary = useMemo(() => {
    if (!verifiedEncounterAppointment) return null;
    return evaluateEncounterDocumentationCompleteness({
      appointment: verifiedEncounterAppointment,
      notes: patientNotes,
      formRecords: patientFormRecords,
      medicalHistory: patientLegacyAnamnesis,
    });
  }, [verifiedEncounterAppointment, patientNotes, patientFormRecords, patientLegacyAnamnesis]);

  const canViewAlerts = canViewClinicalAlerts(effectivePermissions);

  const activeAlertBadges = useMemo(
    () => (canViewAlerts ? resolvedAlerts.filter((a) => a.status === 'present') : []),
    [resolvedAlerts, canViewAlerts]
  );

  const contradictionAlertCount = useMemo(
    () => (canViewAlerts ? resolvedAlerts.filter((a) => a.hasUnresolvedContradiction).length : 0),
    [resolvedAlerts, canViewAlerts]
  );

  const handleConfirmCompleteEncounter = async () => {
    if (!verifiedEncounterAppointment || completeEncounterRef.current) return;
    completeEncounterRef.current = true;
    setCompletingEncounter(true);
    try {
      const res = await clinicService.completeEncounter(verifiedEncounterAppointment.id, {
        actorUserId: session?.userId,
        actorProfessionalId: activeProfessional?.id ?? verifiedEncounterAppointment.professionalId,
        actorName: activeProfessional?.name,
        effectivePermissions,
      });
      setConfirmCompleteOpen(false);
      if (!res.ok) {
        showToast({
          variant: 'error',
          title: 'Não foi possível concluir o atendimento',
          description: res.error,
        });
        return;
      }
      await refresh();
      showToast({
        variant: 'success',
        title: 'Atendimento concluído',
        description:
          'Situação atualizada para Concluído. Rascunhos clínicos foram preservados sem finalização automática e nenhum lançamento financeiro ou de estoque foi gerado.',
      });
    } finally {
      setCompletingEncounter(false);
      completeEncounterRef.current = false;
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact Encounter Context Header (HT-DEV-CZ-I004) */}
      {verifiedEncounterAppointment && encounterPerms.canViewClinicalRecords && (
        <section
          data-testid="encounter-context-header"
          aria-label="Contexto do atendimento em andamento"
          className="bg-white border border-[#24677D]/40 rounded-xl p-4 space-y-3"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-[#142D40]">
                  Atendimento vinculado ao prontuário
                </span>
                <AppointmentStatusIndicator status={verifiedEncounterAppointment.status} />
                {isTeleconsultationAppointment(verifiedEncounterAppointment) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-violet-300 bg-violet-50 text-violet-900 font-medium">
                    <Video className="w-3 h-3" />
                    <span>Teleconsulta</span>
                  </span>
                )}
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono tabular-nums text-[#24677D] font-medium">
                  {patient.internalCode}
                </span>
                <span className="font-medium text-[#172B3A] truncate">{patient.fullName}</span>
                <span className="text-[#64748B]">
                  ({classifyPatientAge(patient.birthDate).label})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B]">
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#172B3A]">
                  <Clock className="w-3.5 h-3.5 text-[#24677D]" />
                  {formatIsoDatePtBr(verifiedEncounterAppointment.date)}{' '}
                  {verifiedEncounterAppointment.startTime}–{verifiedEncounterAppointment.endTime}
                </span>
                <span>
                  {APPOINTMENT_TYPE_LABELS[verifiedEncounterAppointment.type] ??
                    verifiedEncounterAppointment.type}
                  {verifiedEncounterAppointment.procedureNameSnapshot
                    ? ` · ${verifiedEncounterAppointment.procedureNameSnapshot}`
                    : ''}
                </span>
                <span className="inline-flex items-center gap-1 text-[#172B3A]">
                  <Stethoscope className="w-3.5 h-3.5 text-[#24677D]" />
                  {profMap.get(verifiedEncounterAppointment.professionalId)?.name ??
                    'Profissional'}
                </span>
                <span className="inline-flex items-center gap-1 text-[#172B3A]">
                  <MapPin className="w-3.5 h-3.5 text-[#24677D]" />
                  {resolveAppointmentLocationName({
                    appointment: verifiedEncounterAppointment,
                    serviceLocations: snapshot.serviceLocations,
                    clinic: snapshot.clinic,
                  })}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                to={returnToAgendaUrl || '/agenda'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-[#172B3A] hover:bg-slate-50 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar para agenda</span>
              </Link>
              {verifiedEncounterAppointment.status === 'em_atendimento' &&
                encounterPerms.canCreateClinicalRecords && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setConfirmCompleteOpen(true)}
                    disabled={completingEncounter}
                    icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                  >
                    Concluir atendimento
                  </Button>
                )}
            </div>
          </div>

          {isTeleconsultationAppointment(verifiedEncounterAppointment) && (() => {
            const tele = verifiedEncounterAppointment.teleconsultation;
            const urlInfo = inspectSafeTeleconsultationUrl(tele?.meetingUrl);
            const handleCopyTele = async () => {
              const text = buildTeleconsultationCopyText({
                appointment: verifiedEncounterAppointment,
                patientName: patient.fullName,
                professionalName: profMap.get(verifiedEncounterAppointment.professionalId)?.name,
                clinicName: snapshot.clinic.tradeName || snapshot.clinic.name,
              });
              try {
                let copied = false;
                if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                  await navigator.clipboard.writeText(text);
                  copied = true;
                } else if (typeof document !== 'undefined') {
                  const ta = document.createElement('textarea');
                  ta.value = text;
                  ta.setAttribute('readonly', 'true');
                  ta.style.position = 'fixed';
                  ta.style.opacity = '0';
                  document.body.appendChild(ta);
                  ta.select();
                  copied = document.execCommand('copy');
                  document.body.removeChild(ta);
                }
                if (!copied) {
                  showToast({
                    variant: 'error',
                    title: 'Não foi possível copiar automaticamente',
                    description: 'Copie o link HTTPS exibido manualmente.',
                  });
                  return;
                }
                showToast({
                  variant: 'success',
                  title: 'Detalhes da teleconsulta copiados',
                  description: 'Compartilhe manualmente. Nenhum envio automático foi realizado.',
                });
              } catch {
                showToast({
                  variant: 'error',
                  title: 'Não foi possível copiar automaticamente',
                  description: 'Copie o link HTTPS exibido manualmente.',
                });
              }
            };
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-200 bg-violet-50/50 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                  <span className="font-semibold text-violet-950 inline-flex items-center gap-1">
                    <Video className="w-3.5 h-3.5 text-violet-700" />
                    <span>
                      Teleconsulta{tele?.platformLabel ? ` (${tele.platformLabel})` : ''}
                    </span>
                  </span>
                  <span className="text-[11px] text-[#172B3A]">
                    Consentimento:{' '}
                    <strong>{tele?.patientConsentRecorded ? 'Registrado' : 'Pendente'}</strong>
                  </span>
                  {tele?.guardianParticipation && tele.guardianName && (
                    <span className="text-[11px] text-[#172B3A]">
                      Responsável: <strong>{tele.guardianName}</strong>
                      {tele.guardianRelationship ? ` (${tele.guardianRelationship})` : ''}
                    </span>
                  )}
                  {urlInfo && (
                    <span className="text-[11px] text-[#172B3A]">
                      Domínio de destino:{' '}
                      <strong className="font-mono">{urlInfo.hostname}</strong>
                    </span>
                  )}
                  <span className="text-[11px] text-[#64748B]">
                    {TELECONSULTATION_LINK_OPEN_NOTICE}{' '}
                    {urlInfo ? TELECONSULTATION_HTTPS_TRUST_NOTICE : ''}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyTele()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-violet-300 bg-white text-violet-900 font-medium hover:bg-violet-50 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copiar detalhes</span>
                  </button>
                  {urlInfo ? (
                    <a
                      href={urlInfo.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-violet-700 text-white font-medium hover:bg-violet-800"
                    >
                      <span>Abrir link externo</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="text-red-700 font-medium">Link HTTPS inválido</span>
                  )}
                </div>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {canViewAlerts && activeAlertBadges.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setArea('alergias')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-amber-300 bg-amber-50 text-amber-950 font-medium cursor-pointer hover:bg-amber-100/70"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    {activeAlertBadges.length} alerta(s) clínico(s):{' '}
                    {activeAlertBadges
                      .slice(0, 2)
                      .map((a) => `${a.label}${a.details ? ` (${a.details})` : ''}`)
                      .join('; ')}
                    {activeAlertBadges.length > 2 ? '…' : ''}
                  </span>
                </button>
              ) : (
                <span className="text-[#64748B]">
                  Alertas clínicos: nenhum alerta ativo registrado até o momento.
                </span>
              )}
              {canViewAlerts && contradictionAlertCount > 0 && (
                <button
                  type="button"
                  onClick={() => setArea('anamnese')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-300 bg-red-50 text-red-900 font-semibold cursor-pointer hover:bg-red-100/70"
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-red-700 shrink-0" />
                  <span>{contradictionAlertCount} divergência(s) para revisão</span>
                </button>
              )}
            </div>
            {encounterDocSummary && (
              <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
                Evoluções vinculadas: {encounterDocSummary.linkedNotesCount} (
                {encounterDocSummary.finalizedLinkedNotesCount} finalizada(s),{' '}
                {encounterDocSummary.draftLinkedNotesCount} rascunho(s))
              </span>
            )}
          </div>
        </section>
      )}

      {/* Shared Clinical Navigation Grid / Tabs */}
      <nav
        aria-label="Áreas do prontuário clínico"
        className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap gap-1"
      >
        {CLINICAL_AREAS.map((area) => {
          const Icon = area.icon;
          const active = currentArea === area.id;
          return (
            <button
              key={area.id}
              type="button"
              onClick={() => setArea(area.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#142D40] text-white'
                  : 'text-[#64748B] hover:text-[#172B3A] hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{area.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Area Content */}
      {currentArea === 'resumo' && (
        <div className="space-y-5">
          <ClinicalAlertsPanel patient={patient} compact />

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                Fichas de anamnese / exame
              </div>
              <div className="text-xl font-semibold font-mono tabular-nums text-[#142D40]">
                {patientFormRecords.length}
              </div>
              <button
                type="button"
                onClick={() => setArea('anamnese')}
                className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
              >
                Abrir anamnese
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                Evoluções clínicas
              </div>
              <div className="text-xl font-semibold font-mono tabular-nums text-[#142D40]">
                {patientNotes.length}
              </div>
              <button
                type="button"
                onClick={() => setArea('evolucoes')}
                className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
              >
                Abrir evoluções
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                Planos de tratamento
              </div>
              <div className="text-xl font-semibold font-mono tabular-nums text-[#142D40]">
                {patientPlans.length}
              </div>
              <button
                type="button"
                onClick={() => setArea('planos')}
                className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
              >
                Abrir planos
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                Sinais vitais / Odontograma
              </div>
              <div className="text-xl font-semibold font-mono tabular-nums text-[#142D40]">
                {patientVitalSigns.length} · {patientOdontogramRecords.length}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setExameSubMode('sinais_vitais');
                    setArea('exame_clinico');
                  }}
                  className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
                >
                  Sinais vitais
                </button>
                <button
                  type="button"
                  onClick={() => setArea('odontograma')}
                  className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
                >
                  Odontograma
                </button>
              </div>
            </div>
          </div>

          {patientVitalSigns.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-semibold text-[#172B3A]">
                  Última aferição de sinais vitais e antropometria
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setExameSubMode('sinais_vitais');
                    setArea('exame_clinico');
                  }}
                  className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
                >
                  Abrir exame clínico
                </button>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-mono tabular-nums text-[#172B3A]">
                <span>{formatDateTimePtBr(patientVitalSigns[0].measuredAt, timezone)}</span>
                {patientVitalSigns[0].systolicMmHg !== undefined &&
                  patientVitalSigns[0].diastolicMmHg !== undefined && (
                    <span>
                      PA: {patientVitalSigns[0].systolicMmHg}/{patientVitalSigns[0].diastolicMmHg}{' '}
                      mmHg
                    </span>
                  )}
                {patientVitalSigns[0].heartRateBpm !== undefined && (
                  <span>FC: {patientVitalSigns[0].heartRateBpm} bpm</span>
                )}
                {patientVitalSigns[0].temperatureC !== undefined && (
                  <span>Temp: {patientVitalSigns[0].temperatureC.toFixed(1)} °C</span>
                )}
                {patientVitalSigns[0].weightKg !== undefined && (
                  <span>Peso: {patientVitalSigns[0].weightKg} kg</span>
                )}
                {patientVitalSigns[0].heightCm !== undefined && (
                  <span>Altura: {patientVitalSigns[0].heightCm} cm</span>
                )}
                {patientVitalSigns[0].bmiKgM2 !== undefined && (
                  <span>IMC: {patientVitalSigns[0].bmiKgM2.toFixed(1)} kg/m²</span>
                )}
              </div>
            </div>
          )}

          {patientNotes.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-sm font-semibold text-[#172B3A]">Última evolução registrada</h3>
                <button
                  type="button"
                  onClick={() => setArea('evolucoes')}
                  className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
                >
                  Ver todas
                </button>
              </div>
              <div className="text-xs space-y-1">
                <p className="font-semibold text-[#142D40]">{patientNotes[0].reason}</p>
                <p className="text-[#64748B] font-mono tabular-nums">
                  {formatDateTimePtBr(patientNotes[0].dateTime, timezone)} ·{' '}
                  {profMap.get(patientNotes[0].professionalId)?.name ?? 'Profissional'}
                </p>
                <p className="text-[#172B3A] leading-relaxed pt-1 whitespace-pre-wrap">
                  {patientNotes[0].evolutionDescription || '—'}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {currentArea === 'anamnese' && (
        <div className="space-y-4">
          <ClinicalAlertsPanel patient={patient} compact />

          {/* Unified Anamnesis Summary Bar preserving both legacy & template models without duplicate entry */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                Anamnese Unificada do Paciente
              </h3>
              <p className="text-xs text-[#172B3A]">
                Anamnese básica:{' '}
                <strong>
                  {patientLegacyAnamnesis
                    ? `v${patientLegacyAnamnesis.versionNumber ?? 1} (${formatDateTimePtBr(patientLegacyAnamnesis.updatedAt, timezone)})`
                    : 'não iniciada'}
                </strong>{' '}
                · Fichas por especialidade: <strong>{patientFormRecords.length}</strong> registro(s).
                Registros legados e fichas estruturadas convivem sem exigir duplicação.
              </p>
            </div>

            <div className="inline-flex items-center p-1 bg-[#F4F7FA] border border-slate-200 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setAnamnesisSubMode('modelos')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  anamnesisSubMode === 'modelos'
                    ? 'bg-[#142D40] text-white'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                Fichas por especialidade ({patientFormRecords.length})
              </button>
              <button
                type="button"
                onClick={() => setAnamnesisSubMode('basica')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  anamnesisSubMode === 'basica'
                    ? 'bg-[#142D40] text-white'
                    : 'text-[#64748B] hover:text-[#172B3A]'
                }`}
              >
                Anamnese básica e histórico
              </button>
            </div>
          </div>

          {anamnesisSubMode === 'modelos' ? (
            <TemplateAnamnesisPanel
              patient={patient}
              preferredTargetKind="anamnese"
              headingTitle="Anamnese Estruturada por Especialidade"
              headingSubtitle="Selecione o modelo clínico adequado (Odontologia, Cirurgia Bucomaxilofacial, Implantodontia, DTM / Dor Orofacial, Pediatria, Clínica Médica ou personalizado)."
            />
          ) : (
            <AnamnesisPanel patient={patient} />
          )}
        </div>
      )}

      {currentArea === 'atendimentos' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#172B3A]">
                Consultas e atendimentos de {patient.fullName}
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Integrado diretamente à Agenda geral da clínica.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setEditingAppt(null);
                setApptModalOpen(true);
              }}
              icon={<CalendarPlus className="w-4 h-4" />}
            >
              Novo agendamento
            </Button>
          </div>

          {patientAppointments.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="w-5 h-5" />}
              title="Sem consultas ou atendimentos registrados"
              description={`Nenhum agendamento encontrado para ${patient.fullName}.`}
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F4F7FA] text-[11px] font-semibold text-[#64748B]">
                      <th className="py-3 px-4 whitespace-nowrap">Data</th>
                      <th className="py-3 px-4 whitespace-nowrap">Horário</th>
                      <th className="py-3 px-4">Profissional</th>
                      <th className="py-3 px-4">Tipo / Procedimento</th>
                      <th className="py-3 px-4">Situação</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {patientAppointments.map((appt) => {
                      const prof = profMap.get(appt.professionalId);
                      return (
                        <tr key={appt.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono tabular-nums font-medium text-[#172B3A] whitespace-nowrap">
                            {formatIsoDatePtBr(appt.date)}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-[#172B3A] whitespace-nowrap">
                            {appt.startTime} – {appt.endTime}
                          </td>
                          <td className="py-3 px-4 text-[#172B3A] whitespace-nowrap">
                            {prof?.name ?? 'Profissional'}
                          </td>
                          <td className="py-3 px-4 text-[#172B3A]">
                            <div>{APPOINTMENT_TYPE_LABELS[appt.type] ?? appt.type}</div>
                            {appt.procedureNameSnapshot && (
                              <div className="text-[11px] text-[#64748B]">
                                {appt.procedureNameSnapshot}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <AppointmentStatusIndicator status={appt.status} />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAppt(appt);
                                setApptModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-[#24677D] hover:bg-[#24677D]/10 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Editar</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {currentArea === 'exame_clinico' && (
        <div className="space-y-4">
          <div className="inline-flex items-center p-1 bg-white border border-slate-200 rounded-lg">
            <button
              type="button"
              onClick={() => setExameSubMode('sinais_vitais')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                exameSubMode === 'sinais_vitais'
                  ? 'bg-[#142D40] text-white'
                  : 'text-[#64748B] hover:text-[#172B3A]'
              }`}
            >
              Sinais vitais e antropometria ({patientVitalSigns.length})
            </button>
            <button
              type="button"
              onClick={() => setExameSubMode('fichas')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                exameSubMode === 'fichas'
                  ? 'bg-[#142D40] text-white'
                  : 'text-[#64748B] hover:text-[#172B3A]'
              }`}
            >
              Fichas de exame clínico
            </button>
          </div>

          {exameSubMode === 'sinais_vitais' ? (
            <VitalSignsPanel patient={patient} />
          ) : (
            <TemplateAnamnesisPanel
              patient={patient}
              preferredTargetKind="exame_clinico"
              headingTitle="Exame Clínico por Especialidade"
              headingSubtitle="Fichas de avaliação clínica especializada (Cirurgia Bucomaxilofacial, Implantodontia, Clínica Médica, Pediatria ou modelo personalizado)."
            />
          )}
        </div>
      )}

      {currentArea === 'odontograma' && <InteractiveOdontogram patient={patient} />}

      {currentArea === 'evolucoes' && (
        <ClinicalNotesPanel
          patient={patient}
          encounterAppointment={verifiedEncounterAppointment}
        />
      )}

      {currentArea === 'condicoes' && (
        <div className="space-y-4">
          <ClinicalAlertsPanel patient={patient} />
          {patientLegacyAnamnesis && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 text-xs">
              <h4 className="font-semibold text-[#172B3A]">
                Condições preexistentes e histórico cirúrgico (Anamnese clássica)
              </h4>
              <p className="text-[#64748B]">
                Condições preexistentes:{' '}
                <strong className="text-[#172B3A]">
                  {patientLegacyAnamnesis.preexistingConditions.status === 'informed'
                    ? patientLegacyAnamnesis.preexistingConditions.details
                    : CLINICAL_FIELD_STATUS_LABELS[
                        patientLegacyAnamnesis.preexistingConditions.status
                      ]}
                </strong>
              </p>
              <p className="text-[#64748B]">
                Histórico cirúrgico:{' '}
                <strong className="text-[#172B3A]">
                  {patientLegacyAnamnesis.surgicalHistory.status === 'informed'
                    ? patientLegacyAnamnesis.surgicalHistory.details
                    : CLINICAL_FIELD_STATUS_LABELS[patientLegacyAnamnesis.surgicalHistory.status]}
                </strong>
              </p>
            </div>
          )}
          {renderRelevantFormResponses(['condic', 'doenc', 'cirurg', 'anteced', 'sistem'])}
        </div>
      )}

      {currentArea === 'medicamentos' && (
        <div className="space-y-4">
          {(() => {
            const medAlert = resolvedAlerts.find((a) => a.category === 'medications');
            const anticoagAlert = resolvedAlerts.find((a) => a.category === 'anticoagulants');
            return (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#172B3A]">Medicamentos em uso</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-lg bg-[#F4F7FA] border border-slate-200">
                    <div className="font-semibold text-[#172B3A]">Medicamentos gerais</div>
                    <div className="text-[#64748B] mt-1">{medAlert?.statusLabel}</div>
                    {medAlert?.details && (
                      <p className="text-[#172B3A] mt-1">{medAlert.details}</p>
                    )}
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#F4F7FA] border border-slate-200">
                    <div className="font-semibold text-[#172B3A]">Uso de anticoagulantes</div>
                    <div className="text-[#64748B] mt-1">{anticoagAlert?.statusLabel}</div>
                    {anticoagAlert?.details && (
                      <p className="text-[#172B3A] mt-1">{anticoagAlert.details}</p>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
          <ClinicalAlertsPanel patient={patient} />
          {renderRelevantFormResponses(['medicam', 'anticoag'])}
        </div>
      )}

      {currentArea === 'alergias' && (
        <div className="space-y-4">
          {(() => {
            const allergyAlert = resolvedAlerts.find((a) => a.category === 'allergies');
            return (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <h3 className="text-sm font-semibold text-[#172B3A]">
                  Registro de Alergias Conhecidas
                </h3>
                <p className="text-xs text-[#64748B]">
                  Situação declarada:{' '}
                  <strong className="text-[#172B3A]">{allergyAlert?.statusLabel}</strong>
                </p>
                {allergyAlert?.details && (
                  <p className="text-xs text-[#172B3A] bg-amber-50 border border-amber-200 rounded-lg p-3">
                    {allergyAlert.details}
                  </p>
                )}
              </div>
            );
          })()}
          <ClinicalAlertsPanel patient={patient} />
          {renderRelevantFormResponses(['alerg'])}
        </div>
      )}

      {currentArea === 'planos' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#172B3A]">
                Planos de tratamento de {patient.fullName}
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Etapas sequenciais vinculáveis ao catálogo de procedimentos e à agenda.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setEditingPlan(null);
                setPlanFormOpen(true);
              }}
              icon={<ClipboardList className="w-4 h-4" />}
            >
              Novo plano de tratamento
            </Button>
          </div>

          {patientPlans.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="w-5 h-5" />}
              title="Nenhum plano de tratamento registrado"
              description={`Ainda não existem planos cadastrados para ${patient.fullName}.`}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {patientPlans.map((plan) => {
                const prof = profMap.get(plan.responsibleProfessionalId);
                const progress = computeTreatmentPlanProgress(plan.stages);
                return (
                  <div
                    key={plan.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-sm font-semibold text-[#142D40] truncate">
                          {plan.title}
                        </h4>
                        <p className="text-xs text-[#64748B] mt-0.5">
                          {plan.specialty} · {prof?.name ?? 'Profissional'}
                        </p>
                      </div>
                      <span className="text-[11px] font-medium text-[#172B3A] bg-[#F4F7FA] border border-slate-200 rounded px-2 py-0.5 shrink-0">
                        {TREATMENT_PLAN_STATUS_LABELS[plan.status] ?? plan.status}
                      </span>
                    </div>

                    <p className="text-xs text-[#172B3A] line-clamp-2">{plan.objective}</p>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#64748B]">
                        <span>
                          {progress.completedCount}/{progress.activeStagesCount} etapa(s)
                          realizada(s)
                        </span>
                        <span className="font-semibold text-[#142D40]">{progress.percent}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-[#24677D]"
                          style={{ width: `${progress.percent}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditingPlan(plan);
                          setPlanFormOpen(true);
                        }}
                      >
                        Editar
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setDetailPlan(plan)}
                      >
                        Abrir etapas
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {currentArea === 'documentos' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#172B3A]">
                Documentos Clínicos Demonstrativos
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Registros textuais demonstrativos em navegador. Não possuem assinatura digital nem
                validade legal ou regulatória.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/documentos?patientId=${patient.id}`}>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<ExternalLink className="w-3.5 h-3.5" />}
                >
                  Central de Documentos
                </Button>
              </Link>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setDocModalOpen(true)}
                icon={<FilePlus2 className="w-4 h-4" />}
              >
                Registrar documento (Demo)
              </Button>
            </div>
          </div>

          {patientDocuments.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-5 h-5" />}
              title="Nenhum documento demonstrativo registrado"
              description={`Não há documentos cadastrados para ${patient.fullName}.`}
            />
          ) : (
            <div className="space-y-3">
              {patientDocuments.map((doc) => {
                const prof = profMap.get(doc.professionalId);
                return (
                  <article
                    key={doc.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-medium text-[#24677D]">
                          {CLINICAL_DOCUMENT_TYPE_LABELS[doc.documentType]}
                        </span>
                        <h4 className="text-sm font-semibold text-[#142D40]">{doc.title}</h4>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                            doc.status === 'finalized'
                              ? 'bg-teal-50 border-teal-200 text-[#24677D]'
                              : 'bg-amber-50 border-amber-200 text-amber-800'
                          }`}
                        >
                          {doc.status === 'finalized' ? 'Finalizado (Demo)' : 'Rascunho'}
                        </span>
                        {doc.status === 'draft' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={async () => {
                              const res = await clinicService.finalizeClinicalDocument(doc.id);
                              if (res.ok) await refresh();
                            }}
                            icon={<Lock className="w-3 h-3" />}
                          >
                            Finalizar
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-[#172B3A] whitespace-pre-wrap leading-relaxed bg-[#F4F7FA] p-3 rounded-lg border border-slate-100">
                      {doc.content}
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      {prof?.name ?? 'Profissional'} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatDateTimePtBr(doc.createdAt, timezone)}
                      </span>
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {currentArea === 'anexos' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#172B3A]">
                Anexos Referenciais (Demonstrativo)
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Metadados referenciais armazenados localmente. Nenhum arquivo real é enviado a
                servidores externos e não há interpretação automatizada de imagens.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setAttDate(todayIso);
                setAttModalOpen(true);
              }}
              icon={<Paperclip className="w-4 h-4" />}
            >
              Registrar referência de anexo
            </Button>
          </div>

          {patientAttachments.length === 0 ? (
            <EmptyState
              icon={<Paperclip className="w-5 h-5" />}
              title="Nenhum anexo referencial registrado"
              description={`Sem referências de exames ou imagens cadastradas para ${patient.fullName}.`}
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
              {patientAttachments.map((att) => {
                const prof = profMap.get(att.professionalId);
                return (
                  <div key={att.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-[#F4F7FA] border border-slate-200 text-[11px] font-medium text-[#24677D]">
                          {CLINICAL_ATTACHMENT_CATEGORY_LABELS[att.category]}
                        </span>
                        <span className="text-sm font-semibold text-[#142D40]">{att.title}</span>
                      </div>
                      <p className="text-xs font-mono text-[#172B3A]">{att.fileNameDemo}</p>
                      {att.notes && <p className="text-xs text-[#64748B]">{att.notes}</p>}
                    </div>
                    <div className="text-xs text-[#64748B] sm:text-right shrink-0">
                      <div className="font-mono tabular-nums">
                        {formatIsoDatePtBr(att.recordedAt)}
                      </div>
                      <div>{prof?.name ?? 'Profissional'}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {currentArea === 'historico' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex items-start gap-2.5 text-xs text-[#64748B]">
            <ShieldAlert className="w-4 h-4 text-[#24677D] shrink-0 mt-0.5" />
            <span>
              Linha do tempo unificada exclusiva de <strong className="text-[#172B3A]">{patient.fullName}</strong>{' '}
              ({patient.internalCode}). Reúne fichas clínicas, evoluções, atendimentos, documentos e
              anexos registrados neste navegador.
            </span>
          </div>

          {unifiedTimeline.length === 0 ? (
            <EmptyState
              icon={<History className="w-5 h-5" />}
              title="Histórico clínico vazio"
              description="Nenhum evento clínico foi registrado ainda para este paciente."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
              {unifiedTimeline.map((item) => (
                <div
                  key={item.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-[#F4F7FA] border border-slate-200 text-[11px] font-medium text-[#24677D]">
                        {item.kind}
                      </span>
                      {item.statusLabel && (
                        <span className="text-[11px] text-[#64748B] font-medium">
                          · {item.statusLabel}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-[#172B3A]">{item.title}</p>
                    <p className="text-xs text-[#64748B] line-clamp-2">{item.subtitle}</p>
                    {item.linkTo && (
                      <Link
                        to={item.linkTo}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#24677D] hover:underline pt-0.5"
                      >
                        <span>{item.linkLabel ?? 'Abrir registro'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    )}
                  </div>
                  <span className="font-mono tabular-nums text-xs text-[#64748B] shrink-0">
                    {formatDateTimePtBr(item.sortKey, timezone)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Shared Modals */}
      <AppointmentFormModal
        open={apptModalOpen || Boolean(scheduleStageTarget)}
        onClose={() => {
          setApptModalOpen(false);
          setScheduleStageTarget(null);
        }}
        editingAppointment={scheduleStageTarget ? null : editingAppt}
        defaultPatientId={patient.id}
        defaultProfessionalId={
          scheduleStageTarget?.stage.professionalId ??
          scheduleStageTarget?.plan.responsibleProfessionalId
        }
        defaultProcedureId={scheduleStageTarget?.stage.procedureId}
        defaultEndTime={
          scheduleStageTarget?.stage.plannedDurationMinutes
            ? addMinutesToTime24h('09:00', scheduleStageTarget.stage.plannedDurationMinutes)
            : undefined
        }
        defaultTreatmentPlanId={scheduleStageTarget?.plan.id}
        defaultTreatmentStageId={scheduleStageTarget?.stage.id}
        defaultType={scheduleStageTarget ? 'procedimento' : undefined}
      />

      <TreatmentPlanFormModal
        open={planFormOpen}
        onClose={() => setPlanFormOpen(false)}
        editingPlan={editingPlan}
        defaultPatientId={patient.id}
      />

      <TreatmentPlanDetailModal
        plan={detailPlan}
        onClose={() => setDetailPlan(null)}
        onEdit={(p) => {
          setEditingPlan(p);
          setPlanFormOpen(true);
        }}
        onScheduleStage={(plan, stage) => {
          setDetailPlan(null);
          setScheduleStageTarget({ plan, stage });
        }}
      />

      {/* Document Modal */}
      <Modal
        open={docModalOpen}
        onClose={() => setDocModalOpen(false)}
        title="Novo documento clínico demonstrativo"
        subtitle={`Paciente: ${patient.fullName} · Sem assinatura digital ou validade jurídica`}
      >
        <div className="space-y-4">
          <SelectField
            id="doc-type"
            label="Tipo de registro demonstrativo"
            value={docType}
            onChange={(e) =>
              setDocType(e.target.value as ClinicalDocumentRecord['documentType'])
            }
          >
            {Object.entries(CLINICAL_DOCUMENT_TYPE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </SelectField>
          <InputField
            id="doc-title"
            label="Título"
            required
            placeholder="Ex.: Declaração de Comparecimento (Demo)"
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
          />
          <TextareaField
            id="doc-content"
            label="Texto demonstrativo"
            required
            rows={4}
            placeholder="Utilize exclusivamente dados fictícios..."
            value={docContent}
            onChange={(e) => setDocContent(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button variant="secondary" onClick={() => setDocModalOpen(false)} disabled={savingDoc}>
              Cancelar
            </Button>
            <Button
              variant="secondary"
              onClick={() => void handleSaveDocument(false)}
              disabled={savingDoc}
            >
              Salvar rascunho
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSaveDocument(true)}
              disabled={savingDoc}
            >
              Finalizar (Demo)
            </Button>
          </div>
        </div>
      </Modal>

      {/* Attachment Modal */}
      <Modal
        open={attModalOpen}
        onClose={() => setAttModalOpen(false)}
        title="Registrar referência de anexo (Demo)"
        subtitle={`Paciente: ${patient.fullName} · Apenas metadados fictícios locais`}
      >
        <form onSubmit={handleSaveAttachment} className="space-y-4">
          <SelectField
            id="att-category"
            label="Categoria"
            value={attCategory}
            onChange={(e) =>
              setAttCategory(e.target.value as ClinicalAttachmentRecord['category'])
            }
          >
            {Object.entries(CLINICAL_ATTACHMENT_CATEGORY_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </SelectField>
          <InputField
            id="att-title"
            label="Título descritivo"
            required
            placeholder="Ex.: Radiografia panorâmica inicial (demo)"
            value={attTitle}
            onChange={(e) => setAttTitle(e.target.value)}
          />
          <InputField
            id="att-filename"
            label="Nome de arquivo referencial (fictício)"
            required
            placeholder="Ex.: exame_demo_001.pdf"
            value={attFileName}
            onChange={(e) => setAttFileName(e.target.value)}
          />
          <InputField
            id="att-date"
            label="Data de referência"
            type="date"
            value={attDate}
            onChange={(e) => setAttDate(e.target.value)}
          />
          <TextareaField
            id="att-notes"
            label="Observações descritivas"
            rows={2}
            value={attNotes}
            onChange={(e) => setAttNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setAttModalOpen(false)}
              disabled={savingAtt}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingAtt}>
              {savingAtt ? 'Salvando...' : 'Salvar referência'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Complete Encounter Confirmation Modal (HT-DEV-CZ-I004) */}
      {verifiedEncounterAppointment && (
        <Modal
          open={confirmCompleteOpen}
          onClose={() => setConfirmCompleteOpen(false)}
          title="Concluir atendimento clínico?"
          subtitle={`${patient.fullName} · ${formatIsoDatePtBr(verifiedEncounterAppointment.date)} ${verifiedEncounterAppointment.startTime}–${verifiedEncounterAppointment.endTime}`}
          maxWidthClass="max-w-lg"
        >
          <div className="space-y-4 text-xs text-[#172B3A]">
            {encounterDocSummary && encounterDocSummary.warnings.length > 0 && (
              <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Avisos de documentação clínica pendente</span>
                </div>
                <ul className="list-disc pl-5 space-y-1 text-amber-900">
                  {encounterDocSummary.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="p-3.5 rounded-lg border border-slate-200 bg-[#F4F7FA] space-y-1.5 text-[#64748B]">
              <p className="font-semibold text-[#142D40]">Escopo desta ação:</p>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  A situação do agendamento será atualizada de{' '}
                  <strong className="text-[#172B3A]">Em atendimento</strong> para{' '}
                  <strong className="text-[#172B3A]">Concluído</strong>.
                </li>
                <li>
                  A finalização de evoluções clínicas permanece independente (rascunhos não são
                  finalizados automaticamente).
                </li>
                <li>
                  Nenhum lançamento financeiro, cobrança, baixa de estoque, conclusão de plano de
                  tratamento ou termo clínico será gerado automaticamente.
                </li>
              </ul>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setConfirmCompleteOpen(false)}
                disabled={completingEncounter}
              >
                Voltar ao prontuário
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void handleConfirmCompleteEncounter()}
                disabled={completingEncounter}
                icon={<CheckCircle2 className="w-3.5 h-3.5" />}
              >
                {completingEncounter ? 'Concluindo...' : 'Confirmar conclusão'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
