import React, { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileHeart,
  HandCoins,
  History,
  MapPin,
  Pencil,
  Play,
  Scissors,
  User,
  Video,
  XCircle,
} from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { Modal } from '@/src/components/ui/Modal';
import { AppointmentStatusIndicator } from '@/src/components/ui/StatusText';
import { resolveAppointmentLocationName } from '@/src/domain/agendaPreferencesRules';
import {
  TELECONSULTATION_HTTPS_TRUST_NOTICE,
  TELECONSULTATION_LINK_OPEN_NOTICE,
  buildTeleconsultationCopyText,
  inspectSafeTeleconsultationUrl,
  isTeleconsultationAppointment,
} from '@/src/domain/teleconsultationRules';
import {
  buildConsultationRecordUrl,
  buildEncounterWorkspaceUrl,
  evaluateAppointmentEncounterActions,
  resolveEncounterPermissions,
} from '@/src/domain/encounterWorkflowRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { formatDateTimePtBr, formatIsoDatePtBr, timeToMinutes } from '@/src/lib/date';
import {
  APPOINTMENT_TYPE_LABELS,
  OUT_OF_SCHEDULE_REASON_LABELS,
  OVERBOOKING_REASON_LABELS,
  RESCHEDULE_REASON_LABELS,
} from '@/src/lib/locale';
import { ReceivableFormModal } from '@/src/modules/finance/ReceivableFormModal';
import { SurgeryCaseFormModal } from '@/src/modules/surgery/SurgeryCaseFormModal';
import { clinicService } from '@/src/services/clinicService';
import { Appointment } from '@/src/types/models';

interface AppointmentDetailModalProps {
  appointment: Appointment | null;
  onClose: () => void;
  onEdit: (appointment: Appointment) => void;
}

export function AppointmentDetailModal({
  appointment,
  onClose,
  onEdit,
}: AppointmentDetailModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, session, effectivePermissions, hasPermission } = useSession();
  const canCancelAgenda = hasPermission('agenda.cancel');
  const canRescheduleAgenda = hasPermission('agenda.reschedule');
  const canCreateSurgicalCase = hasPermission('clinical_records.create');
  const canCreateReceivable =
    hasPermission('finance.manage_budgets') || hasPermission('finance.register_receipt');
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [receivableOpen, setReceivableOpen] = useState(false);
  const [surgeryCaseModalOpen, setSurgeryCaseModalOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [startingEncounter, setStartingEncounter] = useState(false);
  const [copiedTeleDetails, setCopiedTeleDetails] = useState(false);
  const encounterActionRef = useRef(false);

  if (!appointment || !snapshot) return null;

  const patient = snapshot.patients.find((p) => p.id === appointment.patientId);
  const professional = snapshot.professionals.find((p) => p.id === appointment.professionalId);
  const encounterPerms = resolveEncounterPermissions(effectivePermissions);
  const encounterActions = evaluateAppointmentEncounterActions(appointment, encounterPerms);
  const linkedPlan = appointment.treatmentPlanId
    ? snapshot.treatmentPlans.find((tp) => tp.id === appointment.treatmentPlanId)
    : undefined;
  const linkedStage =
    linkedPlan && appointment.treatmentStageId
      ? linkedPlan.stages.find((s) => s.id === appointment.treatmentStageId)
      : undefined;
  const linkedSurgicalCase = (snapshot.surgicalCases ?? []).find(
    (sc) => sc.linkedAppointmentId === appointment.id
  );
  const apptDurationMinutes = Math.max(
    15,
    timeToMinutes(appointment.endTime) - timeToMinutes(appointment.startTime)
  );
  const timezone = snapshot.clinic.timezone;

  const handleStartEncounter = async () => {
    if (!patient || encounterActionRef.current) return;
    encounterActionRef.current = true;
    setStartingEncounter(true);
    try {
      const res = await clinicService.startEncounter(appointment.id, {
        actorUserId: session?.userId,
        actorProfessionalId: activeProfessional?.id ?? appointment.professionalId,
        actorName: activeProfessional?.name,
        effectivePermissions,
      });
      if (!res.ok) {
        showToast({
          variant: 'error',
          title: 'Não foi possível iniciar o atendimento',
          description: res.error,
        });
        return;
      }
      await refresh();
      showToast({
        variant: 'success',
        title: 'Atendimento iniciado',
        description: `Situação atualizada para Em atendimento. Abrindo prontuário de ${patient.fullName}.`,
      });
      onClose();
      navigate(
        buildEncounterWorkspaceUrl({
          patientId: patient.id,
          appointmentId: appointment.id,
          area: 'evolucoes',
          from: 'agenda',
        })
      );
    } finally {
      setStartingEncounter(false);
      encounterActionRef.current = false;
    }
  };

  const handleContinueEncounter = () => {
    if (!patient) return;
    onClose();
    navigate(
      buildEncounterWorkspaceUrl({
        patientId: patient.id,
        appointmentId: appointment.id,
        area: 'evolucoes',
        from: 'agenda',
      })
    );
  };

  const handleOpenRecordConsultation = () => {
    if (!patient) return;
    onClose();
    navigate(
      buildConsultationRecordUrl({
        patientId: patient.id,
        from: 'agenda',
      })
    );
  };

  const handleConfirmCancel = async () => {
    setUpdating(true);
    const res = await clinicService.updateAppointment(
      appointment.id,
      {
        patientId: appointment.patientId,
        professionalId: appointment.professionalId,
        date: appointment.date,
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        type: appointment.type,
        status: 'cancelado',
        notes: appointment.notes,
        procedureId: appointment.procedureId,
        treatmentPlanId: appointment.treatmentPlanId,
        treatmentStageId: appointment.treatmentStageId,
        serviceLocationId: appointment.serviceLocationId,
        roomId: appointment.roomId,
        reservedResourceIds: appointment.reservedResourceIds,
        teamId: appointment.teamId,
        billingType: appointment.billingType,
        patientInsuranceId: appointment.patientInsuranceId,
        authorizationRequestId: appointment.authorizationRequestId,
        waitlistEntryId: appointment.waitlistEntryId,
        modality: appointment.modality,
        teleconsultation: appointment.teleconsultation,
      },
      appointment.rowVersion
    );
    setUpdating(false);
    setConfirmCancelOpen(false);

    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Erro ao cancelar agendamento',
        description: res.error,
      });
      return;
    }

    await refresh();
    showToast({
      variant: 'info',
      title: 'Agendamento cancelado',
      description: 'O horário foi liberado para novos agendamentos deste profissional.',
    });
    onClose();
  };

  const overbooking = appointment.overbooking;

  return (
    <>
      <Modal
        open={Boolean(appointment)}
        onClose={onClose}
        title="Detalhes do agendamento"
        subtitle={APPOINTMENT_TYPE_LABELS[appointment.type] ?? appointment.type}
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 text-sm font-mono tabular-nums text-[#142D40] font-semibold">
              <Calendar className="w-4 h-4 text-[#24677D]" />
              <span>{formatIsoDatePtBr(appointment.date)}</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <Clock className="w-4 h-4 text-[#24677D]" />
              <span>
                {appointment.startTime} – {appointment.endTime}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isTeleconsultationAppointment(appointment) && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-violet-300 bg-violet-50 text-violet-900 text-xs font-medium">
                  <Video className="w-3 h-3" />
                  <span>Teleconsulta</span>
                </span>
              )}
              {overbooking?.isOverbooking && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-500 bg-amber-50 text-amber-900 text-xs font-medium">
                  <AlertTriangle className="w-3 h-3" />
                  <span>Encaixe</span>
                </span>
              )}
              {appointment.outOfSchedule?.authorized && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-300 bg-slate-100 text-[#142D40] text-xs font-medium">
                  <CalendarClock className="w-3 h-3 text-[#24677D]" />
                  <span>Fora do expediente</span>
                </span>
              )}
              <AppointmentStatusIndicator status={appointment.status} />
            </div>
          </div>

          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs font-semibold text-[#64748B]">Paciente</dt>
              <dd className="mt-0.5 flex items-center justify-between gap-2">
                <span className="font-medium text-[#172B3A] flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[#64748B]" />
                  {patient ? `${patient.fullName} (${patient.internalCode})` : 'Não identificado'}
                </span>
                {patient && (
                  <Link
                    to={`/pacientes/${patient.id}`}
                    onClick={onClose}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#24677D] hover:underline shrink-0"
                  >
                    <span>Abrir perfil</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                )}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold text-[#64748B]">Profissional</dt>
              <dd className="mt-0.5 text-[#172B3A]">
                {professional
                  ? `${professional.name} · ${professional.category} (${professional.specialty})`
                  : 'Não identificado'}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold text-[#64748B]">Local de atendimento</dt>
              <dd className="mt-0.5 text-[#172B3A] inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#24677D] shrink-0" aria-hidden="true" />
                <span>
                  {resolveAppointmentLocationName({
                    appointment,
                    serviceLocations: snapshot.serviceLocations,
                    clinic: snapshot.clinic,
                  })}
                </span>
              </dd>
            </div>

            {appointment.procedureNameSnapshot && (
              <div>
                <dt className="text-xs font-semibold text-[#64748B]">
                  Procedimento registrado (snapshot histórico)
                </dt>
                <dd className="mt-0.5 text-[#172B3A]">
                  {appointment.procedureNameSnapshot}
                  {appointment.plannedDurationMinutesSnapshot ? (
                    <span className="text-xs text-[#64748B] font-mono tabular-nums ml-1.5">
                      ({appointment.plannedDurationMinutesSnapshot} min previstos)
                    </span>
                  ) : null}
                </dd>
              </div>
            )}

            {linkedPlan && (
              <div>
                <dt className="text-xs font-semibold text-[#64748B]">Plano de tratamento</dt>
                <dd className="mt-0.5 text-[#172B3A] text-xs">
                  <span className="font-medium">{linkedPlan.title}</span>
                  {linkedStage && (
                    <span className="text-[#64748B]">
                      {' '}
                      · Etapa #{linkedStage.order}: {linkedStage.title}
                    </span>
                  )}
                </dd>
              </div>
            )}

            {linkedSurgicalCase && (
              <div>
                <dt className="text-xs font-semibold text-[#64748B]">Caso cirúrgico vinculado</dt>
                <dd className="mt-0.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#172B3A]">
                    <span className="font-mono text-[#24677D]">{linkedSurgicalCase.code}</span> ·{' '}
                    {linkedSurgicalCase.primaryProcedureNameSnapshot}
                  </span>
                  <Link
                    to={`/cirurgias/caso/${linkedSurgicalCase.id}`}
                    onClick={onClose}
                    className="inline-flex items-center gap-1 font-medium text-[#24677D] hover:underline shrink-0"
                  >
                    <span>Abrir caso</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                </dd>
              </div>
            )}

            <div>
              <dt className="text-xs font-semibold text-[#64748B]">Observações</dt>
              <dd className="mt-0.5 text-[#172B3A] whitespace-pre-wrap text-xs leading-relaxed">
                {appointment.notes || 'Sem observações registradas.'}
              </dd>
            </div>
          </dl>

          {isTeleconsultationAppointment(appointment) && (() => {
            const tele = appointment.teleconsultation;
            const inspectedUrl = inspectSafeTeleconsultationUrl(tele?.meetingUrl);
            const handleCopyDetails = async () => {
              const text = buildTeleconsultationCopyText({
                appointment,
                patientName: patient?.fullName,
                professionalName: professional?.name,
                clinicName: snapshot.clinic.tradeName || snapshot.clinic.name,
              });
              try {
                if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                  await navigator.clipboard.writeText(text);
                } else {
                  const ta = document.createElement('textarea');
                  ta.value = text;
                  ta.setAttribute('readonly', 'true');
                  ta.style.position = 'fixed';
                  ta.style.opacity = '0';
                  document.body.appendChild(ta);
                  ta.select();
                  document.execCommand('copy');
                  document.body.removeChild(ta);
                }
                setCopiedTeleDetails(true);
                showToast({
                  variant: 'success',
                  title: 'Detalhes da teleconsulta copiados',
                  description:
                    'Compartilhe manualmente com o paciente. Nenhum envio automático foi realizado.',
                });
                window.setTimeout(() => setCopiedTeleDetails(false), 2500);
              } catch {
                showToast({
                  variant: 'error',
                  title: 'Não foi possível copiar automaticamente',
                  description: 'Copie o link HTTPS exibido manualmente.',
                });
              }
            };

            return (
              <div className="p-3.5 rounded-lg border border-violet-200 bg-violet-50/50 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-violet-950 inline-flex items-center gap-1.5">
                    <Video className="w-3.5 h-3.5 text-violet-700" />
                    <span>
                      Teleconsulta básica
                      {tele?.platformLabel ? ` · ${tele.platformLabel}` : ''}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleCopyDetails()}
                    icon={
                      copiedTeleDetails ? (
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )
                    }
                  >
                    {copiedTeleDetails ? 'Detalhes copiados' : 'Copiar detalhes'}
                  </Button>
                </div>

                {inspectedUrl ? (
                  <div className="space-y-2">
                    <div className="rounded-md border border-violet-200 bg-white px-2.5 py-2 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] text-[#172B3A]">
                          <span className="font-semibold text-[#64748B]">
                            Domínio real de destino:
                          </span>{' '}
                          <span
                            data-testid="teleconsultation-destination-host"
                            className="font-mono font-semibold text-violet-950 bg-violet-100/70 px-1.5 py-0.5 rounded"
                          >
                            {inspectedUrl.hostname}
                          </span>
                        </div>
                        <a
                          href={inspectedUrl.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-violet-700 text-white font-medium hover:bg-violet-800 shrink-0"
                        >
                          <span>Abrir link externo</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      <p className="font-mono text-[11px] text-[#142D40] break-all">
                        {inspectedUrl.url}
                      </p>
                    </div>
                    <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 leading-relaxed">
                      {TELECONSULTATION_HTTPS_TRUST_NOTICE}
                    </p>
                  </div>
                ) : (
                  <p className="text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                    Link de teleconsulta ausente ou rejeitado pelas regras de segurança (somente URLs
                    HTTPS externas válidas, sem credenciais, IPs literais ou hosts locais, são
                    permitidas).
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-[#172B3A]">
                  <div>
                    <span className="font-semibold text-[#64748B]">Consentimento:</span>{' '}
                    {tele?.patientConsentRecorded ? (
                      <span className="text-emerald-800 font-medium">
                        Registrado
                        {tele.patientConsentRecordedAt
                          ? ` (${formatDateTimePtBr(tele.patientConsentRecordedAt, timezone)})`
                          : ''}
                      </span>
                    ) : (
                      <span className="text-amber-800 font-medium">Pendente de registro</span>
                    )}
                    {tele?.patientConsentNotes && (
                      <p className="text-[#64748B] mt-0.5">{tele.patientConsentNotes}</p>
                    )}
                  </div>
                  <div>
                    <span className="font-semibold text-[#64748B]">Responsável participante:</span>{' '}
                    {tele?.guardianParticipation && tele.guardianName ? (
                      <span>
                        {tele.guardianName}
                        {tele.guardianRelationship ? ` (${tele.guardianRelationship})` : ''}
                      </span>
                    ) : (
                      <span className="text-[#64748B]">Não informado</span>
                    )}
                  </div>
                </div>

                {tele?.notes && (
                  <p className="text-[11px] text-[#172B3A] whitespace-pre-wrap">
                    <span className="font-semibold text-[#64748B]">Orientações:</span> {tele.notes}
                  </p>
                )}

                <p className="text-[11px] text-[#64748B]">{TELECONSULTATION_LINK_OPEN_NOTICE}</p>
              </div>
            );
          })()}

          {overbooking?.isOverbooking && (
            <div className="p-3.5 rounded-lg border border-amber-400 bg-amber-50/70 space-y-1.5 text-xs">
              <p className="font-semibold text-amber-950">
                Registro de encaixe (ambiente demonstrativo)
              </p>
              <p className="text-amber-900">
                <span className="font-medium">Motivo:</span>{' '}
                {OVERBOOKING_REASON_LABELS[overbooking.reason] ?? overbooking.reason}
              </p>
              {overbooking.justification && (
                <p className="text-amber-900">
                  <span className="font-medium">Justificativa:</span> {overbooking.justification}
                </p>
              )}
              {overbooking.patientConflictJustification && (
                <p className="text-amber-900">
                  <span className="font-medium">Justificativa de simultaneidade do paciente:</span>{' '}
                  {overbooking.patientConflictJustification}
                </p>
              )}
              <p className="text-amber-900">
                <span className="font-medium">Autorizado por:</span>{' '}
                {overbooking.authorizedByName ?? overbooking.authorizedByUserId} em{' '}
                <span className="font-mono tabular-nums">
                  {formatDateTimePtBr(overbooking.authorizedAt, timezone)}
                </span>
              </p>
              <p className="text-[11px] text-amber-800 pt-1">
                Autorização demonstrativa local — não representa controle seguro de permissões ou
                auditoria de produção.
              </p>
            </div>
          )}

          {appointment.outOfSchedule?.authorized && (
            <div className="p-3.5 rounded-lg border border-slate-300 bg-[#F4F7FA] space-y-1.5 text-xs">
              <p className="font-semibold text-[#142D40] flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-[#24677D]" />
                <span>Atendimento excepcional fora do expediente</span>
              </p>
              <p className="text-[#172B3A]">
                <span className="font-medium">Motivo:</span>{' '}
                {OUT_OF_SCHEDULE_REASON_LABELS[appointment.outOfSchedule.reason] ??
                  appointment.outOfSchedule.reason}
              </p>
              {appointment.outOfSchedule.justification && (
                <p className="text-[#172B3A]">
                  <span className="font-medium">Justificativa:</span>{' '}
                  {appointment.outOfSchedule.justification}
                </p>
              )}
              <p className="text-[#64748B]">{appointment.outOfSchedule.outOfScheduleSummary}</p>
              <p className="text-[#64748B]">
                <span className="font-medium text-[#172B3A]">Autorizado por:</span>{' '}
                {appointment.outOfSchedule.authorizedByName ??
                  appointment.outOfSchedule.authorizedByUserId}{' '}
                em{' '}
                <span className="font-mono tabular-nums">
                  {formatDateTimePtBr(appointment.outOfSchedule.authorizedAt, timezone)}
                </span>
              </p>
            </div>
          )}

          {appointment.flexibleBlockException?.authorized && (
            <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50/60 space-y-1 text-xs">
              <p className="font-semibold text-amber-950">
                Exceção em bloqueio flexível
              </p>
              <p className="text-amber-900">
                <span className="font-medium">Justificativa:</span>{' '}
                {appointment.flexibleBlockException.justification}
              </p>
              <p className="text-amber-900">
                <span className="font-medium">Autorizado por:</span>{' '}
                {appointment.flexibleBlockException.authorizedByName ??
                  appointment.flexibleBlockException.authorizedByUserId}{' '}
                em{' '}
                <span className="font-mono tabular-nums">
                  {formatDateTimePtBr(appointment.flexibleBlockException.authorizedAt, timezone)}
                </span>
              </p>
            </div>
          )}

          {appointment.rescheduleHistory && appointment.rescheduleHistory.length > 0 && (
            <div className="p-3.5 rounded-lg border border-slate-200 bg-[#F4F7FA] space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-[#142D40]">
                <History className="w-3.5 h-3.5 text-[#24677D]" />
                <span>
                  Histórico de reagendamentos ({appointment.rescheduleHistory.length})
                </span>
              </div>
              <div className="space-y-2 max-h-36 overflow-y-auto divide-y divide-slate-200/80">
                {[...appointment.rescheduleHistory].reverse().map((entry) => {
                  const prevProf = snapshot.professionals.find(
                    (p) => p.id === entry.previousProfessionalId
                  );
                  const nextProf = snapshot.professionals.find(
                    (p) => p.id === entry.newProfessionalId
                  );
                  const profChanged = entry.previousProfessionalId !== entry.newProfessionalId;
                  return (
                    <div key={entry.id} className="pt-2 first:pt-0 space-y-0.5 text-[11px]">
                      <div className="font-mono tabular-nums text-[#172B3A] font-medium">
                        {formatIsoDatePtBr(entry.previousDate)} {entry.previousStartTime}–
                        {entry.previousEndTime} → {formatIsoDatePtBr(entry.newDate)}{' '}
                        {entry.newStartTime}–{entry.newEndTime}
                      </div>
                      {profChanged && (
                        <div className="text-[#142D40]">
                          Profissional: {prevProf?.name ?? 'Anterior'} →{' '}
                          {nextProf?.name ?? 'Novo'}
                        </div>
                      )}
                      <div className="text-[#64748B]">
                        Motivo:{' '}
                        {entry.reason
                          ? RESCHEDULE_REASON_LABELS[entry.reason] ?? entry.reason
                          : 'Não informado'}{' '}
                        · Drag and drop · {entry.changedByName ?? entry.changedByUserId} em{' '}
                        <span className="font-mono tabular-nums">
                          {formatDateTimePtBr(entry.changedAt, timezone)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-[#64748B] pt-0.5">
                Histórico demonstrativo local — não representa auditoria segura de produção.
              </p>
            </div>
          )}

          {(appointment.encounterStartedAt || appointment.encounterCompletedAt) && (
            <div className="p-3 rounded-lg border border-slate-200 bg-[#F4F7FA] space-y-1 text-xs">
              <div className="font-semibold text-[#142D40]">Registro do atendimento</div>
              {appointment.encounterStartedAt && (
                <p className="text-[#64748B]">
                  Iniciado em:{' '}
                  <span className="font-mono tabular-nums text-[#172B3A]">
                    {formatDateTimePtBr(appointment.encounterStartedAt, timezone)}
                  </span>
                </p>
              )}
              {appointment.encounterCompletedAt && (
                <p className="text-[#64748B]">
                  Concluído em:{' '}
                  <span className="font-mono tabular-nums text-[#172B3A]">
                    {formatDateTimePtBr(appointment.encounterCompletedAt, timezone)}
                  </span>
                </p>
              )}
            </div>
          )}

          {/* Fluxo Agenda -> Prontuário (HT-DEV-CZ-I004) */}
          {encounterPerms.canViewClinicalRecords && patient && (
            <div className="p-3.5 rounded-lg border border-[#24677D]/30 bg-[#F4F7FA] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#142D40] inline-flex items-center gap-1.5">
                  <FileHeart className="w-3.5 h-3.5 text-[#24677D]" />
                  <span>Fluxo clínico do atendimento</span>
                </span>
                {appointment.status === 'cancelado' && (
                  <span className="text-[11px] text-red-700 font-medium">
                    Bloqueado (cancelado)
                  </span>
                )}
              </div>

              {appointment.status === 'cancelado' ? (
                <p className="text-xs text-[#64748B]">
                  Agendamentos cancelados não podem iniciar atendimento clínico nem receber
                  vínculo de novas evoluções.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {encounterActions.canStartEncounter && (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={startingEncounter}
                      onClick={() => void handleStartEncounter()}
                      icon={<Play className="w-3.5 h-3.5" />}
                    >
                      {startingEncounter ? 'Iniciando...' : 'Iniciar atendimento'}
                    </Button>
                  )}
                  {encounterActions.canContinueEncounter && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleContinueEncounter}
                      icon={<Play className="w-3.5 h-3.5" />}
                    >
                      Continuar atendimento
                    </Button>
                  )}
                  {encounterActions.canOpenClinicalRecord && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleOpenRecordConsultation}
                      icon={<FileHeart className="w-3.5 h-3.5" />}
                    >
                      Abrir prontuário
                    </Button>
                  )}
                </div>
              )}

              {encounterActions.canOpenClinicalRecord && (
                <p className="text-[11px] text-[#64748B]">
                  &quot;Abrir prontuário&quot; consulta o prontuário sem alterar a situação do
                  agendamento.
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-slate-200">
            {appointment.status !== 'cancelado' ? (
              canCancelAgenda ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setConfirmCancelOpen(true)}
                  icon={<XCircle className="w-3.5 h-3.5" />}
                >
                  Cancelar agendamento
                </Button>
              ) : (
                <span className="text-xs text-[#64748B]">
                  Visualização somente leitura da agenda.
                </span>
              )
            ) : (
              <span className="text-xs text-[#64748B]">Este agendamento já está cancelado.</span>
            )}

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              {appointment.status !== 'cancelado' && !linkedSurgicalCase && canCreateSurgicalCase && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setSurgeryCaseModalOpen(true)}
                  icon={<Scissors className="w-3.5 h-3.5" />}
                >
                  Criar caso cirúrgico
                </Button>
              )}
              {appointment.status !== 'cancelado' && canCreateReceivable && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setReceivableOpen(true)}
                  icon={<HandCoins className="w-3.5 h-3.5" />}
                >
                  Gerar conta a receber
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={onClose}>
                Fechar
              </Button>
              {canRescheduleAgenda && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onEdit(appointment);
                  }}
                  icon={<Pencil className="w-3.5 h-3.5" />}
                >
                  Editar
                </Button>
              )}
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmCancelOpen}
        onClose={() => setConfirmCancelOpen(false)}
        onConfirm={() => void handleConfirmCancel()}
        title="Confirmar cancelamento do agendamento?"
        description={`O atendimento de ${patient?.fullName ?? 'paciente'} em ${formatIsoDatePtBr(appointment.date)} às ${appointment.startTime} será marcado como cancelado.`}
        confirmLabel="Cancelar atendimento"
        variant="danger"
        loading={updating}
      />

      <ReceivableFormModal
        open={receivableOpen}
        onClose={() => setReceivableOpen(false)}
        prefill={{
          origin: 'atendimento',
          patientId: appointment.patientId,
          professionalId: appointment.professionalId,
          appointmentId: appointment.id,
          treatmentPlanId: appointment.treatmentPlanId,
          procedureId: appointment.procedureId,
          procedureNameSnapshot: appointment.procedureNameSnapshot,
          description:
            appointment.procedureNameSnapshot ||
            `${APPOINTMENT_TYPE_LABELS[appointment.type] ?? appointment.type} (${formatIsoDatePtBr(appointment.date)})`,
        }}
      />
      <SurgeryCaseFormModal
        open={surgeryCaseModalOpen}
        onClose={() => setSurgeryCaseModalOpen(false)}
        defaultPatientId={appointment.patientId}
        defaultProfessionalId={appointment.professionalId}
        defaultProcedureId={appointment.procedureId}
        defaultProcedureName={appointment.procedureNameSnapshot}
        defaultDate={appointment.date}
        defaultStartTime={appointment.startTime}
        defaultDurationMinutes={apptDurationMinutes}
        defaultAppointmentId={appointment.id}
        defaultTreatmentPlanId={appointment.treatmentPlanId}
        defaultTreatmentStageId={appointment.treatmentStageId}
      />
    </>
  );
}
