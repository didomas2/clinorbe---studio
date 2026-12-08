import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarDays,
  CalendarPlus,
  ClipboardList,
  FileHeart,
  FilePlus2,
  Mail,
  Pencil,
  Phone,
  Play,
  Stethoscope,
  User,
  Users,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { EmptyState } from '@/src/components/ui/EmptyState';
import {
  AppointmentStatusIndicator,
  PatientCompletenessIndicator,
  PatientStatusIndicator,
} from '@/src/components/ui/StatusText';
import { canViewClinicalAlerts } from '@/src/domain/anamnesisAndAlertsRules';
import {
  buildEncounterWorkspaceUrl,
  evaluateAppointmentEncounterActions,
  resolveEncounterPermissions,
} from '@/src/domain/encounterWorkflowRules';
import {
  classifyPatientAge,
  evaluatePatientRegistrationCompleteness,
} from '@/src/domain/patientValidation';
import { computeTreatmentPlanProgress } from '@/src/domain/treatmentPlanRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import {
  addMinutesToTime24h,
  calculateAgeFromBirthDate,
  formatDateTimePtBr,
  formatIsoDatePtBr,
  getTodayIsoDate,
} from '@/src/lib/date';
import {
  APPOINTMENT_TYPE_LABELS,
  CLINICAL_FIELD_STATUS_LABELS,
  CONTACT_PREFERENCE_LABELS,
  PATIENT_SEX_LABELS,
  TREATMENT_PLAN_STATUS_LABELS,
} from '@/src/lib/locale';
import { AppointmentFormModal } from '@/src/modules/appointments/AppointmentFormModal';
import { AnamnesisPanel } from '@/src/modules/clinical-records/AnamnesisPanel';
import { ClinicalAlertsPanel } from '@/src/modules/clinical-records/ClinicalAlertsPanel';
import { ClinicalNotesPanel } from '@/src/modules/clinical-records/ClinicalNotesPanel';
import {
  ClinicalWorkspaceArea,
  SharedClinicalWorkspace,
} from '@/src/modules/clinical-records/SharedClinicalWorkspace';
import { TemplateAnamnesisPanel } from '@/src/modules/clinical-records/TemplateAnamnesisPanel';
import { PatientSurgeriesTab } from '@/src/modules/surgery/PatientSurgeriesTab';
import { TreatmentPlanDetailModal } from '@/src/modules/treatment-plans/TreatmentPlanDetailModal';
import { TreatmentPlanFormModal } from '@/src/modules/treatment-plans/TreatmentPlanFormModal';
import { clinicService } from '@/src/services/clinicService';
import { Appointment, TreatmentPlan, TreatmentPlanStage } from '@/src/types/models';
import { PatientFinancialTab } from './PatientFinancialTab';
import { PatientFormModal } from './PatientFormModal';

type ProfileTab =
  | 'resumo'
  | 'prontuario'
  | 'dados'
  | 'responsaveis'
  | 'anamnese'
  | 'evolucoes'
  | 'agendamentos'
  | 'planos'
  | 'cirurgias'
  | 'financeiro';

const VALID_PROFILE_TABS: ReadonlySet<ProfileTab> = new Set([
  'resumo',
  'prontuario',
  'dados',
  'responsaveis',
  'anamnese',
  'evolucoes',
  'agendamentos',
  'planos',
  'cirurgias',
  'financeiro',
]);

const VALID_CLINICAL_AREAS: ReadonlySet<ClinicalWorkspaceArea> = new Set([
  'resumo',
  'anamnese',
  'atendimentos',
  'exame_clinico',
  'odontograma',
  'evolucoes',
  'condicoes',
  'medicamentos',
  'alergias',
  'planos',
  'documentos',
  'anexos',
  'historico',
]);

export function PatientProfilePage() {
  const { patientId } = useParams<{ patientId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, session, effectivePermissions } = useSession();
  const { showToast } = useToast();

  const tabParam = searchParams.get('tab') as ProfileTab | null;
  const areaParam = searchParams.get('area') as ClinicalWorkspaceArea | null;
  const appointmentIdParam = searchParams.get('appointmentId');
  const fromParam = searchParams.get('from');

  const initialTab: ProfileTab =
    tabParam && VALID_PROFILE_TABS.has(tabParam)
      ? tabParam
      : appointmentIdParam
        ? 'prontuario'
        : 'resumo';
  const initialClinicalArea: ClinicalWorkspaceArea =
    areaParam && VALID_CLINICAL_AREAS.has(areaParam)
      ? areaParam
      : appointmentIdParam
        ? 'evolucoes'
        : 'resumo';

  const [activeTab, setActiveTab] = useState<ProfileTab>(initialTab);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [apptModalOpen, setApptModalOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<Appointment | null>(null);
  const [triggerNewNote, setTriggerNewNote] = useState(false);
  const [startingRowApptId, setStartingRowApptId] = useState<string | null>(null);

  const [planFormOpen, setPlanFormOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<TreatmentPlan | null>(null);
  const [detailPlan, setDetailPlan] = useState<TreatmentPlan | null>(null);
  const [scheduleStageTarget, setScheduleStageTarget] = useState<{
    plan: TreatmentPlan;
    stage: TreatmentPlanStage;
  } | null>(null);

  useEffect(() => {
    if (tabParam && VALID_PROFILE_TABS.has(tabParam)) {
      setActiveTab(tabParam);
    } else if (appointmentIdParam) {
      setActiveTab('prontuario');
    }
  }, [tabParam, appointmentIdParam]);

  const patient = snapshot?.patients.find((p) => p.id === patientId);
  const encounterPerms = resolveEncounterPermissions(effectivePermissions);

  const verifiedEncounterAppointment = useMemo(() => {
    if (!snapshot || !patient || !appointmentIdParam) return null;
    const appt = snapshot.appointments.find((a) => a.id === appointmentIdParam);
    if (!appt) return null;
    if (
      appt.patientId !== patient.id ||
      appt.organizationId !== snapshot.selectedOrganizationId ||
      appt.clinicId !== snapshot.selectedClinicId ||
      appt.status === 'cancelado'
    ) {
      return null;
    }
    return appt;
  }, [snapshot, patient, appointmentIdParam]);

  const patientAppointments = useMemo(() => {
    if (!snapshot || !patient) return [];
    return snapshot.appointments
      .filter((a) => a.patientId === patient.id)
      .sort((a, b) => {
        const d = b.date.localeCompare(a.date);
        return d !== 0 ? d : b.startTime.localeCompare(a.startTime);
      });
  }, [snapshot, patient]);

  const patientNotes = useMemo(() => {
    if (!snapshot || !patient) return [];
    return snapshot.clinicalNotes
      .filter((n) => n.patientId === patient.id)
      .sort((a, b) => b.dateTime.localeCompare(a.dateTime));
  }, [snapshot, patient]);

  const patientAnamnesis = useMemo(() => {
    if (!snapshot || !patient) return undefined;
    return snapshot.medicalHistories.find((m) => m.patientId === patient.id);
  }, [snapshot, patient]);

  const patientPlans = useMemo(() => {
    if (!snapshot || !patient) return [];
    return snapshot.treatmentPlans
      .filter((tp) => tp.patientId === patient.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [snapshot, patient]);

  const patientSurgeriesCount = useMemo(() => {
    if (!snapshot || !patient) return 0;
    return (snapshot.surgicalCases ?? []).filter((c) => c.patientId === patient.id).length;
  }, [snapshot, patient]);

  const patientInsuranceLinks = useMemo(() => {
    if (!snapshot || !patient) return [];
    const opMap = new Map((snapshot.insuranceOperators ?? []).map((o) => [o.id, o]));
    const plMap = new Map((snapshot.insurancePlans ?? []).map((p) => [p.id, p]));
    const eligList = (snapshot.eligibilityVerifications ?? []).filter(
      (e) => e.patientId === patient.id
    );
    return (snapshot.patientInsurances ?? [])
      .filter((pi) => pi.patientId === patient.id)
      .map((pi) => {
        const latestElig = eligList
          .filter((e) => e.patientInsuranceId === pi.id)
          .sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt))[0];
        return {
          link: pi,
          operatorName: opMap.get(pi.operatorId)?.tradeName ?? 'Operadora',
          planName: plMap.get(pi.planId)?.name ?? 'Plano',
          latestElig,
        };
      });
  }, [snapshot, patient]);

  if (!snapshot) return null;

  if (!patient) {
    return (
      <div className="space-y-4">
        <Link
          to="/pacientes"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#24677D] hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Voltar para pacientes</span>
        </Link>
        <EmptyState
          icon={<User className="w-5 h-5" />}
          title="Paciente não encontrado"
          description="O registro solicitado não foi localizado no armazenamento demonstrativo atual."
          action={
            <Link to="/pacientes">
              <Button variant="primary" size="sm">
                Listar pacientes
              </Button>
            </Link>
          }
        />
      </div>
    );
  }

  const age = calculateAgeFromBirthDate(patient.birthDate);
  const ageInfo = classifyPatientAge(patient.birthDate);
  const completenessEval = evaluatePatientRegistrationCompleteness(patient);
  const timezone = snapshot.clinic.timezone;
  const todayIso = getTodayIsoDate(timezone);
  const profMap = new Map(snapshot.professionals.map((p) => [p.id, p]));
  const referenceProf = patient.referenceProfessionalId
    ? profMap.get(patient.referenceProfessionalId)
    : undefined;
  const acquisitionChannel = patient.acquisitionChannelId
    ? (snapshot.crmAcquisitionChannels ?? []).find((ch) => ch.id === patient.acquisitionChannelId)
    : undefined;

  const contactsList = patient.contactsGuardians ?? [];

  const upcomingAppointments = patientAppointments
    .filter((a) => a.status !== 'cancelado' && a.date >= todayIso)
    .sort((a, b) => {
      const d = a.date.localeCompare(b.date);
      return d !== 0 ? d : a.startTime.localeCompare(b.startTime);
    });
  const nextAppointment = upcomingAppointments[0];
  const lastAppointment = patientAppointments.find(
    (a) => a.status === 'concluido' || (a.status !== 'cancelado' && a.date < todayIso)
  );

  const canViewClinicalSummary = canViewClinicalAlerts(effectivePermissions);
  const canViewClinicalRecords = effectivePermissions.includes('clinical_records.view');
  const canCreateClinicalNote = effectivePermissions.includes('clinical_records.create');

  const tabs: Array<{ id: ProfileTab; label: string }> = [
    { id: 'resumo', label: 'Resumo' },
    ...(canViewClinicalRecords
      ? [{ id: 'prontuario' as const, label: 'Prontuário completo' }]
      : []),
    { id: 'dados', label: 'Cadastro' },
    {
      id: 'responsaveis',
      label: `Responsáveis e contatos (${contactsList.length || (patient.guardianName ? 1 : 0)})`,
    },
    ...(canViewClinicalRecords
      ? [
          { id: 'anamnese' as const, label: 'Anamnese' },
          { id: 'evolucoes' as const, label: `Evoluções clínicas (${patientNotes.length})` },
        ]
      : []),
    { id: 'agendamentos', label: `Agendamentos (${patientAppointments.length})` },
    { id: 'planos', label: `Planos de tratamento (${patientPlans.length})` },
    { id: 'cirurgias', label: `Cirurgias (${patientSurgeriesCount})` },
    { id: 'financeiro', label: 'Financeiro' },
  ];

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/pacientes"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#24677D] hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Voltar para pacientes</span>
        </Link>
      </div>

      {/* Patient Summary Header Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono tabular-nums text-xs font-semibold text-[#24677D]">
                {patient.internalCode}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <PatientStatusIndicator status={patient.status} />
              <PatientCompletenessIndicator completeness={completenessEval.status} />
              {patient.insuranceName && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="text-xs text-[#64748B]">{patient.insuranceName}</span>
                </>
              )}
            </div>

            <div>
              <h1 className="text-xl sm:text-2xl font-semibold text-[#142D40] tracking-tight">
                {patient.fullName}
              </h1>
              {patient.socialName && (
                <p className="text-xs text-[#24677D] mt-0.5">
                  Nome social: <span className="font-medium">{patient.socialName}</span>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#64748B]">
              <span>
                Idade:{' '}
                <strong className="font-medium text-[#172B3A]">{ageInfo.label}</strong>{' '}
                {patient.birthDate ? (
                  <>
                    (nasc.{' '}
                    <span className="font-mono tabular-nums">
                      {formatIsoDatePtBr(patient.birthDate)}
                    </span>
                    )
                  </>
                ) : (
                  <span className="text-amber-700">(data de nascimento não informada)</span>
                )}
              </span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#172B3A]">
                <Phone className="w-3.5 h-3.5 text-[#64748B]" />
                {patient.phone}
              </span>
              {patient.email && (
                <span className="inline-flex items-center gap-1 text-[#172B3A]">
                  <Mail className="w-3.5 h-3.5 text-[#64748B]" />
                  {patient.email}
                </span>
              )}
              {referenceProf && (
                <span className="inline-flex items-center gap-1 text-[#172B3A]">
                  <Stethoscope className="w-3.5 h-3.5 text-[#24677D]" />
                  Ref.: {referenceProf.name}
                </span>
              )}
            </div>

            {(patient.guardianName || patient.administrativeNotes) && (
              <div className="pt-2 text-xs text-[#64748B] space-y-1">
                {patient.guardianName && (
                  <p>
                    Responsável legal:{' '}
                    <span className="text-[#172B3A] font-medium">{patient.guardianName}</span>
                    {patient.guardianContact ? ` (${patient.guardianContact})` : ''}
                  </p>
                )}
                {patient.administrativeNotes && (
                  <p>
                    Obs. administrativa:{' '}
                    <span className="text-[#172B3A]">{patient.administrativeNotes}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Action Shortcuts */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditModalOpen(true)}
              icon={<Pencil className="w-3.5 h-3.5" />}
            >
              {completenessEval.isIncomplete ? 'Completar cadastro' : 'Editar cadastro'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setEditingAppt(null);
                setApptModalOpen(true);
              }}
              icon={<CalendarPlus className="w-3.5 h-3.5" />}
            >
              Agendar atendimento
            </Button>
            {canViewClinicalRecords && canCreateClinicalNote && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setActiveTab('evolucoes');
                  setTriggerNewNote(true);
                }}
                icon={<FilePlus2 className="w-3.5 h-3.5" />}
              >
                Registrar evolução
              </Button>
            )}
          </div>
        </div>

        {completenessEval.isIncomplete && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-medium">
                  Cadastro incompleto (status cadastral permanece{' '}
                  {patient.status === 'active' ? 'Ativo' : 'Inativo'})
                </p>
                <p className="text-amber-800">
                  Pendências: {completenessEval.missingRequiredForComplete.join('; ')}. Complete
                  este mesmo registro para preservar o código interno, agendamentos e histórico
                  clínico.
                </p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditModalOpen(true)}
              className="shrink-0"
            >
              Completar cadastro
            </Button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Seções do perfil do paciente"
          className="flex items-center gap-1 overflow-x-auto mt-6 pt-4 border-t border-slate-100"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#142D40] text-white'
                    : 'text-[#64748B] hover:text-[#172B3A] hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Tab Content */}
      {activeTab === 'resumo' && (
        <div className="space-y-6">
          {/* Quick operational indicators */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
                Próximo agendamento
              </div>
              {nextAppointment ? (
                <div>
                  <div className="text-sm font-semibold text-[#142D40] font-mono tabular-nums">
                    {formatIsoDatePtBr(nextAppointment.date)} · {nextAppointment.startTime}
                  </div>
                  <div className="text-xs text-[#64748B] truncate">
                    {APPOINTMENT_TYPE_LABELS[nextAppointment.type] ?? nextAppointment.type} ·{' '}
                    {profMap.get(nextAppointment.professionalId)?.name ?? 'Profissional'}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#64748B]">Nenhum agendamento futuro registrado.</p>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
                Último atendimento
              </div>
              {lastAppointment ? (
                <div>
                  <div className="text-sm font-semibold text-[#172B3A] font-mono tabular-nums">
                    {formatIsoDatePtBr(lastAppointment.date)} · {lastAppointment.startTime}
                  </div>
                  <div className="text-xs text-[#64748B] truncate">
                    {lastAppointment.procedureNameSnapshot ||
                      APPOINTMENT_TYPE_LABELS[lastAppointment.type] ||
                      lastAppointment.type}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#64748B]">Sem atendimentos anteriores registrados.</p>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
              <div className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wide">
                Referência e preferência
              </div>
              <div className="text-sm font-semibold text-[#172B3A] truncate">
                {referenceProf?.name ?? 'Sem profissional de referência'}
              </div>
              <div className="text-xs text-[#64748B]">
                Contato:{' '}
                {CONTACT_PREFERENCE_LABELS[patient.contactPreference ?? 'nao_informado'] ??
                  'Não informado'}
              </div>
            </div>
          </div>

          {canViewClinicalSummary && <ClinicalAlertsPanel patient={patient} compact />}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Clinical Summary Card (RBAC-protected: hidden for non-clinical administrative profiles) */}
            {canViewClinicalSummary ? (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <FileHeart className="w-4 h-4 text-[#24677D]" />
                    <h2 className="text-sm font-semibold text-[#172B3A]">Resumo clínico (Anamnese)</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('anamnese')}
                    className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
                  >
                    Abrir anamnese
                  </button>
                </div>

                {!patientAnamnesis ? (
                  <p className="text-xs text-[#64748B] py-2">
                    Ainda não há anamnese básica preenchida para este paciente.
                  </p>
                ) : (
                  <dl className="space-y-2.5 text-xs">
                    <div>
                      <dt className="font-semibold text-[#64748B]">Queixa principal</dt>
                      <dd className="text-[#172B3A] mt-0.5">
                        {patientAnamnesis.chiefComplaint.status === 'informed'
                          ? patientAnamnesis.chiefComplaint.details
                          : CLINICAL_FIELD_STATUS_LABELS[patientAnamnesis.chiefComplaint.status]}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-[#64748B]">Alergias conhecidas</dt>
                      <dd className="text-[#172B3A] mt-0.5">
                        {patientAnamnesis.allergies.status === 'informed'
                          ? patientAnamnesis.allergies.details
                          : CLINICAL_FIELD_STATUS_LABELS[patientAnamnesis.allergies.status]}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-[#64748B]">Medicamentos em uso</dt>
                      <dd className="text-[#172B3A] mt-0.5">
                        {patientAnamnesis.currentMedications.status === 'informed'
                          ? patientAnamnesis.currentMedications.details
                          : CLINICAL_FIELD_STATUS_LABELS[patientAnamnesis.currentMedications.status]}
                      </dd>
                    </div>
                  </dl>
                )}

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#64748B]">
                    Evoluções:{' '}
                    <strong className="font-mono tabular-nums text-[#172B3A]">
                      {patientNotes.length}
                    </strong>{' '}
                    · Planos ativos:{' '}
                    <strong className="font-mono tabular-nums text-[#172B3A]">
                      {
                        patientPlans.filter((tp) =>
                          ['proposto', 'aceito', 'em_andamento'].includes(tp.status)
                        ).length
                      }
                    </strong>
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab('planos')}
                      className="font-medium text-[#24677D] hover:underline cursor-pointer"
                    >
                      Ver planos
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('evolucoes')}
                      className="font-medium text-[#24677D] hover:underline cursor-pointer"
                    >
                      Ver evoluções
                    </button>
                  </div>
                </div>
              </section>
            ) : (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <div className="flex items-center gap-2">
                  <FileHeart className="w-4 h-4 text-[#64748B]" />
                  <h2 className="text-sm font-semibold text-[#172B3A]">Informações clínicas restritas</h2>
                </div>
                <p className="text-xs text-[#64748B]">
                  Alertas clínicos, anamnese e prontuário são exibidos exclusivamente para perfis
                  com permissão clínica autorizada.
                </p>
              </section>
            )}

            {/* Recent Appointments Summary Card */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-[#24677D]" />
                  <h2 className="text-sm font-semibold text-[#172B3A]">Últimos agendamentos</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('agendamentos')}
                  className="text-xs font-medium text-[#24677D] hover:underline cursor-pointer"
                >
                  Ver todos
                </button>
              </div>

              {patientAppointments.length === 0 ? (
                <p className="text-xs text-[#64748B] py-2">
                  Nenhum agendamento registrado para este paciente.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {patientAppointments.slice(0, 4).map((appt) => {
                    const prof = profMap.get(appt.professionalId);
                    return (
                      <div key={appt.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#172B3A]">
                            <span className="font-mono tabular-nums">
                              {formatIsoDatePtBr(appt.date)}
                            </span>{' '}
                            ·{' '}
                            <span className="font-mono tabular-nums">
                              {appt.startTime}–{appt.endTime}
                            </span>
                          </p>
                          <p className="text-xs text-[#64748B] truncate">
                            {appt.procedureNameSnapshot
                              ? `${appt.procedureNameSnapshot} · `
                              : ''}
                            {APPOINTMENT_TYPE_LABELS[appt.type] ?? appt.type} ·{' '}
                            {prof?.name ?? 'Profissional'}
                          </p>
                        </div>
                        <AppointmentStatusIndicator status={appt.status} />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Convênios vinculados (Pacote 018-D) */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#24677D]" />
                <h2 className="text-sm font-semibold text-[#172B3A]">
                  Convênios e elegibilidade manual ({patientInsuranceLinks.length})
                </h2>
              </div>
              <Link
                to="/convenios/beneficiarios"
                className="text-xs font-medium text-[#24677D] hover:underline"
              >
                Gerenciar em Convênios
              </Link>
            </div>
            {patientInsuranceLinks.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                Nenhum convênio vinculado no módulo de Convênios (atendimento particular).
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {patientInsuranceLinks.map(({ link, operatorName, planName, latestElig }) => (
                  <div
                    key={link.id}
                    className="p-3 rounded-lg border border-slate-200 bg-[#F4F7FA] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#142D40]">
                        {operatorName} · {planName}
                      </span>
                      <span className="text-[11px] font-medium text-[#24677D]">
                        {link.isPrimary ? 'Principal' : 'Secundário'} · {link.status}
                      </span>
                    </div>
                    <div className="text-[#64748B] font-mono tabular-nums">
                      Carteira: {link.cardNumber}
                      {link.cardExpirationDate
                        ? ` · Validade: ${formatIsoDatePtBr(link.cardExpirationDate)}`
                        : ''}
                    </div>
                    <div className="text-[#64748B]">
                      Última elegibilidade manual:{' '}
                      <strong className="text-[#172B3A]">
                        {latestElig ? latestElig.result : 'nao_verificado'}
                      </strong>
                      {latestElig?.protocolNumber ? ` (Prot. ${latestElig.protocolNumber})` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Contratos, Consentimentos e Autorizações (Pacote 019 — Parte 1/2) */}
          {(() => {
            const patientDocs = (snapshot.clinicalDocuments ?? []).filter(
              (d) => d.patientId === patient.id
            );
            const patientContracts = patientDocs.filter(
              (d) => d.category === 'service_agreement'
            );
            const patientConsents = patientDocs.filter(
              (d) =>
                d.category === 'informed_consent' ||
                d.category === 'image_use_authorization' ||
                d.category === 'administrative_authorization' ||
                d.category === 'communication_preference' ||
                d.category === 'data_processing_authorization'
            );
            return (
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-[#24677D]" />
                    <h2 className="text-sm font-semibold text-[#172B3A]">
                      Contratos ({patientContracts.length}) e Consentimentos / Autorizações (
                      {patientConsents.length})
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <Link
                      to={`/documentos/contratos?patientId=${patient.id}`}
                      className="font-medium text-[#24677D] hover:underline"
                    >
                      Gerenciar contratos
                    </Link>
                    <Link
                      to={`/documentos/consentimentos?patientId=${patient.id}`}
                      className="font-medium text-[#24677D] hover:underline"
                    >
                      Consentimentos e autorizações
                    </Link>
                    <Link
                      to={`/documentos/arquivos?patientId=${patient.id}`}
                      className="font-medium text-[#24677D] hover:underline"
                    >
                      Arquivos e exames
                    </Link>
                    <Link
                      to={`/documentos/galeria?patientId=${patient.id}`}
                      className="font-medium text-[#24677D] hover:underline"
                    >
                      Galeria de imagens
                    </Link>
                    <Link
                      to={`/documentos/assinaturas?patientId=${patient.id}`}
                      className="font-medium text-[#24677D] hover:underline"
                    >
                      Assinaturas (demo)
                    </Link>
                  </div>
                </div>
                {patientContracts.length === 0 && patientConsents.length === 0 ? (
                  <p className="text-xs text-[#64748B]">
                    Nenhum contrato ilustrativo ou termo de consentimento/autorização vinculado a
                    este paciente até o momento.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1.5">
                      <div className="font-semibold text-[#142D40]">Contratos vinculados</div>
                      {patientContracts.length === 0 ? (
                        <p className="text-[#64748B]">Nenhum contrato registrado.</p>
                      ) : (
                        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-[#F4F7FA]/50 px-3">
                          {patientContracts.slice(0, 4).map((doc) => (
                            <li key={doc.id} className="py-2 flex items-center justify-between gap-2">
                              <span className="truncate font-medium text-[#172B3A]">
                                {doc.title}
                              </span>
                              <span className="font-mono text-[11px] text-[#24677D] shrink-0">
                                {doc.status === 'draft' ? 'Rascunho' : `Finalizado v${doc.versionNumber ?? 1}`}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <div className="font-semibold text-[#142D40]">
                        Consentimentos e autorizações separadas
                      </div>
                      {patientConsents.length === 0 ? (
                        <p className="text-[#64748B]">Nenhum termo registrado.</p>
                      ) : (
                        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-[#F4F7FA]/50 px-3">
                          {patientConsents.slice(0, 4).map((doc) => (
                            <li key={doc.id} className="py-2 flex items-center justify-between gap-2">
                              <span className="truncate font-medium text-[#172B3A]">
                                {doc.title}
                              </span>
                              <span
                                className={`font-mono text-[11px] shrink-0 ${
                                  doc.revokedAt ? 'text-red-700 font-semibold' : 'text-[#24677D]'
                                }`}
                              >
                                {doc.revokedAt
                                  ? 'Revogado'
                                  : doc.status === 'draft'
                                    ? 'Rascunho'
                                    : 'Finalizado'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </section>
            );
          })()}
        </div>
      )}

      {activeTab === 'prontuario' &&
        (canViewClinicalRecords ? (
          <SharedClinicalWorkspace
            key={`${patient.id}-${verifiedEncounterAppointment?.id ?? 'free'}-${initialClinicalArea}`}
            patient={patient}
            initialArea={initialClinicalArea}
            encounterAppointment={verifiedEncounterAppointment}
            returnToAgendaUrl={fromParam === 'agenda' ? '/agenda' : '/agenda'}
          />
        ) : (
          <section className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-[#64748B]">
            Acesso restrito: seu perfil atual não possui permissão para visualizar o prontuário
            clínico deste paciente.
          </section>
        ))}

      {activeTab === 'dados' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-[#24677D]" />
              <h2 className="text-sm font-semibold text-[#172B3A]">Dados cadastrais completos</h2>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditModalOpen(true)}
              icon={<Pencil className="w-3.5 h-3.5" />}
            >
              Editar
            </Button>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 pt-5 text-sm">
            <div>
              <dt className="text-xs text-[#64748B]">Código interno</dt>
              <dd className="font-mono tabular-nums font-medium text-[#172B3A] mt-0.5">
                {patient.internalCode}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Nome completo</dt>
              <dd className="font-medium text-[#172B3A] mt-0.5">{patient.fullName}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Nome social</dt>
              <dd className="text-[#172B3A] mt-0.5">{patient.socialName || 'Não informado'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Data de nascimento / Idade</dt>
              <dd className="font-medium text-[#172B3A] mt-0.5">
                {patient.birthDate ? (
                  <>
                    <span className="font-mono tabular-nums">
                      {formatIsoDatePtBr(patient.birthDate)}
                    </span>{' '}
                    ({age?.label ?? ageInfo.label})
                  </>
                ) : (
                  <span className="text-amber-700">Não informada ({ageInfo.label})</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Sexo</dt>
              <dd className="text-[#172B3A] mt-0.5">
                {PATIENT_SEX_LABELS[patient.sex] ?? patient.sex}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Telefone principal</dt>
              <dd className="font-mono tabular-nums text-[#172B3A] mt-0.5">{patient.phone}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Telefone secundário</dt>
              <dd className="font-mono tabular-nums text-[#172B3A] mt-0.5">
                {patient.secondaryPhone || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Preferência de contato</dt>
              <dd className="text-[#172B3A] mt-0.5">
                {CONTACT_PREFERENCE_LABELS[patient.contactPreference ?? 'nao_informado'] ??
                  'Não informado'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">E-mail</dt>
              <dd className="text-[#172B3A] mt-0.5">{patient.email || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">CPF (fictício)</dt>
              <dd className="font-mono tabular-nums text-[#172B3A] mt-0.5">
                {patient.cpf || 'Não informado'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Documento adicional (fictício)</dt>
              <dd className="font-mono tabular-nums text-[#172B3A] mt-0.5">
                {patient.additionalDocument || 'Não informado'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Contato de emergência</dt>
              <dd className="text-[#172B3A] mt-0.5">{patient.emergencyContact || 'Não informado'}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-[#64748B]">Endereço</dt>
              <dd className="text-[#172B3A] mt-0.5">{patient.address || 'Não informado'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Profissional de referência</dt>
              <dd className="text-[#172B3A] mt-0.5">
                {referenceProf?.name || 'Sem profissional definido'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Convênio / Plano (informativo)</dt>
              <dd className="text-[#172B3A] mt-0.5">{patient.insuranceName || 'Não informado'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Motivo do contato</dt>
              <dd className="text-[#172B3A] mt-0.5">{patient.contactReason || 'Não informado'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Canal / Origem / Indicação</dt>
              <dd className="text-[#172B3A] mt-0.5">
                {[
                  acquisitionChannel?.name,
                  patient.origin && patient.origin !== acquisitionChannel?.name
                    ? patient.origin
                    : undefined,
                  patient.referral,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Não informado'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#64748B]">Última atualização cadastral</dt>
              <dd className="font-mono tabular-nums text-xs text-[#64748B] mt-1">
                {formatDateTimePtBr(patient.updatedAt, timezone)}
              </dd>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="text-xs text-[#64748B]">Observações administrativas</dt>
              <dd className="text-[#172B3A] mt-0.5 whitespace-pre-wrap">
                {patient.administrativeNotes || 'Nenhuma observação cadastrada.'}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {activeTab === 'responsaveis' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#24677D]" />
              <div>
                <h2 className="text-sm font-semibold text-[#172B3A]">
                  Responsáveis e contatos vinculados
                </h2>
                <p className="text-xs text-[#64748B]">
                  Separação explícita entre responsável legal, responsável financeiro e contato
                  principal.
                </p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditModalOpen(true)}
              icon={<Pencil className="w-3.5 h-3.5" />}
            >
              Gerenciar contatos
            </Button>
          </div>

          {contactsList.length === 0 && !patient.guardianName ? (
            <EmptyState
              icon={<Users className="w-5 h-5" />}
              title="Nenhum responsável ou contato adicional cadastrado"
              description="Utilize o botão acima para adicionar responsáveis legais, financeiros ou contatos principais."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {contactsList.length > 0 ? (
                contactsList.map((contact) => (
                  <div
                    key={contact.id}
                    className="p-4 rounded-xl border border-slate-200 bg-[#F4F7FA] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#172B3A]">{contact.name}</p>
                        {contact.relationship && (
                          <p className="text-xs text-[#64748B]">{contact.relationship}</p>
                        )}
                      </div>
                    </div>
                    <div className="text-xs text-[#172B3A] font-mono tabular-nums">
                      {contact.phone}
                      {contact.email && (
                        <span className="font-sans text-[#64748B] block">{contact.email}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1 text-[11px] font-medium">
                      {contact.isLegalGuardian && (
                        <span className="px-2 py-0.5 rounded border border-[#24677D]/40 bg-white text-[#142D40]">
                          Responsável legal
                        </span>
                      )}
                      {contact.isFinancialResponsible && (
                        <span className="px-2 py-0.5 rounded border border-slate-300 bg-white text-[#172B3A]">
                          Responsável financeiro
                        </span>
                      )}
                      {contact.isPrimaryContact && (
                        <span className="px-2 py-0.5 rounded border border-emerald-400 bg-emerald-50 text-emerald-900">
                          Contato principal
                        </span>
                      )}
                    </div>
                    {contact.notes && (
                      <p className="text-xs text-[#64748B] pt-1">{contact.notes}</p>
                    )}
                  </div>
                ))
              ) : (
                <div className="p-4 rounded-xl border border-slate-200 bg-[#F4F7FA] space-y-1.5">
                  <p className="text-sm font-semibold text-[#172B3A]">{patient.guardianName}</p>
                  <p className="text-xs font-mono tabular-nums text-[#64748B]">
                    {patient.guardianContact || 'Telefone não informado'}
                  </p>
                  <span className="inline-block px-2 py-0.5 rounded border border-[#24677D]/40 bg-white text-[#142D40] text-[11px] font-medium">
                    Responsável legal (registro legado)
                  </span>
                </div>
              )}
            </div>
          )}

          {patient.guardianHistory && patient.guardianHistory.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Histórico preservado de responsáveis anteriores
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Registros mantidos automaticamente sempre que há atualização nos responsáveis do
                  paciente.
                </p>
              </div>
              <div className="space-y-2.5">
                {patient.guardianHistory
                  .slice()
                  .reverse()
                  .map((hist) => (
                    <div
                      key={hist.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs space-y-1.5"
                    >
                      <div className="font-mono tabular-nums text-[11px] text-[#64748B]">
                        Alterado em {formatDateTimePtBr(hist.recordedAt, timezone)}
                      </div>
                      {hist.snapshotGuardians.length > 0 ? (
                        <ul className="space-y-1 text-[#172B3A]">
                          {hist.snapshotGuardians.map((g) => (
                            <li key={g.id}>
                              <strong>{g.name}</strong>
                              {g.relationship ? ` (${g.relationship})` : ''} —{' '}
                              <span className="font-mono tabular-nums">{g.phone}</span>
                              {g.isLegalGuardian ? ' · Resp. legal' : ''}
                              {g.isFinancialResponsible ? ' · Resp. financeiro' : ''}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[#172B3A]">
                          {hist.legacyGuardianName || 'Sem nome'} ·{' '}
                          <span className="font-mono tabular-nums">
                            {hist.legacyGuardianContact || 'Sem telefone'}
                          </span>
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </section>
      )}

      {activeTab === 'anamnese' &&
        (canViewClinicalRecords ? (
          <div className="space-y-5">
            <ClinicalAlertsPanel patient={patient} compact />
            <TemplateAnamnesisPanel patient={patient} preferredTargetKind="anamnese" />
            <AnamnesisPanel patient={patient} />
          </div>
        ) : (
          <section className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-[#64748B]">
            Acesso restrito: seu perfil atual não possui permissão para visualizar a anamnese deste
            paciente.
          </section>
        ))}

      {activeTab === 'evolucoes' &&
        (canViewClinicalRecords ? (
          <ClinicalNotesPanel
            patient={patient}
            autoOpenNew={triggerNewNote && canCreateClinicalNote}
            onAutoOpenHandled={() => setTriggerNewNote(false)}
            encounterAppointment={verifiedEncounterAppointment}
          />
        ) : (
          <section className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-[#64748B]">
            Acesso restrito: seu perfil atual não possui permissão para visualizar as evoluções
            clínicas deste paciente.
          </section>
        ))}

      {activeTab === 'agendamentos' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#172B3A]">
                Histórico e agenda do paciente
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Os agendamentos criados aqui compartilham a mesma base da Agenda geral.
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
              title="Sem agendamentos registrados"
              description={`Ainda não existem atendimentos agendados para ${patient.fullName}.`}
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setEditingAppt(null);
                    setApptModalOpen(true);
                  }}
                >
                  Agendar atendimento
                </Button>
              }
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
                      <th className="py-3 px-4">Observações</th>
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
                          <td className="py-3 px-4 text-[#172B3A] whitespace-nowrap">
                            <div>{APPOINTMENT_TYPE_LABELS[appt.type] ?? appt.type}</div>
                            {appt.procedureNameSnapshot && (
                              <div className="text-[11px] text-[#64748B]">
                                {appt.procedureNameSnapshot}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <AppointmentStatusIndicator status={appt.status} />
                              {appt.overbooking?.isOverbooking && (
                                <span className="px-1.5 py-0.5 rounded border border-amber-500 bg-amber-50 text-amber-900 text-[11px] font-medium">
                                  Encaixe
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[#64748B] max-w-[240px] truncate">
                            {appt.notes || '—'}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {(() => {
                                const rowActions = evaluateAppointmentEncounterActions(
                                  appt,
                                  encounterPerms
                                );
                                if (rowActions.canStartEncounter) {
                                  return (
                                    <button
                                      type="button"
                                      disabled={startingRowApptId === appt.id}
                                      onClick={async () => {
                                        setStartingRowApptId(appt.id);
                                        const res = await clinicService.startEncounter(appt.id, {
                                          actorUserId: session?.userId,
                                          actorProfessionalId:
                                            activeProfessional?.id ?? appt.professionalId,
                                          actorName: activeProfessional?.name,
                                          effectivePermissions,
                                        });
                                        setStartingRowApptId(null);
                                        if (!res.ok) {
                                          showToast({
                                            variant: 'error',
                                            title: 'Erro ao iniciar atendimento',
                                            description: res.error,
                                          });
                                          return;
                                        }
                                        await refresh();
                                        navigate(
                                          buildEncounterWorkspaceUrl({
                                            patientId: patient.id,
                                            appointmentId: appt.id,
                                            area: 'evolucoes',
                                            from: 'perfil',
                                          })
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#142D40] text-white hover:bg-[#142D40]/90 cursor-pointer disabled:opacity-50"
                                    >
                                      <Play className="w-3 h-3" />
                                      <span>Iniciar</span>
                                    </button>
                                  );
                                }
                                if (rowActions.canContinueEncounter) {
                                  return (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        navigate(
                                          buildEncounterWorkspaceUrl({
                                            patientId: patient.id,
                                            appointmentId: appt.id,
                                            area: 'evolucoes',
                                            from: 'perfil',
                                          })
                                        )
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#24677D] text-white hover:bg-[#24677D]/90 cursor-pointer"
                                    >
                                      <Play className="w-3 h-3" />
                                      <span>Continuar</span>
                                    </button>
                                  );
                                }
                                return null;
                              })()}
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
                            </div>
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

      {activeTab === 'planos' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#172B3A]">
                Planos de tratamento de {patient.fullName}
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Planejamento administrativo de etapas sequenciais integrado à agenda.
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
              description={`Ainda não existem planos terapêuticos vinculados a ${patient.fullName}.`}
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setEditingPlan(null);
                    setPlanFormOpen(true);
                  }}
                >
                  Cadastrar plano de tratamento
                </Button>
              }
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
                        <h3 className="text-sm font-semibold text-[#142D40] truncate">
                          {plan.title}
                        </h3>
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

      {activeTab === 'cirurgias' && (
        <PatientSurgeriesTab patient={patient} snapshot={snapshot} />
      )}

      {activeTab === 'financeiro' && <PatientFinancialTab patient={patient} />}

      {/* Modals */}
      <PatientFormModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        editingPatient={patient}
      />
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
    </div>
  );
}
