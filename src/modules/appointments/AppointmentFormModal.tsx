import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Video, Zap } from 'lucide-react';
import { useSession } from '@/src/app/SessionContext';
import { useToast } from '@/src/app/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { InputField, SelectField, TextareaField } from '@/src/components/ui/FormFields';
import { Modal } from '@/src/components/ui/Modal';
import { resolveAuthorizedServiceLocations } from '@/src/domain/agendaPreferencesRules';
import {
  classifyPatientAge,
  evaluatePatientRegistrationCompleteness,
  matchesPatientSearch,
  normalizeDigits,
  PatientInput,
} from '@/src/domain/patientValidation';
import {
  AppointmentInput,
  validateAppointmentInput,
} from '@/src/domain/appointmentRules';
import {
  INCOMPATIBLE_TELECONSULTATION_APPOINTMENT_TYPES,
  TELECONSULTATION_HTTPS_TRUST_NOTICE,
  TELECONSULTATION_SCOPE_DISCLAIMER,
  inspectSafeTeleconsultationUrl,
  resolveAppointmentModality,
} from '@/src/domain/teleconsultationRules';
import { OutOfScheduleConfirmationInput } from '@/src/domain/availabilityRules';
import { useClinicData } from '@/src/hooks/useClinicData';
import { addMinutesToTime24h, getTodayIsoDate, isValidTime24h } from '@/src/lib/date';
import {
  APPOINTMENT_MODALITY_LABELS,
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TYPE_LABELS,
  PROCEDURE_CLASSIFICATION_LABELS,
} from '@/src/lib/locale';
import { isBackendPersistenceMode } from '@/src/lib/persistenceMode';
import { clinicService } from '@/src/services/clinicService';
import {
  Appointment,
  AppointmentBillingType,
  AppointmentConflictDetail,
  AppointmentModality,
  AppointmentStatus,
  AppointmentType,
  OutOfScheduleDetail,
  Patient,
  ScheduleBlockConflictDetail,
} from '@/src/types/models';
import { PatientFormModal } from '@/src/modules/patients/PatientFormModal';
import { FlexibleBlockConfirmModal } from './FlexibleBlockConfirmModal';
import {
  OutOfScheduleConfirmModal,
  OutOfScheduleConfirmationPayload,
} from './OutOfScheduleConfirmModal';
import {
  OverbookingConfirmModal,
  OverbookingConfirmationPayload,
} from './OverbookingConfirmModal';

interface AppointmentFormModalProps {
  open: boolean;
  onClose: () => void;
  editingAppointment?: Appointment | null;
  defaultPatientId?: string;
  defaultProfessionalId?: string;
  defaultDate?: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
  defaultType?: AppointmentType;
  defaultWaitlistEntryId?: string;
  defaultProcedureId?: string;
  defaultTreatmentPlanId?: string;
  defaultTreatmentStageId?: string;
  defaultServiceLocationId?: string;
  onSaved?: (appointment: Appointment) => void;
}

export function AppointmentFormModal({
  open,
  onClose,
  editingAppointment,
  defaultPatientId,
  defaultProfessionalId,
  defaultDate,
  defaultStartTime,
  defaultEndTime,
  defaultType,
  defaultWaitlistEntryId,
  defaultProcedureId,
  defaultTreatmentPlanId,
  defaultTreatmentStageId,
  defaultServiceLocationId,
  onSaved,
}: AppointmentFormModalProps) {
  const { snapshot, refresh } = useClinicData();
  const { activeProfessional, session } = useSession();
  const { showToast } = useToast();

  const [form, setForm] = useState<AppointmentInput>({
    patientId: '',
    professionalId: '',
    date: getTodayIsoDate(),
    startTime: '09:00',
    endTime: '09:45',
    type: 'consulta',
    modality: 'presencial',
    status: 'agendado',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const [overbookingOpen, setOverbookingOpen] = useState(false);
  const [pendingProfConflicts, setPendingProfConflicts] = useState<AppointmentConflictDetail[]>([]);
  const [pendingPatientConflicts, setPendingPatientConflicts] = useState<
    AppointmentConflictDetail[]
  >([]);
  const [outOfScheduleOpen, setOutOfScheduleOpen] = useState(false);
  const [pendingOutOfScheduleDetail, setPendingOutOfScheduleDetail] =
    useState<OutOfScheduleDetail | null>(null);
  const [confirmedOutOfSchedule, setConfirmedOutOfSchedule] = useState<
    OutOfScheduleConfirmationInput | undefined
  >(undefined);
  const [confirmedOverbooking, setConfirmedOverbooking] = useState<
    AppointmentInput['overbookingConfirmation'] | undefined
  >(undefined);
  const [flexibleBlockOpen, setFlexibleBlockOpen] = useState(false);
  const [pendingFlexBlocks, setPendingFlexBlocks] = useState<ScheduleBlockConflictDetail[]>([]);
  const [confirmedFlexibleBlock, setConfirmedFlexibleBlock] = useState<
    AppointmentInput['flexibleBlockExceptionConfirmation'] | undefined
  >(undefined);
  const [restrictiveBlockList, setRestrictiveBlockList] = useState<ScheduleBlockConflictDetail[]>(
    []
  );

  const [reactivatingPatient, setReactivatingPatient] = useState(false);
  const [quickPatientOpen, setQuickPatientOpen] = useState(false);
  const [patientSearchQuery, setPatientSearchQuery] = useState('');
  const [remotePatientResults, setRemotePatientResults] = useState<Patient[] | null>(null);
  const [searchingRemotePatients, setSearchingRemotePatients] = useState(false);
  const [selectedPatientFallback, setSelectedPatientFallback] = useState<Patient | null>(null);
  const backendMode = isBackendPersistenceMode();

  useEffect(() => {
    if (!open || !backendMode) {
      setRemotePatientResults(null);
      return;
    }
    let cancelled = false;
    setSearchingRemotePatients(true);
    const timer = setTimeout(() => {
      void clinicService
        .queryPatients({
          search: patientSearchQuery.trim() || undefined,
          page: 1,
          pageSize: 25,
          status: 'all',
          sortBy: 'full_name',
          sortOrder: 'asc',
        })
        .then((res) => {
          if (cancelled) return;
          setSearchingRemotePatients(false);
          if (res.ok && res.data) {
            setRemotePatientResults(res.data.items);
          }
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, backendMode, patientSearchQuery]);

  useEffect(() => {
    if (!open || !form.patientId) {
      setSelectedPatientFallback(null);
      return;
    }
    const alreadyKnown = (remotePatientResults ?? snapshot?.patients ?? []).some(
      (p) => p.id === form.patientId
    );
    if (alreadyKnown) {
      if (selectedPatientFallback && selectedPatientFallback.id !== form.patientId) {
        setSelectedPatientFallback(null);
      }
      return;
    }
    if (!backendMode) return;
    let cancelled = false;
    void clinicService.getPatientById(form.patientId).then((res) => {
      if (!cancelled && res.ok && res.data) {
        setSelectedPatientFallback(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, backendMode, form.patientId, remotePatientResults, snapshot?.patients, selectedPatientFallback]);

  const basePatients = remotePatientResults ?? snapshot?.patients ?? [];
  const mergedPatients =
    selectedPatientFallback && !basePatients.some((p) => p.id === selectedPatientFallback.id)
      ? [selectedPatientFallback, ...basePatients]
      : basePatients;

  const allSortedPatients = useMemo(
    () =>
      [...mergedPatients].sort((a, b) => {
        if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
        return a.fullName.localeCompare(b.fullName, 'pt-BR');
      }),
    [mergedPatients]
  );

  const selectablePatients = useMemo(() => {
    const query = patientSearchQuery.trim();
    if (!query || backendMode) return allSortedPatients;
    return allSortedPatients.filter(
      (patient) => patient.id === form.patientId || matchesPatientSearch(patient, query)
    );
  }, [allSortedPatients, patientSearchQuery, backendMode, form.patientId]);

  const matchingPatientsCount = useMemo(() => {
    const query = patientSearchQuery.trim();
    if (!query) return allSortedPatients.length;
    if (backendMode) return allSortedPatients.length;
    return allSortedPatients.filter((patient) => matchesPatientSearch(patient, query)).length;
  }, [allSortedPatients, patientSearchQuery, backendMode]);

  const quickPatientPrefill = useMemo<Partial<PatientInput> | undefined>(() => {
    const query = patientSearchQuery.trim();
    if (!query || matchingPatientsCount > 0) return undefined;
    const digits = normalizeDigits(query);
    if (digits.length >= 10 && digits.length <= 13 && /^[\d\s()+-]+$/.test(query)) {
      return { phone: query };
    }
    if (query.length >= 3 && !/^PAC-/i.test(query) && !/^\d+$/.test(query)) {
      return { fullName: query };
    }
    return undefined;
  }, [patientSearchQuery, matchingPatientsCount]);

  const selectedPatient = allSortedPatients.find((p) => p.id === form.patientId);
  const isSelectedPatientInactive =
    Boolean(selectedPatient && selectedPatient.status === 'inactive') &&
    form.status !== 'cancelado';

  const professionals = snapshot?.professionals ?? [];

  const selectableProcedures = (snapshot?.procedures ?? [])
    .filter((p) => p.active || p.id === editingAppointment?.procedureId)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const selectedProcedure = form.procedureId
    ? (snapshot?.procedures ?? []).find((p) => p.id === form.procedureId)
    : undefined;

  const activeServiceLocations = snapshot
    ? resolveAuthorizedServiceLocations({
        serviceLocations: snapshot.serviceLocations,
        organizationId: snapshot.selectedOrganizationId,
        clinicId: snapshot.selectedClinicId,
        includeInactive: false,
      })
    : [];
  const editingHistoricalLocation =
    editingAppointment?.serviceLocationId &&
    !activeServiceLocations.some((l) => l.id === editingAppointment.serviceLocationId)
      ? (snapshot?.serviceLocations ?? []).find(
          (l) =>
            l.id === editingAppointment.serviceLocationId &&
            l.organizationId === editingAppointment.organizationId
        )
      : undefined;
  const selectableRooms = (snapshot?.careRooms ?? []).filter(
    (r) =>
      r.active &&
      (!form.serviceLocationId || r.serviceLocationId === form.serviceLocationId)
  );
  const patientInsurances = (snapshot?.patientInsurances ?? []).filter(
    (pi) => pi.patientId === form.patientId && pi.status === 'ativo'
  );
  const operatorMap = new Map(
    (snapshot?.insuranceOperators ?? []).map((op) => [op.id, op.tradeName])
  );
  const planMap = new Map((snapshot?.insurancePlans ?? []).map((pl) => [pl.id, pl.name]));

  useEffect(() => {
    if (!open || !snapshot) return;
    setErrors({});
    setOverbookingOpen(false);
    setPendingProfConflicts([]);
    setPendingPatientConflicts([]);
    setOutOfScheduleOpen(false);
    setPendingOutOfScheduleDetail(null);
    setConfirmedOutOfSchedule(undefined);
    setConfirmedOverbooking(undefined);
    setFlexibleBlockOpen(false);
    setPendingFlexBlocks([]);
    setConfirmedFlexibleBlock(undefined);
    setRestrictiveBlockList([]);
    setQuickPatientOpen(false);
    setPatientSearchQuery('');

    if (editingAppointment) {
      const resolvedMod = resolveAppointmentModality(editingAppointment);
      setForm({
        patientId: editingAppointment.patientId,
        professionalId: editingAppointment.professionalId,
        date: editingAppointment.date,
        startTime: editingAppointment.startTime,
        endTime: editingAppointment.endTime,
        type: editingAppointment.type,
        modality: resolvedMod,
        teleconsultation: editingAppointment.teleconsultation
          ? { ...editingAppointment.teleconsultation }
          : resolvedMod === 'teleconsulta'
            ? {
                meetingUrl: '',
                patientConsentRecorded: false,
                guardianParticipation: false,
              }
            : undefined,
        status: editingAppointment.status,
        notes: editingAppointment.notes,
        procedureId: editingAppointment.procedureId,
        waitlistEntryId: editingAppointment.waitlistEntryId,
        treatmentPlanId: editingAppointment.treatmentPlanId,
        treatmentStageId: editingAppointment.treatmentStageId,
        serviceLocationId: editingAppointment.serviceLocationId,
        roomId: editingAppointment.roomId,
        reservedResourceIds: editingAppointment.reservedResourceIds,
        billingType: editingAppointment.billingType ?? 'particular',
        patientInsuranceId: editingAppointment.patientInsuranceId,
        authorizationRequestId: editingAppointment.authorizationRequestId,
      });
    } else {
      const start = defaultStartTime ?? '09:00';
      const defaultProc = defaultProcedureId
        ? snapshot.procedures.find((p) => p.id === defaultProcedureId)
        : undefined;
      const computedEnd =
        defaultEndTime ??
        (defaultProc && isValidTime24h(start)
          ? addMinutesToTime24h(start, defaultProc.defaultDurationMinutes)
          : '09:45');
      const initialType = defaultType ?? 'consulta';
      const initialModality: AppointmentModality =
        initialType === 'teleconsulta' ? 'teleconsulta' : 'presencial';

      // Nunca seleciona automaticamente um paciente não relacionado ao abrir novo agendamento
      setForm({
        patientId: defaultPatientId ?? '',
        professionalId:
          defaultProfessionalId !== undefined
            ? defaultProfessionalId
            : activeProfessional?.id ?? professionals[0]?.id ?? '',
        date: defaultDate ?? getTodayIsoDate(snapshot.clinic.timezone),
        startTime: start,
        endTime: computedEnd,
        type: initialType,
        modality: initialModality,
        teleconsultation:
          initialModality === 'teleconsulta'
            ? {
                meetingUrl: '',
                patientConsentRecorded: false,
                guardianParticipation: false,
              }
            : undefined,
        status: 'agendado',
        notes: '',
        procedureId: defaultProcedureId || undefined,
        waitlistEntryId: defaultWaitlistEntryId,
        treatmentPlanId: defaultTreatmentPlanId || undefined,
        treatmentStageId: defaultTreatmentStageId || undefined,
        serviceLocationId:
          defaultServiceLocationId &&
          activeServiceLocations.some((l) => l.id === defaultServiceLocationId)
            ? defaultServiceLocationId
            : undefined,
        roomId: undefined,
        billingType: 'particular',
        patientInsuranceId: undefined,
        authorizationRequestId: undefined,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    editingAppointment,
    defaultPatientId,
    defaultProfessionalId,
    defaultDate,
    defaultStartTime,
    defaultEndTime,
    defaultType,
    defaultWaitlistEntryId,
    defaultProcedureId,
    defaultTreatmentPlanId,
    defaultTreatmentStageId,
    defaultServiceLocationId,
  ]);

  const updateFormField = <K extends keyof AppointmentInput>(
    key: K,
    value: AppointmentInput[K]
  ) => {
    const nextForm = { ...form, [key]: value };
    setForm(nextForm);

    // Changing schedule parameters invalidates any prior authorization snapshots
    setOverbookingOpen(false);
    setPendingProfConflicts([]);
    setPendingPatientConflicts([]);
    setOutOfScheduleOpen(false);
    setPendingOutOfScheduleDetail(null);
    setConfirmedOutOfSchedule(undefined);
    setConfirmedOverbooking(undefined);
    setFlexibleBlockOpen(false);
    setPendingFlexBlocks([]);
    setConfirmedFlexibleBlock(undefined);
    setRestrictiveBlockList([]);

    if (!snapshot) return;
    if (
      errors[key] ||
      (key === 'startTime' && errors.endTime) ||
      errors.conflict ||
      errors.outOfSchedule ||
      errors.scheduleBlock ||
      errors.flexibleBlock
    ) {
      const validation = validateAppointmentInput(
        nextForm,
        snapshot.appointments,
        editingAppointment?.id,
        {
          organizationId: editingAppointment?.organizationId ?? snapshot.selectedOrganizationId,
          timezone: snapshot.clinic.timezone,
          patients: snapshot.patients,
          professionals: snapshot.professionals,
          availabilities: snapshot.professionalAvailabilities,
          scheduleBlocks: snapshot.scheduleBlocks,
        }
      );
      setErrors((prev) => ({
        ...prev,
        [key]: validation.errors[key] ?? '',
        endTime:
          key === 'startTime' || key === 'endTime'
            ? validation.errors.endTime ?? ''
            : prev.endTime,
        conflict: '',
        outOfSchedule: '',
        scheduleBlock: '',
        flexibleBlock: '',
      }));
    }
  };

  const handleProcedureChange = (nextProcId: string) => {
    const proc = nextProcId
      ? (snapshot?.procedures ?? []).find((p) => p.id === nextProcId)
      : undefined;
    const nextEndTime =
      proc && isValidTime24h(form.startTime)
        ? addMinutesToTime24h(form.startTime, proc.defaultDurationMinutes)
        : form.endTime;

    // Preserves AppointmentType while applying suggested catalog duration as an editable default
    setForm((prev) => ({
      ...prev,
      procedureId: nextProcId || undefined,
      endTime: nextEndTime,
    }));
    setOverbookingOpen(false);
    setPendingProfConflicts([]);
    setPendingPatientConflicts([]);
    setOutOfScheduleOpen(false);
    setPendingOutOfScheduleDetail(null);
    setConfirmedOutOfSchedule(undefined);
    setConfirmedOverbooking(undefined);
    setFlexibleBlockOpen(false);
    setPendingFlexBlocks([]);
    setConfirmedFlexibleBlock(undefined);
    setRestrictiveBlockList([]);
  };

  const executeSave = async (inputPayload: AppointmentInput) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = editingAppointment
        ? await clinicService.updateAppointment(
            editingAppointment.id,
            inputPayload,
            editingAppointment.rowVersion
          )
        : await clinicService.createAppointment(inputPayload);

      if (!res.ok || !res.data) {
        if (res.hasRestrictiveBlockConflict) {
          setRestrictiveBlockList(
            (res.scheduleBlockConflicts ?? []).filter((b) => b.modality === 'restritivo')
          );
          setErrors((prev) => ({
            ...prev,
            scheduleBlock: res.error ?? 'Horário bloqueado por bloqueio restritivo.',
          }));
          return;
        }

        if (
          (res.conflictDetails && res.conflictDetails.length > 0) ||
          (res.patientConflictDetails && res.patientConflictDetails.length > 0)
        ) {
          setPendingProfConflicts(res.conflictDetails ?? []);
          setPendingPatientConflicts(res.patientConflictDetails ?? []);
          setOverbookingOpen(true);
          return;
        }

        if (res.outOfScheduleDetail) {
          setPendingOutOfScheduleDetail(res.outOfScheduleDetail);
          setOutOfScheduleOpen(true);
          return;
        }

        showToast({
          variant: 'error',
          title: 'Não foi possível salvar agendamento',
          description: res.error,
        });
        return;
      }

      await refresh();
      showToast({
        variant: 'success',
        title: res.data.overbooking?.isOverbooking
          ? 'Encaixe confirmado e salvo'
          : res.data.outOfSchedule?.authorized
            ? 'Atendimento excepcional salvo'
            : editingAppointment
              ? 'Agendamento atualizado'
              : 'Agendamento criado',
        description: `Horário ${res.data.startTime}–${res.data.endTime} salvo na agenda.`,
      });
      setOverbookingOpen(false);
      setOutOfScheduleOpen(false);
      setFlexibleBlockOpen(false);
      onSaved?.(res.data);
      onClose();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleReactivatePatient = async () => {
    if (!selectedPatient) return;
    setReactivatingPatient(true);
    const res = await clinicService.togglePatientStatus(selectedPatient.id, 'active');
    setReactivatingPatient(false);
    if (!res.ok) {
      showToast({
        variant: 'error',
        title: 'Não foi possível reativar paciente',
        description: res.error,
      });
      return;
    }
    await refresh();
    setErrors((prev) => ({ ...prev, patientId: '' }));
    showToast({
      variant: 'success',
      title: 'Paciente reativado',
      description: `${selectedPatient.fullName} reativado com preservação integral do histórico.`,
    });
  };

  const runValidationAndSave = async (
    overbookConf?: AppointmentInput['overbookingConfirmation'],
    outSchedConf?: OutOfScheduleConfirmationInput,
    flexConf?: AppointmentInput['flexibleBlockExceptionConfirmation']
  ) => {
    if (!snapshot) return;

    if (isSelectedPatientInactive) {
      setErrors((prev) => ({
        ...prev,
        patientId:
          'Este paciente está inativo. Reative o cadastro para prosseguir com o agendamento.',
      }));
      return;
    }

    const sameSlot =
      editingAppointment &&
      editingAppointment.date === form.date &&
      editingAppointment.startTime === form.startTime &&
      editingAppointment.endTime === form.endTime &&
      editingAppointment.professionalId === form.professionalId;

    const inheritedOutSched: OutOfScheduleConfirmationInput | undefined =
      !outSchedConf &&
      sameSlot &&
      editingAppointment?.outOfSchedule?.authorized &&
      form.status !== 'cancelado'
        ? {
            confirmed: true,
            reason: editingAppointment.outOfSchedule.reason,
            justification: editingAppointment.outOfSchedule.justification,
            authorizedByUserId: editingAppointment.outOfSchedule.authorizedByUserId,
            authorizedByProfessionalId: editingAppointment.outOfSchedule.authorizedByProfessionalId,
            authorizedByName: editingAppointment.outOfSchedule.authorizedByName,
          }
        : outSchedConf;

    const inheritedFlexConf: AppointmentInput['flexibleBlockExceptionConfirmation'] | undefined =
      !flexConf &&
      sameSlot &&
      editingAppointment?.flexibleBlockException?.authorized &&
      form.status !== 'cancelado'
        ? {
            confirmed: true,
            acknowledgedBlockIds: editingAppointment.flexibleBlockException.blockIds,
            justification: editingAppointment.flexibleBlockException.justification,
            authorizedByUserId: editingAppointment.flexibleBlockException.authorizedByUserId,
            authorizedByProfessionalId:
              editingAppointment.flexibleBlockException.authorizedByProfessionalId,
            authorizedByName: editingAppointment.flexibleBlockException.authorizedByName,
          }
        : flexConf;

    const payload: AppointmentInput = {
      ...form,
      overbookingConfirmation: overbookConf,
      outOfScheduleConfirmation: inheritedOutSched,
      flexibleBlockExceptionConfirmation: inheritedFlexConf,
    };

    const validation = validateAppointmentInput(
      payload,
      snapshot.appointments,
      editingAppointment?.id,
      {
        organizationId: editingAppointment?.organizationId ?? snapshot.selectedOrganizationId,
        timezone: snapshot.clinic.timezone,
        patients: snapshot.patients,
        professionals: snapshot.professionals,
        availabilities: snapshot.professionalAvailabilities,
        scheduleBlocks: snapshot.scheduleBlocks,
      }
    );

    // Restrictive blocks CANNOT be bypassed
    if (validation.hasRestrictiveBlockConflict) {
      setRestrictiveBlockList(
        validation.scheduleBlockConflicts.filter((b) => b.modality === 'restritivo')
      );
      setErrors({
        ...validation.errors,
      });
      return;
    }

    const structuralErrors = { ...validation.errors };
    delete structuralErrors.conflict;
    delete structuralErrors.outOfSchedule;
    delete structuralErrors.flexibleBlock;

    if (Object.keys(structuralErrors).length > 0) {
      setErrors(structuralErrors);
      return;
    }

    if (validation.requiresFlexibleBlockConfirmation) {
      setPendingFlexBlocks(
        validation.scheduleBlockConflicts.filter((b) => b.modality === 'flexivel')
      );
      setFlexibleBlockOpen(true);
      return;
    }

    if (validation.requiresOutOfScheduleConfirmation && validation.outOfScheduleDetail) {
      setPendingOutOfScheduleDetail(validation.outOfScheduleDetail);
      setPendingProfConflicts(validation.conflictDetails);
      setPendingPatientConflicts(validation.patientConflictDetails);
      setOutOfScheduleOpen(true);
      return;
    }

    if (validation.requiresOverbookingConfirmation) {
      setPendingProfConflicts(validation.conflictDetails);
      setPendingPatientConflicts(validation.patientConflictDetails);
      setOverbookingOpen(true);
      return;
    }

    await executeSave(payload);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    await runValidationAndSave(confirmedOverbooking, confirmedOutOfSchedule, confirmedFlexibleBlock);
  };

  const handleConfirmFlexibleBlock = async (justification: string) => {
    const authUserId =
      session?.userId ?? activeProfessional?.id ?? snapshot?.professionals[0]?.id ?? '';
    const flexConf: AppointmentInput['flexibleBlockExceptionConfirmation'] = {
      confirmed: true,
      acknowledgedBlockIds: pendingFlexBlocks.map((b) => b.blockId),
      justification,
      authorizedByUserId: authUserId,
      authorizedByProfessionalId: activeProfessional?.id,
      authorizedByName: activeProfessional?.name ?? 'Profissional demonstrativo',
    };
    setConfirmedFlexibleBlock(flexConf);
    setFlexibleBlockOpen(false);
    await runValidationAndSave(confirmedOverbooking, confirmedOutOfSchedule, flexConf);
  };

  const handleConfirmOutOfSchedule = async (payload: OutOfScheduleConfirmationPayload) => {
    const authUserId =
      session?.userId ?? activeProfessional?.id ?? snapshot?.professionals[0]?.id ?? '';
    const outConf: OutOfScheduleConfirmationInput = {
      confirmed: true,
      reason: payload.reason,
      justification: payload.justification || undefined,
      authorizedByUserId: authUserId,
      authorizedByProfessionalId: activeProfessional?.id,
      authorizedByName: activeProfessional?.name ?? 'Profissional demonstrativo',
    };
    setConfirmedOutOfSchedule(outConf);
    setOutOfScheduleOpen(false);
    await runValidationAndSave(confirmedOverbooking, outConf, confirmedFlexibleBlock);
  };

  const handleConfirmOverbooking = async (payload: OverbookingConfirmationPayload) => {
    const authUserId =
      session?.userId ?? activeProfessional?.id ?? snapshot?.professionals[0]?.id ?? '';
    const overConf: AppointmentInput['overbookingConfirmation'] = {
      confirmed: true,
      reason: payload.reason,
      justification: payload.justification || undefined,
      patientConflictJustification: payload.patientConflictJustification || undefined,
      acknowledgedConflictIds: pendingProfConflicts.map((c) => c.conflictingAppointmentId),
      acknowledgedPatientConflictIds: pendingPatientConflicts.map(
        (c) => c.conflictingAppointmentId
      ),
      authorizedByUserId: authUserId,
      authorizedByProfessionalId: activeProfessional?.id,
      authorizedByName: activeProfessional?.name ?? 'Profissional demonstrativo',
    };
    setConfirmedOverbooking(overConf);
    setOverbookingOpen(false);
    await runValidationAndSave(overConf, confirmedOutOfSchedule, confirmedFlexibleBlock);
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={editingAppointment ? 'Editar agendamento' : 'Novo agendamento'}
        subtitle="Detecção automática de conflitos com opção de encaixe mediante confirmação."
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {form.treatmentPlanId && form.treatmentStageId && snapshot && (
            <div className="p-3 rounded-lg border border-[#24677D]/30 bg-[#F4F7FA] text-xs text-[#172B3A]">
              <span className="font-semibold text-[#142D40]">Vinculado a plano de tratamento:</span>{' '}
              {snapshot.treatmentPlans.find((tp) => tp.id === form.treatmentPlanId)?.title ??
                'Plano de tratamento'}{' '}
              — Etapa:{' '}
              {snapshot.treatmentPlans
                .find((tp) => tp.id === form.treatmentPlanId)
                ?.stages.find((s) => s.id === form.treatmentStageId)?.title ?? 'Etapa'}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                <div className="flex-1 min-w-0">
                  <label
                    htmlFor="appt-patient-search"
                    className="block text-xs font-medium text-[#172B3A] mb-1"
                  >
                    Buscar paciente (nome, telefone, CPF ou código interno)
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="appt-patient-search"
                      type="search"
                      value={patientSearchQuery}
                      onChange={(e) => setPatientSearchQuery(e.target.value)}
                      placeholder="Pesquisar por nome, telefone, CPF ou código PAC-..."
                      className="h-9 w-full pl-8 pr-3 text-xs border border-slate-300 rounded-lg bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#24677D]/30 focus:border-[#24677D]"
                    />
                  </div>
                  {searchingRemotePatients && (
                    <p className="text-[11px] text-[#64748B] mt-1">
                      Consultando pacientes no servidor...
                    </p>
                  )}
                  {!searchingRemotePatients && patientSearchQuery.trim() && (
                    <p className="text-[11px] text-[#64748B] mt-1">
                      {matchingPatientsCount === 0
                        ? 'Nenhum paciente encontrado para este termo. Use "Cadastro rápido" para criar sem perder o agendamento.'
                        : `${matchingPatientsCount} paciente${matchingPatientsCount === 1 ? '' : 's'} encontrado${matchingPatientsCount === 1 ? '' : 's'}.`}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setQuickPatientOpen(true)}
                  icon={<Zap className="w-3.5 h-3.5 text-[#24677D]" />}
                  title="Cadastrar novo paciente rapidamente sem perder os dados deste agendamento"
                  className="h-9 shrink-0"
                >
                  Cadastro rápido
                </Button>
              </div>
              <SelectField
                id="appt-patientId"
                label="Paciente"
                required
                value={form.patientId}
                onChange={(e) => updateFormField('patientId', e.target.value)}
                error={errors.patientId}
              >
                <option value="">Selecione um paciente...</option>
                {selectablePatients.map((patient) => {
                  const isIncomplete =
                    evaluatePatientRegistrationCompleteness(patient).isIncomplete;
                  return (
                    <option key={patient.id} value={patient.id}>
                      {patient.fullName} ({patient.internalCode} · {patient.phone})
                      {isIncomplete ? ' [Cadastro incompleto]' : ''}
                      {patient.status === 'inactive' ? ' [Inativo]' : ''}
                    </option>
                  );
                })}
              </SelectField>
              {selectedPatient &&
                evaluatePatientRegistrationCompleteness(selectedPatient).isIncomplete && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                    Paciente com <strong>cadastro incompleto</strong> (data de nascimento ainda não
                    informada). O agendamento é permitido e os dados poderão ser completados depois
                    no mesmo prontuário.
                  </p>
                )}
              {isSelectedPatientInactive && selectedPatient && (
                <div className="mt-2 p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">Paciente com cadastro inativo</p>
                    <p className="text-amber-900 mt-0.5">
                      Não é possível agendar atendimentos enquanto o cadastro estiver inativo.
                      Reative o paciente mantendo todo o histórico anterior.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={reactivatingPatient}
                    onClick={() => void handleReactivatePatient()}
                    className="shrink-0"
                  >
                    {reactivatingPatient ? 'Reativando...' : 'Reativar paciente e prosseguir'}
                  </Button>
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <SelectField
                id="appt-professionalId"
                label="Profissional"
                required
                value={form.professionalId}
                onChange={(e) => updateFormField('professionalId', e.target.value)}
                error={errors.professionalId}
              >
                <option value="">Selecione um profissional...</option>
                {professionals.map((prof) => (
                  <option key={prof.id} value={prof.id}>
                    {prof.name} — {prof.category} ({prof.specialty})
                  </option>
                ))}
              </SelectField>
            </div>

            <div className="sm:col-span-2">
              <SelectField
                id="appt-procedureId"
                label="Procedimento do catálogo (opcional)"
                value={form.procedureId ?? ''}
                onChange={(e) => handleProcedureChange(e.target.value)}
              >
                <option value="">Sem procedimento específico (duração manual)</option>
                {selectableProcedures.map((proc) => (
                  <option key={proc.id} value={proc.id}>
                    {proc.code ? `[${proc.code}] ` : ''}
                    {proc.name} · {proc.defaultDurationMinutes} min (
                    {PROCEDURE_CLASSIFICATION_LABELS[proc.classification] ?? proc.classification})
                    {!proc.active ? ' [Inativo]' : ''}
                  </option>
                ))}
              </SelectField>
              {selectedProcedure && (
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                  <span>
                    Duração sugerida: {selectedProcedure.defaultDurationMinutes} min (editável no
                    campo Término).
                  </span>
                  {isValidTime24h(form.startTime) && (
                    <button
                      type="button"
                      onClick={() =>
                        updateFormField(
                          'endTime',
                          addMinutesToTime24h(
                            form.startTime,
                            selectedProcedure.defaultDurationMinutes
                          )
                        )
                      }
                      className="text-[#24677D] font-medium hover:underline cursor-pointer"
                    >
                      Reaplicar {selectedProcedure.defaultDurationMinutes} min
                    </button>
                  )}
                </div>
              )}
              {editingAppointment?.procedureNameSnapshot &&
                selectedProcedure &&
                editingAppointment.procedureId === selectedProcedure.id &&
                editingAppointment.procedureNameSnapshot !== selectedProcedure.name && (
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    Snapshot histórico salvo: {editingAppointment.procedureNameSnapshot}
                  </p>
                )}
            </div>

            <InputField
              id="appt-date"
              label="Data"
              type="date"
              required
              value={form.date}
              onChange={(e) => updateFormField('date', e.target.value)}
              error={errors.date}
            />

            <div className="grid grid-cols-2 gap-3">
              <InputField
                id="appt-startTime"
                label="Início"
                type="time"
                required
                value={form.startTime}
                onChange={(e) => updateFormField('startTime', e.target.value)}
                error={errors.startTime}
              />
              <InputField
                id="appt-endTime"
                label="Término"
                type="time"
                required
                value={form.endTime}
                onChange={(e) => updateFormField('endTime', e.target.value)}
                error={errors.endTime}
              />
            </div>

            <SelectField
              id="appt-type"
              label="Tipo de atendimento"
              required
              value={form.type}
              onChange={(e) => {
                const nextType = e.target.value as AppointmentType;
                if (nextType === 'teleconsulta') {
                  setForm((prev) => ({
                    ...prev,
                    type: nextType,
                    modality: 'teleconsulta',
                    teleconsultation: prev.teleconsultation ?? {
                      meetingUrl: '',
                      patientConsentRecorded: false,
                      guardianParticipation: false,
                    },
                  }));
                  setErrors((prev) => ({ ...prev, modality: '' }));
                } else if (INCOMPATIBLE_TELECONSULTATION_APPOINTMENT_TYPES.has(nextType)) {
                  setForm((prev) => ({
                    ...prev,
                    type: nextType,
                    modality: 'presencial',
                    teleconsultation: undefined,
                  }));
                  setErrors((prev) => ({
                    ...prev,
                    modality: '',
                    teleconsultationUrl: '',
                    teleconsultationGuardianName: '',
                  }));
                } else {
                  updateFormField('type', nextType);
                }
              }}
            >
              {Object.entries(APPOINTMENT_TYPE_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </SelectField>

            <SelectField
              id="appt-modality"
              label="Modalidade do atendimento"
              required
              value={form.modality ?? 'presencial'}
              error={errors.modality}
              onChange={(e) => {
                const nextModality = e.target.value as AppointmentModality;
                setForm((prev) => ({
                  ...prev,
                  modality: nextModality,
                  type:
                    nextModality === 'presencial' && prev.type === 'teleconsulta'
                      ? 'consulta'
                      : nextModality === 'teleconsulta' &&
                          INCOMPATIBLE_TELECONSULTATION_APPOINTMENT_TYPES.has(prev.type)
                        ? 'consulta'
                        : prev.type,
                  teleconsultation:
                    nextModality === 'teleconsulta'
                      ? prev.teleconsultation ?? {
                          meetingUrl: '',
                          patientConsentRecorded: false,
                          guardianParticipation: false,
                        }
                      : undefined,
                }));
                setErrors((prev) => ({
                  ...prev,
                  modality: '',
                  teleconsultationUrl: '',
                  teleconsultationGuardianName: '',
                }));
              }}
            >
              {Object.entries(APPOINTMENT_MODALITY_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </SelectField>

            <SelectField
              id="appt-status"
              label="Situação"
              required
              value={form.status}
              onChange={(e) => updateFormField('status', e.target.value as AppointmentStatus)}
            >
              {Object.entries(APPOINTMENT_STATUS_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </SelectField>

            {form.modality === 'teleconsulta' && (() => {
              const patientAgeStatus = selectedPatient
                ? classifyPatientAge(selectedPatient.birthDate).status
                : 'unknown';
              const legalGuardianFromPatient =
                selectedPatient?.contactsGuardians?.find((g) => g.isLegalGuardian)?.name ||
                selectedPatient?.guardianName ||
                '';
              const legalGuardianRelFromPatient =
                selectedPatient?.contactsGuardians?.find((g) => g.isLegalGuardian)?.relationship ||
                '';
              const tele = form.teleconsultation ?? {
                meetingUrl: '',
                patientConsentRecorded: false,
                guardianParticipation: false,
              };
              const updateTeleField = <
                K extends keyof NonNullable<AppointmentInput['teleconsultation']>
              >(
                field: K,
                value: NonNullable<AppointmentInput['teleconsultation']>[K]
              ) => {
                setForm((prev) => ({
                  ...prev,
                  modality: 'teleconsulta',
                  teleconsultation: {
                    meetingUrl: prev.teleconsultation?.meetingUrl ?? '',
                    patientConsentRecorded: prev.teleconsultation?.patientConsentRecorded ?? false,
                    guardianParticipation: prev.teleconsultation?.guardianParticipation ?? false,
                    ...prev.teleconsultation,
                    [field]: value,
                  },
                }));
                if (field === 'meetingUrl') {
                  setErrors((prev) => ({ ...prev, teleconsultationUrl: '' }));
                }
                if (field === 'guardianName' || field === 'guardianParticipation') {
                  setErrors((prev) => ({ ...prev, teleconsultationGuardianName: '' }));
                }
              };

              return (
                <div className="sm:col-span-2 rounded-lg border border-violet-200 bg-violet-50/40 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-950">
                      <Video className="w-3.5 h-3.5 text-violet-700" />
                      <span>Teleconsulta básica (link HTTPS externo manual)</span>
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-700 leading-relaxed">
                    {TELECONSULTATION_SCOPE_DISCLAIMER}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2 space-y-1.5">
                      <InputField
                        id="appt-teleconsultation-url"
                        label="Link HTTPS da reunião"
                        type="url"
                        required
                        placeholder="https://meet.exemplo.com/sala-atendimento"
                        value={tele.meetingUrl ?? ''}
                        onChange={(e) => updateTeleField('meetingUrl', e.target.value)}
                        error={errors.teleconsultationUrl}
                      />
                      {(() => {
                        const inspected = inspectSafeTeleconsultationUrl(tele.meetingUrl);
                        return inspected ? (
                          <p className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                            Domínio real de destino identificado:{' '}
                            <strong className="font-mono">{inspected.hostname}</strong>
                          </p>
                        ) : null;
                      })()}
                      <p className="text-[11px] text-[#64748B] leading-relaxed">
                        {TELECONSULTATION_HTTPS_TRUST_NOTICE}
                      </p>
                    </div>

                    <InputField
                      id="appt-teleconsultation-platform"
                      label="Plataforma utilizada (opcional)"
                      placeholder="Ex.: Google Meet, Zoom, Jitsi"
                      value={tele.platformLabel ?? ''}
                      onChange={(e) => updateTeleField('platformLabel', e.target.value)}
                    />

                    <InputField
                      id="appt-teleconsultation-consent-notes"
                      label="Observação do consentimento (opcional)"
                      placeholder="Ex.: Consentimento verbal confirmado pelo paciente"
                      value={tele.patientConsentNotes ?? ''}
                      onChange={(e) => updateTeleField('patientConsentNotes', e.target.value)}
                    />
                  </div>

                  <div className="space-y-2 pt-1">
                    <label className="flex items-start gap-2 text-xs text-[#172B3A] cursor-pointer">
                      <input
                        id="appt-teleconsultation-consent"
                        type="checkbox"
                        checked={Boolean(tele.patientConsentRecorded)}
                        onChange={(e) =>
                          updateTeleField('patientConsentRecorded', e.target.checked)
                        }
                        className="mt-0.5 rounded border-slate-300 text-[#24677D]"
                      />
                      <span>
                        <strong>Consentimento registrado</strong> — o paciente (ou responsável)
                        concordou com o atendimento por teleconsulta.
                      </span>
                    </label>

                    <label className="flex items-start gap-2 text-xs text-[#172B3A] cursor-pointer">
                      <input
                        id="appt-teleconsultation-guardian"
                        type="checkbox"
                        checked={Boolean(tele.guardianParticipation)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setForm((prev) => ({
                            ...prev,
                            teleconsultation: {
                              meetingUrl: prev.teleconsultation?.meetingUrl ?? '',
                              patientConsentRecorded:
                                prev.teleconsultation?.patientConsentRecorded ?? false,
                              ...prev.teleconsultation,
                              guardianParticipation: checked,
                              guardianName:
                                checked && !prev.teleconsultation?.guardianName
                                  ? legalGuardianFromPatient
                                  : prev.teleconsultation?.guardianName,
                              guardianRelationship:
                                checked && !prev.teleconsultation?.guardianRelationship
                                  ? legalGuardianRelFromPatient
                                  : prev.teleconsultation?.guardianRelationship,
                            },
                          }));
                          setErrors((prev) => ({ ...prev, teleconsultationGuardianName: '' }));
                        }}
                        className="mt-0.5 rounded border-slate-300 text-[#24677D]"
                      />
                      <span>
                        <strong>Participação de responsável legal / acompanhante</strong> na
                        teleconsulta.
                      </span>
                    </label>
                  </div>

                  {patientAgeStatus === 'known_minor' && !tele.guardianParticipation && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950">
                      Paciente menor de idade identificado no cadastro. Recomenda-se registrar a
                      participação do responsável legal quando aplicável.
                    </div>
                  )}

                  {selectedPatient && patientAgeStatus === 'unknown' && (
                    <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-[#64748B]">
                      Data de nascimento não informada no cadastro — a maioridade não é assumida
                      automaticamente. Verifique a necessidade de responsável.
                    </div>
                  )}

                  {tele.guardianParticipation && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <InputField
                        id="appt-teleconsultation-guardian-name"
                        label="Nome do responsável participante"
                        required
                        placeholder="Nome completo do responsável"
                        value={tele.guardianName ?? ''}
                        onChange={(e) => updateTeleField('guardianName', e.target.value)}
                        error={errors.teleconsultationGuardianName}
                      />
                      <InputField
                        id="appt-teleconsultation-guardian-rel"
                        label="Vínculo / parentesco (opcional)"
                        placeholder="Ex.: Mãe, Pai, Tutor legal"
                        value={tele.guardianRelationship ?? ''}
                        onChange={(e) => updateTeleField('guardianRelationship', e.target.value)}
                      />
                    </div>
                  )}

                  <TextareaField
                    id="appt-teleconsultation-notes"
                    label="Orientações da teleconsulta (opcional)"
                    rows={2}
                    placeholder="Ex.: Orientações de conexão, documentos ou preparo prévio..."
                    value={tele.notes ?? ''}
                    onChange={(e) => updateTeleField('notes', e.target.value)}
                  />
                </div>
              );
            })()}

            {!backendMode && (
              <>
                <SelectField
                  id="appt-billingType"
                  label="Modalidade de faturamento"
                  value={form.billingType ?? 'particular'}
                  onChange={(e) => {
                    const nextType = e.target.value as AppointmentBillingType;
                    setForm((prev) => ({
                      ...prev,
                      billingType: nextType,
                      patientInsuranceId:
                        nextType === 'particular' ? undefined : prev.patientInsuranceId,
                    }));
                  }}
                >
                  <option value="particular">Particular</option>
                  <option value="convenio">Convênio</option>
                  <option value="misto">Misto (convênio + particular)</option>
                </SelectField>

                {(form.billingType === 'convenio' || form.billingType === 'misto') && (
                  <SelectField
                    id="appt-patientInsuranceId"
                    label="Convênio vinculado ao paciente"
                    value={form.patientInsuranceId ?? ''}
                    onChange={(e) =>
                      updateFormField('patientInsuranceId', e.target.value || undefined)
                    }
                  >
                    <option value="">
                      {patientInsurances.length > 0
                        ? 'Selecione um convênio do paciente...'
                        : 'Nenhum convênio ativo cadastrado (não bloqueia atendimento)'}
                    </option>
                    {patientInsurances.map((pi) => (
                      <option key={pi.id} value={pi.id}>
                        {operatorMap.get(pi.operatorId) ?? 'Operadora'} ·{' '}
                        {planMap.get(pi.planId) ?? 'Plano'} (Cart. {pi.cardNumber})
                      </option>
                    ))}
                  </SelectField>
                )}

                {(activeServiceLocations.length > 0 || editingHistoricalLocation) && (
                  <SelectField
                    id="appt-serviceLocationId"
                    label="Local de atendimento autorizado (opcional)"
                    value={form.serviceLocationId ?? ''}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        serviceLocationId: e.target.value || undefined,
                        roomId: undefined,
                      }))
                    }
                  >
                    <option value="">Unidade padrão da clínica</option>
                    {editingHistoricalLocation && (
                      <option value={editingHistoricalLocation.id} disabled>
                        {editingHistoricalLocation.name} [Inativo / Histórico]
                      </option>
                    )}
                    {activeServiceLocations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </SelectField>
                )}

                {selectableRooms.length > 0 && (
                  <SelectField
                    id="appt-roomId"
                    label="Sala reservada (opcional — valida conflitos)"
                    value={form.roomId ?? ''}
                    onChange={(e) => updateFormField('roomId', e.target.value || undefined)}
                  >
                    <option value="">Sem reserva automática de sala</option>
                    {selectableRooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        {room.name} ({room.exclusive ? 'exclusiva' : `cap. ${room.capacity}`})
                      </option>
                    ))}
                  </SelectField>
                )}
              </>
            )}

            <div className="sm:col-span-2">
              <TextareaField
                id="appt-notes"
                label="Observações"
                rows={3}
                placeholder="Informações administrativas ou preparo prévio..."
                value={form.notes}
                onChange={(e) => updateFormField('notes', e.target.value)}
              />
            </div>
          </div>

          {errors.scheduleBlock && (
            <div className="p-3 rounded-lg border border-red-300 bg-red-50 text-xs text-red-900 space-y-1">
              <p className="font-semibold">{errors.scheduleBlock}</p>
              {restrictiveBlockList.map((b) => (
                <p key={b.blockId} className="text-red-800">
                  • {b.title} ({b.scopeLabel} · {b.timeRangeLabel})
                </p>
              ))}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200">
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting
                ? 'Salvando...'
                : editingAppointment
                  ? 'Salvar alterações'
                  : 'Confirmar agendamento'}
            </Button>
          </div>
        </form>
      </Modal>

      <FlexibleBlockConfirmModal
        open={flexibleBlockOpen}
        onBack={() => setFlexibleBlockOpen(false)}
        onConfirm={(justification) => void handleConfirmFlexibleBlock(justification)}
        conflicts={pendingFlexBlocks}
        submitting={submitting}
      />

      <OutOfScheduleConfirmModal
        open={outOfScheduleOpen}
        onBack={() => setOutOfScheduleOpen(false)}
        onConfirm={(payload) => void handleConfirmOutOfSchedule(payload)}
        detail={pendingOutOfScheduleDetail}
        submitting={submitting}
      />

      <OverbookingConfirmModal
        open={overbookingOpen}
        onBack={() => setOverbookingOpen(false)}
        onConfirm={(payload) => void handleConfirmOverbooking(payload)}
        conflictDetails={pendingProfConflicts}
        patientConflictDetails={pendingPatientConflicts}
        submitting={submitting}
      />

      <PatientFormModal
        open={quickPatientOpen}
        onClose={() => setQuickPatientOpen(false)}
        initialMode="quick"
        prefill={quickPatientPrefill}
        onSaved={(newPatient) => {
          setSelectedPatientFallback(newPatient);
          setPatientSearchQuery('');
          setForm((prev) => ({ ...prev, patientId: newPatient.id }));
          setErrors((prev) => ({ ...prev, patientId: '' }));
        }}
        onSelectExistingPatient={(existingPatient) => {
          setSelectedPatientFallback(existingPatient);
          setPatientSearchQuery('');
          setForm((prev) => ({ ...prev, patientId: existingPatient.id }));
          setErrors((prev) => ({ ...prev, patientId: '' }));
        }}
      />
    </>
  );
}
